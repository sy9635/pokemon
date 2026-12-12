// 서버 전용: 문장 → 검색 조건(LLM), 조건으로 공연 거르기, 추천 이유 작성(LLM)

import { Conditions, formatKm, GENRES, isoDate, SUB_GENRES_BY_GENRE, subGenresOf } from '@/lib/conditions';
import { geminiJson } from '@/server/gemini';
import { filterPerformances, Performance, withDistance } from '@/server/performances';

// ---------- 1) 문장 → 검색 조건 ----------

type Parsed = {
  genre: string; // "" = 전체
  area: string; // "" = 조건 없음
  minPrice: number; // 0 = 조건 없음
  maxPrice: number; // 0 = 조건 없음
  dateFrom: string; // "" = 조건 없음
  dateTo: string;
  dateLabel: string;
  subGenres: string[];
  query: string;
  nearby: 'keep' | 'on' | 'off'; // "내 주변/가까운" 요청 여부
};

export type ParseResult = {
  conditions: Conditions;
  wantsNearby: boolean; // 문장이 내 주변을 원하는데 아직 위치가 없으면 화면이 위치를 물어봐야 함
};

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

export async function parseConditions(text: string, current: Conditions, areas: string[]): Promise<ParseResult> {
  const now = new Date();
  const today = `${isoDate(now)} (${WEEKDAYS[now.getDay()]}요일)`;

  const system = `너는 공연 추천 서비스의 검색 조건 추출기다. 사용자의 한국어 문장을 검색 조건 JSON으로 바꾼다.
규칙:
- 현재 조건(JSON)이 함께 주어진다. "더 싼 걸로", "부산으로 바꿔줘", "주말에만"처럼 이어서 하는 요청이면 현재 조건을 바탕으로 필요한 부분만 바꾼다.
- 완전히 새로운 요청이면 현재 조건은 버리고 문장에 나온 조건만 쓴다. 문장과 현재 조건이 다르면 항상 문장을 따른다.
- area: 지역 목록 중 하나를 그대로 쓴다. "서울"→"서울특별시"처럼 맞춰 준다. 지역 조건이 없으면 "".
- minPrice/maxPrice: 원 단위 정수, 없으면 0. "5만원 이하"→max 50000, "10만원 이상"→min 100000, "3~5만원"→min 30000·max 50000,
  "5만원대"→min 50000·max 59999. "더 싼 걸로"면 maxPrice 를 현재의 약 70%로(현재 없으면 50000) 하고 minPrice 는 0.
- dateFrom/dateTo: YYYY-MM-DD. 오늘 날짜를 기준으로 "이번 주말", "다음 달", "크리스마스" 등을 계산한다. 없으면 "".
- dateLabel: 날짜 조건을 짧게 부르는 말(예: "이번 주말", "크리스마스", "12월"). 날짜 조건이 없으면 "".
- genre: "대중음악", "연극", "뮤지컬" 중 하나. 콘서트·가수·밴드·노래 공연이면 "대중음악", 연극·연극제·희곡이면 "연극", 뮤지컬이면 "뮤지컬".
  이어서 하는 요청이면 현재 genre 를 유지한다. 새 요청에서 장르를 알 수 없으면 "".
- subGenres: 고른 genre 의 세부 장르 목록에서만 고른다. 예: 대중음악 "힙합"→"힙합·랩", "밴드"→"인디·밴드", "아이돌"→"댄스·아이돌" /
  연극·뮤지컬 "웃긴"→"코미디", "무서운"→"공포", "아이와 볼"→"가족·아동", "사랑 이야기"→"로맨스". genre 가 ""이면 세부 장르도 []. 없으면 [].
- query: 특정 가수명이나 공연명이 나오면 그 이름만. 장르·지역·가격·날짜 표현은 넣지 않는다. 없으면 "".
- nearby: "내 주변", "근처", "가까운", "집 앞" 같은 말이 있으면 "on", "거리 상관없이"·"멀어도"면 "off", 언급이 없으면 "keep".
  (지명 근처, 예: "강남 근처"는 nearby 가 아니라 area 로 처리한다)`;

  const input = `오늘: ${today}
지역 목록: ${areas.join(', ')}
세부 장르 목록: ${GENRES.map((g) => `${g}(${SUB_GENRES_BY_GENRE[g].join(', ')})`).join(' / ')}
현재 조건: ${JSON.stringify({
    genre: current.genre ?? '',
    area: current.area ?? '',
    minPrice: current.minPrice ?? 0,
    maxPrice: current.maxPrice ?? 0,
    dateFrom: current.dateFrom ?? '',
    dateTo: current.dateTo ?? '',
    dateLabel: current.dateLabel ?? '',
    subGenres: current.subGenres,
    query: current.query,
    nearby: current.near ? `내 위치 반경 ${current.near.radiusKm}km` : '없음',
  })}
사용자 문장: ${text}`;

  const p = await geminiJson<Parsed>({
    system,
    input,
    schema: {
      type: 'object',
      properties: {
        genre: { type: 'string', enum: ['', ...GENRES] },
        area: { type: 'string', enum: ['', ...areas] },
        minPrice: { type: 'integer' },
        maxPrice: { type: 'integer' },
        dateFrom: { type: 'string' },
        dateTo: { type: 'string' },
        dateLabel: { type: 'string' },
        subGenres: { type: 'array', items: { type: 'string', enum: subGenresOf(null) } },
        query: { type: 'string' },
        nearby: { type: 'string', enum: ['keep', 'on', 'off'] },
      },
      required: [
        'genre',
        'area',
        'minPrice',
        'maxPrice',
        'dateFrom',
        'dateTo',
        'dateLabel',
        'subGenres',
        'query',
        'nearby',
      ],
    },
  });

  const validDate = (s: string) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s : null);
  const dateFrom = validDate(p.dateFrom);
  const dateTo = validDate(p.dateTo);
  // 목록에 없는 값은 버린다 (LLM 출력 검증). 세부 장르는 고른 장르에 속한 것만
  const genre = (GENRES as readonly string[]).includes(p.genre) ? p.genre : null;
  // 내 위치 조건: 끄라고 하면 끄고, 그 밖에는 지금 위치 조건을 유지한다 (위치는 화면이 기기에서 받아 옴)
  const near = p.nearby === 'off' ? null : current.near;
  const area = areas.includes(p.area) ? p.area : null;
  return {
    conditions: {
      genre,
      area: near ? null : area, // 내 주변으로 찾을 때는 시도 조건을 겹쳐 걸지 않는다
      minPrice: p.minPrice > 0 ? p.minPrice : null,
      maxPrice: p.maxPrice > 0 && p.maxPrice >= p.minPrice ? p.maxPrice : null,
      dateFrom,
      dateTo,
      dateLabel: dateFrom || dateTo ? p.dateLabel.trim() || null : null,
      subGenres: genre ? p.subGenres.filter((g) => subGenresOf(genre).includes(g)) : [],
      query: p.query.trim(),
      near,
    },
    wantsNearby: p.nearby === 'on' && !current.near,
  };
}

