// 검색 조건(버튼·문장)의 형태와 표시용 함수. 화면과 서버가 함께 쓴다.

import SUB_GENRE_LIST from './sub-genres.json';

// 공연 장르(KOPIS 장르명)와 장르별 세부 장르
export const GENRES = ['대중음악', '연극', '뮤지컬'] as const;
export const SUB_GENRES_BY_GENRE: Record<string, string[]> = SUB_GENRE_LIST;

// 장르를 고르지 않았으면 모든 장르의 세부 장르
export function subGenresOf(genre: string | null): string[] {
  if (genre && SUB_GENRES_BY_GENRE[genre]) return SUB_GENRES_BY_GENRE[genre];
  return [...new Set(Object.values(SUB_GENRES_BY_GENRE).flat())];
}

export type DatePreset = { key: string; label: string };

// 가격 슬라이더 범위: 0원 ~ 20만 원(이상). 오른쪽 끝은 '상한 없음'
export const PRICE_SLIDER_MAX = 200000;
export const PRICE_SLIDER_STEP = 5000;

export const DATE_PRESETS: DatePreset[] = [
  { key: 'weekend', label: '이번 주말' },
  { key: 'thisWeek', label: '이번 주' },
  { key: 'thisMonth', label: '이번 달' },
  { key: 'nextMonth', label: '다음 달' },
];

export type Conditions = {
  genre: string | null; // 대중음악·연극·뮤지컬, null = 전체
  subGenres: string[]; // genre 를 고른 뒤에만 의미가 있음
  area: string | null; // KOPIS 시도 이름 (예: 서울특별시)
  // 가격 범위: 공연의 좌석 가격대 [priceMin, priceMax] 가 이 범위와 겹치면 통과
  minPrice: number | null;
  maxPrice: number | null;
  dateFrom: string | null; // YYYY-MM-DD
  dateTo: string | null;
  dateLabel: string | null; // 버튼에 표시할 이름 (예: 이번 주말, 12.24~12.25)
  query: string; // 가수·공연명 검색어
  near: Near | null; // 내 위치에서 반경 안의 공연만 (가까운 순 정렬)
};

export type Near = { lat: number; lng: number; radiusKm: number };
export const RADIUS_PRESETS = [3, 5, 10, 30];

// 두 좌표 사이 거리(km, 하버사인 공식)
export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(bLat - aLat);
  const dLng = rad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

export const formatKm = (km: number) => (km < 1 ? `${Math.round(km * 1000)}m` : `${km < 10 ? km.toFixed(1) : Math.round(km)}km`);

export const EMPTY_CONDITIONS: Conditions = {
  genre: null,
  subGenres: [],
  area: null,
  minPrice: null,
  maxPrice: null,
  dateFrom: null,
  dateTo: null,
  dateLabel: null,
  query: '',
  near: null,
};

// ---------- 날짜 ----------
const pad = (n: number) => String(n).padStart(2, '0');
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

export function dateRange(key: string, now = new Date()): { from: string; to: string } {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dow = today.getDay(); // 0=일
  switch (key) {
    case 'weekend': {
      const sat = dow === 0 ? addDays(today, -1) : addDays(today, 6 - dow);
      const from = sat < today ? today : sat;
      return { from: isoDate(from), to: isoDate(addDays(sat, 1)) };
    }
    case 'thisWeek':
      return { from: isoDate(today), to: isoDate(addDays(today, dow === 0 ? 0 : 7 - dow)) };
    case 'thisMonth':
      return { from: isoDate(today), to: isoDate(new Date(today.getFullYear(), today.getMonth() + 1, 0)) };
    case 'nextMonth':
    default:
      return {
        from: isoDate(new Date(today.getFullYear(), today.getMonth() + 1, 1)),
        to: isoDate(new Date(today.getFullYear(), today.getMonth() + 2, 0)),
      };
  }
}

export function datePreset(key: string): Pick<Conditions, 'dateFrom' | 'dateTo' | 'dateLabel'> {
  const r = dateRange(key);
  return { dateFrom: r.from, dateTo: r.to, dateLabel: DATE_PRESETS.find((d) => d.key === key)?.label ?? null };
}

