// 공식 문서 → 사실 단위 청크 (data/chunks.json)
// 사용: node build-corpus.mjs <hermes-agent 체크아웃 경로>
//   체크아웃은 커밋 COMMIT에 고정한다 (git fetch --depth 1 origin <COMMIT>).
// 규칙
//   - 사용자용 문서만: getting-started, user-guide(스킬 카탈로그 제외), guides, integrations, reference(환경 변수 목록 제외)
//   - 제목(##~####) 단위로 자르고, 1,200자를 넘으면 문단 경계에서 다시 자른다. 코드 블록은 쪼개지 않는다.
//   - 120자 미만 조각은 같은 문서의 앞 조각에 붙인다.
//   - 본문은 원문 그대로 두고 마크다운 기호(링크 주소, 이미지, HTML 태그, 강조 기호)만 걷어 낸다.
//   - id = <문서 이름>#<순번>, url = 커밋 고정 GitHub 주소 + 제목 앵커, section = 문서 제목 > 제목 경로
import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, basename, dirname } from "node:path";

export const COMMIT = "1c4915270ca55f88af9e5777d30112b3e41afa7d";
const REPO = `https://github.com/NousResearch/hermes-agent/blob/${COMMIT}`;
const MAX = 1200;
const MIN = 120;

const INCLUDE = ["getting-started", "user-guide", "guides", "integrations", "reference"];
const EXCLUDE = [/^user-guide\/skills\//, /^reference\/environment-variables\.md$/, /^reference\/(skills|optional-skills)-catalog\.md$/];

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

export const HTML_TAG = /<\/?(a|img|div|span|br|p|details|summary|kbd|sup|sub|b|i|em|strong|u|code|pre|table|thead|tbody|tr|td|th|ul|ol|li|h[1-6]|video|source|iframe|picture|figure|figcaption|center|Tabs|TabItem|head|title|meta|small|mark|hr)\b[^>]*>/gi;

/** 마크다운 한 줄을 읽기용 평문으로 (코드 블록 밖에서만 호출) */
export function cleanLine(line) {
  return line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "") // 이미지
    .replace(/\[([^\]]*)\]\((https?:\/\/[^)\s]+)\)/g, (_, t, u) => (t === u ? u : `${t} (${u})`)) // 바깥 링크는 주소를 남긴다
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1") // 문서 안 링크는 글자만
    // HTML 태그는 지우되 `인라인 코드` 안의 <name> 같은 자리 표시는 지키고, 알려진 태그만 지운다
    .split(/(`[^`]*`)/)
    .map((seg, i) => (i % 2 ? seg : seg.replace(HTML_TAG, "").replace(/\*\*|__/g, "")))
    .join("")
    .replace(/^:::(\w+)\s*(.*)$/, (_, k, t) => `${k[0].toUpperCase()}${k.slice(1)}${t ? `: ${t}` : ":"}`)
    .replace(/^:::\s*$/, "")
    .replace(/\s*\{#[\w-]+\}\s*$/, ""); // 제목의 {#앵커}
}

/** GitHub 제목 앵커 규칙 (소문자, 기호 제거, 공백→-) */
function anchor(heading, used) {
  const custom = heading.match(/\{#([\w-]+)\}\s*$/);
  let a = custom
    ? custom[1]
    : cleanLine(heading).toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
  const n = used.get(a) ?? 0;
  used.set(a, n + 1);
  return n ? `${a}-${n}` : a;
}

function docName(rel) {
  const b = basename(rel).replace(/\.mdx?$/, "");
  return b === "index" ? basename(dirname(rel)) || "docs" : b;
}

/** 문서 하나 → 제목 단위 구역 [{path:[...], anchor, lines:[...]}] */
function sections(src) {
  let body = src.replace(/^---\n[\s\S]*?\n---\n/, "").replace(/<head>[\s\S]*?<\/head>/g, "");
  const title = (src.match(/^title:\s*["']?(.+?)["']?\s*$/m) ?? [])[1];
  const out = [];
  const used = new Map();
  let path = [];
  let cur = { path: [], anchor: "", lines: [] };
  let fence = false;
  let docTitle = title;
  for (const raw of body.split("\n")) {
    if (/^\s*```/.test(raw)) fence = !fence;
    if (!fence && /^import\s.+from\s/.test(raw)) continue; // mdx import
    const h = !fence && raw.match(/^(#{1,4})\s+(.+)$/);
    if (h) {
      const level = h[1].length;
      const text = cleanLine(h[2]).trim();
      if (level === 1) {
        docTitle ??= text;
        continue;
      }
      out.push(cur);
      path = [...path.slice(0, level - 2), text];
      cur = { path, anchor: anchor(h[2], used), lines: [] };
      continue;
    }
    cur.lines.push(fence || /^\s*```/.test(raw) ? raw : cleanLine(raw));
  }
  out.push(cur);
  return { title: docTitle ?? "", sections: out };
}

/** 구역 본문을 MAX 이하 조각으로 (문단 경계, 코드 블록 보존) */
function split(lines) {
  const paras = [];
  let buf = [];
  let fence = false;
  for (const l of lines) {
    if (/^\s*```/.test(l)) fence = !fence;
    if (!fence && !l.trim() && buf.length) {
      paras.push(buf.join("\n"));
      buf = [];
    } else if (l.trim() || fence) buf.push(l);
  }
  if (buf.length) paras.push(buf.join("\n"));
  // 아주 긴 문단(대개 큰 코드 블록·표)은 줄 단위로 MAX 이하로 자른다
  for (let i = 0; i < paras.length; i++) {
    if (paras[i].length <= MAX * 1.5) continue;
    const parts = [];
    let acc = "";
    for (const l of paras[i].split("\n")) {
      if (acc && acc.length + l.length + 1 > MAX) {
        parts.push(acc);
        acc = l;
      } else acc = acc ? `${acc}\n${l}` : l;
    }
    if (acc) parts.push(acc);
    paras.splice(i, 1, ...parts);
    i += parts.length - 1;
  }
  const pieces = [];
  let acc = "";
  for (const p of paras) {
    if (acc && acc.length + p.length + 2 > MAX) {
      pieces.push(acc);
      acc = p;
    } else acc = acc ? `${acc}\n\n${p}` : p;
  }
  if (acc) pieces.push(acc);
  return pieces;
}

