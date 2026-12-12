// GET /api/performances?q=&area=&maxPrice=&from=&to=&subGenre=&limit=
// 예: /api/performances?area=서울특별시&maxPrice=50000&from=2026-12-01&to=2026-12-31&subGenre=힙합·랩
// (LLM 없이 조건만으로 거르는 API. 화면은 /api/search 를 쓰고, 이 API는 확인·디버깅용)

import { filterPerformances, loadData, withDistance } from "@/server/performances";

export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const num = (key: string) => {
    const v = params.get(key);
    return v != null && v !== "" && !Number.isNaN(Number(v)) ? Number(v) : undefined;
  };

  let data;
  try {
    data = loadData();
  } catch {
    return Response.json(
      { error: "공연 데이터가 없습니다. 먼저 `npm run collect`로 수집해 주세요." },
      { status: 503 },
    );
  }

  const lat = num("lat");
  const lng = num("lng");
  const radiusKm = num("radiusKm");
  const near = lat != null && lng != null && radiusKm != null ? { lat, lng, radiusKm } : undefined;

  const filtered = filterPerformances(data.performances, {
    near,
    genre: params.get("genre") ?? undefined,
    q: params.get("q") ?? undefined,
    area: params.get("area") ?? undefined,
    minPrice: num("minPrice"),
    maxPrice: num("maxPrice"),
    from: params.get("from") ?? undefined,
    to: params.get("to") ?? undefined,
    subGenres: params.getAll("subGenre"),
  });
  const results = near ? withDistance(filtered, near) : filtered;
  const limit = Math.min(num("limit") ?? 20, 100);

  return Response.json({
    source: `출처: ${data.source}`,
    collectedAt: data.collectedAt,
    total: results.length,
    performances: results.slice(0, limit),
  });
}
