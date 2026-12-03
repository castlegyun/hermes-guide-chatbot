// Claude 판정용 꾸러미 내보내기: 4B 판정기(judge.ts)와 같은 판정 프롬프트를 질문마다 만든다.
// 입력은 4B 판정기와 똑같이 [질문]·[근거자료]·[답변]만 (기대 답은 넣지 않음). 항목 하나(answersQuestion)만 더 묻는다.
// 사용: node eval/export-judge-pack.mjs R0-handout R5b-final-repeat feedback
//   feedback = 앱 피드백 파일(human-feedback-*.json)의 답들
// 결과: eval/claude-judge/<이름>.input.json  → Claude가 <이름>.claude.json 으로 판정을 써 넣는다
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "node:fs";
import { judgePrompt } from "../src/judge.ts";

const here = (p) => new URL(p, import.meta.url);
const byId = new Map(JSON.parse(readFileSync(here("../data/chunks.json"), "utf8")).map((c) => [c.id, c]));
const hitsOf = (ids) => ids.map((id) => ({ chunk: byId.get(id) }));
export const EXTRA = `
추가 항목 answersQuestion: 답변이 [질문]이 실제로 물은 것(비교라면 차이, 방향이 있으면 그 방향, 요구한 숫자 등)에 맞춰 답했는가 (true/false). 근거와 맞더라도 다른 것을 답했으면 false. 올바른 거절은 true.
출력 예시: {"grounded":true,"noHalluc":true,"cited":true,"refusal":false,"answersQuestion":true,"fluency":4,"score":90,"comment":"..."}`;

mkdirSync(here("./claude-judge/"), { recursive: true });
for (const name of process.argv.slice(2)) {
  let items;
  if (name === "feedback") {
    const f = readdirSync(here("./")).filter((n) => n.startsWith("human-feedback-")).sort().at(-1);
    items = JSON.parse(readFileSync(here(`./${f}`), "utf8")).map((x, i) => ({ id: `FB${i + 1}`, q: x.question, ctx: x.contextIds, answer: x.answer }));
  } else {
    items = JSON.parse(readFileSync(here(`./answers-${name}.json`), "utf8")).results.map((r) => ({ id: r.id, q: r.q, ctx: r.ctx.map((c) => c.id), answer: r.answer }));
  }
  const pack = items.map((it) => ({ id: it.id, prompt: judgePrompt(it.q, hitsOf(it.ctx), it.answer) + EXTRA }));
  writeFileSync(here(`./claude-judge/${name}.input.json`), JSON.stringify(pack, null, 1));
  console.log(`${name}: ${pack.length}개 → eval/claude-judge/${name}.input.json`);
}
