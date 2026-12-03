// 브라우저 임베딩: embeddinggemma-300m (Node embed-node.mjs와 같은 리비전·토크나이저·pooling)
//   토크나이저는 transformers.js, 모델 실행은 onnxruntime-web(WASM)을 직접 쓴다.
//   모델 파일은 Cache Storage에 보관해 두 번째 방문부터는 내려받지 않는다.
import { AutoTokenizer, type PreTrainedTokenizer } from "@huggingface/transformers";

export const MODEL_ID = "onnx-community/embeddinggemma-300m-ONNX";
export const MODEL_REV = "5090578d9565bb06545b4552f76e6bc2c93e4a66";
const BASE = `https://huggingface.co/${MODEL_ID}/resolve/${MODEL_REV}/onnx`;
// transformers.js 4.2.0이 쓰는 onnxruntime-web 빌드 (모두콘 참조 구현에서 검증된 조합)
const ORT_URL = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.26.0-dev.20260416-b7804b056c/dist/ort.webgpu.bundle.min.mjs";
const CACHE = "hermes-embed-v1";

export const QUERY_PREFIX = "task: search result | query: ";

export interface EmbedConfig {
  file: string; // 예: "model_no_gather_q4"
  pooling: "mean" | "sentence";
  queryPrefix: boolean;
}

export type EmbedProgress = { file: string; loaded: number; total: number; cached: boolean };

interface OrtSession {
  run(feeds: Record<string, unknown>): Promise<Record<string, { dims: number[]; data: Float32Array }>>;
}
interface OrtModule {
  InferenceSession: { create(buf: Uint8Array, o: object): Promise<OrtSession> };
  Tensor: new (type: string, data: BigInt64Array, dims: number[]) => unknown;
}

let state: { key: string; ready: Promise<{ ort: OrtModule; session: OrtSession; tokenizer: PreTrainedTokenizer }> } | null = null;

async function fetchCached(url: string, file: string, onProgress?: (p: EmbedProgress) => void): Promise<Uint8Array> {
  let cache: Cache | null = null;
  try {
    cache = await caches.open(CACHE);
    const hit = await cache.match(url);
    if (hit) {
      const b = new Uint8Array(await hit.arrayBuffer());
      onProgress?.({ file, loaded: b.length, total: b.length, cached: true });
      return b;
    }
  } catch {
    cache = null;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`임베딩 모델 내려받기 실패 (${res.status}): ${file}`);
  const total = Number(res.headers.get("content-length") ?? 0);
  const reader = res.body!.getReader();
  const parts: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    loaded += value.length;
    onProgress?.({ file, loaded, total, cached: false });
  }
  const out = new Uint8Array(loaded);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  if (cache) {
    for (let i = 0; i < 2; i++) {
      try {
        await cache.put(url, new Response(out));
        break;
      } catch {
        await new Promise((r) => setTimeout(r, 400));
      }
    }
  }
  return out;
}

export async function isCached(file: string): Promise<boolean> {
  try {
    return !!(await (await caches.open(CACHE)).match(`${BASE}/${file}.onnx_data`));
  } catch {
    return false;
  }
}

function ensure(cfg: EmbedConfig, onProgress?: (p: EmbedProgress) => void) {
  if (state?.key === cfg.file) return state.ready;
  const ready = (async () => {
    navigator.storage?.persist?.().catch(() => undefined);
    const ort = (await import(/* @vite-ignore */ ORT_URL)) as OrtModule;
    const core = await fetchCached(`${BASE}/${cfg.file}.onnx`, `${cfg.file}.onnx`, onProgress);
    const data = await fetchCached(`${BASE}/${cfg.file}.onnx_data`, `${cfg.file}.onnx_data`, onProgress);
    const session = await ort.InferenceSession.create(core, { executionProviders: ["wasm"], externalData: [{ path: `${cfg.file}.onnx_data`, data }] });
    const tokenizer = await AutoTokenizer.from_pretrained(MODEL_ID, { revision: MODEL_REV });
    return { ort, session, tokenizer };
  })();
  state = { key: cfg.file, ready };
  ready.catch(() => (state = null));
  return ready;
}

/** 문장 → 768차원 단위 벡터 */
export async function embed(text: string, cfg: EmbedConfig, onProgress?: (p: EmbedProgress) => void): Promise<Float32Array> {
  const { ort, session, tokenizer } = await ensure(cfg, onProgress);
  const { input_ids, attention_mask } = await tokenizer(text, { truncation: true, max_length: 2048 });
  const feeds = {
    input_ids: new ort.Tensor("int64", input_ids.data as BigInt64Array, input_ids.dims),
    attention_mask: new ort.Tensor("int64", attention_mask.data as BigInt64Array, attention_mask.dims),
  };
  const out = await session.run(feeds);
  let v: Float32Array;
  if (cfg.pooling === "sentence") v = Float32Array.from(out.sentence_embedding.data);
  else {
    const hs = out.last_hidden_state;
    const [, seq, hid] = hs.dims;
    const am = attention_mask.data as BigInt64Array;
    v = new Float32Array(hid);
    let cnt = 0;
    for (let s = 0; s < seq; s++) {
      if (!am[s]) continue;
      cnt++;
      for (let h = 0; h < hid; h++) v[h] += hs.data[s * hid + h];
    }
    for (let h = 0; h < hid; h++) v[h] /= cnt;
  }
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n);
  for (let h = 0; h < v.length; h++) v[h] /= n;
  return v;
}
