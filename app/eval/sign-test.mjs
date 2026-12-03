// 두 검색 설정을 질문별로 비교하는 부호 검정 (Hit@k: 한쪽만 맞힌 질문 수로 양측 p값)
// 사용: node eval/sign-test.mjs <results json> "<키 A>" "<키 B>" [k=5]   키 = perQuestion의 "변형|언어|검색"
import { readFileSync } from "node:fs";
const [file, A, B, kArg] = process.argv.slice(2);
const K = Number(kArg ?? 5);
const r = JSON.parse(readFileSync(file, "utf8"));
const set = [...JSON.parse(readFileSync(new URL("./retrieval-set.json", import.meta.url), "utf8")).filter((q) => q.keep), ...JSON.parse(readFileSync(new URL("./real-questions.json", import.meta.url), "utf8"))];
const a = r.perQuestion[A], b = r.perQuestion[B];
if (!a || !b) throw new Error(`키 없음. 있는 키: ${Object.keys(r.perQuestion).join(", ")}`);
let up = 0, down = 0;
a.forEach((x, i) => {
  const rel = set[i].relevant;
  const ha = x.ids.slice(0, K).some((id) => rel.includes(id)), hb = b[i].ids.slice(0, K).some((id) => rel.includes(id));
  if (hb && !ha) up++;
  if (ha && !hb) down++;
});
const n = up + down, m = Math.min(up, down);
const C = (n, k) => { let c = 1; for (let i = 0; i < k; i++) c = (c * (n - i)) / (i + 1); return c; };
let p = 0;
for (let i = 0; i <= m; i++) p += C(n, i) / 2 ** n;
console.log(`Hit@${K}  ${A} → ${B}: 좋아짐 ${up}, 나빠짐 ${down}, 양측 p=${Math.min(1, 2 * p).toFixed(4)}`);
