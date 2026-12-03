// 기본 파이프라인 설정 — 값은 eval/ 실험 결과로 정했다 (README "실험" 표 참고)
//   검색: 한국어 원문 벡터 + 영어 번역문 BM25를 RRF로 합침(BM25 가중치 0.5)
//     검색 평가 134문항 Hit@5 (fp32 질문 임베딩): 교안식(mean, 접두어 없음, 벡터 10 + BM25 5) 69.4% → 85.1%
//     배포용 q4 질문 임베딩으로 같은 설정: 85.8%
import type { PipelineConfig } from "./rag";

export const DEFAULT_PIPELINE: PipelineConfig = {
  translate: "bm25",
  search: { fusion: "rrf", k: 15, bm25Weight: 0.5 },
  contextK: 6, // 답변 평가: 15개(R2)보다 자료 밖 거절 3/7→6/7, 답변 시간 24→7.6초, 정답 인용 13→12/15(반복 실행 차이 안)
  weakThreshold: 0.62, // eval/weak-threshold.mjs: 답 있는 질문 134개 중 잘못된 경고 4개(3%), 자료 밖 7개 중 경고 3개
};
