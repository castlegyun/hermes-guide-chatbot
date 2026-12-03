import { useEffect, useRef, useState, type ReactNode } from "react";
import "./App.css";
import { LlmError, listModels, streamChat, type Engine } from "./llm";
import { loadStore, retrieve, type PipelineConfig, type Retrieval, type StepLog } from "./rag";
import { systemPrompt, userPrompt, NOT_FOUND } from "./prompt";
import { codeCheck, runJudge, type CodeCheck, type LlmJudge } from "./judge";
import { isCached, type EmbedProgress } from "./embed";
import { FAIL_TAGS, agreement, exportFeedback, loadFeedback, saveFeedback, type FeedbackRecord } from "./feedback";
import type { Hit } from "./search-core";
import { DEFAULT_PIPELINE } from "./config";

type Status = "retrieving" | "streaming" | "judging" | "done" | "stopped" | "error";

interface Turn {
  at: string;
  question: string;
  status: Status;
  steps: StepLog[];
  retrieval?: Retrieval;
  answer: string;
  reasoning: string;
  error?: string;
  judge?: LlmJudge;
  judgeError?: string;
  code?: CodeCheck;
  config: PipelineConfig;
}

const EXAMPLES = [
  "MEMORY.md와 USER.md는 뭐가 달라?",
  "hermes-agent.org가 공식 사이트야?",
  "텔레그램이랑 카카오톡으로 Hermes를 쓸 수 있어?",
  "노트북에서도 PC에 있는 내 Hermes 정보를 그대로 쓸 수 있어?",
  "내일 서울 날씨 어때?",
];

const LS = "hermes-guide-settings-v1";
interface Saved {
  baseUrl: string;
  model: string;
  thinking: boolean;
  pipeline: PipelineConfig;
}
function loadSaved(): Saved {
  const d: Saved = { baseUrl: "", model: "", thinking: false, pipeline: DEFAULT_PIPELINE };
  try {
    const s = JSON.parse(localStorage.getItem(LS) ?? "{}");
    const p = { ...d.pipeline, ...s.pipeline, search: { ...d.pipeline.search, ...s.pipeline?.search } };
    if (!["off", "bm25", "all"].includes(p.translate)) p.translate = d.pipeline.translate; // 예전 저장값(true/false)
    return { ...d, ...s, pipeline: p };
  } catch {
    return d;
  }
}

