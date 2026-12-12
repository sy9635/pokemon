// 서버 전용: Gemini 가 응답하지 않을 때 쓰는 규칙 기반 문장 해석 (예비 장치)
// LLM 만큼 똑똑하지는 않지만, 자주 쓰는 표현(지역·장르·가격·날짜)을 직접 찾아 검색 조건으로 바꾼다.
// 아무 조건도 찾지 못하면 문장 전체를 가수·공연명 검색어로 쓴다.

import { Conditions, datePreset, isoDate, subGenresOf } from '@/lib/conditions';

// 문장에 나올 수 있는 지역 이름 → KOPIS 시도 이름의 앞부분
const AREA_WORDS: [RegExp, string][] = [
  [/서울/, '서울'],
  [/경기|수원|성남|고양|용인|부천|안산|안양|일산|분당/, '경기'],
  [/인천/, '인천'],
  [/부산/, '부산'],
  [/대구/, '대구'],
  [/광주/, '전남광주'],
  [/대전/, '대전'],
  [/울산/, '울산'],
  [/세종/, '세종'],
  [/강원|춘천|강릉|원주/, '강원'],
  [/충북|충청북도|청주/, '충청북'],
  [/충남|충청남도|천안/, '충청남'],
  [/전북|전라북도|전주/, '전북'],
  [/경북|경상북도|포항|경주|안동/, '경상북'],
  [/경남|경상남도|창원|김해|진주/, '경상남'],
  [/제주/, '제주'],
];

// 세부 장르를 가리키는 말 (장르별)
const SUB_WORDS: [RegExp, string, string][] = [
  [/발라드/, '대중음악', '발라드'],
  [/아이돌|댄스|케이팝|k-?pop/i, '대중음악', '댄스·아이돌'],
  [/힙합|랩/, '대중음악', '힙합·랩'],
  [/알앤비|r&b|소울/i, '대중음악', 'R&B·소울'],
  [/록|락|메탈/, '대중음악', '록·메탈'],
  [/인디|밴드/, '대중음악', '인디·밴드'],
  [/포크|어쿠스틱/, '대중음악', '포크·어쿠스틱'],
  [/재즈/, '대중음악', '재즈'],
  [/edm|일렉|디제이|dj/i, '대중음악', 'EDM·일렉트로닉'],
  [/트로트/, '대중음악', '트로트'],
  [/웃긴|코미디|유쾌/, '', '코미디'],
  [/로맨스|사랑|데이트|연애/, '', '로맨스'],
  [/무서운|공포|호러/, '', '공포'],
  [/추리|스릴러/, '연극', '스릴러·추리'],
  [/스릴러|미스터리/, '뮤지컬', '스릴러·미스터리'],
  [/아이(?!돌)|어린이|아동|가족|키즈/, '', '가족·아동'],
  [/판타지|모험/, '뮤지컬', '판타지·모험'],
  [/주크박스/, '뮤지컬', '주크박스'],
];

// "5만원 이하", "3만 원 이상", "30000원 이하"
function parsePrice(text: string): Pick<Conditions, 'minPrice' | 'maxPrice'> {
  const amount = (n: string, man?: string) => Math.round(Number(n) * (man ? 10000 : 1));
  const range = text.match(/(\d+(?:\.\d+)?)\s*(만)?\s*원?\s*(?:~|에서|부터|-)\s*(\d+(?:\.\d+)?)\s*(만)?\s*원/);
  if (range) return { minPrice: amount(range[1], range[2] ?? range[4]), maxPrice: amount(range[3], range[4]) };
  const max = text.match(/(\d+(?:\.\d+)?)\s*(만)?\s*원?\s*(?:이하|아래|미만|까지|안쪽)/);
  const min = text.match(/(\d+(?:\.\d+)?)\s*(만)?\s*원?\s*(?:이상|넘는|초과)/);
  return {
    maxPrice: max ? amount(max[1], max[2]) : /저렴|싼|싸게|가성비/.test(text) ? 50000 : null,
    minPrice: min ? amount(min[1], min[2]) : null,
  };
}

