/// <reference types="node" />
// 서버 전용: 세부 장르 분류 정확도 평가 (기획서 8장)
// - 공연 50건을 정해진 규칙으로 뽑는다 (매번 같은 50건, LLM 확신 높음/낮음 비율대로)
// - 사람이 고른 장르를 data/eval-labels.json 에 저장한다
// - LLM 분류와 비교해 정확도를 계산한다

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadData, Performance } from '@/server/performances';

export const SAMPLE_SIZE = 50;
const LABELS_PATH = join(process.cwd(), 'data', 'eval-labels.json');

// source: Claude 제안을 그대로 받아들임(accepted) / 고침(edited) / 제안 없이 직접 고름(manual)
export type Label = { genres: string[]; unsure: boolean; at: string; source?: 'accepted' | 'edited' | 'manual' };
export type Labels = Record<string, Label>;

// Claude 가 미리 만든 제안 (사람이 검토하기 전 초안, Gemini 분류를 보지 않고 작성)
export type Suggestion = { genres: string[]; unknown: boolean; note: string };
const SUGGESTIONS_PATH = join(process.cwd(), 'data', 'eval-suggestions.json');

export function loadSuggestions(): Record<string, Suggestion> {
  if (!existsSync(SUGGESTIONS_PATH)) return {};
  try {
    return JSON.parse(readFileSync(SUGGESTIONS_PATH, 'utf8'));
  } catch {
    return {};
  }
}

export function labelSource(genres: string[], unsure: boolean, s: Suggestion | undefined): Label['source'] {
  if (!s || s.unknown) return 'manual';
  const same = !unsure && genres.length === s.genres.length && genres.every((g) => s.genres.includes(g));
  return same ? 'accepted' : 'edited';
}

// id 로 정해지는 의사 난수 (FNV-1a) → 매번 같은 표본
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// 한 번 정한 50건은 data/eval-sample.json 에 고정한다.
// (재분류로 확신 표시가 바뀌어도 같은 공연으로 전후를 비교하기 위해)
const SAMPLE_PATH = join(process.cwd(), 'data', 'eval-sample.json');

export function sample(): Performance[] {
  const all = loadData().performances.filter((p) => p.subGenresAt || p.subGenres.length);
  if (existsSync(SAMPLE_PATH)) {
    const byId = new Map(all.map((p) => [p.id, p]));
    const ids: string[] = JSON.parse(readFileSync(SAMPLE_PATH, 'utf8'));
    return ids.map((id) => byId.get(id)).filter((p): p is Performance => !!p);
  }
  const high = all.filter((p) => p.subGenreConfidence !== 'low');
  const low = all.filter((p) => p.subGenreConfidence === 'low');
  const nLow = Math.round((SAMPLE_SIZE * low.length) / (all.length || 1));
  const pick = (list: Performance[], n: number) =>
    [...list].sort((a, b) => hash(a.id) - hash(b.id)).slice(0, n);
  return [...pick(high, SAMPLE_SIZE - nLow), ...pick(low, nLow)].sort((a, b) => hash(b.id) - hash(a.id));
}

export function loadLabels(): Labels {
  if (!existsSync(LABELS_PATH)) return {};
  try {
    return JSON.parse(readFileSync(LABELS_PATH, 'utf8'));
  } catch {
    return {};
  }
}

export function saveLabel(id: string, label: Label | null) {
  const labels = loadLabels();
  if (label) labels[id] = label;
  else delete labels[id];
  writeFileSync(LABELS_PATH, JSON.stringify(labels, null, 2));
}

type Rate = { n: number; overlap: number; first: number; exact: number };
const rate = (): Rate => ({ n: 0, overlap: 0, first: 0, exact: 0 });

export type EvalResult = {
  labeled: number;
  unsure: number;
  sources: { accepted: number; edited: number; manual: number }; // 사람이 Claude 제안을 얼마나 고쳤는지
  total: Rate;
  high: Rate;
  low: Rate;
  byGenre: { genre: string; human: number; llm: number; hit: number }[]; // 사람이 고른 장르 기준
  misses: { id: string; title: string; human: string[]; llm: string[]; confidence: string }[];
};

// overlap: 사람 장르와 LLM 장르가 하나라도 겹침
// first:   LLM 의 첫 번째 장르가 사람이 고른 장르 안에 있음
// exact:   두 장르 목록이 완전히 같음
export function evaluate(items: Performance[], labels: Labels): EvalResult {
  const result: EvalResult = {
    labeled: 0,
    unsure: 0,
    sources: { accepted: 0, edited: 0, manual: 0 },
    total: rate(),
    high: rate(),
    low: rate(),
    byGenre: [],
    misses: [],
  };
  const genre = new Map<string, { human: number; llm: number; hit: number }>();
  const g = (name: string) => {
    if (!genre.has(name)) genre.set(name, { human: 0, llm: 0, hit: 0 });
    return genre.get(name)!;
  };

  for (const p of items) {
    const l = labels[p.id];
    if (!l) continue;
    result.labeled++;
    result.sources[l.source ?? 'manual']++;
    if (l.unsure || l.genres.length === 0) {
      result.unsure++;
      continue;
    }
    const human = new Set(l.genres);
    const llm = p.subGenres;
    const overlap = llm.some((x) => human.has(x));
    const first = human.has(llm[0]);
    const exact = llm.length === human.size && llm.every((x) => human.has(x));
    for (const r of [result.total, p.subGenreConfidence === 'low' ? result.low : result.high]) {
      r.n++;
      if (overlap) r.overlap++;
      if (first) r.first++;
      if (exact) r.exact++;
    }
    for (const x of human) {
      g(x).human++;
      if (llm.includes(x)) g(x).hit++;
    }
    for (const x of llm) g(x).llm++;
    if (!overlap) {
      result.misses.push({
        id: p.id,
        title: p.title,
        human: l.genres,
        llm,
        confidence: p.subGenreConfidence ?? 'high',
      });
    }
  }
  result.byGenre = [...genre.entries()]
    .map(([name, v]) => ({ genre: name, ...v }))
    .sort((a, b) => b.human - a.human);
  return result;
}
