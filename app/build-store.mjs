// 배포용 정적 벡터스토어: public/store/{meta.json, chunks.json, vectors.i8}
// 사용: node build-store.mjs <문서 임베딩 변형> <브라우저 질문 임베딩 파일>
//   예: node build-store.mjs sentence-title model_no_gather_q4
//   벡터는 단위 벡터라 성분이 [-1, 1] 안에 있다. 전체 최대 절댓값으로 127배 스케일해 int8로 저장한다 (4배 작아짐).
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { COMMIT } from "./build-corpus.mjs";

const [variant, queryFile] = process.argv.slice(2);
if (!variant || !queryFile) throw new Error("사용: node build-store.mjs <변형> <질문 임베딩 파일>");
const [pooling, doctext] = variant.split("-");
const DIM = 768;
const chunks = JSON.parse(readFileSync(new URL("./data/chunks.json", import.meta.url), "utf8"));
const buf = readFileSync(new URL(`./.cache/vec-${variant}.f32`, import.meta.url));
const f32 = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
if (f32.length !== chunks.length * DIM) throw new Error("벡터 수가 청크 수와 다릅니다");

let maxAbs = 0;
for (const x of f32) maxAbs = Math.max(maxAbs, Math.abs(x));
const scale = 127 / maxAbs;
const i8 = new Int8Array(f32.length);
for (let i = 0; i < f32.length; i++) i8[i] = Math.round(f32[i] * scale);

const out = new URL("./public/store/", import.meta.url);
mkdirSync(out, { recursive: true });
const meta = {
  commit: COMMIT,
  n: chunks.length,
  dim: DIM,
  scale,
  docEmbedFile: process.env.EMBED_FILE ?? "model",
  docVariant: variant,
  embed: { file: queryFile, pooling, queryPrefix: doctext === "title" },
  built: new Date().toISOString(),
};
writeFileSync(new URL("meta.json", out), JSON.stringify(meta, null, 1));
writeFileSync(new URL("chunks.json", out), JSON.stringify(chunks.map(({ id, text, url, section, doc }) => ({ id, text, url, section, doc }))));
writeFileSync(new URL("vectors.i8", out), Buffer.from(i8.buffer));
console.log(`store: 청크 ${chunks.length}개, vectors.i8 ${(i8.length / 1e6).toFixed(1)}MB, scale ${scale.toFixed(1)}, 질문 임베딩 ${queryFile}/${pooling}/${meta.embed.queryPrefix ? "접두어" : "접두어 없음"}`);