// "이번 주말", "이번 주", "이번 달", "다음 달", "12월", "크리스마스"
function parseDate(text: string): Pick<Conditions, 'dateFrom' | 'dateTo' | 'dateLabel'> {
  if (/이번\s*주말|주말/.test(text)) return datePreset('weekend');
  if (/이번\s*주/.test(text)) return datePreset('thisWeek');
  if (/다음\s*달/.test(text)) return datePreset('nextMonth');
  if (/이번\s*달/.test(text)) return datePreset('thisMonth');
  const now = new Date();
  if (/크리스마스|성탄/.test(text)) {
    const y = now.getMonth() === 11 && now.getDate() > 25 ? now.getFullYear() + 1 : now.getFullYear();
    return { dateFrom: `${y}-12-24`, dateTo: `${y}-12-25`, dateLabel: '크리스마스' };
  }
  const m = text.match(/(\d{1,2})\s*월/);
  if (m) {
    const month = Number(m[1]);
    if (month >= 1 && month <= 12) {
      // 이미 지난 달이면 내년
      const year = month - 1 < now.getMonth() ? now.getFullYear() + 1 : now.getFullYear();
      const from = new Date(year, month - 1, 1);
      const to = new Date(year, month, 0);
      return { dateFrom: isoDate(from < now ? now : from), dateTo: isoDate(to), dateLabel: `${month}월` };
    }
  }
  return { dateFrom: null, dateTo: null, dateLabel: null };
}

export function ruleParse(text: string, current: Conditions, areas: string[]): Conditions {
  // "더 싼 걸로"처럼 이어서 하는 요청: 현재 조건은 그대로 두고 가격만 약 70%로 낮춘다
  if (/더\s*(싼|싸게|저렴)/.test(text)) {
    return { ...current, minPrice: null, maxPrice: Math.round(((current.maxPrice ?? 70000) * 0.7) / 5000) * 5000 };
  }

  // 장르
  let genre: string | null = /뮤지컬/.test(text)
    ? '뮤지컬'
    : /연극/.test(text)
      ? '연극'
      : /콘서트|공연장|가수|밴드|노래|라이브/.test(text)
        ? '대중음악'
        : null;

  // 세부 장르 (장르가 정해지지 않았으면 대중음악 세부 장르로 장르를 정한다)
  const subs: string[] = [];
  for (const [re, g, sub] of SUB_WORDS) {
    if (!re.test(text)) continue;
    if (!genre && g === '대중음악') genre = '대중음악';
    if (genre && (g === '' || g === genre) && subGenresOf(genre).includes(sub) && !subs.includes(sub)) subs.push(sub);
  }

  // 지역 (실제 데이터에 있는 시도 이름으로 맞춘다)
  let area: string | null = null;
  for (const [re, prefix] of AREA_WORDS) {
    if (re.test(text)) {
      area = areas.find((a) => a.startsWith(prefix)) ?? null;
      if (area) break;
    }
  }

  const price = parsePrice(text);
  const date = parseDate(text);
  const found = genre || area || price.minPrice != null || price.maxPrice != null || date.dateFrom;

  // 장르만 찾았으면 나머지 말은 가수·공연명일 가능성이 크다 (예: "다이나믹 듀오 콘서트")
  const onlyGenre = genre && !subs.length && !area && price.minPrice == null && price.maxPrice == null && !date.dateFrom;
  const leftover = text
    .replace(/콘서트|공연|뮤지컬|연극|라이브|보고\s*싶어|보여\s*줘|찾아\s*줘|추천해\s*줘|[?!.]/g, '')
    .trim();

  return {
    genre,
    subGenres: subs.slice(0, 2),
    area,
    ...price,
    ...date,
    // 조건을 하나도 못 찾았으면 문장 전체를, 장르만 찾았으면 남은 말을 가수·공연명 검색어로 쓴다
    query: !found ? text : onlyGenre && leftover.length >= 2 ? leftover : '',
    near: current.near,
  };
}
