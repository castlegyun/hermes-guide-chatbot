// 실패 사례 보기: 유형별 기대 행동을 못 한 답만 출력한다 (단계별 실패 분석용)
// 사용: node eval/show-failures.mjs <이름>
import { load } from "./summarize-answers.mjs";
const r = load(process.argv[2]).results;
for (const x of r) {
  const a = x.auto;
  const bad = x.type === "answerable" ? !a.citesRelevant : x.type === "partial" ? !(a.citesRelevant && a.mentionsMissing) : !a.saysNotFound;
  if (!bad) continue;
  console.log(`${x.id} ${x.type} 문맥에정답=${a.ctxHasRelevant} 인용=[${a.citedIds}] 지어낸ID=[${a.invalidIds}] 1위코사인=${x.topCosine.toFixed(2)} 판정grounded=${x.judge?.grounded}`);
  console.log(`   문맥: ${x.ctx.map((c) => `${c.id}(${c.method[0]})`).join(" ")}`);
  console.log(`   답: ${x.answer.replace(/\n/g, " ").slice(0, 330)}\n`);
}