// ---------- 2) 조건으로 거르기 ----------

export function findPerformances(list: Performance[], c: Conditions): Performance[] {
  const results = filterPerformances(list, {
    genre: c.genre ?? undefined,
    q: c.query || undefined,
    area: c.area ?? undefined,
    minPrice: c.minPrice ?? undefined,
    maxPrice: c.maxPrice ?? undefined,
    from: c.dateFrom ?? undefined,
    to: c.dateTo ?? undefined,
    subGenres: c.subGenres,
    near: c.near ?? undefined,
  });
  // 내 주변으로 찾으면 가까운 순
  if (c.near) return withDistance(results, c.near);
  // 취향 점수: 세부 장르를 고른 경우 분류 확신이 높은 공연을 앞으로, 그다음은 가까운 날짜 순
  if (c.subGenres.length) {
    const score = (p: Performance) => (p.subGenreConfidence === 'high' ? 1 : 0);
    results.sort((a, b) => score(b) - score(a) || a.startDate.localeCompare(b.startDate));
  }
  return results;
}

// ---------- 3) 추천 이유 ----------

export async function writeReasons(
  text: string,
  c: Conditions,
  candidates: Performance[],
): Promise<Record<string, string>> {
  if (candidates.length === 0) return {};
  const system = `너는 공연 추천 서비스의 큐레이터다. 사용자의 요청과 조건, 후보 공연 목록을 받고 공연마다 "이 공연을 볼 만한 이유"를 한 문장(25~45자)으로 쓴다.
- 카드에 날짜·공연장·가격이 이미 보이므로 그 정보를 그대로 나열하지 않는다.
- 대신 사용자의 요청과 이 공연을 연결한다: 세부 장르의 분위기, 출연진, 공연명에서 드러나는 성격(단독 공연, 기념 공연, 페스티벌, 내한 등), 요청 가격 대비 저렴함 같은 점.
- 공연마다 문장을 다르게 시작한다. "~공연입니다"로 끝나는 밋밋한 문장을 피하고 "~해요" 체로 담백하게 쓴다.
- 후보 목록에 있는 정보와 널리 알려진 가수 정보만 쓴다. 수상 경력, 매진 여부 같은 사실을 지어내지 않는다.
- 반드시 주어진 id 를 그대로 돌려준다.`;

  const input = `사용자 요청: ${text || '(버튼으로만 조건을 고름)'}
조건: ${JSON.stringify(c)}
후보 공연:
${JSON.stringify(
  candidates.map((p) => ({
    id: p.id,
    공연명: p.title,
    장르: p.genre,
    세부장르: p.subGenres,
    아동공연: p.child || undefined,
    라이선스뮤지컬: p.musicalLicense || undefined,
    창작뮤지컬: p.musicalOriginal || undefined,
    출연진: p.castText || undefined,
    지역: p.area,
    공연장: p.venue,
    기간: `${p.startDate}~${p.endDate}`,
    가격: p.priceText,
    내한: p.visit || undefined,
    내위치에서거리: p.distanceKm != null ? formatKm(p.distanceKm) : undefined,
  })),
)}`;

  const r = await geminiJson<{ reasons: { id: string; reason: string }[] }>({
    system,
    input,
    schema: {
      type: 'object',
      properties: {
        reasons: {
          type: 'array',
          items: {
            type: 'object',
            properties: { id: { type: 'string' }, reason: { type: 'string' } },
            required: ['id', 'reason'],
          },
        },
      },
      required: ['reasons'],
    },
  });

  // 환각 방지: 후보에 있는 id 만 받아들인다
  const ids = new Set(candidates.map((p) => p.id));
  const out: Record<string, string> = {};
  for (const { id, reason } of r.reasons) if (ids.has(id) && reason.trim()) out[id] = reason.trim();
  return out;
}
