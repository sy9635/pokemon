// GET /api/meta → 화면에서 쓸 장르·지역·세부 장르 목록(공연 수 포함), 수집 시각, 출처, LLM 사용 가능 여부

import { GENRES, PRICE_SLIDER_MAX, SUB_GENRES_BY_GENRE } from "@/lib/conditions";
import { loadData, todayIso } from "@/server/performances";

// 가격 분포 막대: 1만 원 단위 칸 (마지막 칸은 20만 원 이상). 공연 최저가 기준
const PRICE_BUCKET = 10000;

export function GET() {
  let data;
  try {
    data = loadData();
  } catch {
    return Response.json(
      { error: "공연 데이터가 없습니다. 먼저 `npm run collect`로 수집해 주세요." },
      { status: 503 },
    );
  }

  const count = <K,>(m: Map<K, number>, k: K) => m.set(k, (m.get(k) ?? 0) + 1);
  const genreCounts = new Map<string, number>();
  const areaCounts = new Map<string, number>();
  const subCounts = new Map<string, number>(); // "장르/세부장르"
  const priceHistogram = new Array(PRICE_SLIDER_MAX / PRICE_BUCKET + 1).fill(0);
  // 이미 끝난 공연은 세지 않는다 (버튼의 공연 수가 실제 검색 결과와 맞도록)
  const today = todayIso();
  const live = data.performances.filter((p) => !p.endDate || p.endDate >= today);
  for (const p of live) {
    if (p.priceMin != null) {
      priceHistogram[Math.min(Math.floor(p.priceMin / PRICE_BUCKET), priceHistogram.length - 1)]++;
    }
    count(genreCounts, p.genre);
    if (p.area) count(areaCounts, p.area);
    for (const g of p.subGenres ?? []) count(subCounts, `${p.genre}/${g}`);
  }

  const genres = GENRES.filter((g) => genreCounts.has(g)).map((name) => ({ name, count: genreCounts.get(name)! }));
  const areas = [...areaCounts.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));
  // 장르별 세부 장르: 정해 둔 순서대로, 분류된 공연이 있는 것만
  const subGenres = Object.fromEntries(
    GENRES.map((genre) => [
      genre,
      (SUB_GENRES_BY_GENRE[genre] ?? [])
        .filter((g) => subCounts.has(`${genre}/${g}`))
        .map((name) => ({ name, count: subCounts.get(`${genre}/${name}`)! })),
    ]),
  );

  return Response.json({
    source: `출처: ${data.source}`,
    collectedAt: data.collectedAt,
    total: live.length,
    genres,
    areas,
    subGenres,
    priceHistogram,
    priceBucket: PRICE_BUCKET,
    llmAvailable: Boolean(process.env.GEMINI_API_KEY),
  });
}
