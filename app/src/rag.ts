// RAG 파이프라인: (번역) → 임베딩 → 하이브리드 검색 → 프롬프트 조립 → 생성 → 판정
// 정적 벡터스토어: public/store/meta.json · chunks.json · vectors.i8 (int8 양자화, 단위 벡터 × scale)
import { buildBm25, bm25Scores, cosineScores, fuse, searchQueries, type Bm25Index, type Chunk, type Hit, type SearchOptions, type TranslateMode } from "./search-core";
import { embed, type EmbedConfig, type EmbedProgress } from "./embed";
import { textChat, type Engine } from "./llm";
import { translatePrompt } from "./prompt";

export interface StoreMeta {
  commit: string;
  n: number;
  dim: number;
  scale: number;
  embed: EmbedConfig; // 질문 임베딩 설정 (문서와 짝이 맞아야 한다)
  docEmbedFile: string;
  built: string;
}

export interface Store {
  meta: StoreMeta;
  chunks: Chunk[];
  vectors: Float32Array;
  bm25: Bm25Index;
}

let storePromise: Promise<Store> | null = null;

export function loadStore(onProgress?: (msg: string) => void): Promise<Store> {
  storePromise ??= (async () => {
    const base = `${import.meta.env.BASE_URL}store/`;
    onProgress?.("벡터스토어 내려받는 중…");
    const [meta, chunks, buf] = await Promise.all([
      fetch(`${base}meta.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`meta.json ${r.status}`)))),
      fetch(`${base}chunks.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`chunks.json ${r.status}`)))),
      fetch(`${base}vectors.i8`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`vectors.i8 ${r.status}`)))),
    ]);
    const i8 = new Int8Array(buf);
    if (i8.length !== meta.n * meta.dim || chunks.length !== meta.n) throw new Error("벡터스토어 크기가 맞지 않습니다.");
    const vectors = new Float32Array(i8.length);
    for (let i = 0; i < i8.length; i++) vectors[i] = i8[i] / meta.scale;
    onProgress?.("단어 색인 만드는 중…");
    const bm25 = buildBm25(chunks);
    return { meta, chunks, vectors, bm25 };
  })();
  storePromise.catch(() => (storePromise = null));
  return storePromise;
}

export interface PipelineConfig {
  translate: TranslateMode; // 한국어 질문을 영어 검색어로 바꿔 BM25(또는 둘 다)에 쓴다
  search: SearchOptions; // 검색·합치기 방식
  contextK: number; // 프롬프트에 넣을 청크 수
  weakThreshold: number; // 벡터 1위 코사인이 이보다 낮으면 '근거 약함'
}

export interface StepLog {
  name: string;
  ms: number;
  detail?: string;
}

export interface Retrieval {
  query: string; // 실제 검색에 쓴 문장
  hits: Hit[]; // 검색 결과 전체 (search.k개)
  context: Hit[]; // 프롬프트에 넣은 것
  topCosine: number;
  weak: boolean;
  questionVector: Float32Array;
  steps: StepLog[];
}

const hasHangul = (s: string) => /[가-힣]/.test(s);

export async function retrieve(
  question: string,
  cfg: PipelineConfig,
  engine: Engine,
  onStep: (s: StepLog) => void,
  onEmbedProgress: (p: EmbedProgress) => void,
): Promise<Retrieval> {
  const steps: StepLog[] = [];
  const step = async <T,>(name: string, f: () => Promise<T>, detail?: (r: T) => string): Promise<T> => {
    const t = performance.now();
    const r = await f();
    const s = { name, ms: Math.round(performance.now() - t), detail: detail?.(r) };
    steps.push(s);
    onStep(s);
    return r;
  };
  const store = await step("벡터스토어", () => loadStore(), (s) => `청크 ${s.chunks.length}개`);
  let translated: string | null = null;
  if (cfg.translate !== "off" && hasHangul(question)) {
    translated = await step("검색어 번역", () => textChat(engine, translatePrompt(question)), (r) => r);
  }
  const q = searchQueries(question, translated, cfg.translate);
  const query = translated || question;
  const m = store.meta.embed;
  const qv = await step("질문 임베딩", () => embed(m.queryPrefix ? `task: search result | query: ${q.vector}` : q.vector, m, onEmbedProgress), () => `${store.meta.dim}차원`);
  const hits = await step(
    "검색",
    async () => {
      const cos = cosineScores(store.vectors, store.meta.dim, qv);
      return fuse(store.chunks, cos, bm25Scores(store.bm25, q.bm25), cfg.search);
    },
    (h) => `후보 ${h.length}개 중 ${Math.min(cfg.contextK, h.length)}개를 답변에 사용 (${cfg.search.fusion})`, // "15개"만 쓰면 15개를 모델에 넘기는 걸로 읽힘(사용자 피드백)
  );
  const topCosine = Math.max(...hits.map((h) => h.cosine ?? -1));
  return { query, hits, context: hits.slice(0, cfg.contextK), topCosine, weak: topCosine < cfg.weakThreshold, questionVector: qv, steps };
}