export const NO_DATE: Pick<Conditions, 'dateFrom' | 'dateTo' | 'dateLabel'> = {
  dateFrom: null,
  dateTo: null,
  dateLabel: null,
};

// 2026-12-24 ~ 2026-12-25 → "12.24~12.25"
export function shortRange(from: string | null, to: string | null): string {
  const f = (s: string) => `${Number(s.slice(5, 7))}.${Number(s.slice(8, 10))}`;
  if (from && to) return from === to ? f(from) : `${f(from)}~${f(to)}`;
  if (from) return `${f(from)}부터`;
  if (to) return `${f(to)}까지`;
  return '';
}

export const dateChipLabel = (c: Conditions) => c.dateLabel || shortRange(c.dateFrom, c.dateTo);

// ---------- 표시용 ----------
const AREA_SHORT: Record<string, string> = {
  충청북도: '충북',
  충청남도: '충남',
  전라북도: '전북',
  전라남도: '전남',
  경상북도: '경북',
  경상남도: '경남',
};

export function shortArea(name: string): string {
  if (AREA_SHORT[name]) return AREA_SHORT[name];
  return name.replace(/(통합특별시|특별자치도|특별자치시|특별시|광역시|도)$/, '') || name;
}

export const formatWon = (n: number) => `${n.toLocaleString('ko-KR')}원`;

export function formatPrice(min: number | null, max: number | null, text: string): string {
  if (min == null || max == null) return text || '가격 정보 없음';
  if (max === 0) return '무료';
  return min === max ? formatWon(min) : `${formatWon(min)} ~ ${formatWon(max)}`;
}

export function formatPeriod(start: string, end: string): string {
  const s = start.replaceAll('-', '.');
  const e = end.replaceAll('-', '.');
  return start === end ? s : `${s} ~ ${e}`;
}

// 35000 → "3.5만", 100000 → "10만", 0 → "0"
export const manwon = (v: number) => (v === 0 ? '0' : `${Number((v / 10000).toFixed(1))}만`);

// 가격 범위 이름: "3만~8만 원" / "5만 원 이하" / "10만 원 이상"
export function priceRangeLabel(min: number | null, max: number | null): string {
  if (min != null && max != null) return `${manwon(min)}~${manwon(max)} 원`;
  if (max != null) return `${manwon(max)} 원 이하`;
  if (min != null) return `${manwon(min)} 원 이상`;
  return '';
}

export const hasPrice = (c: Pick<Conditions, 'minPrice' | 'maxPrice'>) => c.minPrice != null || c.maxPrice != null;

// 카드에 보여 줄 "조건 일치" 문구 (LLM 추천 이유가 없을 때 사용)
export function matchSummary(c: Conditions): string {
  return [
    c.genre,
    c.subGenres.length ? c.subGenres.join('·') : null,
    c.near ? `내 주변 ${c.near.radiusKm}km` : c.area ? shortArea(c.area) : null,
    hasPrice(c) ? priceRangeLabel(c.minPrice, c.maxPrice) : null,
    c.dateFrom || c.dateTo ? `${dateChipLabel(c)} 공연` : null,
    c.query.trim() ? `'${c.query.trim()}' 포함` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

// GET /api/performances 용 쿼리 문자열 (LLM 없이 개수만 셀 때 사용)
export function toQueryString(c: Conditions, limit: number): string {
  const p = new URLSearchParams();
  if (c.genre) p.set('genre', c.genre);
  if (c.query.trim()) p.set('q', c.query.trim());
  if (c.area) p.set('area', c.area);
  if (c.near) {
    p.set('lat', String(c.near.lat));
    p.set('lng', String(c.near.lng));
    p.set('radiusKm', String(c.near.radiusKm));
  }
  if (c.minPrice != null) p.set('minPrice', String(c.minPrice));
  if (c.maxPrice != null) p.set('maxPrice', String(c.maxPrice));
  if (c.dateFrom) p.set('from', c.dateFrom);
  if (c.dateTo) p.set('to', c.dateTo);
  for (const g of c.subGenres) p.append('subGenre', g);
  p.set('limit', String(limit));
  return p.toString();
}

export function sameConditions(a: Conditions, b: Conditions): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