export function buildCorpus(root) {
  const docsRoot = join(root, "website", "docs");
  const files = walk(docsRoot)
    .map((p) => relative(docsRoot, p).replace(/\\/g, "/"))
    .filter((r) => /\.mdx?$/.test(r) && INCLUDE.some((d) => r.startsWith(`${d}/`)) && !EXCLUDE.some((x) => x.test(r)))
    .sort();
  const chunks = [];
  const names = new Map();
  for (const rel of files) {
    const src = readFileSync(join(docsRoot, rel), "utf8").replace(/\r\n/g, "\n");
    const { title, sections: secs } = sections(src);
    let name = docName(rel);
    if (names.has(name) && names.get(name) !== rel) name = `${basename(dirname(rel))}-${name}`;
    names.set(name, rel);
    let n = 0;
    const docChunks = [];
    for (const s of secs) {
      for (const text of split(s.lines)) {
        const section = [title, ...s.path].filter(Boolean).join(" > ");
        const prev = docChunks.at(-1);
        if (text.length < MIN && prev && prev.text.length + text.length < MAX * 1.5) {
          prev.text += `\n\n${s.path.length ? `${s.path.at(-1)}: ` : ""}${text}`;
          continue;
        }
        docChunks.push({
          id: `${name}#${++n}`,
          text,
          url: `${REPO}/website/docs/${rel}${s.anchor ? `#${s.anchor}` : ""}`,
          section,
          doc: rel,
        });
      }
    }
    chunks.push(...docChunks.filter((c) => c.text.length >= MIN));
  }
  return chunks;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, "/")}`) {
  const root = process.argv[2];
  if (!root) throw new Error("사용: node build-corpus.mjs <hermes-agent 체크아웃 경로>");
  const chunks = buildCorpus(root);
  const ids = new Set(chunks.map((c) => c.id));
  if (ids.size !== chunks.length) throw new Error("id 중복");
  writeFileSync(new URL("./data/chunks.json", import.meta.url), JSON.stringify(chunks, null, 1));
  const lens = chunks.map((c) => c.text.length).sort((a, b) => a - b);
  console.log(`문서 ${new Set(chunks.map((c) => c.doc)).size}개 → 청크 ${chunks.length}개`);
  console.log(`길이 중앙값 ${lens[lens.length >> 1]}자, 최소 ${lens[0]}, 최대 ${lens.at(-1)}, 총 ${lens.reduce((a, b) => a + b, 0)}자`);
}
