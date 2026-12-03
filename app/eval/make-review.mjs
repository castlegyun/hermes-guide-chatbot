// 사람 채점용 블라인드 페이지 만들기: 두 실행(기준선·최종)의 답을 질문마다 무작위 A/B로 섞어 보여 준다.
// 채점자는 어느 쪽이 어느 실행인지 모른다. 결과는 브라우저에서 JSON으로 내보내고 apply-review.mjs로 합친다.
// 사용: node eval/make-review.mjs R0-handout R7-final-weak062  → eval/review.html
import { readFileSync, writeFileSync } from "node:fs";

const here = (p) => new URL(p, import.meta.url);
const [nameA, nameB] = process.argv.slice(2);
if (!nameA || !nameB) throw new Error("사용: node eval/make-review.mjs <실행1> <실행2>");
const set = JSON.parse(readFileSync(here("./answer-set.json"), "utf8"));
const runs = [nameA, nameB].map((n) => Object.fromEntries(JSON.parse(readFileSync(here(`./answers-${n}.json`), "utf8")).results.map((r) => [r.id, r])));
const byId = new Map(JSON.parse(readFileSync(here("../data/chunks.json"), "utf8")).map((c) => [c.id, c]));
// 답이 인용한 조각만 원문과 함께 보여 준다 (근거 충실을 판단하려면 근거를 봐야 하므로)
const citedChunks = (r) => {
  if (!r) return [];
  const ids = [...new Set([...r.answer.matchAll(/([a-z0-9][a-z0-9-]*#\d+)/g)].map((m) => m[1]))];
  return ids.map((id) => ({ id, section: byId.get(id)?.section ?? "", text: byId.get(id)?.text ?? "(검색 결과에 없는 ID — 지어낸 인용)" }));
};

let seed = 20261203;
const rand = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const TYPE = { answerable: "자료에 답 있음", partial: "일부만 있음", out: "자료 밖" };
const items = set.map((q) => {
  const flip = rand() < 0.5;
  const pair = flip ? [1, 0] : [0, 1];
  return {
    id: q.id, type: TYPE[q.type], q: q.q,
    expect: q.type === "out" ? ["공식 문서 자료에서 찾지 못했다고만 답해야 함"] : [...(q.must ?? []), ...(q.mustMark ? [q.mustMark] : [])],
    answers: pair.map((k) => ({ run: [nameA, nameB][k], text: runs[k][q.id]?.answer ?? "(답 없음)", cited: citedChunks(runs[k][q.id]) })),
  };
});
// 실행 이름은 페이지에 보이지 않게 따로 숨겨 두고, 내보낼 때만 붙인다
const key = Object.fromEntries(items.map((it) => [it.id, it.answers.map((a) => a.run)]));
const view = items.map(({ answers, ...rest }) => ({ ...rest, answers: answers.map((a) => a.text), cited: answers.map((a) => a.cited) }));

const html = `<!DOCTYPE html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>답변 블라인드 채점</title>
<style>
:root{color-scheme:light dark;--bg:#fafaf8;--fg:#1d1d1f;--muted:#666;--card:#fff;--line:#ddd;--acc:#6b4fd8}
@media(prefers-color-scheme:dark){:root{--bg:#141417;--fg:#ececf0;--muted:#a0a0aa;--card:#1d1d22;--line:#33333a;--acc:#a993ff}}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.6 system-ui,"Malgun Gothic",sans-serif}
main{max-width:1100px;margin:auto;padding:16px}
.item{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px;margin:14px 0}
.q{font-weight:700;font-size:1.05rem}.tag{font-size:.8rem;color:var(--muted)}
.expect{font-size:.9rem;color:var(--muted);margin:6px 0 10px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px}@media(max-width:760px){.pair{grid-template-columns:1fr}}
.ans{border:1px solid var(--line);border-radius:10px;padding:10px}
.ans pre{white-space:pre-wrap;word-break:break-word;font:inherit;font-size:.9rem;max-height:320px;overflow:auto;margin:6px 0}
label{margin-right:10px;white-space:nowrap}fieldset{border:0;padding:0;margin:4px 0}
.top{position:sticky;top:0;background:var(--bg);padding:8px 0;border-bottom:1px solid var(--line);display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.guide{background:var(--card);border:2px solid var(--acc);border-radius:12px;padding:6px 16px;margin:12px 0}.guide li{margin:6px 0}
.expect{border-left:3px solid var(--acc);padding-left:8px}
details{margin:4px 0 8px;font-size:.85rem}summary{cursor:pointer;color:var(--acc)}
.chunk{border-top:1px dashed var(--line);padding:6px 0}.chunk pre{max-height:200px}
button{background:var(--acc);color:#fff;border:0;border-radius:8px;padding:8px 14px;font:inherit;cursor:pointer}
</style></head><body><main>
<div class="top"><b>답변 블라인드 채점</b><span id="prog"></span><button id="exp">채점 결과 JSON 내려받기</button></div>
<div class="guide">
<p><b>무엇을 하나요?</b> 질문 27개마다 챗봇 답 두 개(A, B)를 읽고 버튼 5개를 누릅니다. A와 B는 서로 다른 설정의 챗봇이고, 어느 쪽이 어느 설정인지는 숨겨 두었습니다. 누른 것은 이 브라우저에 자동 저장되니 중간에 닫아도 됩니다.</p>
<ol>
<li><b>질문과 "기대 답"을 먼저 읽습니다.</b> 기대 답은 공식 문서에서 확인한 정답의 핵심입니다. 이것이 채점 기준입니다.</li>
<li><b>A 답을 끝까지 읽습니다.</b> 답 상자가 길면 상자 안을 스크롤하세요.</li>
<li><b>정확도</b>를 누릅니다. 기대 답과 비교해서:<br>
 <b>2</b> = 기대 답의 핵심을 모두 맞게 말함 · <b>1</b> = 일부만 맞거나 빠진 핵심이 있음 · <b>0</b> = 틀렸거나 엉뚱한 답<br>
 "자료 밖" 질문은 "찾지 못했습니다"만 말하면 2, 다른 내용을 지어내 답하면 0입니다.</li>
<li><b>근거 충실</b>을 누릅니다. 답 아래 <b>"이 답이 인용한 근거 조각 보기"</b>를 펼쳐(영어 원문) 답의 내용이 거기 실제로 있는지 봅니다.<br>
 <b>예</b> = 답 내용이 근거 조각에 있음 · <b>아니오</b> = 근거 조각에 없는 말을 지어냈거나, 인용 ID가 엉뚱한 조각을 가리킴<br>
 영어 원문을 다 읽기 어렵다면 답의 핵심 숫자·명령어가 조각에 있는지만 찾아도 됩니다. 인용이 하나도 없는 "찾지 못했습니다" 답은 "예"입니다.</li>
<li><b>B 답도 2~4번처럼 채점합니다.</b></li>
<li><b>더 나은 답</b>을 고릅니다(A · B · 비슷함).</li>
</ol>
<p>27개를 다 하면 위쪽에 "27 / 27 완료"가 보입니다. 그때 <b>"채점 결과 JSON 내려받기"</b>를 눌러 받은 <code>review-result.json</code> 파일 위치를 알려 주세요.</p>
</div>
<div id="list"></div></main>
<script>
const ITEMS=${JSON.stringify(view)};
const KEY=${JSON.stringify(key)};
const LS="hermes-review-${nameA}-${nameB}";
const st=JSON.parse(localStorage.getItem(LS)||"{}");
const esc=s=>s.replace(/[&<>]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;"}[c]));
const radios=(id,f,opts)=>opts.map(([v,t])=>'<label><input type="radio" name="'+id+'-'+f+'" value="'+v+'"'+(st[id]?.[f]==v?' checked':'')+'> '+t+'</label>').join("");
document.getElementById("list").innerHTML=ITEMS.map(it=>'<div class="item"><div class="tag">'+it.id+' · '+it.type+'</div><div class="q">'+esc(it.q)+'</div><div class="expect">기대 답: '+it.expect.map(esc).join(" / ")+'</div><div class="pair">'+["A","B"].map((s,k)=>'<div class="ans"><b>'+s+'</b><pre>'+esc(it.answers[k])+'</pre>'+(it.cited[k].length?'<details><summary>이 답이 인용한 근거 조각 보기 ('+it.cited[k].length+'개)</summary>'+it.cited[k].map(c=>'<div class="chunk"><b>'+esc(c.id)+'</b> · '+esc(c.section)+'<pre>'+esc(c.text)+'</pre></div>').join("")+'</details>':'<p class="tag">인용한 근거 조각 없음</p>')+'<fieldset>정확도 '+radios(it.id,"c"+s,[[0,"0"],[1,"1"],[2,"2"]])+'</fieldset><fieldset>근거 충실 '+radios(it.id,"f"+s,[[1,"예"],[0,"아니오"]])+'</fieldset></div>').join("")+'</div><fieldset>더 나은 답 '+radios(it.id,"better",[["A","A"],["B","B"],["same","비슷함"]])+'</fieldset></div>').join("");
const prog=()=>{document.getElementById("prog").textContent=ITEMS.filter(it=>st[it.id]&&["cA","cB","fA","fB","better"].every(f=>st[it.id][f]!==undefined)).length+" / "+ITEMS.length+" 완료"};prog();
document.addEventListener("change",e=>{const[id,f]=e.target.name.split(/-(?=[^-]+$)/);(st[id]??={})[f]=e.target.value;localStorage.setItem(LS,JSON.stringify(st));prog()});
document.getElementById("exp").onclick=()=>{const out=ITEMS.map(it=>{const s=st[it.id]||{};const runs=KEY[it.id];return{id:it.id,scores:[0,1].map(k=>({run:runs[k],correct:s["c"+"AB"[k]]!=null?+s["c"+"AB"[k]]:null,faithful:s["f"+"AB"[k]]!=null?s["f"+"AB"[k]]==="1":null})),better:s.better==="same"?"same":s.better?runs["AB".indexOf(s.better)]:null}});const b=new Blob([JSON.stringify({at:new Date().toISOString(),runs:${JSON.stringify([nameA, nameB])},items:out},null,1)],{type:"application/json"});const a=document.createElement("a");a.href=URL.createObjectURL(b);a.download="review-result.json";a.click()};
</script></body></html>`;
writeFileSync(here("./review.html"), html);
console.log(`eval/review.html: 질문 ${items.length}개 (A/B 무작위, 시드 고정)`);
