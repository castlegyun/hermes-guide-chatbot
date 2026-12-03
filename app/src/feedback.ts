// 사람 피드백: 👍/👎 · 별점 · 실패 이유 태그 · 메모. 브라우저 localStorage에 쌓고 JSON으로 내보낸다.
// 자동 판정 결과를 같이 저장해, 사람 평가와 자동 평가를 나란히 읽을 수 있게 한다.
import type { CodeCheck, LlmJudge } from "./judge";

export const FAIL_TAGS = ["틀린 답", "근거 없는 답", "불필요한 거절", "엉뚱한 출처", "너무 김", "한국어 어색"] as const;

export interface FeedbackRecord {
  at: string;
  question: string;
  answer: string;
  thumbs: "up" | "down" | null;
  stars: number | null;
  tags: string[];
  note: string;
  judge: LlmJudge | null;
  judgeError: string | null;
  code: CodeCheck;
  contextIds: string[];
  config: unknown;
}

const KEY = "hermes-guide-feedback-v1";

export function loadFeedback(): FeedbackRecord[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}

export function saveFeedback(r: FeedbackRecord): void {
  const all = loadFeedback().filter((x) => !(x.at === r.at && x.question === r.question));
  all.push(r);
  localStorage.setItem(KEY, JSON.stringify(all));
}

export function exportFeedback(): void {
  const blob = new Blob([JSON.stringify(loadFeedback(), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `hermes-guide-feedback-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** 사람 평가 vs 자동 판정 일치 요약 */
export function agreement(rs: FeedbackRecord[]) {
  const both = rs.filter((r) => r.thumbs && r.judge);
  const agree = both.filter((r) => (r.thumbs === "up") === (r.judge!.grounded && r.judge!.noHalluc)).length;
  return { rated: rs.filter((r) => r.thumbs).length, compared: both.length, agree };
}
