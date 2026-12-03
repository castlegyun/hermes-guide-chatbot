// 검색 핵심 (브라우저 앱과 Node 평가 스크립트가 같이 쓴다 — 실험한 코드 그대로 배포)
//   - BM25: 영어 문서용 토큰화(파일명·명령어의 . _ - 를 살림), k1=1.5, b=0.75, 색인은 한 번만 만든다
//   - 벡터: 단위 벡터 내적 = 코사인 유사도
//   - 합치기: "append"(교안: 벡터 10 + 겹치지 않는 BM25 5) | "rrf"(Reciprocal Rank Fusion)

export interface Chunk {
  id: string;
  text: string;
  url: string;
  section: string;
  doc: string;
}

export interface Hit {
  chunk: Chunk;
  index: number;
  score: number; // 표시용 점수 (방법별로 기준이 다르다)
  method: "vector" | "bm25" | "both";
  vectorRank?: number; // 1부터
  bm25Rank?: number;
  cosine?: number;
}

const STOP = new Set(
  ("a an the is are was were be been of to in on for and or with by at from as it its this that these those " +
    "how what when where which who why do does did can could should would will i you we my me your our " +
    "use using used get set about into than then there here not no yes if so").split(" "),
);
// 한국어 질문에서 흔한 군더더기(조사·의문 어미)
const KO_STOP = new Set(["어떻게", "무엇", "뭐야", "뭔가요", "있나요", "하나요", "인가요", "알려줘", "알려주세요", "해야", "하려면", "되나요", "방법", "차이", "차이가", "어디", "언제", "왜"]);

/** 토큰화: 소문자, 영숫자와 . _ - / 를 포함한 덩어리, 끝 문장부호 제거 */
export function tokenize(s: string): string[] {
  const out: string[] = [];
  for (let t of s.toLowerCase().match(/[\p{L}\p{N}][\p{L}\p{N}._\-/]*/gu) ?? []) {
    t = t.replace(/[._\-/]+$/, "");
    if (t.length < 2 || STOP.has(t) || KO_STOP.has(t)) continue;
    out.push(t);
    // 식별자는 조각도 색인: memory_tool → memory, tool / config.yaml → config, yaml
    if (/[._\-/]/.test(t)) for (const p of t.split(/[._\-/]+/)) if (p.length >= 2 && !STOP.has(p)) out.push(p);
  }
  return out;
}

export interface Bm25Index {
  df: Map<string, number>;
  tf: Map<string, number>[];
  len: number[];
  avg: number;
  n: number;
}

export function buildBm25(chunks: Chunk[]): Bm25Index {
  const df = new Map<string, number>();
  const tf: Map<string, number>[] = [];
  const len: number[] = [];
  for (const c of chunks) {
    const toks = tokenize(`${c.section} ${c.text}`);
    const m = new Map<string, number>();
    for (const t of toks) m.set(t, (m.get(t) ?? 0) + 1);
    for (const t of m.keys()) df.set(t, (df.get(t) ?? 0) + 1);
    tf.push(m);
    len.push(toks.length);
  }
  return { df, tf, len, avg: len.reduce((a, b) => a + b, 0) / Math.max(1, len.length), n: chunks.length };
}

export function bm25Scores(ix: Bm25Index, query: string, k1 = 1.5, b = 0.75): Float64Array {
  const scores = new Float64Array(ix.n);
  const terms = [...new Set(tokenize(query))];
  for (const t of terms) {
    const df = ix.df.get(t);
    if (!df) continue;
    const idf = Math.log((ix.n - df + 0.5) / (df + 0.5) + 1);
    for (let i = 0; i < ix.n; i++) {
      const f = ix.tf[i].get(t);
      if (!f) continue;
      scores[i] += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * ix.len[i]) / ix.avg));
    }
  }
  return scores;
}

