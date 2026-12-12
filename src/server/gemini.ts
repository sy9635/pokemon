/// <reference types="node" />
// 서버 전용: Gemini API(Interactions API) 호출. API 키는 서버에서만 읽는다.
// 문서: https://ai.google.dev/gemini-api/docs/interactions , /structured-output

export const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
// 기본 모델이 붐비거나(503) 한도에 걸리면(429) 한 번 대신 써 볼 모델
export const GEMINI_FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || 'gemini-3.1-flash-lite';
const ENDPOINT = 'https://generativelanguage.googleapis.com/v1beta/interactions';

export class GeminiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

// 응답 JSON 안에서 모델이 출력한 텍스트를 찾는다.
export function extractOutputText(body: unknown): string {
  const b = body as Record<string, unknown>;
  if (typeof b?.output_text === 'string') return b.output_text;
  const texts: string[] = [];
  const walk = (node: unknown, inOutput: boolean) => {
    if (Array.isArray(node)) return node.forEach((n) => walk(n, inOutput));
    if (!node || typeof node !== 'object') return;
    const o = node as Record<string, unknown>;
    const isOutput = inOutput || o.type === 'model_output' || o.type === 'output_text';
    if (isOutput && typeof o.text === 'string') texts.push(o.text);
    for (const [k, v] of Object.entries(o)) {
      if (k === 'text') continue;
      walk(v, isOutput);
    }
  };
  walk(b?.steps ?? b?.outputs ?? b, false);
  return texts.join('');
}

type JsonRequest = {
  system: string;
  input: string;
  schema: object;
  timeoutMs?: number;
};

// 지정한 JSON Schema 에 맞는 JSON 응답을 받는다. 일시적인 오류면 대체 모델로 한 번 더 시도한다.
// 시간 초과(응답 없음)도 붐빔으로 보고 대체 모델로 넘어간다.
export async function geminiJson<T>(opts: JsonRequest): Promise<T> {
  try {
    return await callGemini<T>(GEMINI_MODEL, opts);
  } catch (e) {
    const timedOut = e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError');
    const retryable = timedOut || (e instanceof GeminiError && (e.status === 429 || e.status >= 500));
    if (!retryable || GEMINI_FALLBACK_MODEL === GEMINI_MODEL) throw e;
    return await callGemini<T>(GEMINI_FALLBACK_MODEL, opts);
  }
}

async function callGemini<T>(model: string, opts: JsonRequest): Promise<T> {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new GeminiError('GEMINI_API_KEY가 설정되지 않았습니다.', 500);

  const res = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': key,
      'Api-Revision': '2026-05-20',
    },
    body: JSON.stringify({
      model,
      system_instruction: opts.system,
      input: opts.input,
      store: false, // 대화 상태를 서버에 저장하지 않음
      response_format: { type: 'text', mime_type: 'application/json', schema: opts.schema },
    }),
    // 8초 안에 답이 없으면 포기하고 대체 모델로 (사용자를 오래 기다리게 하지 않기 위해)
    signal: AbortSignal.timeout(opts.timeoutMs ?? 8000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const msg = (body as { error?: { message?: string } } | null)?.error?.message ?? `HTTP ${res.status}`;
    throw new GeminiError(msg, res.status);
  }
  const text = extractOutputText(body);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new GeminiError(`Gemini 응답을 JSON으로 읽지 못했습니다: ${text.slice(0, 200)}`, 502);
  }
}
