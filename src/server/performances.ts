/// <reference types="node" />
// 서버 전용 코드: 수집한 공연 데이터(data/performances.json)를 읽고 조건으로 거른다.
// API Route(src/app/api/*+api.ts)에서만 import 할 것. 화면 코드에서 import 하지 않는다.

import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { distanceKm, Near } from "@/lib/conditions";

export type Booking = { name: string; url: string };

export type Performance = {
  id: string;
  title: string;
  genre: string;
  subGenres: string[];
  subGenreConfidence?: 'high' | 'low';
  subGenresAt?: string; // LLM 분류 시각
  startDate: string; // YYYY-MM-DD
  endDate: string;
  state: string;
  venue: string;
  venueId: string;
  area: string; // 시도 (예: 서울특별시)
  address?: string; // 공연장 주소 (npm run venues)
  lat?: number | null; // 공연장 위도
  lng?: number | null; // 공연장 경도
  distanceKm?: number; // 내 위치에서 공연장까지 거리 (검색할 때 계산해 붙임)
  cast: string[];
  castText: string;
  priceText: string;
  priceMin: number | null;
  priceMax: number | null;
  poster: string;
  introImages: string[];
  synopsis: string;
  schedule: string;
  runtime: string;
  age: string;
  visit: boolean;
  festival: boolean;
  child?: boolean; // 아동 공연
  musicalLicense?: boolean; // 라이선스 뮤지컬
  musicalOriginal?: boolean; // 창작 뮤지컬
  bookings: Booking[];
  updatedAt: string;
};

type DataFile = {
  source: string;
  collectedAt: string;
  count: number;
  performances: Performance[];
};

const DATA_PATH = join(process.cwd(), "data", "performances.json");

// 파일이 바뀌었을 때만 다시 읽는다.
let cache: { mtimeMs: number; data: DataFile } | null = null;

export function loadData(): DataFile {
  const { mtimeMs } = statSync(DATA_PATH);
  if (!cache || cache.mtimeMs !== mtimeMs) {
    cache = { mtimeMs, data: JSON.parse(readFileSync(DATA_PATH, "utf8")) };
  }
  return cache.data;
}

export type Filter = {
  genre?: string; // 대중음악·연극·뮤지컬
  q?: string; // 공연명·출연진 검색어 (가수 이름 등)
  area?: string; // "서울" 처럼 앞부분만 줘도 됨
  // 가격 범위: 공연 좌석 가격대 [priceMin, priceMax] 가 [minPrice, maxPrice] 와 겹치면 통과
  minPrice?: number;
  maxPrice?: number;
  from?: string; // YYYY-MM-DD, 이 날 이후에 공연이 있는 것
  to?: string; // YYYY-MM-DD, 이 날 이전에 공연이 있는 것
  subGenres?: string[]; // 하나라도 겹치면 통과
  near?: Near; // 이 위치에서 반경 안 (좌표가 없는 공연장은 제외)
};

const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, "");

// 오늘 날짜 (YYYY-MM-DD, 서버 시각 기준)
export const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function filterPerformances(list: Performance[], f: Filter): Performance[] {
  const q = f.q ? normalize(f.q) : "";
  const today = todayIso();
  return list.filter((p) => {
    // 이미 끝난 공연은 언제나 뺀다 (데이터를 며칠 전에 모았어도 지난 공연이 나오지 않게)
    if (p.endDate && p.endDate < today) return false;
    if (f.genre && p.genre !== f.genre) return false;
    if (q && !normalize(p.title).includes(q) && !p.cast.some((c) => normalize(c).includes(q))) return false;
    if (f.area && !p.area.startsWith(f.area)) return false;
    if (f.maxPrice != null && (p.priceMin == null || p.priceMin > f.maxPrice)) return false;
    if (f.minPrice != null && (p.priceMax == null || p.priceMax < f.minPrice)) return false;
    // 공연 기간 [startDate, endDate] 가 요청 기간 [from, to] 와 겹치는지
    if (f.from && p.endDate < f.from) return false;
    if (f.to && p.startDate > f.to) return false;
    if (f.subGenres?.length && !p.subGenres.some((g) => f.subGenres!.includes(g))) return false;
    if (f.near) {
      if (p.lat == null || p.lng == null) return false;
      if (distanceKm(f.near.lat, f.near.lng, p.lat, p.lng) > f.near.radiusKm) return false;
    }
    return true;
  });
}

// 내 위치가 있으면 거리를 붙이고 가까운 순으로 정렬한다 (원본은 바꾸지 않음)
export function withDistance(list: Performance[], near: Near): Performance[] {
  return list
    .map((p) => ({ ...p, distanceKm: distanceKm(near.lat, near.lng, p.lat!, p.lng!) }))
    .sort((a, b) => a.distanceKm - b.distanceKm || a.startDate.localeCompare(b.startDate));
}
