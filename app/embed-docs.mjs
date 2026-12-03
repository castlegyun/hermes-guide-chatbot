// 청크 임베딩 → .cache/vec-<변형>.f32 (청크 순서대로 Float32 N×768). 모델 파일은 EMBED_FILE(기본 fp32 "model")
// 사용: node embed-docs.mjs <변형...>
//   변형 = <pooling>-<doctext>
//     pooling : mean(교안) | sentence(모델 카드)
//     doctext : plain(본문만) | title(모델 카드 접두어 "title: <섹션 경로> | text: " + 본문)
//   예: node embed-docs.mjs mean-plain mean-title sentence-title
// 중간에 끊겨도 다시 실행하면 이어서 한다.
import { readFileSync, existsSync, mkdirSync, statSync, openSync, writeSync, closeSync } from "node:fs";
import { embed, PREFIX } from "./embed-node.mjs";

const chunks = JSON.parse(readFileSync(new URL("./data/chunks.json", import.meta.url), "utf8"));
const DIM = 768;
mkdirSync(new URL("./.cache/", import.meta.url), { recursive: true });

export function docInput(c, doctext) {
  return doctext === "title" ? PREFIX.doc(c.section) + c.text : c.text;
}

for (const variant of process.argv.slice(2)) {
  const [pooling, doctext] = variant.split("-");
  const out = new URL(`./.cache/vec-${variant}.f32`, import.meta.url);
  const done = existsSync(out) ? statSync(out).size / (DIM * 4) : 0;
  const fd = openSync(out, "a");
  const t0 = Date.now();
  for (let i = done; i < chunks.length; i++) {
    const v = await embed(docInput(chunks[i], doctext), pooling);
    if (v.length !== DIM || v.some((x) => !Number.isFinite(x))) throw new Error(`벡터 이상: ${chunks[i].id}`);
    writeSync(fd, Buffer.from(new Float32Array(v).buffer));
    if ((i + 1) % 200 === 0 || i + 1 === chunks.length) {
      const rate = (i + 1 - done) / ((Date.now() - t0) / 1000);
      console.log(`${variant} ${i + 1}/${chunks.length}  ${rate.toFixed(1)}개/초  남은 ${((chunks.length - i - 1) / rate / 60).toFixed(1)}분`);
    }
  }
  closeSync(fd);
  console.log(`${variant} 완료`);
}
