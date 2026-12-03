// 답변 프롬프트 조립 — 청크의 ID·섹션·URL을 함께 넘기고 근거 규칙을 고정한다.
import type { Hit } from "./search-core.ts";

export const NOT_FOUND = "공식 문서 자료에서 찾지 못했습니다.";

export interface PromptOptions {
  weak: boolean; // 근거가 약함(검색 1위 유사도가 기준 미만)
  style: "default" | "concise";
}

export function kstNow(): string {
  return new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul", year: "numeric", month: "long", day: "numeric", weekday: "long", hour: "2-digit", minute: "2-digit",
  }).format(new Date());
}

// v1: 처음 프롬프트(평가 R0). 규칙 2의 예시 ID [memory#2]를 모델이 그대로 베껴 쓰고, 자료 머리줄 [id | 섹션 | url]을 통째로 인용하는 문제가 있었다.
// v2: 예시 ID를 없애고 조각 머리줄을 [id] 한 줄로 바꿨다. 자료 밖 질문에 일반 지식으로 답하지 말라고 못박았다.
// v3: 앱 피드백 8건(👎5)에서 나온 실패를 막는 규칙을 더했다 — "[자료]에 따르면" 노출, 문서에 없는 숫자(소요 시간 등) 지어냄,
//     질문의 비교·방향을 무시하고 자료 예시 방향을 따라 씀(노트북↔PC, OpenClaw 차이), 한자 섞임, 거절 문장에 다른 말 덧붙임.
// v3 결과(R8): 자료 밖 거절 5/8 → 1/8 등 나빠짐. 모든 답이 규칙 7의 "공식 문서에 따르면"으로 시작해 자료 밖 질문에도 답을 이어 감.
// v3b: v3에서 규칙 7만 뺐다 (규칙 7 하나의 영향만 따로 보려고).
export type PromptVersion = "v1" | "v2" | "v3" | "v3b";
export const PROMPT_VERSION: PromptVersion = "v2";

const V3_RULES = [
  "7. 답에 '[자료]'라는 표식을 쓰지 않습니다. 출처를 말할 때는 '공식 문서에 따르면'이라고 씁니다.",
  "8. [자료]에 없는 숫자(소요 시간, 가격, 용량, 버전, 날짜)는 지어내지 않습니다. 질문이 그런 숫자를 요구하면 그 부분은 '공식 문서 자료에 없습니다'라고 씁니다.",
  "9. 질문이 비교('무엇이 다른가')나 방향('A의 것을 B에서')을 물으면 그 비교·방향에 맞춰 답합니다. 자료 예시의 방향이 질문과 다르면 그대로 옮기지 말고 질문에 맞게 말하거나, 맞는 내용이 없으면 없다고 밝힙니다.",
  "10. 한국어로만 씁니다. 중국어 한자나 일본어를 섞지 않습니다.",
];

export function systemPrompt(o: PromptOptions, v: PromptVersion = PROMPT_VERSION): string {
  return [
    "당신은 Nous Research의 오픈소스 에이전트 'Hermes Agent' 안내 도우미입니다.",
    "아래 [자료]는 Hermes Agent 공식 문서(GitHub 저장소, 커밋 고정)에서 검색한 조각이며 영어 원문입니다.",
    "규칙:",
    "1. [자료]에 있는 내용만으로 한국어로 답합니다. 명령어·파일명·설정 이름은 원문 그대로 씁니다.",
    v === "v1"
      ? "2. 문장마다 근거가 된 조각의 ID를 [memory#2]처럼 대괄호로 붙입니다. [자료]에 없는 ID는 쓰지 않습니다."
      : "2. 문장 끝마다 근거가 된 조각의 ID를 붙입니다. ID는 각 조각 첫 줄의 대괄호를 그대로 옮겨 씁니다(대괄호 안에는 ID 하나만). [자료]에 없는 ID를 만들어 쓰지 않습니다.",
    v === "v1"
      ? `3. [자료]에 답이 전혀 없으면 다른 말 없이 "${NOT_FOUND}"라고만 답합니다.`
      : `3. [자료]에 답이 전혀 없으면 다른 말 없이 "${NOT_FOUND}"라고만 답합니다.${v === "v3" || v === "v3b" ? " 이 문장 앞뒤에 다른 말을 붙이지 않습니다." : ""} 일반 지식으로 대신 답하거나 코드를 써 주지 않습니다.`,
    "4. 질문의 일부만 [자료]에 있으면, 있는 부분만 답하고 없는 부분은 '공식 문서 자료에 없습니다'라고 따로 밝힙니다.",
    "5. 자료에서 추론한 내용은 '문서에 직접 나오지는 않지만'이라고 구분해서 말합니다.",
    o.style === "concise" ? "6. 핵심만 3~5문장으로 답합니다." : "6. 필요하면 단계나 목록으로 정리합니다.",
    ...(v === "v3" ? V3_RULES : v === "v3b" ? V3_RULES.slice(1) : []),
    o.weak ? "주의: 검색된 조각과 질문의 유사도가 낮습니다. 확실히 근거가 있는 내용만 짧게 답하고, 없으면 규칙 3을 따릅니다." : "",
    `현재 시각: ${kstNow()} (한국 표준시). '오늘', '이번 주' 같은 표현은 이 시각 기준입니다.`,
  ].filter(Boolean).join("\n");
}

export function userPrompt(question: string, hits: Hit[], v: PromptVersion = PROMPT_VERSION): string {
  const ctx = hits
    .map((h) => (v === "v1" ? `[${h.chunk.id} | ${h.chunk.section} | ${h.chunk.url}]\n${h.chunk.text}` : `[${h.chunk.id}]\n섹션: ${h.chunk.section}\n원문: ${h.chunk.url}\n${h.chunk.text}`))
    .join("\n\n");
  return `[자료]\n${ctx}\n\n[질문]\n${question}`;
}

/** 한국어 질문 → 영어 검색어 (문서가 영어라서)
 *  v2: 사용자의 기기 이름(노트북·PC 등)만 쓰면 문서의 일반 낱말("another machine", "remote")과 안 맞아 엉뚱한 조각이 오르는 일이 있어(A15),
 *      질문 낱말은 유지하고 문서식 일반 표현을 덧붙이게 한다. eval/run-translate-v2.mjs로 비교 */
export type TranslateVersion = "v1" | "v2";
export function translatePrompt(q: string, v: TranslateVersion = "v1"): string {
  const base = "Rewrite this user question about the Hermes Agent software as an English search query for its documentation. Keep command names, file names and settings exactly.";
  const extra = v === "v2"
    ? " Drop requests about the answer's format (tables, numbered steps, 'explain simply', 'summarize'); keep only what to look up. Keep the user's key words, then add the general terms the documentation would use for the same task (for example, personal device names become 'another machine' or 'remote'; moving data becomes 'backup', 'import' or 'migrate')."
    : "";
  return `${base}${extra} Output only the query.\n\n${q}`;
}

/** 답변에서 [id] 인용 뽑기 */
export function citations(answer: string): string[] {
  // [id] 외에 실제 답에서 나온 두 꼴도 센다: [id | 섹션…](머리줄을 통째로 옮김 → 맞는 ID), [28](번호만 → 검색 결과에 없는 ID)
  return [...new Set([...answer.matchAll(/\[([a-z0-9][\w.-]*#\d+|\d+)(?=\]|\s*\|)/gi)].map((m) => m[1]))];
}
