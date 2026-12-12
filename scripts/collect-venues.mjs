// 공연장(공연시설) 좌표 수집 스크립트
// 실행: npm run venues   (npm run collect 끝에 자동으로 실행됨)
// - KOPIS 공연시설 상세 API(prfplc)로 위도·경도·주소를 받아 data/venues.json 에 저장 (이미 받은 시설은 건너뜀)
// - data/performances.json 의 공연마다 lat, lng, address 를 붙인다

import { existsSync, readFileSync, writeFileSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");
const KEY = process.env.KOPIS_API_KEY;
if (!KEY) {
  console.error("KOPIS_API_KEY가 없습니다. 프로젝트 루트의 .env 파일에 KOPIS_API_KEY=발급받은키 를 적어 주세요.");
  process.exit(1);
}

const DATA = "data/performances.json";
const VENUES = "data/venues.json";
// 공연시설 API는 동시에 여러 개를 보내면 빈 응답을 돌려줘서 2개씩, 간격을 두고 보낸다
const CONCURRENCY = 2;
const GAP_MS = 150;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const tag = (xml, name) => {
  const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? m[1].trim() : "";
};

const data = JSON.parse(readFileSync(DATA, "utf8"));
const venues = existsSync(VENUES) ? JSON.parse(readFileSync(VENUES, "utf8")) : {};
const ids = [...new Set(data.performances.map((p) => p.venueId).filter(Boolean))];
const todo = ids.filter((id) => !venues[id]?.name); // 이름이 비어 있으면(예전 빈 응답) 다시 받는다
console.log(`[공연장] 전체 ${ids.length}곳 · 새로 받을 곳 ${todo.length}곳`);

let done = 0;
let failed = 0;
const queue = [...todo];
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    while (queue.length) {
      const id = queue.shift();
      try {
        let db = "";
        for (let attempt = 1; attempt <= 3 && !tag(db, "fcltynm"); attempt++) {
          if (attempt > 1) await sleep(1000 * attempt);
          const res = await fetch(`http://www.kopis.or.kr/openApi/restful/prfplc/${id}?service=${KEY}`, {
            signal: AbortSignal.timeout(15000),
          });
          db = tag(await res.text(), "db");
        }
        if (!tag(db, "fcltynm")) throw new Error("빈 응답");
        await sleep(GAP_MS);
        const lat = Number(tag(db, "la"));
        const lng = Number(tag(db, "lo"));
        venues[id] = {
          name: tag(db, "fcltynm"),
          address: tag(db, "adres"),
          // 좌표가 비었거나 0이면 null (지도 계산에서 제외)
          lat: Number.isFinite(lat) && lat !== 0 ? lat : null,
          lng: Number.isFinite(lng) && lng !== 0 ? lng : null,
          parking: tag(db, "parkinglot") === "Y",
        };
      } catch {
        failed++;
      }
      done++;
      if (done % 100 === 0 || done === todo.length) console.log(`[공연장] ${done}/${todo.length}`);
    }
  }),
);
writeFileSync(VENUES, JSON.stringify(venues, null, 2));

// 공연에 좌표 붙이기
let withCoords = 0;
for (const p of data.performances) {
  const v = venues[p.venueId];
  p.lat = v?.lat ?? null;
  p.lng = v?.lng ?? null;
  p.address = v?.address ?? "";
  if (p.lat != null) withCoords++;
}
writeFileSync(DATA, JSON.stringify(data, null, 2));
console.log(`\n좌표가 있는 공연 ${withCoords}/${data.performances.length}건 (실패한 공연장 ${failed}곳)`);
