import { Link } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Chip } from '@/components/chip';
import { ConditionBar, Count } from '@/components/condition-bar';
import { Performance, PerformanceCard } from '@/components/performance-card';
import { SearchInput } from '@/components/search-input';
import { useColors } from '@/hooks/use-colors';
import { useMyLocation } from '@/hooks/use-my-location';
import {
  Conditions,
  EMPTY_CONDITIONS,
  NO_DATE,
  dateChipLabel,
  matchSummary,
  hasPrice,
  priceRangeLabel,
  shortArea,
  toQueryString,
} from '@/lib/conditions';

const PAGE = 24;

type SearchResult = {
  conditions: Conditions;
  total: number;
  performances: Performance[];
  reasons: Record<string, string>;
  llm: { used: boolean; error: string | null; fallback?: 'rules' };
  needLocation?: boolean;
};
type Relax = { label: string; count: number; patch: Partial<Conditions> };
type Meta = {
  genres: Count[];
  areas: Count[];
  subGenres: Record<string, Count[]>;
  priceHistogram: number[];
  source: string;
  llmAvailable: boolean;
};

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const body = await res.json();
  if (!res.ok) throw new Error(body?.error ?? `요청 실패 (${res.status})`);
  return body as T;
}

function search(body: {
  text: string;
  conditions: Conditions;
  limit: number;
  withReasons: boolean;
  context: string;
}): Promise<SearchResult> {
  return fetchJson<SearchResult>('/api/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const keyOf = (c: Conditions, limit: number) => `${JSON.stringify(c)}#${limit}`;

// 카드를 먼저 보여 준 뒤 앞쪽 공연의 추천 이유만 따로 받아 온다 (기획서 4장: 카드 먼저, 추천 이유는 나중에)
const REASON_COUNT = 8;
function fetchReasons(
  conditions: Conditions,
  items: Performance[],
  text: string,
): Promise<{ reasons: Record<string, string>; error: string | null }> {
  return fetchJson('/api/reasons', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ conditions, text, ids: items.slice(0, REASON_COUNT).map((p) => p.id) }),
  });
}