export function cosineScores(vectors: Float32Array, dim: number, q: ArrayLike<number>): Float64Array {
  const n = vectors.length / dim;
  const s = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let d = 0;
    const o = i * dim;
    for (let h = 0; h < dim; h++) d += vectors[o + h] * q[h];
    s[i] = d;
  }
  return s;
}

function rank(scores: Float64Array, limit: number, positiveOnly = false): number[] {
  const idx: number[] = [];
  for (let i = 0; i < scores.length; i++) if (!positiveOnly || scores[i] > 0) idx.push(i);
  idx.sort((a, b) => scores[b] - scores[a]);
  return idx.slice(0, limit);
}

/** 번역 모드별로 벡터·BM25에 넣을 문장 (off: 둘 다 원문 / bm25: 벡터는 원문·BM25만 번역 / all: 둘 다 번역) */
export type TranslateMode = "off" | "bm25" | "all";
export function searchQueries(question: string, translated: string | null, mode: TranslateMode): { vector: string; bm25: string } {
  const t = translated || question;
  return { vector: mode === "all" ? t : question, bm25: mode === "off" ? question : t };
}

export interface SearchOptions {
  fusion: "vector" | "bm25" | "append" | "rrf";
  k: number; // 최종 개수
  vectorK?: number; // append: 벡터 몫 (기본 10)
  rrfK?: number; // rrf 상수 (기본 60)
  bm25Weight?: number; // rrf에서 BM25 가중치 (기본 1)
}

/** 하이브리드 검색. cos = 질문 벡터의 코사인 점수(없으면 BM25만), bm = BM25 점수 */
export function fuse(chunks: Chunk[], cos: Float64Array | null, bm: Float64Array, o: SearchOptions): Hit[] {
  const vRank = cos ? rank(cos, 200) : [];
  const bRank = rank(bm, 200, true);
  const vPos = new Map(vRank.map((i, r) => [i, r + 1]));
  const bPos = new Map(bRank.map((i, r) => [i, r + 1]));
  const mk = (i: number, score: number): Hit => ({
    chunk: chunks[i],
    index: i,
    score,
    method: vPos.has(i) && bPos.has(i) && vPos.get(i)! <= o.k && bPos.get(i)! <= o.k ? "both" : vPos.has(i) && (!bPos.has(i) || vPos.get(i)! <= bPos.get(i)!) ? "vector" : "bm25",
    vectorRank: vPos.get(i),
    bm25Rank: bPos.get(i),
    cosine: cos ? cos[i] : undefined,
  });
  if (o.fusion === "vector") return vRank.slice(0, o.k).map((i) => ({ ...mk(i, cos![i]), method: "vector" }));
  if (o.fusion === "bm25") {
    const top = bRank[0] !== undefined ? bm[bRank[0]] : 1;
    return bRank.slice(0, o.k).map((i) => ({ ...mk(i, bm[i] / top), method: "bm25" }));
  }
  if (o.fusion === "append") {
    const vk = Math.min(o.vectorK ?? 10, o.k);
    const head = vRank.slice(0, vk);
    const seen = new Set(head);
    const extra = bRank.filter((i) => !seen.has(i)).slice(0, o.k - head.length);
    const top = extra[0] !== undefined ? bm[extra[0]] : 1;
    return [...head.map((i) => ({ ...mk(i, cos![i]), method: "vector" as const })), ...extra.map((i) => ({ ...mk(i, bm[i] / top), method: "bm25" as const }))];
  }
  // RRF: 1/(k+순위) 합
  const K = o.rrfK ?? 60;
  const w = o.bm25Weight ?? 1;
  const fused = new Map<number, number>();
  vRank.forEach((i, r) => fused.set(i, (fused.get(i) ?? 0) + 1 / (K + r + 1)));
  bRank.forEach((i, r) => fused.set(i, (fused.get(i) ?? 0) + w / (K + r + 1)));
  return [...fused.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, o.k)
    .map(([i, s]) => mk(i, s));
}
