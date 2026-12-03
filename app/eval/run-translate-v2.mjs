// 번역 지시문 v1 vs v2 검색 비교 (최종 설정: mean-title, 한국어 벡터 + 번역 BM25, RRF k=15, BM25×0.5)
// 벡터 쪽은 한국어 원문 그대로라 같고, BM25에 넣는 번역문만 다르다.
// 사용: LLM_BASE=… EMBED_FILE=model_no_gather_q4 node eval/run-translate-v2.mjs
// 결과: eval/translations-v2.json(번역 캐시), 표·부호 검정·A15 순위를 콘솔에
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { embed, PREFIX, EMBED_FILE } from "../embed-node.mjs";
import { buildBm25, bm25Scores, cosineScores, fuse, searchQueries } from "../src/search-core.ts";
import { translatePrompt } from "../src/prompt.ts";
import { textChat } from "../src/llm.ts";

const here = (p) => new URL(p, import.meta.url);
if (!process.env.LLM_BASE) throw new Error("LLM_BASE 환경 변수에 /v1까지 넣으세요");
const engine = { baseUrl: process.env.LLM_BASE, apiKey: process.env.LLM_KEY ?? "", model: process.env.LLM_MODEL ?? "cyankiwi/Qwen3.5-4B-AWQ-4bit" };
const chunks = JSON.parse(readFileSync(here("../data/chunks.json"), "utf8"));
const set = [...JSON.parse(readFileSync(here("./retrieval-set.json"), "utf8")).filter((q) => q.keep), ...JSON.parse(readFileSync(here("./real-questions.json"), "utf8"))];
const a15 = JSON.parse(readFileSync(here("./answer-set.json"), "utf8")).find((q) => q.id === "A15");
const qs = [...set.map((q) => ({ ko: q.ko, relevant: q.relevant })), { ko: a15.q, relevant: a15.relevant, extra: "A15" }];

const v1 = JSON.parse(readFileSync(here("./translations.json"), "utf8"));
const v2Path = here("./translations-v2.json");
const v2 = existsSync(v2Path) ? JSON.parse(readFileSync(v2Path, "utf8")) : {};
const qc = JSON.parse(readFileSync(here("./.qcache.json"), "utf8"));
const buf = readFileSync(here("../.cache/vec-mean-title.f32"));
const vectors = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
const bm = buildBm25(chunks);

const rank = (ko, tr, relevant) => {
  const sq = searchQueries(ko, tr, "bm25");
  const ids = fuse(chunks, cosineScores(vectors, 768, qv[ko]), bm25Scores(bm, sq.bm25), { fusion: "rrf", k: 15, bm25Weight: 0.5 }).map((h) => h.chunk.id);
  return ids.findIndex((id) => relevant.includes(id)) + 1; // 0 = 15위 안에 없음
};
const qv = {};
let i = 0;
for (const q of qs) {
  qv[q.ko] = qc[`${EMBED_FILE}|mean|true|${q.ko}`] ?? (await embed(PREFIX.query + q.ko, "mean"));
  v1[q.ko] ??= await textChat(engine, translatePrompt(q.ko, "v1"));
  v2[q.ko] ??= await textChat(engine, translatePrompt(q.ko, "v2"));
  process.stdout.write(`\r번역 ${++i}/${qs.length}   `);
}
writeFileSync(v2Path, JSON.stringify(v2, null, 1));
console.log();

const main = qs.filter((q) => !q.extra);
const stats = (key) => {
  const r = main.map((q) => rank(q.ko, key === "v1" ? v1[q.ko] : v2[q.ko], q.relevant));
  const n = r.length, pct = (k) => ((100 * r.filter((x) => x && x <= k).length) / n).toFixed(1);
  return { r, row: `${pct(1)} | ${pct(5)} | ${pct(10)} | ${(r.reduce((s, x) => s + (x && x <= 10 ? 1 / x : 0), 0) / n).toFixed(3)}` };
};
const s1 = stats("v1"), s2 = stats("v2");
console.log(`질문 ${main.length}개, 질의 임베딩 ${EMBED_FILE}\n\n| 번역 지시문 | Hit@1 | Hit@5 | Hit@10 | MRR@10 |\n|---|---|---|---|---|`);
console.log(`| v1 (지금) | ${s1.row} |\n| v2 (일반 낱말 덧붙임) | ${s2.row} |`);

// 부호 검정 (Hit@5): 질문마다 v1→v2 좋아짐/나빠짐만 센다
const in5 = (x) => x > 0 && x <= 5;
const up = main.filter((_, k) => !in5(s1.r[k]) && in5(s2.r[k])).length;
const down = main.filter((_, k) => in5(s1.r[k]) && !in5(s2.r[k])).length;
const binom = (n, k) => { let c = 1; for (let j = 1; j <= k; j++) c = (c * (n - j + 1)) / j; return c; };
const n = up + down, lo = Math.min(up, down);
let p = 0; for (let k = 0; k <= lo; k++) p += binom(n, k) / 2 ** n;
console.log(`\nHit@5 부호 검정: 좋아짐 ${up} · 나빠짐 ${down} · 양측 p = ${n ? Math.min(1, 2 * p).toFixed(4) : "-"}`);

const q = qs.at(-1);
console.log(`\nA15 "${q.ko}"\n  v1 번역: ${v1[q.ko]}\n  v2 번역: ${v2[q.ko]}\n  정답 첫 순위: v1 ${rank(q.ko, v1[q.ko], q.relevant) || "15위 밖"} → v2 ${rank(q.ko, v2[q.ko], q.relevant) || "15위 밖"}`);
