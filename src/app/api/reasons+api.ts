// POST /api/reasons
// body: { ids: string[], conditions: Conditions, text?: string }
// 검색 결과 카드를 먼저 보여 준 뒤, 앞쪽 공연들의 추천 이유만 따로 받아 채운다 (기획서 4장 예외 화면).

import { Conditions, distanceKm, EMPTY_CONDITIONS } from '@/lib/conditions';
import { loadData } from '@/server/performances';
import { writeReasons } from '@/server/search';

const MAX_IDS = 8;

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    ids?: string[];
    conditions?: Partial<Conditions>;
    text?: string;
  };
  const conditions: Conditions = { ...EMPTY_CONDITIONS, ...body.conditions };
  const ids = (body.ids ?? []).slice(0, MAX_IDS);

  let data;
  try {
    data = loadData();
  } catch {
    return Response.json({ error: '공연 데이터가 없습니다.' }, { status: 503 });
  }

  // 환각 방지: 실제로 있는 공연만 후보로 넘긴다. 내 주변 검색이면 거리도 붙인다
  const byId = new Map(data.performances.map((p) => [p.id, p]));
  const near = conditions.near;
  const candidates = ids
    .map((id) => byId.get(id))
    .filter((p): p is NonNullable<typeof p> => !!p)
    .map((p) =>
      near && p.lat != null && p.lng != null ? { ...p, distanceKm: distanceKm(near.lat, near.lng, p.lat, p.lng) } : p,
    );

  try {
    const reasons = await writeReasons((body.text ?? '').trim().slice(0, 300), conditions, candidates);
    return Response.json({ reasons, error: null });
  } catch (e) {
    return Response.json({ reasons: {}, error: e instanceof Error ? e.message : String(e) });
  }
}
