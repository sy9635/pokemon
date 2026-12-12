// 확신 낮은 공연을 포스터·소개 이미지까지 보고 다시 분류하는 스크립트 (Gemini 이미지 이해)
// 실행: npm run reclassify:images           (확신 낮음 중 아직 이미지 분류 안 한 공연)
//       npm run reclassify:images -- --limit 8   (시험용으로 일부만)
// 결과: data/performances.json 의 subGenres 를 갱신하고, 텍스트만으로 분류한 값은 subGenresText 에 남긴다.

import { existsSync, readFileSync, writeFileSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");
const KEY = process.env.GEMINI_API_KEY;
if (!KEY) {
  console.error("GEMINI_API_KEY가 없습니다. .env 에 GEMINI_API_KEY=발급받은키 를 적어 주세요.");
  process.exit(1);
}
const MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const FALLBACK_MODEL = process.env.GEMINI_FALLBACK_MODEL || "gemini-3.1-flash-lite";
const BATCH = 4; // 한 번에 보낼 공연 수 (공연당 이미지 최대 2장)
const IMAGES_PER_SHOW = 2;
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const DELAY_MS = 4000;
const DATA = "data/performances.json";
const SUB_GENRES = JSON.parse(readFileSync("src/lib/sub-genres.json", "utf8"));

const limitArg = process.argv.indexOf("--limit");
const LIMIT = limitArg > -1 ? Number(process.argv[limitArg + 1]) : Infinity;

const data = JSON.parse(readFileSync(DATA, "utf8"));
const todo = data.performances
  .filter((p) => SUB_GENRES[p.genre] && p.subGenreConfidence === "low" && !p.subGenreImageAt)
  .slice(0, LIMIT);
console.log(`[이미지 분류] 대상 ${todo.length}건 · 모델 ${MODEL}`);

const MIME = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
const extOf = (u) => (u.split("?")[0].split(".").pop() || "").toLowerCase();

// 이미지를 내려받아 base64 로 넣는다 (KOPIS 이미지는 http 주소라 URL 로 넘기지 않음). GIF 는 Gemini 가 지원하지 않아 건너뜀.
async function loadImages(p) {
  const urls = [p.poster, ...p.introImages].filter((u) => u && MIME[extOf(u)]).slice(0, IMAGES_PER_SHOW);
  const out = [];
  for (const url of urls) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length > MAX_IMAGE_BYTES) continue;
      out.push({ type: "image", data: buf.toString("base64"), mime_type: MIME[extOf(url)] });
    } catch {
      // 못 받은 이미지는 빼고 진행
    }
  }
  return out;
}

const systemFor = (genre) => `너는 한국 ${genre} 공연의 세부 장르를 분류하는 도우미다.
공연 정보(텍스트)와 함께 포스터·소개 이미지가 주어진다. 이미지 속 글자(장르 표기, 곡명, 줄거리·소개 문구), 출연자 모습과 악기, 분위기를 근거로
각 공연에 가장 잘 맞는 세부 장르를 1~2개 고른다.
- 반드시 주어진 세부 장르 목록에서만 고른다.
- 이미지와 텍스트에서 장르를 뒷받침하는 근거를 evidence 에 짧게 적는다(30자 이내, 한국어).
- 근거가 분명하면 confidence 를 "high", 여전히 추측에 가까우면 "low" 로 한다.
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
          evidence: { type: "string" },
        },
        required: ["id", "subGenres", "confidence", "evidence"],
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

async function classify(genre, input, model) {
  const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": KEY, "Api-Revision": "2026-05-20" },
    body: JSON.stringify({
      model,
      system_instruction: systemFor(genre),
      input,
      store: false,
      response_format: { type: "text", mime_type: "application/json", schema: schemaFor(genre) },
    }),
    signal: AbortSignal.timeout(90000),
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
let changed = 0;
let upgraded = 0;
let stopped = false;

// 한 묶음에는 같은 장르의 공연만 넣는다
const batches = [];
for (const genre of Object.keys(SUB_GENRES)) {
  const list = todo.filter((p) => p.genre === genre);
  for (let i = 0; i < list.length; i += BATCH) batches.push({ genre, shows: list.slice(i, i + BATCH) });
}

for (let i = 0; i < batches.length && !stopped; i++) {
  const { genre, shows: batch } = batches[i];

  // 공연마다 [설명 텍스트, 이미지들] 순서로 이어 붙인다
  const input = [{ type: "text", text: `세부 장르 목록: ${SUB_GENRES[genre].join(", ")}\n아래 공연들을 분류해 줘.` }];
  for (const p of batch) {
    input.push({
      type: "text",
      text: `\n[공연 id: ${p.id}] ${JSON.stringify({
        공연명: p.title,
        출연진: p.castText || "(정보 없음)",
        공연장: p.venue,
        내한공연: p.visit,
        아동공연: p.child || undefined,
        소개: p.synopsis ? p.synopsis.slice(0, 300) : "(정보 없음)",
      })}\n이 공연의 이미지:`,
    });
    const images = await loadImages(p);
    if (images.length === 0) input.push({ type: "text", text: "(이미지 없음)" });
    input.push(...images);
  }

  let results;
  for (let attempt = 1; ; attempt++) {
    const model = attempt % 2 === 1 ? MODEL : FALLBACK_MODEL;
    try {
      results = await classify(genre, input, model);
      break;
    } catch (e) {
      const retryable = e.status === 429 || e.status >= 500 || e instanceof SyntaxError || e.name === "TimeoutError";
      if (retryable && attempt < 6) {
        const wait = Math.min(15000 * attempt, 60000);
        console.log(`  다시 시도 (${model}, ${attempt}/5): ${String(e.message).slice(0, 70)}`);
        await sleep(wait);
        continue;
      }
      console.error(`\n[중단] ${e.message}\n잠시 뒤 다시 실행하면 이어서 합니다.`);
      process.exitCode = 1;
      stopped = true;
      break;
    }
  }
  if (!results) break;

  const byId = new Map(batch.map((p) => [p.id, p]));
  for (const r of results) {
    const p = byId.get(r.id);
    if (!p) continue; // 환각 방지
    const genres = r.subGenres.filter((g) => SUB_GENRES[genre].includes(g));
    if (!genres.length) continue;
    p.subGenresText ??= p.subGenres; // 텍스트만으로 분류한 값 보관
    if (genres.join() !== p.subGenres.join()) changed++;
    if (r.confidence === "high") upgraded++;
    p.subGenres = genres;
    p.subGenreConfidence = r.confidence;
    p.subGenreEvidence = r.evidence;
    p.subGenreSource = "image";
    p.subGenreImageAt = new Date().toISOString();
  }
  writeFileSync(DATA, JSON.stringify(data, null, 2));
  console.log(`[이미지 분류] ${genre} 묶음 ${i + 1}/${batches.length}`);
  if (i + 1 < batches.length) await sleep(DELAY_MS);
}

console.log(`\n완료: 장르가 바뀐 공연 ${changed}건 · 확신 높음으로 올라간 공연 ${upgraded}건`);