export default function HomeScreen() {
  const c = useColors();
  const myLocation = useMyLocation();
  const { width } = useWindowDimensions();
  const columns = width >= 960 ? 3 : width >= 640 ? 2 : 1;

  const [conditions, setConditions] = useState<Conditions>(EMPTY_CONDITIONS);
  const [draft, setDraft] = useState('');
  const [searched, setSearched] = useState(false);
  const [limit, setLimit] = useState(PAGE);
  const [submitting, setSubmitting] = useState(false);
  const [lastText, setLastText] = useState(''); // 마지막으로 보낸 문장 (화면 표시용)

  const [meta, setMeta] = useState<Meta>({
    genres: [],
    areas: [],
    subGenres: {},
    priceHistogram: [],
    source: '출처: (재)예술경영지원센터 공연예술통합전산망(www.kopis.or.kr)',
    llmAvailable: false,
  });
  const [metaError, setMetaError] = useState<string | null>(null);
  // 마지막으로 받은 검색 응답. key 가 지금 조건과 다르면 아직 불러오는 중이다.
  const [response, setResponse] = useState<{
    key: string;
    result: SearchResult | null;
    relax: Relax[];
    error: string | null;
  } | null>(null);
  const [reasonsFor, setReasonsFor] = useState<string | null>(null); // 추천 이유를 받는 중인 검색 key

  // 받아 온 추천 이유를 같은 검색 결과에만 채운다 (그사이 조건이 바뀌었으면 버린다)
  const applyReasons = (key: string, r: { reasons: Record<string, string>; error: string | null }) => {
    setResponse((prev) =>
      prev && prev.key === key && prev.result
        ? {
            ...prev,
            result: {
              ...prev.result,
              reasons: { ...prev.result.reasons, ...r.reasons },
              llm: r.error ? { ...prev.result.llm, error: r.error } : prev.result.llm,
            },
          }
        : prev,
    );
    setReasonsFor((cur) => (cur === key ? null : cur));
  };

  // 이미 요청한 조건은 다시 요청하지 않도록 기억해 둔다
  const requestedKey = useRef<string | null>(null);
  const requestedConditions = useRef<string | null>(null);
  const lastTextRef = useRef('');

  useEffect(() => {
    fetchJson<Meta>('/api/meta')
      .then(setMeta)
      .catch((e) => setMetaError(String(e.message ?? e)));
  }, []);

  // 버튼으로 조건을 바꾸거나 '더 보기'를 누르면 다시 검색 (문장 검색은 submit 에서 직접 처리)
  const queryKey = searched ? keyOf(conditions, limit) : null;
  useEffect(() => {
    if (!queryKey || requestedKey.current === queryKey) return;
    const condKey = JSON.stringify(conditions);
    const onlyMore = requestedConditions.current === condKey; // 조건은 같고 개수만 늘었으면 추천 이유를 다시 쓰지 않음
    requestedKey.current = queryKey;
    requestedConditions.current = condKey;

    let cancelled = false;
    search({ text: '', conditions, limit, withReasons: false, context: '' })
      .then(async (r) => {
        const relax = r.total === 0 ? await relaxOptions(conditions) : [];
        if (cancelled) return;
        setResponse((prev) => ({
          key: queryKey,
          // '더 보기'면 이미 받은 추천 이유를 그대로 둔다
          result: onlyMore ? { ...r, reasons: { ...prev?.result?.reasons } } : r,
          relax,
          error: null,
        }));
        if (onlyMore || r.performances.length === 0) return;
        setReasonsFor(queryKey);
        fetchReasons(conditions, r.performances, lastTextRef.current)
          .then((rr) => applyReasons(queryKey, rr))
          .catch(() => applyReasons(queryKey, { reasons: {}, error: null }));
      })
      .catch((e) => {
        if (!cancelled) setResponse({ key: queryKey, result: null, relax: [], error: String(e.message ?? e) });
      });
    return () => {
      cancelled = true;
    };
  }, [queryKey, conditions, limit]);

  const submit = async () => {
    const text = draft.trim();
    if (!text) {
      setSearched(true); // 문장 없이 버튼 조건만으로 검색
      return;
    }
    // 문장 검색: LLM 이 현재 조건 + 문장으로 새 조건을 만들어 준다
    const pendingKey = keyOf(conditions, PAGE);
    requestedKey.current = pendingKey; // 아래 setSearched 로 effect 가 같은 요청을 또 보내지 않게
    requestedConditions.current = JSON.stringify(conditions);
    lastTextRef.current = text;
    setLastText(text);
    setSubmitting(true);
    setSearched(true);
    setLimit(PAGE);
    try {
      const r = await search({ text, conditions, limit: PAGE, withReasons: false, context: '' });
      // "내 주변 공연"처럼 위치가 필요한 문장이면 위치를 받아 반경 10km 로 다시 찾는다 (effect 가 검색)
      if (r.needLocation) {
        const here = await myLocation.locate();
        if (here) {
          setConditions({ ...r.conditions, near: { ...here, radiusKm: 10 } });
          setDraft('');
          return;
        }
      }
      const relax = r.total === 0 ? await relaxOptions(r.conditions) : [];
      const key = keyOf(r.conditions, PAGE);
      requestedKey.current = key;
      requestedConditions.current = JSON.stringify(r.conditions);
      setConditions(r.conditions); // 문장에서 뽑은 조건이 버튼에 그대로 표시된다
      setResponse({ key, result: r, relax, error: null });
      setDraft('');
      // 카드는 이미 보이고, 추천 이유는 뒤이어 채운다 (문장 해석부터 실패했으면 부르지 않음)
      if (r.performances.length > 0 && !r.llm.error) {
        setReasonsFor(key);
        fetchReasons(r.conditions, r.performances, text)
          .then((rr) => applyReasons(key, rr))
          .catch(() => applyReasons(key, { reasons: {}, error: null }));
      }
    } catch (e) {
      setResponse({ key: pendingKey, result: null, relax: [], error: String((e as Error).message ?? e) });
    } finally {
      setSubmitting(false);
    }
  };

  const changeConditions = (next: Conditions) => {
    setConditions(next);
    setLimit(PAGE);
  };

  const reset = () => {
    setConditions(EMPTY_CONDITIONS);
    setDraft('');
    setLastText('');
    lastTextRef.current = '';
    setSearched(false);
    setResponse(null);
    setReasonsFor(null);
    requestedKey.current = null;
    requestedConditions.current = null;
  };

  const loading = searched && (submitting || response?.key !== queryKey);
  const result = response?.result ?? null;
  const relax = response?.relax ?? [];
  const error = metaError ?? response?.error ?? null;
  const fallbackReason = matchSummary(conditions);
  const items = result?.performances ?? [];
  const rows: Performance[][] = [];
  for (let i = 0; i < items.length; i += columns) rows.push(items.slice(i, i + columns));

  const placeholder = meta.llmAvailable
    ? searched
      ? '이어서 말해 보세요 (예: 더 싼 걸로, 부산으로 바꿔줘)'
      : '예: 이번 주말 서울에서 5만 원 이하로 볼 웃긴 연극'
    : '가수나 공연명을 입력하세요 (예: 찬민)';

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]}>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[styles.scroll, !searched && styles.scrollCentered]}>
        <View style={styles.container}>
          {/* 시작 화면: 가운데 / 결과 화면: 위쪽 */}
          {searched ? (
            <Pressable accessibilityRole="button" onPress={reset} style={styles.logoSmallWrap}>
              <Text style={[styles.logoSmall, { color: c.text }]}>
                티켓<Text style={{ color: c.accent }}>-gpt</Text>
              </Text>
            </Pressable>
          ) : (
            <View style={styles.hero}>
              <Text style={[styles.logo, { color: c.text }]}>
                티켓<Text style={{ color: c.accent }}>-gpt</Text>
              </Text>
              <Text style={[styles.tagline, { color: c.textSecondary }]}>
                취향과 조건을 알려 주면 볼 만한 공연을 찾아 드려요
              </Text>
            </View>
          )}

          <View style={styles.searchArea}>
            <ConditionBar
              conditions={conditions}
              areas={meta.areas}
              genres={meta.genres}
              subGenres={meta.subGenres}
              priceHistogram={meta.priceHistogram}
              locating={myLocation.locating}
              locationError={myLocation.error}
              onLocate={myLocation.locate}
              onChange={changeConditions}
            />
            <SearchInput
              value={draft}
              onChangeText={setDraft}
              onSubmit={submit}
              autoFocus={!searched}
              placeholder={placeholder}
              busy={submitting}
            />
            {searched && conditions.query.trim() !== '' && (
              <View style={styles.row}>
                <Chip
                  label={`가수·공연명 · ${conditions.query.trim()}`}
                  selected
                  onClear={() => changeConditions({ ...conditions, query: '' })}
                />
              </View>
            )}
          </View>

          {error && <Text style={[styles.error, { color: c.accent }]}>{error}</Text>}

          {searched && (
            <View style={styles.results}>
              {result?.llm.error && (
                <View style={[styles.notice, { backgroundColor: c.backgroundElement, borderColor: c.border }]}>
                  <Text style={{ color: c.textSecondary, fontSize: 13, lineHeight: 19 }}>
                    {result.llm.fallback === 'rules'
                      ? 'AI가 지금 붐벼서 간단한 규칙으로 문장을 해석했어요. 위 조건 버튼에서 바로 고칠 수 있어요.'
                      : 'AI가 지금 붐벼서 추천 이유를 쓰지 못했어요. 잠시 뒤 다시 검색하면 채워져요.'}
                  </Text>
                </View>
              )}

              {loading && !result ? (
                <View style={styles.center}>
                  <ActivityIndicator color={c.accent} />
                  <Text style={{ color: c.textSecondary }}>
                    {submitting ? '요청을 이해하는 중…' : '공연을 찾는 중…'}
                  </Text>
                </View>
              ) : result && result.total === 0 ? (
                <View style={[styles.empty, { backgroundColor: c.backgroundElement, borderColor: c.border }]}>
                  <Text style={[styles.emptyTitle, { color: c.text }]}>조건에 맞는 공연이 없어요</Text>
                  {relax.length > 0 ? (
                    <>
                      <Text style={{ color: c.textSecondary }}>이 조건을 빼면 공연이 있어요.</Text>
                      <View style={styles.row}>
                        {relax.map((r) => (
                          <Chip
                            key={r.label}
                            label={`${r.label} 빼기 → ${r.count}개`}
                            onPress={() => changeConditions({ ...conditions, ...r.patch })}
                          />
                        ))}
                      </View>
                    </>
                  ) : (
                    <Text style={{ color: c.textSecondary }}>조건을 줄이거나 다른 말로 찾아 보세요.</Text>
                  )}
                </View>
              ) : result ? (
                <>
                  <View style={styles.summary}>
                    <Text style={[styles.summaryText, { color: c.text }]}>
                      공연 <Text style={{ color: c.accent }}>{result.total}</Text>개
                    </Text>
                    {lastText !== '' && (
                      <Text style={[styles.lastText, { color: c.textSecondary }]} numberOfLines={1}>
                        “{lastText}”
                      </Text>
                    )}
                    {loading && <ActivityIndicator size="small" color={c.accent} />}
                  </View>
                  <View style={styles.grid}>
                    {rows.map((row, i) => (
                      <View key={i} style={[styles.gridRow, columns === 1 && styles.gridRowSingle]}>
                        {row.map((p) => {
                          const ai = result.reasons[p.id];
                          const pending = reasonsFor === response?.key && !ai && items.indexOf(p) < REASON_COUNT;
                          return (
                            <PerformanceCard
                              key={p.id}
                              item={p}
                              reason={ai ?? fallbackReason}
                              aiReason={!!ai}
                              reasonPending={pending}
                              compact={columns === 1}
                            />
                          );
                        })}
                        {Array.from({ length: columns - row.length }, (_, k) => (
                          <View key={`pad-${k}`} style={styles.pad} />
                        ))}
                      </View>
                    ))}
                  </View>
                  {items.length < result.total && (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setLimit((l) => Math.min(l + PAGE, 100))}
                      disabled={limit >= 100}
                      style={[styles.more, { borderColor: c.border, opacity: limit >= 100 ? 0.5 : 1 }]}>
                      <Text style={{ color: c.text, fontWeight: '600' }}>
                        {limit >= 100 ? '최대 100개까지 보여 줘요. 조건을 좁혀 보세요' : '더 보기'}
                      </Text>
                    </Pressable>
                  )}
                </>
              ) : null}
            </View>
          )}

          <Text style={[styles.source, { color: c.textSecondary }]}>{meta.source}</Text>
          <Link href="/eval" style={[styles.source, { color: c.textSecondary, textDecorationLine: 'underline' }]}>
            세부 장르 분류 정확도 평가
          </Link>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

