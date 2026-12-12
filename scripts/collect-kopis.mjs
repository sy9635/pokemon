// KOPIS 공연 데이터 수집 스크립트
// 실행: npm run collect            (기본: 오늘부터 2개월)
//       npm run collect -- --months 3
// 결과: data/performances.json
// 준비: 프로젝트 루트의 .env 에 KOPIS_API_KEY=발급받은키

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");
const KEY = process.env.KOPIS_API_KEY;
if (!KEY) {
  console.error("KOPIS_API_KEY가 없습니다. 프로젝트 루트의 .env 파일에 KOPIS_API_KEY=발급받은키 를 적어 주세요.");
  process.exit(1);
}

const BASE = "http://www.kopis.or.kr/openApi/restful";
// 수집할 장르코드 (KOPIS 공통코드): 대중음악 CCCD, 연극 AAAA, 뮤지컬 GGGA
const GENRE_CODES = (process.env.KOPIS_GENRES || "CCCD,AAAA,GGGA").split(",");
const ROWS = 100; // KOPIS 최대
const WINDOW_DAYS = 31; // KOPIS 최대 조회 기간
const CONCURRENCY = 5; // 상세 조회 동시 요청 수

const monthsArg = process.argv.indexOf("--months");
const MONTHS = monthsArg > -1 ? Number(process.argv[monthsArg + 1]) : 2;

// ---------- 유틸 ----------
const DAY = 24 * 60 * 60 * 1000;
const ymd = (d) => d.toISOString().slice(0, 10).replaceAll("-", "");
const dotToIso = (s) => (s ? s.replaceAll(".", "-") : ""); // 2026.11.20 → 2026-11-20