export default function App() {
  const saved = useRef(loadSaved()).current;
  const [baseUrl, setBaseUrl] = useState(saved.baseUrl);
  const [apiKey, setApiKey] = useState(""); // 키는 저장하지 않는다
  const [model, setModel] = useState(saved.model);
  const [thinking, setThinking] = useState(saved.thinking);
  const [pipeline, setPipeline] = useState<PipelineConfig>(saved.pipeline);
  const [models, setModels] = useState<string[]>([]);
  const [conn, setConn] = useState<{ ok: boolean; msg: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [showSettings, setShowSettings] = useState(!saved.baseUrl);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [embedProg, setEmbedProg] = useState<EmbedProgress | null>(null);
  const [cached, setCached] = useState<boolean | null>(null);
  const [storeInfo, setStoreInfo] = useState("");
  const [modal, setModal] = useState<{ hit: Hit; cited: boolean } | null>(null);
  const [, setFbVersion] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const engine: Engine = { baseUrl, apiKey, model };
  const busy = turns.some((t) => ["retrieving", "streaming", "judging"].includes(t.status));

  useEffect(() => {
    localStorage.setItem(LS, JSON.stringify({ baseUrl, model, thinking, pipeline }));
  }, [baseUrl, model, thinking, pipeline]);

  useEffect(() => {
    loadStore()
      .then((s) => {
        setStoreInfo(`공식 문서 ${new Set(s.chunks.map((c) => c.doc)).size}개 · 청크 ${s.chunks.length.toLocaleString()}개 · 커밋 ${s.meta.commit.slice(0, 7)}`);
        return isCached(s.meta.embed.file);
      })
      .then(setCached)
      .catch((e) => setStoreInfo(`벡터스토어를 읽지 못했습니다: ${e.message}`));
    if (saved.baseUrl) checkConnection();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // 중괄호 필수: 최신 Chrome의 scrollIntoView는 Promise를 돌려줘서, 화살표 함수가 그대로 반환하면 React가 정리 함수로 오인해 화면이 깨진다
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns.length]);

  async function checkConnection() {
    setChecking(true);
    try {
      const ids = await listModels(engine);
      setModels(ids);
      const ok = !model || ids.includes(model);
      if (!model && ids[0]) setModel(ids[0]);
      setConn({ ok, msg: ok ? `연결됨 · 모델 ${ids.length}개` : `연결됐지만 모델명 "${model}"이 /models 목록에 없습니다` });
    } catch (e) {
      setConn({ ok: false, msg: (e as Error).message });
    } finally {
      setChecking(false);
    }
  }

  function patch(at: string, f: (t: Turn) => Partial<Turn>) {
    setTurns((ts) => ts.map((t) => (t.at === at ? { ...t, ...f(t) } : t)));
  }

  async function ask(question: string) {
    question = question.trim();
    if (!question || busy) return;
    if (!baseUrl || !model) {
      setShowSettings(true);
      setConn({ ok: false, msg: "먼저 API 주소와 모델명을 넣어 주세요." });
      return;
    }
    const at = new Date().toISOString();
    const config = structuredClone(pipeline);
    setTurns((ts) => [...ts, { at, question, status: "retrieving", steps: [], answer: "", reasoning: "", config }]);
    setInput("");
    const ac = new AbortController();
    abortRef.current = ac;
    let r: Retrieval;
    try {
      r = await retrieve(question, config, engine, (s) => patch(at, (t) => ({ steps: [...t.steps, s] })), setEmbedProg);
      setCached(true);
      if (import.meta.env.DEV) {
        (window as unknown as { questionVector: number[] }).questionVector = Array.from(r.questionVector);
        console.log("questionVector", JSON.stringify(Array.from(r.questionVector)));
      }
      patch(at, () => ({ retrieval: r, status: "streaming" }));
    } catch (e) {
      patch(at, () => ({ status: "error", error: `검색 실패: ${(e as Error).message}` }));
      return;
    }
    const t0 = performance.now();
    let answer = "";
    let cut = false;
    try {
      await streamChat(
        engine,
        [
          { role: "system", content: systemPrompt({ weak: r.weak, style: "default" }) },
          { role: "user", content: userPrompt(question, r.context) },
        ],
        { thinking, temperature: 0 }, // 평가(run-answers.mjs)와 같은 조건 — 전에는 기본값 0.3이라 평가와 달랐다
        (tok) => {
          answer += tok;
          patch(at, () => ({ answer }));
        },
        (rs) => patch(at, (t) => ({ reasoning: t.reasoning + rs })),
        ac.signal,
      );
      patch(at, (t) => ({ steps: [...t.steps, { name: "답변 생성", ms: Math.round(performance.now() - t0), detail: `${answer.length}자` }] }));
    } catch (e) {
      const stopped = (e as Error).name === "AbortError";
      cut = (e as LlmError).kind === "cut";
      patch(at, (t) => ({
        status: stopped ? "stopped" : "error",
        error: stopped ? "중지했습니다. 여기까지 받은 답변과 출처는 그대로 둡니다." : (e as Error).message,
        steps: [...t.steps, { name: "답변 생성", ms: Math.round(performance.now() - t0), detail: stopped ? "중지" : "실패" }],
      }));
      if (!cut || !answer) return; // 끊긴 답변도 받은 만큼은 판정한다
    }
    const code = codeCheck(answer, r.context);
    patch(at, (t) => ({ code, status: cut ? t.status : "judging" }));
    const t1 = performance.now();
    try {
      const judge = await runJudge(engine, question, r.context, answer);
      patch(at, (t) => ({ judge, status: t.status === "judging" ? "done" : t.status, steps: [...t.steps, { name: "판정", ms: Math.round(performance.now() - t1) }] }));
    } catch (e) {
      patch(at, (t) => ({ judgeError: (e as Error).message, status: t.status === "judging" ? "done" : t.status, steps: [...t.steps, { name: "판정", ms: Math.round(performance.now() - t1), detail: "실패" }] }));
    }
  }

  const fb = loadFeedback();
  const ag = agreement(fb);

  return (
    <div className="app">
      <header className="top">
        <div>
          <h1>Hermes Agent 안내 챗봇</h1>
          <p className="sub">공식 문서로만 답하고 근거를 보여 주는 RAG 챗봇 · {storeInfo || "벡터스토어 불러오는 중…"}</p>
        </div>
        <button className={`conn ${conn?.ok ? "ok" : conn ? "bad" : ""}`} onClick={() => setShowSettings((v) => !v)} aria-expanded={showSettings}>
          {conn ? (conn.ok ? "● 연결됨" : "● 연결 안 됨") : "○ API 설정"}
        </button>
      </header>

      {conn && !conn.ok && (
        <div className="banner" role="alert">
          <span>{conn.msg}</span>
          <button onClick={checkConnection} disabled={checking || !baseUrl}>{checking ? "확인 중…" : "다시 시도"}</button>
        </div>
      )}

      {showSettings && (
        <section className="settings">
          <h2>API 서버 연결</h2>
          <label>
            주소 (/v1까지)
            <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value.trim())} placeholder="https://<터널 주소>/v1 · http://localhost:11434/v1" />
          </label>
          <label>
            키 (저장하지 않음 · Colab vLLM·Ollama는 아무 값)
            <input type="password" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="local" autoComplete="off" />
          </label>
          <label>
            모델명
            {models.length ? (
              <select value={model} onChange={(e) => setModel(e.target.value)}>
                {models.map((m) => <option key={m}>{m}</option>)}
              </select>
            ) : (
              <input value={model} onChange={(e) => setModel(e.target.value.trim())} placeholder="연결 확인을 누르면 자동으로 채워집니다" />
            )}
          </label>
          <div className="row">
            <button onClick={checkConnection} disabled={!baseUrl || checking}>{checking ? "확인 중…" : "연결 확인 (/models)"}</button>
            {conn && <span className={conn.ok ? "okText" : "badText"}>{conn.msg}</span>}
          </div>
          <details>
            <summary>검색·생성 설정 (실험용)</summary>
            <label className="check"><input type="checkbox" checked={thinking} onChange={(e) => setThinking(e.target.checked)} /> 생각 모드 (느리지만 생각 과정을 볼 수 있음)</label>
            <label>
              한국어 질문 영어 번역 (문서가 영어라서)
              <select value={pipeline.translate} onChange={(e) => setPipeline({ ...pipeline, translate: e.target.value as PipelineConfig["translate"] })}>
                <option value="bm25">BM25 단어 검색에만 번역문 사용</option>
                <option value="all">벡터·BM25 모두 번역문 사용</option>
                <option value="off">번역 안 함</option>
              </select>
            </label>
            <label>
              검색 방식
              <select value={pipeline.search.fusion} onChange={(e) => setPipeline({ ...pipeline, search: { ...pipeline.search, fusion: e.target.value as PipelineConfig["search"]["fusion"] } })}>
                <option value="rrf">하이브리드 · RRF (순위 합치기)</option>
                <option value="append">하이브리드 · 벡터 10 + BM25 5 (교안)</option>
                <option value="vector">벡터만</option>
                <option value="bm25">BM25만</option>
              </select>
            </label>
            <label>
              답변에 넣을 근거 수: {pipeline.contextK}
              <input type="range" min={2} max={12} value={pipeline.contextK} onChange={(e) => setPipeline({ ...pipeline, contextK: Number(e.target.value) })} />
            </label>
            <button className="ghost" onClick={() => setPipeline(DEFAULT_PIPELINE)}>기본값으로</button>
          </details>
          <p className="hint">처음 질문할 때 브라우저가 임베딩 모델을 한 번 내려받습니다{cached ? " (이미 저장됨)" : ""}. 답변·판정에는 API 서버가 켜져 있어야 합니다.</p>
        </section>
      )}

      <main className="chat">
        {!turns.length && (
          <section className="intro">
            <h2>무엇이 궁금한가요?</h2>
            <ul className="facts">
              <li><b>대상</b> Hermes Agent를 설치하거나 쓰는 사람</li>
              <li><b>근거</b> NousResearch/hermes-agent 공식 문서만 (커밋 고정 링크). 비공식 사이트·후기는 쓰지 않습니다</li>
              <li><b>답 못 할 때</b> 자료에 없으면 “{NOT_FOUND}”라고 하고, 일부만 있으면 있는 부분만 답합니다</li>
              <li><b>확인 방법</b> 답 속 ID와 출처 칩을 눌러 원문을 보고, 배지로 자동 판정을 봅니다</li>
            </ul>
            <div className="examples">
              {EXAMPLES.map((q) => <button key={q} onClick={() => ask(q)}>{q}</button>)}
            </div>
          </section>
        )}
        {turns.map((t) => (
          <TurnView key={t.at} t={t} onOpen={(hit, cited) => setModal({ hit, cited })} onSaved={() => setFbVersion((v) => v + 1)} />
        ))}
        {embedProg && !embedProg.cached && embedProg.loaded < embedProg.total && (
          <div className="progress">
            임베딩 모델 내려받는 중 (처음 한 번): {embedProg.file} {Math.round((100 * embedProg.loaded) / embedProg.total)}% · {(embedProg.loaded / 1e6).toFixed(0)}/{(embedProg.total / 1e6).toFixed(0)}MB
            <progress value={embedProg.loaded} max={embedProg.total} />
          </div>
        )}
        <div ref={endRef} />
      </main>

      <footer className="composer">
        <form onSubmit={(e) => { e.preventDefault(); ask(input); }}>
          <textarea
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); ask(input); } }}
            placeholder="Hermes Agent에 대해 물어보세요 (한국어·영어) · 질문마다 따로 답해서 앞 질문을 기억하지 않습니다"
            rows={2}
            aria-label="질문"
          />
          {busy ? (
            <button type="button" className="stop" onClick={() => abortRef.current?.abort()}>■ 중지</button>
          ) : (
            <button type="submit" disabled={!input.trim()}>보내기</button>
          )}
        </form>
        <div className="fbbar">
          <span>내 평가 {ag.rated}건 · 자동 판정과 비교 {ag.compared}건 중 일치 {ag.agree}건</span>
          <button className="ghost small" onClick={exportFeedback} disabled={!fb.length}>피드백 JSON 내보내기</button>
        </div>
      </footer>

      {modal && <EvidenceModal hit={modal.hit} cited={modal.cited} onClose={() => setModal(null)} />}
    </div>
  );
}

