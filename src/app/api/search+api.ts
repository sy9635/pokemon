// POST /api/search
// body: { text?: string, conditions: Conditions, limit?: number }
// 1) text 가 있으면 LLM 이 현재 조건과 문장을 합쳐 새 조건을 만든다
// 2) 조건으로 공연을 거른다
// 3) 앞쪽 공연들의 추천 이유를 LLM 이 쓴다
// LLM 이 실패하면(키 없음, 무료 한도 초과, 서버 혼잡 등) 규칙 기반 해석으로 조건을 뽑고 추천 이유 없이 결과를 돌려준다.

import { Conditions, EMPTY_CONDITIONS } from '@/lib/conditions';
import { loadData } from '@/server/performances';
import { ruleParse } from '@/server/rule-parser';
import { findPerformances, parseConditions, writeReasons } from '@/server/search';

const REASON_COUNT = 8; // 추천 이유를 쓸 공연 수 (앞쪽부터)

export async function POST(request: Request) {
  const body = (await request.json().catch(() => ({}))) as {
    text?: string;
    conditions?: Partial<Conditions>;
    limit?: number;
    withReasons?: boolean; // '더 보기'처럼 조건이 그대로일 때는 false 로 보내 LLM 호출을 아낀다
    context?: string; // 버튼만 바꿨을 때 추천 이유에 참고할 직전 사용자 문장
  };
  const text = (body.text ?? '').trim().slice(0, 300);
  const limit = Math.min(Math.max(Number(body.limit) || 24, 0), 100);
  let conditions: Conditions = { ...EMPTY_CONDITIONS, ...body.conditions };

  let data;
  try {
    data = loadData();
  } catch {
    return Response.json({ error: '공연 데이터가 없습니다. 먼저 `npm run collect`로 수집해 주세요.' }, { status: 503 });
  }
  const areas = [...new Set(data.performances.map((p) => p.area).filter(Boolean))];

  // fallback: LLM 대신 규칙으로 문장을 해석했는지 (화면 안내용)
  const llm: { used: boolean; error: string | null; fallback?: 'rules' } = { used: false, error: null };

  // 1) 문장 → 조건
  let needLocation = false; // "내 주변"을 원하는데 위치가 없으면 화면이 위치를 받아 다시 검색한다
  if (text) {
    try {
      const parsed = await parseConditions(text, conditions, areas);
      conditions = parsed.conditions;
      needLocation = parsed.wantsNearby;
      llm.used = true;
    } catch (e) {
      llm.error = e instanceof Error ? e.message : String(e);
      llm.fallback = 'rules';
      conditions = ruleParse(text, conditions, areas); // LLM 없이: 규칙으로 지역·장르·가격·날짜를 찾는다
    }
  }

  // 2) 거르기
  const results = findPerformances(data.performances, conditions);
  const page = results.slice(0, limit);

  // 3) 추천 이유 (문장 해석이 실패했으면 다시 부르지 않는다)
  let reasons: Record<string, string> = {};
  if (body.withReasons !== false && !needLocation && !llm.error && page.length > 0) {
    try {
      const context = text || (body.context ?? '').trim().slice(0, 300);
      reasons = await writeReasons(context, conditions, page.slice(0, REASON_COUNT));
      llm.used = true;
    } catch (e) {
      llm.error = e instanceof Error ? e.message : String(e);
    }
  }

  return Response.json({
    source: `출처: ${data.source}`,
    conditions,
    total: results.length,
    performances: page,
    reasons,
    llm,
    needLocation,
  });
}
