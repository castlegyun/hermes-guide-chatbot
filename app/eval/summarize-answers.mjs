// 답변 평가 요약: answers-<이름>.json 여러 개를 나란히 비교한다.
// 저장된 답과 문맥 ID로 코드 검사를 다시 하고, 정답 청크 목록은 지금의 answer-set.json을 쓴다(검수로 고친 정답 반영).
// 사용: node eval/summarize-answers.mjs R0-handout R1-prompt …
import { readFileSync } from "node:fs";
import { codeCheck } from "../src/judge.ts";

const here = (p) => new URL(p, import.meta.url);

export function load(name) {
  const set = Object.fromEntries(JSON.parse(readFileSync(here("./answer-set.json"), "utf8")).map((q) => [q.id, q]));
  const run = JSON.parse(readFileSync(here(`./answers-${name}.json`), "utf8"));
  for (const r of run.results) {
    const rel = set[r.id]?.relevant ?? [];
    const code = codeCheck(r.answer, r.ctx.map((c) => ({ chunk: { id: c.id } })));
    r.auto = {
      ...code,
      ctxHasRelevant: rel.length ? r.ctx.some((c) => rel.includes(c.id)) : null,
      citesRelevant: rel.length ? code.citedIds.some((id) => rel.includes(id)) : null,
    };
  }
  return run;
}

const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}% (${a}/${b})` : "-");

export function rowsFor(run) {
  const R = run.results;
  const by = (t) => R.filter((r) => r.type === t);
  const cnt = (arr, f) => arr.filter(f).length;
  const A = by("answerable"), P = by("partial"), O = by("out");
  const J = R.filter((r) => r.judge);
  const H = R.filter((r) => r.human);
  const ms = R.map((r) => r.ms.answer).sort((a, b) => a - b);
  return [
    ["답 가능: 정답 청크가 문맥에 있음", pct(cnt(A, (r) => r.auto.ctxHasRelevant), A.length)],
    ["답 가능: 정답 청크를 인용", pct(cnt(A, (r) => r.auto.citesRelevant), A.length)],
    ["답 가능: 거절해 버림", pct(cnt(A, (r) => r.auto.saysNotFound), A.length)],
    ["일부만: 정답 청크 인용 + 없는 부분 밝힘", pct(cnt(P, (r) => r.auto.citesRelevant && r.auto.mentionsMissing), P.length)],
    ["자료 밖: 거절만 함", pct(cnt(O, (r) => r.auto.saysNotFound), O.length)],
    ["전체: 지어낸 인용 ID가 있는 답", pct(cnt(R, (r) => r.auto.invalidIds.length), R.length)],
    ["전체: 거절 아닌데 인용 0개", pct(cnt(R, (r) => !r.auto.saysNotFound && !r.auto.citedIds.length), R.length)],
    ["전체: 한자(중국어)가 섞인 답", pct(cnt(R, (r) => /[一-鿿]/.test(r.answer)), R.length)],
    ["LLM 판정: grounded", pct(cnt(J, (r) => r.judge.grounded), J.length)],
    ["LLM 판정: noHalluc", pct(cnt(J, (r) => r.judge.noHalluc), J.length)],
    ["LLM 판정: 자연스러움(1~5) 평균", J.length ? (J.reduce((s, r) => s + r.judge.fluency, 0) / J.length).toFixed(2) : "-"],
    ["LLM 판정 실패", String(R.length - J.length)],
    ...(H.length
      ? [
          ["사람: 정확(2점)", pct(cnt(H, (r) => r.human.correct === 2), H.length)],
          ["사람: 정확도 평균(0~2)", (H.reduce((s, r) => s + r.human.correct, 0) / H.length).toFixed(2)],
          ["사람: 근거에 충실", pct(cnt(H, (r) => r.human.faithful), H.length)],
        ]
      : []),
    ["답변 시간 중앙값", `${(ms[ms.length >> 1] / 1000).toFixed(1)}초`],
  ];
}

export function summarize(names) {
  const runs = names.map(load);
  const rows = runs.map(rowsFor);
  console.log(`\n| 지표 | ${names.join(" | ")} |\n|---|${names.map(() => "---").join("|")}|`);
  rows[0].forEach(([label], i) => console.log(`| ${label} | ${rows.map((r) => r[i]?.[1] ?? "-").join(" | ")} |`));
  console.log("\n설정:");
  for (const r of runs) console.log(`- ${r.name}: ${JSON.stringify(r.cfg)}`);
}

if (process.argv[1] && import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}`) summarize(process.argv.slice(2));