const unescapeXml = (s) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? unescapeXml(m[1]).trim() : "";
};
const tags = (xml, name) =>
  [...xml.matchAll(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`, "g"))].map((m) => unescapeXml(m[1]).trim());

// "스탠딩 143,000원, 지정석 99,000원" → { min: 99000, max: 143000 }
// "전석 무료" → { min: 0, max: 0 }
export function parsePrice(text) {
  if (!text) return { min: null, max: null };
  const amounts = [...text.matchAll(/(\d{1,3}(?:,\d{3})+|\d+)\s*원/g)].map((m) => Number(m[1].replaceAll(",", "")));
  if (/무료/.test(text)) amounts.push(0);
  if (amounts.length === 0) return { min: null, max: null };
  return { min: Math.min(...amounts), max: Math.max(...amounts) };
}

// "박찬민, 김OO 등" → ["박찬민", "김OO"]
const splitCast = (text) =>
  text
    .split(/[,、/]/)
    .map((s) => s.replace(/\s*등$/, "").trim())
    .filter(Boolean);

async function get(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const res = await fetch(url);
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (text.includes("<returncode>")) throw new Error(`KOPIS 오류: ${tag(text, "errmsg") || text.slice(0, 200)}`);
      return text;
    } catch (e) {
      if (i >= tries) throw e;
      await new Promise((r) => setTimeout(r, 1000 * i));
    }
  }
}

// ---------- 1) 목록 수집 (31일 단위 × 페이지 넘기기) ----------
const ids = new Map(); // mt20id → 목록 정보
const start = new Date();
for (const code of GENRE_CODES) {
  for (let w = 0; w * WINDOW_DAYS < MONTHS * 30; w++) {
    const from = new Date(start.getTime() + w * WINDOW_DAYS * DAY);
    const to = new Date(from.getTime() + (WINDOW_DAYS - 1) * DAY);
    for (let page = 1; ; page++) {
      const xml = await get(
        `${BASE}/pblprfr?service=${KEY}&stdate=${ymd(from)}&eddate=${ymd(to)}&cpage=${page}&rows=${ROWS}&shcate=${code}`,
      );
      const rows = tags(xml, "db");
      for (const db of rows) {
        const id = tag(db, "mt20id");
        if (id && !ids.has(id)) ids.set(id, { prfstate: tag(db, "prfstate") });
      }
      if (rows.length < ROWS) {
        console.log(`[목록] ${code} ${ymd(from)}~${ymd(to)} ${page}페이지까지 · 누적 ${ids.size}건`);
        break;
      }
    }
  }
}

// 이미 끝난 공연은 제외
const targets = [...ids.entries()].filter(([, v]) => v.prfstate !== "공연완료").map(([id]) => id);

// ---------- 2) 상세 수집 ----------
const performances = [];
const failed = [];
let done = 0;

async function fetchDetail(id) {
  const db = tag(await get(`${BASE}/pblprfr/${id}?service=${KEY}`), "db");
  const priceText = tag(db, "pcseguidance");
  const castText = tag(db, "prfcast");
  return {
    id: tag(db, "mt20id"),
    title: tag(db, "prfnm"),
    genre: tag(db, "genrenm"),
    subGenres: [], // 세부 장르는 LLM 분류 단계에서 채움
    startDate: dotToIso(tag(db, "prfpdfrom")),
    endDate: dotToIso(tag(db, "prfpdto")),
    state: tag(db, "prfstate"),
    venue: tag(db, "fcltynm"),
    venueId: tag(db, "mt10id"),
    area: tag(db, "area"),
    cast: splitCast(castText),
    castText,
    priceText,
    priceMin: parsePrice(priceText).min,
    priceMax: parsePrice(priceText).max,
    poster: tag(db, "poster"),
    introImages: tags(db, "styurl"),
    synopsis: tag(db, "sty"),
    schedule: tag(db, "dtguidance"),
    runtime: tag(db, "prfruntime"),
    age: tag(db, "prfage"),
    visit: tag(db, "visit") === "Y", // 내한 공연
    festival: tag(db, "festival") === "Y",
    child: tag(db, "child") === "Y", // 아동 공연
    musicalLicense: tag(db, "musicallicense") === "Y", // 라이선스 뮤지컬
    musicalOriginal: tag(db, "musicalcreate") === "Y", // 창작 뮤지컬
    bookings: tags(db, "relate")
      .map((r) => ({ name: tag(r, "relatenm"), url: tag(r, "relateurl") }))
      .filter((b) => b.url),
    updatedAt: tag(db, "updatedate"),
  };
}

const queue = [...targets];
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    while (queue.length) {
      const id = queue.shift();
      try {
        performances.push(await fetchDetail(id));
      } catch (e) {
        failed.push({ id, error: String(e.message || e) });
      }
      done++;
      if (done % 50 === 0 || done === targets.length) console.log(`[상세] ${done}/${targets.length}`);
    }
  }),
);

// 이전에 분류해 둔 세부 장르는 이어받는다 (다시 수집해도 LLM 분류를 반복하지 않도록)
if (existsSync("data/performances.json")) {
  try {
    const prev = JSON.parse(readFileSync("data/performances.json", "utf8"));
    const old = new Map(prev.performances.map((p) => [p.id, p]));
    // 정확도 평가용 공연은 끝나서 목록에서 빠져도 남겨 둔다 (끝난 공연은 검색 결과에는 나오지 않음)
    if (existsSync("data/eval-sample.json")) {
      const have = new Set(performances.map((p) => p.id));
      for (const id of JSON.parse(readFileSync("data/eval-sample.json", "utf8"))) {
        if (!have.has(id) && old.has(id)) performances.push(old.get(id));
      }
    }
    for (const p of performances) {
      const o = old.get(p.id);
      if (!o?.subGenresAt) continue;
      // 분류 관련 필드는 모두 이어받는다 (텍스트 분류, 이미지 재분류 결과와 근거)
      for (const k of Object.keys(o)) if (k.startsWith("subGenre")) p[k] = o[k];
    }
  } catch {
    // 이전 파일이 깨져 있으면 무시
  }
}

performances.sort((a, b) => a.startDate.localeCompare(b.startDate) || a.title.localeCompare(b.title));

// ---------- 3) 저장 ----------
mkdirSync("data", { recursive: true });
writeFileSync(
  "data/performances.json",
  JSON.stringify(
    {
      source: "(재)예술경영지원센터 공연예술통합전산망(www.kopis.or.kr)",
      collectedAt: new Date().toISOString(),
      genreCodes: GENRE_CODES,
      months: MONTHS,
      count: performances.length,
      performances,
    },
    null,
    2,
  ),
);

const pct = (n) => `${n}/${performances.length} (${Math.round((n / (performances.length || 1)) * 100)}%)`;
console.log(`\n저장: data/performances.json · ${performances.length}건 (실패 ${failed.length}건)`);
console.log(`  가격 숫자 추출 성공: ${pct(performances.filter((p) => p.priceMin !== null).length)}`);
console.log(`  출연진 있음:         ${pct(performances.filter((p) => p.cast.length).length)}`);
console.log(`  줄거리 있음:         ${pct(performances.filter((p) => p.synopsis).length)}`);
console.log(`  예매처 있음:         ${pct(performances.filter((p) => p.bookings.length).length)}`);
const noPrice = performances.filter((p) => p.priceMin === null).slice(0, 5);
if (noPrice.length) console.log(`  가격 추출 실패 예시: ${noPrice.map((p) => JSON.stringify(p.priceText)).join(", ")}`);
if (failed.length) console.log(`  실패 예시: ${failed.slice(0, 3).map((f) => `${f.id} ${f.error}`).join(" / ")}`);