const CITE = /(\[(?:[a-z0-9][\w.-]*#\d+|\d+)\])/gi; // [28]처럼 번호만 쓴 인용도 잡아 "지어낸 인용"으로 표시

/** 한 줄 안: [id] 인용 → 버튼, `코드`, **굵게** (HTML로 해석하지 않고 React 요소로만 만든다) */
function renderInline(text: string, byId: Map<string, Hit>, onOpen: (h: Hit, cited: boolean) => void, key: string) {
  return text.split(CITE).map((part, i) => {
    const m = part.match(/^\[([a-z0-9][\w.-]*#\d+|\d+)\]$/i);
    if (m) {
      const h = byId.get(m[1]);
      return h ? (
        <button key={`${key}-${i}`} className="cite" onClick={() => onOpen(h, true)} title={h.chunk.section}>{m[1]}</button>
      ) : (
        <span key={`${key}-${i}`} className="cite invalid" title="검색 결과에 없는 ID (지어낸 인용)">{m[1]}?</span>
      );
    }
    return part.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/).map((s, j) =>
      s.startsWith("`") && s.endsWith("`") && s.length > 1 ? <code key={`${key}-${i}-${j}`}>{s.slice(1, -1)}</code>
      : s.startsWith("**") && s.endsWith("**") && s.length > 3 ? <strong key={`${key}-${i}-${j}`}>{s.slice(2, -2)}</strong>
      : s,
    );
  });
}

/** 답변 마크다운의 일부(코드 블록·제목·목록·문단)만 그린다 */
function renderAnswer(text: string, hits: Hit[], onOpen: (h: Hit, cited: boolean) => void) {
  const byId = new Map(hits.map((h) => [h.chunk.id, h]));
  const out: ReactNode[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^\s*```/.test(l)) {
      const code: string[] = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
      out.push(<pre key={i}><code>{code.join("\n")}</code></pre>);
      continue;
    }
    const h = l.match(/^#{1,6}\s+(.*)$/);
    if (h) { out.push(<p key={i} className="h">{renderInline(h[1], byId, onOpen, `${i}`)}</p>); continue; }
    const li = l.match(/^(\s*)(?:[-*]|(\d+)\.)\s+(.*)$/);
    if (li) {
      out.push(<div key={i} className="li" style={{ paddingLeft: `${1 + Math.min(li[1].length, 8) / 2}em` }}><span className="bullet">{li[2] ? `${li[2]}.` : "•"}</span><span>{renderInline(li[3], byId, onOpen, `${i}`)}</span></div>);
      continue;
    }
    if (!l.trim()) { out.push(<div key={i} className="gap" />); continue; }
    out.push(<p key={i}>{renderInline(l, byId, onOpen, `${i}`)}</p>);
  }
  return out;
}

function TurnView({ t, onOpen, onSaved }: { t: Turn; onOpen: (h: Hit, cited: boolean) => void; onSaved: () => void }) {
  const r = t.retrieval;
  const cited = new Set(t.code?.citedIds ?? []);
  return (
    <article className="turn">
      <div className="q">{t.question}</div>
      <ol className="steps" aria-label="처리 단계">
        {t.steps.map((s, i) => (
          <li key={i}><b>{s.name}</b> {s.ms.toLocaleString()}ms{s.detail ? ` · ${s.detail}` : ""}</li>
        ))}
        {t.status === "retrieving" && <li className="live">검색 중…</li>}
        {t.status === "streaming" && <li className="live">답변 생성 중…</li>}
        {t.status === "judging" && <li className="live">판정 중…</li>}
      </ol>
      {r && r.query !== t.question && <p className="meta">검색어(영어로 바꿈): {r.query}</p>}
      {r?.weak && (
        <p className="warn">⚠ 근거 약함: 가장 비슷한 문서 조각의 유사도가 {r.topCosine.toFixed(2)}로 기준({t.config.weakThreshold})보다 낮습니다. 출처를 꼭 확인하세요.</p>
      )}
      {t.reasoning && (
        <details className="reasoning">
          <summary>생각 과정 ({t.reasoning.length.toLocaleString()}자)</summary>
          <pre>{t.reasoning}</pre>
        </details>
      )}
      <div className="a">{t.answer ? renderAnswer(t.answer, r?.context ?? [], onOpen) : t.status === "streaming" ? <span className="cursor">▍</span> : null}</div>
      {t.error && <p className="err">{t.error}</p>}
      {r && (
        <div className="sources">
          <div className="label">답변에 넣은 근거 {r.context.length}개 <small>(검색 결과 {r.hits.length}개 중 · 눌러서 원문 보기)</small></div>
          <div className="chips">
            {r.context.map((h) => (
              <button key={h.chunk.id} className={`chip ${cited.has(h.chunk.id) ? "used" : ""}`} onClick={() => onOpen(h, cited.has(h.chunk.id))}>
                <span className="cid">{h.chunk.id}</span>
                <span className="sec">{h.chunk.section.split(" > ").slice(-1)[0]}</span>
                <span className={`m ${h.method}`}>{h.method === "both" ? "벡터+BM25" : h.method === "vector" ? "벡터" : "BM25"}</span>
                {h.cosine !== undefined && <span className="sc">cos {h.cosine.toFixed(2)}</span>}
                {cited.has(h.chunk.id) && <span className="usedmark">인용됨</span>}
              </button>
            ))}
          </div>
        </div>
      )}
      {(t.code || t.judge || t.judgeError) && <Badges t={t} />}
      {["done", "stopped", "error"].includes(t.status) && t.answer && <Feedback t={t} onSaved={onSaved} />}
    </article>
  );
}

function Badges({ t }: { t: Turn }) {
  const j = t.judge;
  const c = t.code;
  const [open, setOpen] = useState(false);
  const copy = (o: unknown) => navigator.clipboard.writeText(JSON.stringify(o, null, 2));
  return (
    <div className="badges">
      <div className="badgeGroup">
        <span className="gl">출처를 가진 답인가</span>
        {c && (
          <span className={`badge ${c.invalidIds.length ? "bad" : c.citedIds.length ? "good" : c.saysNotFound ? "neutral" : "warnb"}`} title="코드 검사: 답 속 ID가 실제 검색 결과에 있는지">
            인용 {c.citedIds.length}개{c.invalidIds.length ? ` · 지어낸 ID ${c.invalidIds.length}개` : ""}{!c.citedIds.length && !c.saysNotFound ? " · 인용 없음" : ""}
          </span>
        )}
        {j && (
          <span className={`badge ${j.grounded && j.noHalluc ? "good" : "bad"}`} title="LLM 판정 (근거성)">
            근거 {j.score}점 · {j.grounded ? "근거 ✓" : "근거 ✗"} · {j.noHalluc ? "지어냄 없음 ✓" : "지어냄 ✗"}
          </span>
        )}
        {j?.refusal && <span className="badge neutral">거절: 자료에 답 없음</span>}
        {!j && !t.judgeError && t.status === "judging" && <span className="badge plain">판정 중…</span>}
      </div>
      <div className="badgeGroup">
        <span className="gl">문장이 자연스러운가</span>
        {j ? <span className="badge plain" title="LLM 판정 (근거와 무관)">자연스러움 {j.fluency}/5</span> : <span className="badge plain">—</span>}
      </div>
      {t.judgeError && <span className="badge bad">판정 실패: {t.judgeError} (답변은 그대로 둡니다)</span>}
      {j && <p className="comment">평어: {j.comment}</p>}
      <button className="ghost small" onClick={() => setOpen((v) => !v)}>{open ? "판정 상세 닫기" : "판정 상세"}</button>
      {open && (
        <div className="judgeDetail">
          <pre>{JSON.stringify({ judge: j ?? null, judgeError: t.judgeError ?? null, code: c }, null, 2)}</pre>
          <button className="ghost small" onClick={() => copy({ judge: j, code: c })}>판정 결과 JSON 복사</button>
          <button className="ghost small" onClick={() => copy({ question: t.question, chunks: t.retrieval?.context.map((h) => ({ id: h.chunk.id, section: h.chunk.section, url: h.chunk.url, text: h.chunk.text })), answer: t.answer, config: t.config })}>
            판정 입력 JSON 복사
          </button>
        </div>
      )}
    </div>
  );
}

function Feedback({ t, onSaved }: { t: Turn; onSaved: () => void }) {
  const [thumbs, setThumbs] = useState<"up" | "down" | null>(null);
  const [stars, setStars] = useState<number | null>(null);
  const [tags, setTags] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [saved, setSaved] = useState(false);
  function save(next: Partial<{ thumbs: "up" | "down" | null; stars: number | null; tags: string[] }> = {}) {
    const rec: FeedbackRecord = {
      at: t.at, question: t.question, answer: t.answer,
      thumbs: next.thumbs !== undefined ? next.thumbs : thumbs,
      stars: next.stars !== undefined ? next.stars : stars,
      tags: next.tags ?? tags, note,
      judge: t.judge ?? null, judgeError: t.judgeError ?? null,
      code: t.code ?? { citedIds: [], invalidIds: [], saysNotFound: false, mentionsMissing: false },
      contextIds: t.retrieval?.context.map((h) => h.chunk.id) ?? [], config: t.config,
    };
    saveFeedback(rec);
    setSaved(true);
    onSaved();
  }
  return (
    <div className="feedback">
      <span className="gl">내 평가</span>
      <button className={thumbs === "up" ? "on" : ""} onClick={() => { setThumbs("up"); save({ thumbs: "up" }); }} aria-label="좋아요">👍</button>
      <button className={thumbs === "down" ? "on" : ""} onClick={() => { setThumbs("down"); save({ thumbs: "down" }); }} aria-label="싫어요">👎</button>
      <span className="stars">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} className={stars && n <= stars ? "on" : ""} onClick={() => { setStars(n); save({ stars: n }); }} aria-label={`별 ${n}개`}>★</button>
        ))}
      </span>
      {thumbs === "down" && (
        <span className="tags">
          {FAIL_TAGS.map((g) => (
            <button key={g} className={tags.includes(g) ? "on" : ""} onClick={() => { const nt = tags.includes(g) ? tags.filter((x) => x !== g) : [...tags, g]; setTags(nt); save({ tags: nt }); }}>{g}</button>
          ))}
          <input value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => save()} placeholder="메모 (선택)" aria-label="메모" />
        </span>
      )}
      {saved && <small className="okText">저장됨 · 자동 판정과 함께 기록</small>}
    </div>
  );
}

function EvidenceModal({ hit, cited, onClose }: { hit: Hit; cited: boolean; onClose: () => void }) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, [onClose]);
  return (
    <div className="modalBack" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="근거 보기" onClick={(e) => e.stopPropagation()}>
        <header>
          <b>{hit.chunk.id}</b>
          <button className="ghost" onClick={onClose} aria-label="닫기">✕</button>
        </header>
        <p className="sec">{hit.chunk.section}</p>
        <p className="how">
          찾은 방법: {hit.method === "both" ? "벡터+BM25" : hit.method === "vector" ? "벡터(뜻)" : "BM25(낱말)"}
          {hit.vectorRank ? ` · 벡터 ${hit.vectorRank}위` : ""}
          {hit.bm25Rank ? ` · BM25 ${hit.bm25Rank}위` : ""}
          {hit.cosine !== undefined ? ` · 코사인 ${hit.cosine.toFixed(3)}` : ""} · {cited ? "답변이 이 조각을 인용함" : "답변이 인용하지 않음"}
        </p>
        <pre className="text">{hit.chunk.text}</pre>
        <a href={hit.chunk.url} target="_blank" rel="noreferrer">원문 보기 (GitHub, 커밋 고정) ↗</a>
      </div>
    </div>
  );
}
