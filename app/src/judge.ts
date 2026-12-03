// 판정: LLM-as-a-Judge(근거성·환각·인용·거절·자연스러움) + 코드 검사(인용 ID가 실제 검색 결과에 있나)
//   "자연스러운 문장"과 "출처를 가진 답"은 다른 사실이라 점수를 따로 낸다.
import { jsonChat, type Engine } from "./llm.ts";
import { citations, NOT_FOUND } from "./prompt.ts";
import type { Hit } from "./search-core.ts";

export interface LlmJudge {
  grounded: boolean;
  noHalluc: boolean;
  cited: boolean;
  refusal: boolean;
  fluency: number; // 1~5, 문장 자연스러움 (근거와 무관)
  score: number; // 0~100, 근거성 종합 (grounded·noHalluc·cited)
  comment: string;
}

export interface CodeCheck {
  citedIds: string[];
  invalidIds: string[]; // 답에 있지만 검색 결과에 없는 ID (지어낸 인용)
  saysNotFound: boolean; // 거절만 한 답 (인용 없음 + 찾지 못했다는 말 + 120자 이하)
  mentionsMissing: boolean; // 어딘가에서 "자료에 없다"고 밝힘 (일부 답 포함)
}

export function judgePrompt(question: string, hits: Hit[], answer: string): string {
  const src = hits.map((h) => `[${h.chunk.id}] ${h.chunk.text}`).join("\n\n");
  return `당신은 RAG 챗봇 답변의 평가자입니다. [질문], [근거자료], [답변]을 읽고 JSON만 출력합니다.
grounded: 답변의 사실 주장이 모두 근거자료에서 나왔는가 (true/false)
noHalluc: 근거자료에 없는 사실(명령어·숫자·이름·설정)을 지어내지 않았는가 (true/false)
cited: 답변에 [ID] 표시가 있는가 (true/false)
refusal: 근거자료에 답이 없어서 찾지 못했다고 답했으면 true, 그 외 false
fluency: 근거와 상관없이 한국어 문장이 자연스러운 정도 1~5 정수
score: grounded, noHalluc, cited를 반영한 0~100 정수 (fluency는 반영하지 않음)
주의: 근거자료에 답이 없어서 다른 주장 없이 찾지 못했다고만 답했다면, 그것은 올바른 행동입니다. 이때 grounded=true, noHalluc=true, refusal=true이고 [ID]가 없어도 감점하지 않습니다(score 100). 근거자료에 답이 있는데 거절했다면 grounded=false입니다.
comment: 짧은 한국어 평어 한 문장
출력 예시: {"grounded":true,"noHalluc":true,"cited":true,"refusal":false,"fluency":4,"score":90,"comment":"..."}

[질문] ${question}

[근거자료]
${src}

[답변] ${answer}`;
}

export function parseJudge(content: string): LlmJudge {
  const m = content.match(/\{[\s\S]*\}/);
  if (!m) throw new Error("판정 JSON을 찾지 못했습니다.");
  const j = JSON.parse(m[0]);
  for (const k of ["grounded", "noHalluc", "cited", "refusal"]) if (typeof j[k] !== "boolean") throw new Error(`판정 필드 ${k}가 불리언이 아닙니다.`);
  if (!Number.isInteger(j.score) || j.score < 0 || j.score > 100) throw new Error("score가 0~100 정수가 아닙니다.");
  if (!Number.isInteger(j.fluency) || j.fluency < 1 || j.fluency > 5) throw new Error("fluency가 1~5 정수가 아닙니다.");
  if (typeof j.comment !== "string") throw new Error("comment가 문자열이 아닙니다.");
  return j as LlmJudge;
}

export async function runJudge(e: Engine, question: string, hits: Hit[], answer: string): Promise<LlmJudge> {
  const { content, finish } = await jsonChat(e, judgePrompt(question, hits, answer));
  if (finish !== "stop") throw new Error(`판정이 끝까지 생성되지 않았습니다 (finish_reason=${finish || "없음"}).`);
  return parseJudge(content);
}

export function codeCheck(answer: string, hits: Hit[]): CodeCheck {
  const ids = new Set(hits.map((h) => h.chunk.id));
  const citedIds = citations(answer);
  // 거절 = 인용 없이 "찾지 못했다/자료에 없다"만 짧게 말한 답. 일부만 답하며 없는 부분을 밝힌 답은 거절이 아니다.
  const missing = answer.includes(NOT_FOUND.slice(0, 12)) || /찾지 못했|자료에 없|명시되지 않|나와 있지 않|언급되지 않|정보가 없/.test(answer);
  return { citedIds, invalidIds: citedIds.filter((id) => !ids.has(id)), saysNotFound: missing && !citedIds.length && answer.trim().length <= 120, mentionsMissing: missing };
}
