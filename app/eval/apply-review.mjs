// 사람 채점(review-result.json)을 answers-<실행>.json의 human 칸에 넣고, LLM 판정과 얼마나 맞는지 센다.
// 사용: node eval/apply-review.mjs <review-result.json 경로>
import { readFileSync, writeFileSync } from "node:fs";

const here = (p) => new URL(p, import.meta.url);
const review = JSON.parse(readFileSync(process.argv[2], "utf8"));
const files = Object.fromEntries(review.runs.map((n) => [n, JSON.parse(readFileSync(here(`./answers-${n}.json`), "utf8"))]));
let agree = 0, total = 0;
const better = Object.fromEntries([...review.runs, "same"].map((k) => [k, 0]));
for (const it of review.items) {
  if (it.better) better[it.better]++;
  for (const s of it.scores) {
    if (s.correct == null) continue;
    const r = files[s.run].results.find((x) => x.id === it.id);
    r.human = { correct: s.correct, faithful: s.faithful };
    // 일치: 사람 "근거 충실" vs LLM 판정 grounded && noHalluc
    if (r.judge && s.faithful != null) { total++; if ((r.judge.grounded && r.judge.noHalluc) === s.faithful) agree++; }
  }
}
for (const [n, f] of Object.entries(files)) writeFileSync(here(`./answers-${n}.json`), JSON.stringify(f, null, 1));
console.log(`더 나은 답: ${Object.entries(better).map(([k, v]) => `${k} ${v}`).join(" · ")}`);
console.log(`LLM 판정(근거·지어냄 없음)과 사람 "근거 충실" 일치: ${agree}/${total}${total ? ` (${Math.round((100 * agree) / total)}%)` : ""}`);
