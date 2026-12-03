// 평가 질문 자동 거르기: LLM이 질문마다 3가지를 1~5점으로 매기고, 모두 4점 이상만 남긴다.
//   natural  : 실제 사용자가 할 법한 질문인가 (지시문·안내문이 아닌가)
//   answer   : 지문만으로 답할 수 있는가
//   specific : 문서 전체에서 이 지문을 가리킬 만큼 구체적인가
// 사용: LLM_BASE=… node eval/filter-eval.mjs   → eval/retrieval-set.json에 scores·keep 기록
import { readFileSync, writeFileSync } from "node:fs";

const BASE = process.env.LLM_BASE;
const MODEL = process.env.LLM_MODEL ?? "cyankiwi/Qwen3.5-4B-AWQ-4bit";
if (!BASE) throw new Error("LLM_BASE 환경 변수에 /v1까지 넣으세요");
const path = new URL("./retrieval-set.json", import.meta.url);
const set = JSON.parse(readFileSync(path, "utf8"));
const chunks = new Map(JSON.parse(readFileSync(new URL("../data/chunks.json", import.meta.url), "utf8")).map((c) => [c.id, c]));

const PROMPT = (q, c) => `Rate this search-evaluation question about the Hermes Agent documentation.
[Passage] (${c.section})
${c.text}

[Question] ${q.en}

Score each from 1 to 5:
- natural: a real user would type this question (not an instruction, not a statement, not about "this page").
- answer: the passage alone answers it.
- specific: specific enough that, among hundreds of documentation passages, this passage is the right one.
Return only JSON: {"natural":n,"answer":n,"specific":n}`;

async function rate(q) {
  for (let i = 0; i < 3; i++) {
    const res = await fetch(`${BASE}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "1" },
      body: JSON.stringify({
        model: MODEL, temperature: 0, max_tokens: 100,
        response_format: { type: "json_object" }, chat_template_kwargs: { enable_thinking: false },
        messages: [{ role: "user", content: PROMPT(q, chunks.get(q.gold)) }],
      }),
    });
    if (!res.ok) continue;
    try {
      const j = JSON.parse((await res.json()).choices[0].message.content);
      if ([j.natural, j.answer, j.specific].every(Number.isFinite)) return j;
    } catch { /* 다시 */ }
  }
  return null;
}

for (let i = 0; i < set.length; i += 8) {
  const batch = set.slice(i, i + 8);
  const rs = await Promise.all(batch.map(rate));
  batch.forEach((q, k) => {
    q.scores = rs[k];
    // 한국어 문장에 '?' 또는 의문형 어미가 없으면(안내문) 제외
    const looksQuestion = /[?？]|까요|나요|가요|니까|는지|ㄹ까|할까|인가|어때|뭐야|뭔가/.test(q.ko);
    q.keep = !!rs[k] && rs[k].natural >= 4 && rs[k].answer >= 4 && rs[k].specific >= 4 && looksQuestion;
  });
}
writeFileSync(path, JSON.stringify(set, null, 1));
console.log(`남김 ${set.filter((q) => q.keep).length} / ${set.length}`);
