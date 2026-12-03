// Node용 임베딩 (브라우저 src/embed.ts와 같은 모델·파일·리비전)
//   모델: onnx-community/embeddinggemma-300m-ONNX, 리비전 고정
//   파일: EMBED_FILE 환경 변수 (기본 "model" = fp32. 브라우저 기본은 "model_no_gather_q4")
//   pooling "mean"     : last_hidden_state를 attention_mask로 평균 → L2 정규화 (교안·모두콘 방식)
//   pooling "sentence" : 모델의 sentence_embedding 출력(모델 카드 방식, 투영층 포함) → L2 정규화
import { AutoTokenizer, env } from "@huggingface/transformers";
import ort from "onnxruntime-node";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

export const MODEL_ID = "onnx-community/embeddinggemma-300m-ONNX";
export const MODEL_REV = "5090578d9565bb06545b4552f76e6bc2c93e4a66";
const BASE = `https://huggingface.co/${MODEL_ID}/resolve/${MODEL_REV}/onnx`;
const CACHE = new URL("./.model-cache/", import.meta.url);

// 모델 카드의 역할별 접두어 (실험 변형용)
export const PREFIX = {
  query: "task: search result | query: ",
  doc: (title) => `title: ${title || "none"} | text: `,
};

async function file(name) {
  mkdirSync(CACHE, { recursive: true });
  const p = new URL(name, CACHE);
  if (!existsSync(p)) {
    process.stderr.write(`내려받는 중: ${name}\n`);
    const res = await fetch(`${BASE}/${name}`);
    if (!res.ok) throw new Error(`${res.status} ${name}`);
    writeFileSync(p, Buffer.from(await res.arrayBuffer()));
  }
  return readFileSync(p);
}

export const EMBED_FILE = process.env.EMBED_FILE ?? "model";
let ready;
function init() {
  ready ??= (async () => {
    env.allowLocalModels = false;
    const [core, data] = [await file(`${EMBED_FILE}.onnx`), await file(`${EMBED_FILE}.onnx_data`)];
    const session = await ort.InferenceSession.create(core, {
      executionProviders: ["cpu"],
      externalData: [{ path: `${EMBED_FILE}.onnx_data`, data }],
    });
    const tokenizer = await AutoTokenizer.from_pretrained(MODEL_ID, { revision: MODEL_REV });
    return { session, tokenizer };
  })();
  return ready;
}

function l2(v) {
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n);
  return Array.from(v, (x) => x / n);
}

/** 문장 하나 → 768차원 단위 벡터 */
export async function embed(text, pooling = "mean") {
  const { session, tokenizer } = await init();
  const { input_ids, attention_mask } = await tokenizer(text, { truncation: true, max_length: 2048 });
  const feeds = {
    input_ids: new ort.Tensor("int64", input_ids.data, input_ids.dims),
    attention_mask: new ort.Tensor("int64", attention_mask.data, attention_mask.dims),
  };
  const out = await session.run(feeds);
  if (pooling === "sentence") return l2(out.sentence_embedding.data);
  const hs = out.last_hidden_state;
  const [, seq, hid] = hs.dims;
  const am = attention_mask.data;
  const acc = new Float64Array(hid);
  let cnt = 0;
  for (let s = 0; s < seq; s++) {
    const w = Number(am[s]);
    if (!w) continue;
    cnt += w;
    for (let h = 0; h < hid; h++) acc[h] += hs.data[s * hid + h];
  }
  for (let h = 0; h < hid; h++) acc[h] /= cnt;
  return l2(acc);
}

export async function outputNames() {
  const { session } = await init();
  return session.outputNames;
}
