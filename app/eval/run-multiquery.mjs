// 질의 조합 실험: 한국어 원문 벡터 · 번역문 벡터 · 번역문 BM25 · 원문 BM25 순위를 RRF로 섞는다.
// run-retrieval.mjs가 만든 캐시(.qcache.json, translations.json)를 그대로 쓴다 (먼저 --translate로 한 번 돌릴 것).
// 사용: node eval/run-multiquery.mjs [변형=sentence-title]
import { readFileSync } from "node:fs";
import { embed, PREFIX, EMBED_FILE } from "../embed-node.mjs";
import { buildBm25, bm25Scores, cosineScores } from "../src/search-core.ts";

const here = (p) => new URL(p, import.meta.url);
const v = process.argv[2] ?? "sentence-title";
const [pooling, doctext] = v.split("-");
const DIM = 768;
const chunks = JSON.parse(readFileSync(here("../data/chunks.json"), "utf8"));
const buf = readFileSync(here(`../.cache/vec-${v}.f32`));
const vectors = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
const set = [...JSON.parse(readFileSync(here("./retrieval-set.json"), "utf8")).filter((q) => q.keep), ...JSON.parse(readFileSync(here("./real-questions.json"), "utf8"))];
const qc = JSON.parse(readFileSync(here("./.qcache.json"), "utf8"));
const tr = JSON.parse(readFileSync(here("./translations.json"), "utf8"));
const bm = buildBm25(chunks);
const pre = doctext === "title";
const qv = async (t) => qc[`${EMBED_FILE}|${pooling}|${pre}|${t}`] ?? embed((pre ? PREFIX.query : "") + t, pooling);

/** 점수 배열 → 상위 n개 인덱스 (양수 점수만, BM25용 플래그) */
function top(scores, n, positiveOnly = false) {
  const idx = [];
  for (let i = 0; i < scores.length; i++) if (!positiveOnly || scores[i] > 0) idx.push(i);
  return idx.sort((a, b) => scores[b] - scores[a]).slice(0, n);
}
function rrf(lists, k = 60, weights) {
  const s = new Map();
  lists.forEach((l, j) => l.forEach((i, r) => s.set(i, (s.get(i) ?? 0) + (weights?.[j] ?? 1) / (k + r + 1))));
  return [...s.entries()].sort((a, b) => b[1] - a[1]).map(([i]) => i);
}
const combos = {
  "ko 벡터": (L) => L.vKo,
  "ko 벡터 + ko BM25 (RRF)": (L) => rrf([L.vKo, L.bKo]),
  "ko 벡터 + 번역 BM25 (RRF)": (L) => rrf([L.vKo, L.bTr]),
  "ko 벡터 + 번역 벡터 (RRF)": (L) => rrf([L.vKo, L.vTr]),
  "ko 벡터 + 번역 벡터 + 번역 BM25 (RRF)": (L) => rrf([L.vKo, L.vTr, L.bTr]),
  "ko 벡터×2 + 번역 BM25 (가중 RRF)": (L) => rrf([L.vKo, L.bTr], 60, [2, 1]),
  "ko 벡터×2 + 번역 벡터 + 번역 BM25 (가중 RRF)": (L) => rrf([L.vKo, L.vTr, L.bTr], 60, [2, 1, 1]),
};
const acc = Object.fromEntries(Object.keys(combos).map((c) => [c, { h1: 0, h5: 0, h10: 0, mrr: 0 }]));
for (const q of set) {
  const t = tr[q.ko];
  if (!t) throw new Error(`번역 캐시 없음: ${q.ko}`);
  const N = 50;
  const L = {
    vKo: top(cosineScores(vectors, DIM, await qv(q.ko)), N),
    vTr: top(cosineScores(vectors, DIM, await qv(t)), N),
    bKo: top(bm25Scores(bm, q.ko), N, true),
    bTr: top(bm25Scores(bm, t), N, true),
  };
  for (const [c, f] of Object.entries(combos)) {
    const ids = f(L).slice(0, 10).map((i) => chunks[i].id);
    const r = ids.findIndex((id) => q.relevant.includes(id)) + 1;
    const a = acc[c];
    if (r === 1) a.h1++;
    if (r && r <= 5) a.h5++;
    if (r) { a.h10++; a.mrr += 1 / r; }
  }
}
const n = set.length, p = (x) => ((100 * x) / n).toFixed(1);
console.log(`질문 ${n}개 · 문서 ${v} · 질의 임베딩 ${EMBED_FILE}\n\n| 조합 | Hit@1 | Hit@5 | Hit@10 | MRR@10 |\n|---|---|---|---|---|`);
for (const [c, a] of Object.entries(acc)) console.log(`| ${c} | ${p(a.h1)} | ${p(a.h5)} | ${p(a.h10)} | ${(a.mrr / n).toFixed(3)} |`);
