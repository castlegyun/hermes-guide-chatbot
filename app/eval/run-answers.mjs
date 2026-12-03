// 답변 평가: 앱과 같은 코드(검색 → 프롬프트 → 스트리밍 답변 → LLM 판정 + 코드 검사)로 answer-set.json을 돌린다.
// 사용: LLM_BASE=https://…/v1 node eval/run-answers.mjs <이름> [--variant=sentence-title] [--fusion=rrf] [--k=15] [--contextK=6]
//        [--prompt=v2|v3] [--tp=v1|v2(번역 지시문)] [--bm25Weight=1] [--weak=0.55] [--translate=off|bm25|all] [--thinking] [--style=default]
//   질문 임베딩 파일은 EMBED_FILE 환경 변수(기본 fp32 "model").
// 결과: eval/answers-<이름>.json (사람 채점 칸 human 포함), 요약은 콘솔
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { embed, PREFIX, EMBED_FILE } from "../embed-node.mjs";
import { buildBm25, bm25Scores, cosineScores, fuse, searchQueries } from "../src/search-core.ts";
import { systemPrompt, userPrompt, translatePrompt } from "../src/prompt.ts";
import { streamChat, textChat } from "../src/llm.ts";
import { runJudge, codeCheck } from "../src/judge.ts";

const here = (p) => new URL(p, import.meta.url);
const arg = (k, d) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const flag = (k) => process.argv.includes(`--${k}`);
const name = process.argv[2];
if (!name || name.startsWith("--")) throw new Error("사용: node eval/run-answers.mjs <이름> [옵션]");
if (!process.env.LLM_BASE) throw new Error("LLM_BASE 환경 변수에 /v1까지 넣으세요");

const cfg = {
  variant: arg("variant", "sentence-title"),
  fusion: arg("fusion", "rrf"),
  k: Number(arg("k", 15)),
  contextK: Number(arg("contextK", 6)),
  weak: Number(arg("weak", 0.55)),
  bm25Weight: Number(arg("bm25Weight", 1)),
  translate: arg("translate", "off"),
  thinking: flag("thinking"),
  style: arg("style", "default"),
  prompt: arg("prompt", "v2"),
  embedFile: EMBED_FILE,
  ...(arg("tp", null) ? { translatePrompt: arg("tp", null) } : {}), // 번역 지시문 버전 (없으면 v1, 이전 실행과 cfg가 같게 남도록 키를 넣지 않음)
};
const engine = { baseUrl: process.env.LLM_BASE, apiKey: process.env.LLM_KEY ?? "", model: process.env.LLM_MODEL ?? "cyankiwi/Qwen3.5-4B-AWQ-4bit" };

const DIM = 768;
const chunks = JSON.parse(readFileSync(here("../data/chunks.json"), "utf8"));
const buf = readFileSync(here(`../.cache/vec-${cfg.variant}.f32`));
const vectors = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
if (vectors.length !== chunks.length * DIM) throw new Error(`${cfg.variant}: 벡터 수가 청크 수와 다름`);
const [pooling, doctext] = cfg.variant.split("-");
const bm = buildBm25(chunks);
const set = JSON.parse(readFileSync(here("./answer-set.json"), "utf8"));
const only = arg("only", null)?.split(",");

async function one(item) {
  const t0 = performance.now();
  const hangul = /[가-힣]/.test(item.q);
  const translated = cfg.translate !== "off" && hangul ? await textChat(engine, translatePrompt(item.q, cfg.translatePrompt ?? "v1")) : null;
  const sq = searchQueries(item.q, translated, cfg.translate);
  const query = translated || item.q;
  const qv = await embed((doctext === "title" ? PREFIX.query : "") + sq.vector, pooling);
  const cos = cosineScores(vectors, DIM, qv);
  const hits = fuse(chunks, cos, bm25Scores(bm, sq.bm25), { fusion: cfg.fusion, k: cfg.k, bm25Weight: cfg.bm25Weight });
  const ctx = hits.slice(0, cfg.contextK);
  const topCosine = Math.max(...hits.map((h) => h.cosine ?? -1)); // 앱(rag.ts)과 같게: 검색 결과 전체 기준
  const weak = topCosine < cfg.weak;
  const t1 = performance.now();
  let answer = "", reasoning = "";
  const messages = [{ role: "system", content: systemPrompt({ weak, style: cfg.style }, cfg.prompt) }, { role: "user", content: userPrompt(item.q, ctx, cfg.prompt) }];
  await streamChat(engine, messages, { thinking: cfg.thinking, temperature: 0, maxTokens: cfg.thinking ? 4000 : 1200 }, (t) => (answer += t), (t) => (reasoning += t), new AbortController().signal);
  const t2 = performance.now();
  let judge = null, judgeError = null;
  try { judge = await runJudge(engine, item.q, ctx, answer); } catch (e) { judgeError = String(e.message ?? e); }
  const code = codeCheck(answer, ctx);
  const ctxIds = ctx.map((h) => h.chunk.id);
  const rel = item.relevant ?? [];
  return {
    id: item.id, type: item.type, source: item.source, q: item.q, query, answer, reasoningChars: reasoning.length,
    ctx: ctx.map((h) => ({ id: h.chunk.id, method: h.method, cosine: h.cosine })), topCosine, weak,
    auto: {
      ctxHasRelevant: rel.length ? ctxIds.some((id) => rel.includes(id)) : null,
      citesRelevant: rel.length ? code.citedIds.some((id) => rel.includes(id)) : null,
      saysNotFound: code.saysNotFound,
      invalidIds: code.invalidIds,
      citedIds: code.citedIds,
    },
    judge, judgeError,
    ms: { retrieve: Math.round(t1 - t0), answer: Math.round(t2 - t1) },
    human: null, // 사람 채점: {correct:0|1|2, faithful:bool, citeOk:bool, note}
  };
}


const outPath = here(`./answers-${name}.json`);
const prev = existsSync(outPath) ? JSON.parse(readFileSync(outPath, "utf8")) : null;
const results = [];
for (const item of set.filter((x) => !only || only.includes(x.id))) {
  const keep = prev?.results?.find((r) => r.id === item.id && r.answer);
  if (keep && JSON.stringify(prev.cfg) === JSON.stringify(cfg)) { results.push(keep); continue; }
  let r;
  for (let a = 0; a < 3 && !r; a++) { try { r = await one(item); } catch (e) { console.error(`\n${item.id} 실패(${a + 1}): ${e.message}`); } }
  if (r) results.push(r);
  process.stdout.write(`\r${results.length}/${set.length} ${item.id}`);
  writeFileSync(outPath, JSON.stringify({ name, cfg, at: new Date().toISOString(), results }, null, 1));
}

// ── 요약 (답을 다시 채점할 땐 summarize-answers.mjs만 돌리면 된다) ──
const { summarize } = await import("./summarize-answers.mjs");
summarize([name]);
