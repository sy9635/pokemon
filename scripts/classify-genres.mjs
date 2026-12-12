// 세부 장르 분류 스크립트 (Gemini)
// 실행: npm run classify               (아직 분류 안 된 공연만)
//       npm run classify -- --all      (전부 다시 분류)
// 결과: data/performances.json 의 각 공연 subGenres 를 채운다. 한 묶음 끝날 때마다 저장하므로
//       중간에 멈추거나 무료 한도에 걸려도 다시 실행하면 이어서 한다.

import { existsSync, readFileSync, writeFileSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");
const KEY = process.env.GEMINI_API_KEY;
if (!KEY) {
  console.error("GEMINI_API_KEY가 없습니다. 프로젝트 루트의 .env 에 GEMINI_API_KEY=발급받은키 를 적어 주세요.");
  process.exit(1);
}
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
// 기본 모델이 붐빌 때(503) 대신 쓸 모델
const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || "gemini-3.1-flash-lite";
const BATCH = 25; // 한 번에 분류할 공연 수 (무료 한도 안에서 호출 횟수를 줄이기 위해 묶어서 보냄)
const DELAY_MS = 5000; // 호출 사이 간격 (분당 요청 수 제한 대비)
const DATA = "data/performances.json";
// 장르(대중음악·연극·뮤지컬)별 세부 장르 목록
const SUB_GENRES = JSON.parse(readFileSync("src/lib/sub-genres.json", "utf8"));

const data = JSON.parse(readFileSync(DATA, "utf8"));
const all = process.argv.includes("--all");
const todo = data.performances.filter((p) => SUB_GENRES[p.genre] && (all || !p.subGenresAt));
console.log(`[분류] 대상 ${todo.length}건 / 전체 ${data.performances.length}건 · 모델 ${MODEL}`);

// 한 묶음에는 같은 장르의 공연만 넣는다 (장르마다 세부 장르 목록이 다르므로)
const batches = [];
for (const genre of Object.keys(SUB_GENRES)) {
  const list = todo.filter((p) => p.genre === genre);
  for (let i = 0; i < list.length; i += BATCH) batches.push({ genre, shows: list.slice(i, i + BATCH) });
}

const HINTS = {
  대중음악: "- 출연 가수를 알고 있으면 그 가수의 주 장르를 우선한다.",
  연극: `- 작품의 이야기 성격(웃음, 사랑, 긴장감 등)으로 고른다. 널리 알려진 작품이면 알려진 내용을 우선한다.
- 어린이·가족 대상(아동 공연 표시, 어린이극, 인형극 등)이면 "가족·아동"을 고른다.
- 셰익스피어, 체호프 같은 고전 희곡이나 해외 작품을 옮긴 공연이면 "고전·번역극"을 고른다.`,
  뮤지컬: `- 작품의 이야기 성격으로 고른다. 널리 알려진 작품이면 알려진 내용을 우선한다.
- 기존 대중가요로 만든 작품이면 "주크박스"를 고른다.
- 어린이·가족 대상(아동 공연 표시, 키즈 뮤지컬 등)이면 "가족·아동"을 고른다.`,
};

const systemFor = (genre) => `너는 한국 ${genre} 공연의 세부 장르를 분류하는 도우미다.
공연명, 출연진, 공연장, 소개 글을 보고 각 공연에 가장 잘 맞는 세부 장르를 1~2개 고른다.
- 반드시 주어진 세부 장르 목록에서만 고른다.
${HINTS[genre] ?? ""}
- 근거가 부족해 추측에 가까우면 confidence 를 "low" 로 한다.
- 판단할 근거가 전혀 없으면 ["기타"] 와 "low" 를 준다.
- 입력에 있는 id 를 그대로 돌려준다.`;

const schemaFor = (genre) => ({
  type: "object",
  properties: {
    results: {
      type: "array",
      items: {
        type: "object",
        properties: {
          id: { type: "string" },
          subGenres: { type: "array", items: { type: "string", enum: SUB_GENRES[genre] }, minItems: 1, maxItems: 2 },
          confidence: { type: "string", enum: ["high", "low"] },
        },
        required: ["id", "subGenres", "confidence"],
      },
    },
  },
  required: ["results"],
});

function extractOutputText(body) {
  if (typeof body?.output_text === "string") return body.output_text;
  const texts = [];
  const walk = (node, inOutput) => {
    if (Array.isArray(node)) return node.forEach((n) => walk(n, inOutput));
    if (!node || typeof node !== "object") return;
    const isOutput = inOutput || node.type === "model_output" || node.type === "output_text";
    if (isOutput && typeof node.text === "string") texts.push(node.text);
    for (const [k, v] of Object.entries(node)) if (k !== "text") walk(v, isOutput);
  };
  walk(body?.steps ?? body?.outputs ?? body, false);
  return texts.join("");
}

async function classify({ genre, shows: batch }, model) {
  const input = JSON.stringify(
    batch.map((p) => ({
      id: p.id,
      공연명: p.title,
      출연진: p.castText || "(정보 없음)",
      공연장: p.venue,
      내한공연: p.visit,
      아동공연: p.child || undefined,
      라이선스뮤지컬: p.musicalLicense || undefined,
      창작뮤지컬: p.musicalOriginal || undefined,
      소개: p.synopsis ? p.synopsis.slice(0, 300) : "(정보 없음)",
    })),
  );
  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": KEY, "Api-Revision": "2026-05-20" },
    body: JSON.stringify({
      model,
      system_instruction: systemFor(genre),
      input: `세부 장르 목록: ${SUB_GENRES[genre].join(", ")}\n\n공연 목록(JSON):\n${input}`,
      store: false,
      response_format: { type: "text", mime_type: "application/json", schema: schemaFor(genre) },
    }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(body?.error?.message ?? `HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return JSON.parse(extractOutputText(body)).results;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let done = 0;
for (let i = 0; i < batches.length; i++) {
  const batch = batches[i];
  let results;
  for (let attempt = 1; ; attempt++) {
    // 홀수 번째 시도는 기본 모델, 짝수 번째는 대체 모델
    const model = attempt % 2 === 1 ? MODEL : FALLBACK_MODEL;
    try {
      results = await classify(batch, model);
      break;
    } catch (e) {
      const retryable = e.status === 429 || e.status >= 500 || e instanceof SyntaxError;
      if (retryable && attempt < 6) {
        const wait = Math.min(15000 * attempt, 60000);
        const why = e.status === 429 ? "요청 한도" : e.status >= 500 ? "서버 혼잡" : "응답 형식 오류";
        console.log(`  ${why}(${model}) → ${wait / 1000}초 뒤 다시 시도 (${attempt}/5) ${String(e.message).slice(0, 60)}`);
        await sleep(wait);
        continue;
      }
      console.error(`\n[중단] ${e.message}`);
      console.error("잠시 뒤(또는 무료 한도가 초기화되는 내일) `npm run classify` 를 다시 실행하면 이어서 분류합니다.");
      process.exitCode = 1;
      break;
    }
  }
  if (!results) break;

  // 환각 방지: 보낸 공연 id 와 목록에 있는 장르만 받아들인다
  const byId = new Map(batch.shows.map((p) => [p.id, p]));
  for (const r of results) {
    const p = byId.get(r.id);
    if (!p) continue;
    const genres = r.subGenres.filter((g) => SUB_GENRES[batch.genre].includes(g));
    p.subGenres = genres.length ? genres : ["기타"];
    p.subGenreConfidence = r.confidence;
    p.subGenresAt = new Date().toISOString();
    done++;
  }
  writeFileSync(DATA, JSON.stringify(data, null, 2));
  console.log(`[분류] ${batch.genre} 묶음 ${i + 1}/${batches.length} (응답 ${results.length}건)`);
  if (i + 1 < batches.length) await sleep(DELAY_MS);
}

// 요약
const counts = {};
for (const p of data.performances) for (const g of p.subGenres ?? []) counts[`${p.genre}/${g}`] = (counts[`${p.genre}/${g}`] ?? 0) + 1;
const low = data.performances.filter((p) => p.subGenreConfidence === "low").length;
console.log(`\n완료: 이번에 ${done}건 분류 · 확신 낮음 ${low}건`);
console.log(Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([g, n]) => `${g} ${n}`).join(" · "));
