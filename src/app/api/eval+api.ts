// 세부 장르 분류 정확도 평가 API (기획서 8장)
// GET  /api/eval            → 평가할 공연 50건(LLM 분류는 숨김), 사람이 고른 장르, 진행 상황
// GET  /api/eval?result=1   → 위 내용 + LLM 분류 + 정확도 (다 고른 뒤에 봄)
// POST /api/eval  { id, genres: string[], unsure: boolean }  → 사람 분류 저장 (genres 가 null 이면 삭제)

import { SUB_GENRES_BY_GENRE } from '@/lib/conditions';
import { evaluate, labelSource, loadLabels, loadSuggestions, sample, saveLabel } from '@/server/eval';

// 정확도 평가는 대중음악 공연 50건으로 한다
const SUB_GENRES = SUB_GENRES_BY_GENRE['대중음악'];

export function GET(request: Request) {
  const reveal = new URL(request.url).searchParams.get('result') === '1';
  let items;
  try {
    items = sample();
  } catch {
    return Response.json({ error: '공연 데이터가 없습니다. 먼저 `npm run collect`로 수집해 주세요.' }, { status: 503 });
  }
  const labels = loadLabels();
  const suggestions = loadSuggestions();
  const done = items.filter((p) => labels[p.id]).length;

  return Response.json({
    genres: SUB_GENRES,
    progress: { done, total: items.length },
    items: items.map((p) => ({
      id: p.id,
      title: p.title,
      poster: p.poster,
      castText: p.castText,
      synopsis: p.synopsis,
      venue: p.venue,
      area: p.area,
      startDate: p.startDate,
      endDate: p.endDate,
      booking: p.bookings[0]?.url ?? null,
      label: labels[p.id] ?? null,
      suggestion: suggestions[p.id] ?? null, // Claude 제안 (Gemini 분류 아님)
      // 사람이 먼저 고르도록, 결과 보기 전에는 LLM 분류를 보내지 않는다 (블라인드 평가)
      ...(reveal ? { llm: p.subGenres, confidence: p.subGenreConfidence ?? 'high' } : {}),
    })),
    result: reveal ? evaluate(items, labels) : null,
  });
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as {
    id?: string;
    genres?: string[] | null;
    unsure?: boolean;
  } | null;
  if (!body?.id) return Response.json({ error: 'id 가 필요합니다.' }, { status: 400 });
  const ids = new Set(sample().map((p) => p.id));
  if (!ids.has(body.id)) return Response.json({ error: '평가 대상이 아닌 공연입니다.' }, { status: 400 });

  if (body.genres === null) {
    saveLabel(body.id, null);
  } else {
    const genres = (body.genres ?? []).filter((g) => SUB_GENRES.includes(g)).slice(0, 2);
    const unsure = !!body.unsure;
    saveLabel(body.id, {
      genres,
      unsure,
      at: new Date().toISOString(),
      source: labelSource(genres, unsure, loadSuggestions()[body.id]),
    });
  }
  return Response.json({ ok: true });
}