// 결과가 없을 때: 조건을 하나씩 빼 보고 결과가 생기는 것만 제안 (LLM 없이 개수만 셈)
async function relaxOptions(c: Conditions): Promise<Relax[]> {
  const candidates: { label: string; patch: Partial<Conditions> }[] = [];
  if (c.genre) candidates.push({ label: c.genre, patch: { genre: null, subGenres: [] } });
  if (c.subGenres.length) candidates.push({ label: c.subGenres.join('·'), patch: { subGenres: [] } });
  if (c.area) candidates.push({ label: shortArea(c.area), patch: { area: null } });
  if (c.near && c.near.radiusKm < 30)
    candidates.push({ label: `반경 ${c.near.radiusKm}km`, patch: { near: { ...c.near, radiusKm: 30 } } });
  if (c.near) candidates.push({ label: '내 주변', patch: { near: null } });
  if (hasPrice(c))
    candidates.push({ label: priceRangeLabel(c.minPrice, c.maxPrice), patch: { minPrice: null, maxPrice: null } });
  if (c.dateFrom || c.dateTo) candidates.push({ label: dateChipLabel(c), patch: NO_DATE });
  if (c.query.trim()) candidates.push({ label: `'${c.query.trim()}'`, patch: { query: '' } });

  const counted = await Promise.all(
    candidates.map(async (cand) => {
      try {
        const r = await fetchJson<{ total: number }>(
          `/api/performances?${toQueryString({ ...c, ...cand.patch }, 0)}`,
        );
        return { ...cand, count: r.total };
      } catch {
        return { ...cand, count: 0 };
      }
    }),
  );
  return counted.filter((r) => r.count > 0);
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  scroll: { flexGrow: 1, paddingHorizontal: 16, paddingVertical: 24 },
  scrollCentered: { justifyContent: 'center' },
  container: { width: '100%', maxWidth: 1080, alignSelf: 'center', gap: 20 },
  hero: { alignItems: 'center', gap: 8, marginBottom: 8 },
  logo: { fontSize: 44, fontWeight: '800', letterSpacing: -1 },
  tagline: { fontSize: 15, textAlign: 'center' },
  logoSmallWrap: { alignSelf: 'flex-start' },
  logoSmall: { fontSize: 22, fontWeight: '800', letterSpacing: -0.5 },
  searchArea: { width: '100%', maxWidth: 760, alignSelf: 'center', gap: 12 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  error: { textAlign: 'center', fontSize: 14 },
  results: { gap: 16 },
  notice: { padding: 12, borderRadius: 12, borderWidth: 1 },
  center: { alignItems: 'center', gap: 8, paddingVertical: 48 },
  empty: { gap: 10, padding: 20, borderRadius: 16, borderWidth: 1, alignItems: 'flex-start' },
  emptyTitle: { fontSize: 17, fontWeight: '700' },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  summaryText: { fontSize: 16, fontWeight: '700' },
  lastText: { fontSize: 14, flexShrink: 1 },
  grid: { gap: 16 },
  gridRow: { flexDirection: 'row', gap: 16, alignItems: 'stretch' },
  gridRowSingle: { gap: 0 },
  pad: { flex: 1 },
  more: { alignSelf: 'center', borderWidth: 1, borderRadius: 999, paddingHorizontal: 20, paddingVertical: 10 },
  source: { fontSize: 12, textAlign: 'center', marginTop: 8 },
});
