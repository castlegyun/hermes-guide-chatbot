// 청크 원문 대조: data/chunks.json의 모든 청크를 커밋 고정 원문(마크다운)과 문장 조각 단위로 비교한다.
// 청크를 만든 코드(build-corpus.mjs)와 따로, 원문 마크다운에서 기호만 걷어 낸 뒤 조각이 그대로 있는지 본다.
// 사용: node check-chunks.mjs <hermes-agent 체크아웃 경로>
//   체크아웃 커밋이 build-corpus.mjs의 COMMIT과 같은지도 확인한다.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { COMMIT, HTML_TAG } from "./build-corpus.mjs";

const root = process.argv[2];
if (!root) throw new Error("사용: node check-chunks.mjs <hermes-agent 체크아웃 경로>");
const head = execFileSync("git", ["-C", root, "rev-parse", "HEAD"]).toString().trim();
if (head !== COMMIT) throw new Error(`체크아웃 커밋 ${head} ≠ 청크 커밋 ${COMMIT}`);

const chunks = JSON.parse(readFileSync(new URL("./data/chunks.json", import.meta.url), "utf8"));

const norm = (s) =>
  s
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g, (_, t, u) => (t === u ? u : `${t} (${u})`))
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/<\/?[a-zA-Z][^>]*>/g, " ")
    .replace(/\*\*|__|[*`|]/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .toLowerCase();

const srcCache = new Map();
const src = (doc) => srcCache.get(doc) ?? srcCache.set(doc, norm(readFileSync(join(root, "website", "docs", doc), "utf8"))).get(doc);

let total = 0, ok = 0;
const bad = [];
for (const c of chunks) {
  if (!c.url.includes(COMMIT)) bad.push({ id: c.id, why: "url이 커밋 고정이 아님" });
  const frags = c.text.replace(/^(Tip|Note|Info|Warning|Caution|Danger)(: [^\n]*)?:?$/gm, " ").split(/(?<=[.:;?!])\s+|\n+/).map((f) => f.replace(/[.:;?!]$/, "").trim()).filter((f) => f.split(/\s+/).length >= 6);
  const s = src(c.doc);
  for (const f of frags) {
    total++;
    if (s.includes(norm(f).trim())) ok++;
    else bad.push({ id: c.id, why: f.slice(0, 100) });
  }
}
console.log(`청크 ${chunks.length}개 · 문장 조각 ${total}개 중 원문과 그대로 일치 ${ok}개 (${((100 * ok) / total).toFixed(2)}%)`);
for (const b of bad.slice(0, 15)) console.log(`  ✗ ${b.id}: ${b.why}`);
if (bad.length > 15) console.log(`  … 외 ${bad.length - 15}개`);
