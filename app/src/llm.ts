// OpenAI 호환 API (vLLM·Ollama 등) — 스트리밍 답변과 JSON 응답
export interface Engine {
  baseUrl: string; // /v1 까지
  apiKey: string;
  model: string;
}

export class LlmError extends Error {
  kind: "network" | "auth" | "notfound" | "rate" | "server" | "bad" | "cut" | "stream";
  constructor(message: string, kind: LlmError["kind"]) {
    super(message);
    this.kind = kind;
  }
}

function headers(e: Engine): HeadersInit {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${e.apiKey || "local"}`,
    "ngrok-skip-browser-warning": "1",
  };
}

function httpError(status: number, retryAfter: string | null): LlmError {
  if (status === 401 || status === 403) return new LlmError(`인증 오류 (${status}): 키를 확인하세요.`, "auth");
  if (status === 404) return new LlmError("404: 주소의 /v1 경로나 모델명을 확인하세요.", "notfound");
  if (status === 429) return new LlmError(`요청이 너무 많습니다 (429). ${retryAfter ? `${retryAfter}초 뒤 ` : "잠시 뒤 "}다시 시도하세요.`, "rate");
  if (status >= 500) return new LlmError(`서버 오류 (${status}). 잠시 뒤 다시 시도하세요.`, "server");
  return new LlmError(`요청 오류 (${status}).`, "bad");
}

async function send(e: Engine, body: object, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(`${e.baseUrl.replace(/\/+$/, "")}/chat/completions`, { method: "POST", headers: headers(e), body: JSON.stringify({ model: e.model, ...body }), signal });
  } catch (err) {
    if ((err as Error).name === "AbortError") throw err;
    throw new LlmError("서버에 연결하지 못했습니다. 주소·CORS·터널이 살아 있는지 확인하세요.", "network");
  }
  if (!res.ok) throw httpError(res.status, res.headers.get("retry-after"));
  return res;
}

/** /models 로 연결과 모델명 확인 */
export async function listModels(e: Engine): Promise<string[]> {
  let res: Response;
  try {
    res = await fetch(`${e.baseUrl.replace(/\/+$/, "")}/models`, { headers: headers(e) });
  } catch {
    throw new LlmError("서버에 연결하지 못했습니다. 주소(/v1까지)와 서버 상태를 확인하세요.", "network");
  }
  if (!res.ok) throw httpError(res.status, null);
  const j = await res.json().catch(() => null);
  if (!j?.data) throw new LlmError("JSON이 아닌 응답입니다 (ngrok 안내 페이지일 수 있음).", "bad");
  return j.data.map((m: { id: string }) => m.id);
}

export interface StreamOptions {
  thinking: boolean;
  temperature?: number;
  maxTokens?: number;
}

/** SSE 스트리밍. onToken(본문 조각), onReasoning(생각 조각). 중지하면 AbortError. */
export async function streamChat(
  e: Engine,
  messages: { role: string; content: string }[],
  o: StreamOptions,
  onToken: (t: string) => void,
  onReasoning: (t: string) => void,
  signal: AbortSignal,
): Promise<void> {
  const res = await send(e, { messages, stream: true, temperature: o.temperature ?? 0.3, max_tokens: o.maxTokens ?? 1200, chat_template_kwargs: { enable_thinking: o.thinking } }, signal);
  if (!res.body) throw new LlmError("스트림 본문이 없습니다.", "stream");
  const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += value;
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return;
      let j;
      try {
        j = JSON.parse(data);
      } catch {
        continue;
      }
      if (j.error) throw new LlmError(`서버가 오류를 보냈습니다: ${j.error.message ?? JSON.stringify(j.error)}`, "stream");
      const d = j.choices?.[0]?.delta ?? {};
      if (typeof d.content === "string") onToken(d.content);
      const r = d.reasoning_content ?? d.reasoning;
      if (typeof r === "string") onReasoning(r);
    }
  }
  throw new LlmError("응답이 중단됨: [DONE] 없이 끝났습니다.", "cut");
}

/** JSON 한 덩어리 받기. 400이면 response_format을 빼고 한 번 더. */
/** 짧은 평문 응답 (검색어 번역용: 생각 끔, temperature 0) */
export async function textChat(e: Engine, prompt: string, maxTokens = 120, signal?: AbortSignal): Promise<string> {
  const res = await send(e, { temperature: 0, max_tokens: maxTokens, stream: false, chat_template_kwargs: { enable_thinking: false }, messages: [{ role: "user", content: prompt }] }, signal);
  const j = await res.json();
  return (j.choices?.[0]?.message?.content ?? "").trim();
}

export async function jsonChat(e: Engine, prompt: string, signal?: AbortSignal): Promise<{ content: string; finish: string }> {
  const base = { temperature: 0, max_tokens: 600, stream: false, chat_template_kwargs: { enable_thinking: false } };
  let res: Response;
  try {
    res = await send(e, { ...base, response_format: { type: "json_object" }, messages: [{ role: "user", content: prompt }] }, signal);
  } catch (err) {
    if (!(err instanceof LlmError) || err.kind !== "bad") throw err;
    res = await send(e, { ...base, messages: [{ role: "user", content: `${prompt}\n\nJSON 객체 하나로만 답하세요.` }] }, signal);
  }
  const j = await res.json();
  return { content: j.choices?.[0]?.message?.content ?? "", finish: j.choices?.[0]?.finish_reason ?? "" };
}
