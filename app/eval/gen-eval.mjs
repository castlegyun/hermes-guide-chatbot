// 검색 평가 세트 생성: 청크를 골라 그 청크만 보고 답할 수 있는 질문(한국어·영어)을 LLM이 만든다.
// 정답 = 원래 청크 id. 같은 문서·같은 섹션 경로의 이웃 청크도 정답으로 인정(relevant)한다.
// 사용: LLM_BASE=https://…/v1 LLM_MODEL=… node eval/gen-eval.mjs [개수=150]
// 결과: eval/retrieval-set.json  (사람 검수 전 상태: reviewed=false)
import { readFileSync, writeFileSync } from "node:fs";

const BASE = process.env.LLM_BASE;
const MODEL = process.env.LLM_MODEL ?? "cyankiwi/Qwen3.5-4B-AWQ-4bit";
if (!BASE) throw new Error("LLM_BASE 환경 변수에 /v1까지 넣으세요");
const N = Number(process.argv[2] ?? 150);
const chunks = JSON.parse(readFileSync(new URL("../data/chunks.json", import.meta.url), "utf8"));

// 재현 가능한 표본: 고정 시드 난수
let seed = 20261203;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);

const proseRatio = (t) => {
  let fence = false, code = 0;
  const lines = t.split("\n");
  for (const l of lines) { if (/^\s*```/.test(l)) fence = !fence; if (fence || /^\s*\|/.test(l)) code++; }
  return 1 - code / lines.length;
};
const pool = chunks.filter((c) => c.text.length >= 300 && proseRatio(c.text) >= 0.6);
// 문서마다 고르게: 문서별로 섞어 한 바퀴씩 뽑는다
const byDoc = new Map();
for (const c of pool) (byDoc.get(c.doc) ?? byDoc.set(c.doc, []).get(c.doc)).push(c);
for (const list of byDoc.values()) list.sort(() => rand() - 0.5);
const docs = [...byDoc.keys()].sort(() => rand() - 0.5);
const picked = [];
for (let round = 0; picked.length < N; round++) {
  let any = false;
  for (const d of docs) if (byDoc.get(d)[round] && picked.length < N) { picked.push(byDoc.get(d)[round]); any = true; }
  if (!any) break;
}

const PROMPT = (c) => `You write evaluation questions for a search engine over the Hermes Agent documentation.
Read the passage. Write ONE question a real Hermes user would ask that this passage answers.
Rules:
- The answer must be in the passage. Do not ask about anything else.
- Do not copy long phrases from the passage; paraphrase like a user would. Keep exact names of commands, files and settings if a user would type them.
- Write it twice: "ko" in natural Korean, "en" in natural English (same meaning).
- Also give "answer": a short answer (one sentence, English) taken from the passage.
Return only JSON: {"ko":"...","en":"...","answer":"..."}

[Section] ${c.section}
[Passage]
${c.text}`;

async function ask(c) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(`${BASE}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "ngrok-skip-browser-warning": "1" },
      body: JSON.stringify({
        model: MODEL, temperature: 0.7, max_tokens: 400,
        response_format: { type: "json_object" },
        chat_template_kwargs: { enable_thinking: false },
        messages: [{ role: "user", content: PROMPT(c) }],
      }),
    });
    if (!res.ok) { await new Promise((r) => setTimeout(r, 2000)); continue; }
    try {
      const j = JSON.parse((await res.json()).choices[0].message.content);
      if (typeof j.ko === "string" && typeof j.en === "string" && j.ko && j.en) return j;
    } catch { /* 다시 */ }
  }
  return null;
}

const out = [];
const CONC = 6;
for (let i = 0; i < picked.length; i += CONC) {
  const batch = picked.slice(i, i + CONC);
  const rs = await Promise.all(batch.map(ask));
  batch.forEach((c, k) => {
    const r = rs[k];
    if (!r) return;
    const relevant = chunks.filter((x) => x.doc === c.doc && x.section === c.section).map((x) => x.id);
    out.push({ gold: c.id, relevant, section: c.section, ko: r.ko.trim(), en: r.en.trim(), answer: r.answer ?? "", source: "llm", reviewed: false });
  });
  process.stdout.write(`\r${Math.min(i + CONC, picked.length)}/${picked.length}`);
}
writeFileSync(new URL("./retrieval-set.json", import.meta.url), JSON.stringify(out, null, 1));
console.log(`\n질문 ${out.length}개 (청크 ${picked.length}개 시도)`);
