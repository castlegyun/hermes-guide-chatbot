// 저장된 답을 지금의 판정 프롬프트로 다시 판정한다 (판정 프롬프트를 고친 뒤 모든 실행을 같은 판정기로 비교하려고).
// 이전 판정은 judgeV1으로 남긴다. 답·문맥은 그대로다.
// 사용: LLM_BASE=https://…/v1 node eval/rejudge.mjs R0-handout R1-prompt …
import { readFileSync, writeFileSync } from "node:fs";
import { runJudge } from "../src/judge.ts";

const here = (p) => new URL(p, import.meta.url);
if (!process.env.LLM_BASE) throw new Error("LLM_BASE 환경 변수에 /v1까지 넣으세요");
const engine = { baseUrl: process.env.LLM_BASE, apiKey: process.env.LLM_KEY ?? "", model: process.env.LLM_MODEL ?? "cyankiwi/Qwen3.5-4B-AWQ-4bit" };
const byId = new Map(JSON.parse(readFileSync(here("../data/chunks.json"), "utf8")).map((c) => [c.id, c]));

// 서버가 꺼져 있으면 아무것도 바꾸지 않고 멈춘다 (꺼진 서버로 돌려 판정을 모두 실패로 덮어쓴 적이 있다)
const ping = await fetch(`${engine.baseUrl}/models`, { headers: { "ngrok-skip-browser-warning": "1" } }).catch(() => null);
if (!ping?.ok) throw new Error(`서버 응답 없음 (${ping?.status ?? "연결 실패"}) — 판정을 바꾸지 않았습니다`);

for (const name of process.argv.slice(2)) {
  const path = here(`./answers-${name}.json`);
  const run = JSON.parse(readFileSync(path, "utf8"));
  if (run.judgeVersion === "v2") { console.log(`${name}: 이미 v2`); continue; }
  for (const r of run.results) {
    const hits = r.ctx.map((c) => ({ chunk: byId.get(c.id) }));
    let next = null, err = null;
    for (let a = 0; a < 3 && !next; a++) {
      try { next = await runJudge(engine, r.q, hits, r.answer); } catch (e) { err = String(e.message ?? e); }
    }
    if (!next) throw new Error(`${name} ${r.id} 다시 판정 실패: ${err} — 이 파일은 저장하지 않았습니다`);
    r.judgeV1 ??= r.judge;
    r.judge = next;
    r.judgeError = null;
    process.stdout.write(`\r${name} ${r.id}   `);
  }
  run.judgeVersion = "v2";
  writeFileSync(path, JSON.stringify(run, null, 1));
  console.log(`\r${name} 다시 판정 완료`);
}
