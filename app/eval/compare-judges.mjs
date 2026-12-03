// 판정기 비교: 4B 판정(답을 만든 Qwen 4B) · Claude 판정(같은 프롬프트 + answersQuestion) · 사람
// 사용: node eval/compare-judges.mjs feedback R0-handout R5b-final-repeat
//   feedback      → 사람 = 앱 피드백 👍/👎
//   그 밖의 실행  → 사람 = 블라인드 채점(answers-*.json의 human.faithful, apply-review.mjs로 넣은 것)이 있으면 그것과 비교
import { readFileSync, readdirSync, existsSync } from "node:fs";

const here = (p) => new URL(p, import.meta.url);
const ok4b = (j) => !!j && j.grounded && j.noHalluc; // 4B: 근거 있고 지어냄 없음
const okClaudeGround = (j) => j.grounded && j.noHalluc;
const okClaude = (j) => j.grounded && j.noHalluc && j.answersQuestion; // Claude: + 질문에 맞게 답함
const pct = (a, b) => (b ? `${a}/${b} (${Math.round((100 * a) / b)}%)` : "-");

for (const name of process.argv.slice(2)) {
  const cPath = here(`./claude-judge/${name}.claude.json`);
  if (!existsSync(cPath)) { console.log(`${name}: Claude 판정 파일 없음`); continue; }
  const claude = new Map(JSON.parse(readFileSync(cPath, "utf8")).map((x) => [x.id, x]));
  let rows;
  if (name === "feedback") {
    const f = readdirSync(here("./")).filter((n) => n.startsWith("human-feedback-")).sort().at(-1);
    rows = JSON.parse(readFileSync(here(`./${f}`), "utf8")).map((x, i) => ({ id: `FB${i + 1}`, q: x.question, j4: x.judge, human: x.thumbs ? x.thumbs === "up" : null }));
  } else {
    rows = JSON.parse(readFileSync(here(`./answers-${name}.json`), "utf8")).results.map((r) => ({ id: r.id, q: r.q, j4: r.judge, human: r.human?.faithful ?? null }));
  }
  rows = rows.map((r) => ({ ...r, jc: claude.get(r.id) })).filter((r) => r.jc);
  const H = rows.filter((r) => r.human !== null);
  console.log(`\n## ${name} (${rows.length}개, 사람 평가 있는 것 ${H.length}개)\n`);
  console.log("| 지표 | 4B 판정 | Claude 판정 |\n|---|---|---|");
  console.log(`| 근거 있음·지어냄 없음 | ${pct(rows.filter((r) => ok4b(r.j4)).length, rows.length)} | ${pct(rows.filter((r) => okClaudeGround(r.jc)).length, rows.length)} |`);
  console.log(`| 질문에 맞게 답함 | (항목 없음) | ${pct(rows.filter((r) => r.jc.answersQuestion).length, rows.length)} |`);
  console.log(`| 평균 점수 | ${(rows.reduce((s, r) => s + (r.j4?.score ?? 0), 0) / rows.length).toFixed(0)} | ${(rows.reduce((s, r) => s + r.jc.score, 0) / rows.length).toFixed(0)} |`);
  console.log(`| 자연스러움 평균 | ${(rows.reduce((s, r) => s + (r.j4?.fluency ?? 0), 0) / rows.length).toFixed(1)} | ${(rows.reduce((s, r) => s + r.jc.fluency, 0) / rows.length).toFixed(1)} |`);
  if (H.length) {
    const agree = (f) => H.filter((r) => f(r) === r.human).length;
    const humanLabel = name === "feedback" ? "사람 👍/👎" : "사람 '근거 충실'";
    console.log(`| ${humanLabel}과 일치 | ${pct(agree((r) => ok4b(r.j4)), H.length)} | ${pct(agree((r) => (name === "feedback" ? okClaude(r.jc) : okClaudeGround(r.jc))), H.length)} |`);
    const bad = H.filter((r) => !r.human);
    console.log(`| 사람이 나쁘다고 한 ${bad.length}개 중 잡아낸 수 | ${bad.filter((r) => !ok4b(r.j4)).length} | ${bad.filter((r) => !(name === "feedback" ? okClaude(r.jc) : okClaudeGround(r.jc))).length} |`);
  }
  console.log("\n| ID | 질문 | 사람 | 4B 점수 | Claude 점수 | Claude 한 줄 |\n|---|---|---|---|---|---|");
  for (const r of rows) console.log(`| ${r.id} | ${r.q.slice(0, 28)} | ${r.human === null ? "-" : r.human ? "좋음" : "나쁨"} | ${r.j4?.score ?? "-"} | ${r.jc.score}${r.jc.answersQuestion ? "" : " (질문과 어긋남)"} | ${r.jc.comment} |`);
}
