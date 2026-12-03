// 검색 평가: 정답 청크를 아는 질문으로 검색 설정들을 비교한다.
// 사용: node eval/run-retrieval.mjs [--translate]   (LLM_BASE가 있으면 한국어→영어 질의 번역 변형도 잰다)
//   지표: Hit@1 · Hit@5 · Hit@10 (정답 청크가 상위 k에 있나), MRR@10 (첫 정답 순위의 역수 평균)
//   정답 = relevant 목록(원래 청크 + 같은 섹션 이웃 / 사람이 단 정답들)
// 결과: eval/results-retrieval.json, 표는 콘솔에 마크다운으로
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { embed, PREFIX, EMBED_FILE } from "../embed-node.mjs";
import { buildBm25, bm25Scores, cosineScores, fuse, searchQueries } from "../src/search-core.ts";

const here = (p) => new URL(p, import.meta.url);
const chunks = JSON.parse(readFileSync(here("../data/chunks.json"), "utf8"));
const DIM = 768;
const gen = JSON.parse(readFileSync(here("./retrieval-set.json"), "utf8")).filter((q) => q.keep);
const real = JSON.parse(readFileSync(here("./real-questions.json"), "utf8"));
const set = [...gen, ...real];
const only = process.argv.find((a) => a.startsWith("--variants="))?.slice(11).split(",");

// ── 질의 캐시 (임베딩·번역) ──────────────────────────────
const qcPath = here("./.qcache.json");
const qc = existsSync(qcPath) ? JSON.parse(readFileSync(qcPath, "utf8")) : {};
async function qvec(text, pooling, prefixed) {
  const key = `${EMBED_FILE}|${pooling}|${prefixed}|${text}`;
  qc[key] ??= await embed(prefixed ? PREFIX.query + text : text, pooling);
  return qc[key];
}
const trPath = here("./translations.json");
const tr = existsSync(trPath) ? JSON.parse(readFileSync(trPath, "utf8")) : {};
async function translate(ko) {
  if (tr[ko]) return tr[ko];
  const res = await fetch(`${process.env.LLM_BASE}/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "1" },
    body: JSON.stringify({
      model: process.env.LLM_MODEL ?? "cyankiwi/Qwen3.5-4B-AWQ-4bit", temperature: 0, max_tokens: 120,
      chat_template_kwargs: { enable_thinking: false },
      messages: [{ role: "user", content: `Rewrite this user question about the Hermes Agent software as an English search query for its documentation. Keep command names, file names and settings exactly. Output only the query.\n\n${ko}` }],
    }),
  });
  tr[ko] = (await res.json()).choices[0].message.content.trim();
  return tr[ko];
}

// ── 지표 ───────────────────────────────────────────────
function metrics(rankLists) {
  const m = { hit1: 0, hit5: 0, hit10: 0, mrr: 0 };
  for (const { ids, relevant } of rankLists) {
    const r = ids.findIndex((id) => relevant.includes(id)) + 1; // 0 = 못 찾음
    if (r === 1) m.hit1++;
    if (r && r <= 5) m.hit5++;
    if (r && r <= 10) m.hit10++;
    if (r && r <= 10) m.mrr += 1 / r;
  }
  const n = rankLists.length;
  return { n, hit1: m.hit1 / n, hit5: m.hit5 / n, hit10: m.hit10 / n, mrr: m.mrr / n };
}

const bm = buildBm25(chunks);
const variants = (only ?? ["mean-plain", "mean-title", "sentence-plain", "sentence-title"]).filter((v) => existsSync(here(`../.cache/vec-${v}.f32`)));
const langs = ["ko", "en", ...(process.argv.includes("--translate") && process.env.LLM_BASE ? ["ko→en"] : [])];
const fusions = ["vector", "bm25", "append", "rrf"];
const rows = [];
const perQuestion = {};

for (const v of variants) {
  const [pooling, doctext] = v.split("-");
  const buf = readFileSync(here(`../.cache/vec-${v}.f32`));
  const vectors = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  if (vectors.length !== chunks.length * DIM) throw new Error(`${v}: 벡터 수가 청크 수와 다름 (임베딩 미완료?)`);
  for (const lang of langs) {
    const lists = Object.fromEntries(fusions.map((f) => [f, []]));
    for (const q of set) {
      const text = lang === "ko" ? q.ko : lang === "en" ? q.en : await translate(q.ko);
      const cos = cosineScores(vectors, DIM, await qvec(text, pooling, doctext === "title"));
      const bms = bm25Scores(bm, text);
      for (const f of fusions) {
        const ids = fuse(chunks, cos, bms, { fusion: f, k: 15 }).map((h) => h.chunk.id);
        lists[f].push({ ids, relevant: q.relevant });
        (perQuestion[`${v}|${lang}|${f}`] ??= []).push({ q: q.ko, gold: q.gold, ids: ids.slice(0, 5) });
      }
    }
    for (const f of fusions) rows.push({ variant: v, lang, fusion: f, ...metrics(lists[f]) });
  }
  // 앱의 translate="bm25": 벡터는 한국어 원문, BM25만 번역문 (RRF, BM25 가중치 1과 0.5)
  if (langs.includes("ko→en")) {
    for (const w of [1, 0.5]) {
      const list = [];
      for (const q of set) {
        const sq = searchQueries(q.ko, await translate(q.ko), "bm25");
        const cos = cosineScores(vectors, DIM, await qvec(sq.vector, pooling, doctext === "title"));
        const ids = fuse(chunks, cos, bm25Scores(bm, sq.bm25), { fusion: "rrf", k: 15, bm25Weight: w }).map((h) => h.chunk.id);
        list.push({ ids, relevant: q.relevant });
        (perQuestion[`${v}|ko+en|rrf-w${w}`] ??= []).push({ q: q.ko, gold: q.gold, ids: ids.slice(0, 5) });
      }
      rows.push({ variant: v, lang: "ko 벡터 + 번역 BM25", fusion: `rrf (BM25×${w})`, ...metrics(list) });
    }
  }
  writeFileSync(qcPath, JSON.stringify(qc));
}
writeFileSync(trPath, JSON.stringify(tr, null, 1));
writeFileSync(here("./results-retrieval.json"), JSON.stringify({ embedFile: EMBED_FILE, questions: set.length, rows, perQuestion }, null, 1));

const pct = (x) => (100 * x).toFixed(1);
console.log(`질문 ${set.length}개 (생성 ${gen.length} + 실제 ${real.length}), 질의 임베딩 파일 ${EMBED_FILE}\n`);
console.log("| 문서 임베딩 | 질문 | 검색 | Hit@1 | Hit@5 | Hit@10 | MRR@10 |\n|---|---|---|---|---|---|---|");
for (const r of rows) console.log(`| ${r.variant} | ${r.lang} | ${r.fusion} | ${pct(r.hit1)} | ${pct(r.hit5)} | ${pct(r.hit10)} | ${r.mrr.toFixed(3)} |`);
