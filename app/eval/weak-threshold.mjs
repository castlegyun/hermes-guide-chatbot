// 약한 근거 기준 보정: 답이 있는 질문(검색 평가 134개)과 자료 밖 질문(answer-set의 out)의 1위 코사인 분포를 본다.
// 사용: EMBED_FILE=model_no_gather_q4 node eval/weak-threshold.mjs [변형=mean-title]
import { readFileSync } from "node:fs";
import { embed, PREFIX, EMBED_FILE } from "../embed-node.mjs";
import { cosineScores } from "../src/search-core.ts";
const here = (p) => new URL(p, import.meta.url);
const v = process.argv[2] ?? "mean-title";
const [pooling, doctext] = v.split("-");
const buf = readFileSync(here(`../.cache/vec-${v}.f32`));
const vectors = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
const qc = JSON.parse(readFileSync(here("./.qcache.json"), "utf8"));
const pre = doctext === "title";
const top = async (t) => { const q = qc[`${EMBED_FILE}|${pooling}|${pre}|${t}`] ?? (await embed((pre ? PREFIX.query : "") + t, pooling)); return Math.max(...cosineScores(vectors, 768, q)); };
const ans = [...JSON.parse(readFileSync(here("./retrieval-set.json"), "utf8")).filter((q) => q.keep), ...JSON.parse(readFileSync(here("./real-questions.json"), "utf8"))].map((q) => q.ko);
const out = JSON.parse(readFileSync(here("./answer-set.json"), "utf8")).filter((q) => q.type === "out").map((q) => q.q);
const A = [], O = [];
for (const q of ans) A.push(await top(q));
for (const q of out) O.push(await top(q));
A.sort((a, b) => a - b);
const pct = (p) => A[Math.floor(p * (A.length - 1))].toFixed(3);
console.log(`${v} · 질문 임베딩 ${EMBED_FILE}\n답 있는 질문 ${A.length}개 1위 코사인: 최소 ${A[0].toFixed(3)} · 하위 5% ${pct(0.05)} · 하위 10% ${pct(0.1)} · 중앙값 ${pct(0.5)}`);
console.log(`자료 밖 질문 ${O.length}개: ${O.map((x) => x.toFixed(3)).sort().join(" ")}`);
console.log("\n| 기준 | 답 있는데 경고(잘못된 경고) | 자료 밖인데 경고 |\n|---|---|---|");
for (const th of [0.55, 0.6, 0.62, 0.64, 0.66]) console.log(`| ${th} | ${A.filter((x) => x < th).length}/${A.length} | ${O.filter((x) => x < th).length}/${O.length} |`);
