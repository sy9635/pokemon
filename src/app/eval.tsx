// 세부 장르 분류 정확도 평가 화면 (기획서 8장)
// 공연 50건을 사람이 직접 분류한다. LLM 분류는 다 고른 뒤 '결과 보기'에서만 보인다 (블라인드 평가).

import { Image } from 'expo-image';
import { Link } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Chip } from '@/components/chip';
import { useColors } from '@/hooks/use-colors';
import { formatPeriod, shortArea } from '@/lib/conditions';

type Label = { genres: string[]; unsure: boolean };
type Item = {
  id: string;
  title: string;
  poster: string;
  castText: string;
  synopsis: string;
  venue: string;
  area: string;
  startDate: string;
  endDate: string;
  booking: string | null;
  label: Label | null;
  suggestion: { genres: string[]; unknown: boolean; note: string } | null; // Claude 제안
  llm?: string[];
  confidence?: string;
};
type Rate = { n: number; overlap: number; first: number; exact: number };
type Result = {
  labeled: number;
  unsure: number;
  sources: { accepted: number; edited: number; manual: number };
  total: Rate;
  high: Rate;
  low: Rate;
  byGenre: { genre: string; human: number; llm: number; hit: number }[];
  misses: { id: string; title: string; human: string[]; llm: string[]; confidence: string }[];
};
type EvalData = { genres: string[]; progress: { done: number; total: number }; items: Item[]; result: Result | null };

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : '-');

// 처음 고른 상태: 이미 저장한 값 → 없으면 Claude 제안 → 그것도 없으면 빈 칸
const initialPick = (it: Item | undefined) =>
  it?.label?.genres ?? (it?.suggestion && !it.suggestion.unknown ? it.suggestion.genres : []);

export default function EvalScreen() {
  const c = useColors();
  const [data, setData] = useState<EvalData | null>(null);
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [showResult, setShowResult] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async (reveal: boolean) => {
    const res = await fetch(`/api/eval${reveal ? '?result=1' : ''}`);
    const body = await res.json();
    if (!res.ok) throw new Error(body?.error ?? `요청 실패 (${res.status})`);
    return body as EvalData;
  };

  useEffect(() => {
    load(false)
      .then((d) => {
        setData(d);
        const first = d.items.findIndex((it) => !it.label);
        const i = first === -1 ? 0 : first;
        setIndex(i);
        setPicked(initialPick(d.items[i]));
      })
      .catch((e) => setError(String(e.message ?? e)));
  }, []);

  if (error) return <Centered>{<Text style={{ color: c.accent }}>{error}</Text>}</Centered>;
  if (!data) return <Centered>{<ActivityIndicator color={c.accent} />}</Centered>;

  const item = data.items[index];
  const go = (i: number) => {
    setIndex(i);
    setPicked(initialPick(data.items[i]));
  };
  const toggle = (g: string) =>
    setPicked((cur) => (cur.includes(g) ? cur.filter((x) => x !== g) : cur.length >= 2 ? [cur[1], g] : [...cur, g]));

  const save = async (unsure: boolean) => {
    if (!item) return;
    setSaving(true);
    try {
      const genres = unsure ? [] : picked;
      const res = await fetch('/api/eval', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, genres, unsure }),
      });
      if (!res.ok) throw new Error((await res.json())?.error ?? '저장 실패');
      const items = data.items.map((it) => (it.id === item.id ? { ...it, label: { genres, unsure } } : it));
      const done = items.filter((it) => it.label).length;
      setData({ ...data, items, progress: { ...data.progress, done } });
      const next = items.findIndex((it, i) => i > index && !it.label);
      const any = items.findIndex((it) => !it.label);
      if (next !== -1) go(next);
      else if (any !== -1) go(any);
    } catch (e) {
      setError(String((e as Error).message ?? e));
    } finally {
      setSaving(false);
    }
  };

  const reveal = async () => {
    try {
      setData(await load(true));
      setShowResult(true);
    } catch (e) {
      setError(String((e as Error).message ?? e));
    }
  };

  const { done, total } = data.progress;
  const allDone = done === total;

  return (
    <SafeAreaView style={[styles.screen, { backgroundColor: c.background }]}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <View style={styles.container}>
          <View style={styles.header}>
            <Link href="/" style={[styles.back, { color: c.textSecondary }]}>
              ← 티켓-gpt
            </Link>
            <Text style={[styles.h1, { color: c.text }]}>세부 장르 분류 정확도 평가</Text>
            <Text style={{ color: c.textSecondary, lineHeight: 20 }}>
              공연 {total}건의 정답 장르를 확인해 주세요. Claude가 근거와 함께 미리 골라 둔 장르가 선택되어 있으니, 맞으면
              저장하고 틀리면 고쳐 주세요. 평가 대상인 Gemini의 분류는 다 끝난 뒤에 공개됩니다. 모르는 공연은 예매처
              페이지를 열어 확인하거나 &apos;판단 불가&apos;를 누르세요.
            </Text>
            <View style={[styles.bar, { backgroundColor: c.backgroundSelected }]}>
              <View style={[styles.barFill, { backgroundColor: c.accent, width: `${(done / total) * 100}%` }]} />
            </View>
            <Text style={{ color: c.text, fontWeight: '600' }}>
              {done} / {total} 완료
            </Text>
          </View>

          {showResult && data.result ? (
            <ResultView result={data.result} onBack={() => setShowResult(false)} />
          ) : item ? (
            <View style={[styles.card, { backgroundColor: c.backgroundElement, borderColor: c.border }]}>
              <View style={styles.cardTop}>
                <Image
                  source={item.poster ? { uri: item.poster } : undefined}
                  contentFit="cover"
                  style={[styles.poster, { backgroundColor: c.backgroundSelected }]}
                />
                <View style={styles.info}>
                  <Text style={{ color: c.textSecondary, fontSize: 13 }}>
                    {index + 1}번째 · {item.label ? (item.label.unsure ? '판단 불가로 저장됨' : '저장됨') : '아직 안 함'}
                  </Text>
                  <Text style={[styles.title, { color: c.text }]}>{item.title}</Text>
                  <Text style={[styles.meta, { color: c.textSecondary }]}>
                    {formatPeriod(item.startDate, item.endDate)} · {shortArea(item.area)} · {item.venue}
                  </Text>
                  <Text style={[styles.meta, { color: c.textSecondary }]}>출연: {item.castText || '정보 없음'}</Text>
                  {item.synopsis !== '' && (
                    <Text style={[styles.meta, { color: c.textSecondary }]} numberOfLines={6}>
                      {item.synopsis}
                    </Text>
                  )}
                  {item.booking && (
                    <Pressable accessibilityRole="link" onPress={() => Linking.openURL(item.booking!)}>
                      <Text style={{ color: c.accent, fontWeight: '600', marginTop: 4 }}>예매처 페이지 열기 ↗</Text>
                    </Pressable>
                  )}
                </View>
              </View>

              {item.suggestion && (
                <View style={[styles.suggest, { backgroundColor: c.accentSoft }]}>
                  <Text style={{ color: c.accent, fontWeight: '700', fontSize: 13 }}>
                    {item.suggestion.unknown
                      ? 'Claude 제안: 모름 (직접 확인이 필요해요)'
                      : `Claude 제안: ${item.suggestion.genres.join(', ')}`}
                  </Text>
                  <Text style={{ color: c.text, fontSize: 13, lineHeight: 19 }}>근거: {item.suggestion.note}</Text>
                </View>
              )}

              <Text style={[styles.label, { color: c.text }]}>이 공연의 세부 장르 (최대 2개)</Text>
              <View style={styles.row}>
                {data.genres.map((g) => (
                  <Chip key={g} label={g} selected={picked.includes(g)} onPress={() => toggle(g)} />
                ))}
              </View>

              <View style={styles.actions}>
                <Pressable
                  accessibilityRole="button"
                  disabled={index === 0}
                  onPress={() => go(index - 1)}
                  style={[styles.btn, { borderColor: c.border, opacity: index === 0 ? 0.4 : 1 }]}>
                  <Text style={{ color: c.text }}>← 이전</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={saving}
                  onPress={() => save(true)}
                  style={[styles.btn, { borderColor: c.border }]}>
                  <Text style={{ color: c.text }}>판단 불가</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={saving || picked.length === 0}
                  onPress={() => save(false)}
                  style={[
                    styles.btn,
                    styles.primary,
                    { backgroundColor: c.accent, opacity: saving || picked.length === 0 ? 0.4 : 1 },
                  ]}>
                  <Text style={{ color: c.onAccent, fontWeight: '700' }}>저장하고 다음 →</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={index >= total - 1}
                  onPress={() => go(index + 1)}
                  style={[styles.btn, { borderColor: c.border, opacity: index >= total - 1 ? 0.4 : 1 }]}>
                  <Text style={{ color: c.text }}>건너뛰기</Text>
                </Pressable>
              </View>
            </View>
          ) : null}

          {!showResult && (
            <Pressable
              accessibilityRole="button"
              disabled={!allDone}
              onPress={reveal}
              style={[styles.btn, styles.resultBtn, { borderColor: c.accent, opacity: allDone ? 1 : 0.4 }]}>
              <Text style={{ color: c.accent, fontWeight: '700' }}>
                {allDone ? '결과 보기 (LLM 분류와 비교)' : `${total - done}건 남음 · 다 고르면 결과를 볼 수 있어요`}
              </Text>
            </Pressable>
          )}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function ResultView({ result: r, onBack }: { result: Result; onBack: () => void }) {
  const c = useColors();
  const rows: [string, Rate][] = [
    ['전체', r.total],
    ['LLM 확신 높음', r.high],
    ['LLM 확신 낮음', r.low],
  ];
  return (
    <View style={[styles.card, { backgroundColor: c.backgroundElement, borderColor: c.border }]}>
      <Text style={[styles.h2, { color: c.text }]}>결과</Text>
      <Text style={{ color: c.textSecondary, lineHeight: 20 }}>
        평가 {r.labeled}건 중 판단 불가 {r.unsure}건을 빼고 {r.total.n}건으로 계산했어요.
        {'\n'}정답 만들기: Claude 제안을 그대로 확인 {r.sources.accepted}건 · 사람이 고침 {r.sources.edited}건 · 제안 없이 직접{' '}
        {r.sources.manual}건
        {'\n'}· 겹침 일치: 사람과 LLM의 장르가 하나라도 같음
        {'\n'}· 첫 장르 일치: LLM의 첫 번째 장르가 사람이 고른 장르 안에 있음
        {'\n'}· 완전 일치: 장르 목록이 완전히 같음
      </Text>

      <View style={[styles.table, { borderColor: c.border }]}>
        <View style={[styles.tr, { borderColor: c.border }]}>
          {['구분', '건수', '겹침 일치', '첫 장르 일치', '완전 일치'].map((h) => (
            <Text key={h} style={[styles.td, styles.th, { color: c.text }]}>
              {h}
            </Text>
          ))}
        </View>
        {rows.map(([name, x]) => (
          <View key={name} style={[styles.tr, { borderColor: c.border }]}>
            <Text style={[styles.td, { color: c.text }]}>{name}</Text>
            <Text style={[styles.td, { color: c.text }]}>{x.n}</Text>
            <Text style={[styles.td, { color: c.accent, fontWeight: '700' }]}>{pct(x.overlap, x.n)}</Text>
            <Text style={[styles.td, { color: c.text }]}>{pct(x.first, x.n)}</Text>
            <Text style={[styles.td, { color: c.text }]}>{pct(x.exact, x.n)}</Text>
          </View>
        ))}
      </View>

      <Text style={[styles.label, { color: c.text }]}>장르별 (사람이 고른 장르 기준, LLM이 맞힌 비율)</Text>
      <View style={styles.row}>
        {r.byGenre.map((g) => (
          <Chip key={g.genre} label={`${g.genre} ${g.hit}/${g.human}`} />
        ))}
      </View>

      {r.misses.length > 0 && (
        <>
          <Text style={[styles.label, { color: c.text }]}>틀린 공연 {r.misses.length}건</Text>
          {r.misses.map((m) => (
            <Text key={m.id} style={[styles.meta, { color: c.textSecondary }]}>
              · {m.title} — 사람: {m.human.join(', ')} / LLM: {m.llm.join(', ')} ({m.confidence === 'low' ? '확신 낮음' : '확신 높음'})
            </Text>
          ))}
        </>
      )}

      <Pressable accessibilityRole="button" onPress={onBack} style={[styles.btn, { borderColor: c.border, alignSelf: 'flex-start' }]}>
        <Text style={{ color: c.text }}>← 분류 화면으로</Text>
      </Pressable>
    </View>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  const c = useColors();
  return <View style={[styles.screen, styles.centered, { backgroundColor: c.background }]}>{children}</View>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  centered: { alignItems: 'center', justifyContent: 'center' },
  scroll: { flexGrow: 1, paddingHorizontal: 16, paddingVertical: 24 },
  container: { width: '100%', maxWidth: 820, alignSelf: 'center', gap: 16 },
  header: { gap: 8 },
  back: { fontSize: 14 },
  h1: { fontSize: 24, fontWeight: '800' },
  h2: { fontSize: 20, fontWeight: '800' },
  bar: { height: 8, borderRadius: 999, overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 999 },
  card: { gap: 14, padding: 16, borderRadius: 16, borderWidth: 1 },
  cardTop: { flexDirection: 'row', flexWrap: 'wrap', gap: 16 },
  poster: { width: 150, aspectRatio: 3 / 4, borderRadius: 10 },
  info: { flexGrow: 1, flexShrink: 1, flexBasis: 240, gap: 6 },
  title: { fontSize: 18, fontWeight: '700', lineHeight: 24 },
  meta: { fontSize: 13, lineHeight: 19 },
  label: { fontSize: 14, fontWeight: '700' },
  suggest: { gap: 4, padding: 10, borderRadius: 10 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  btn: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center' },
  primary: { borderWidth: 0 },
  resultBtn: { alignSelf: 'center' },
  table: { borderWidth: 1, borderRadius: 10, overflow: 'hidden' },
  tr: { flexDirection: 'row', borderBottomWidth: 1 },
  td: { flex: 1, padding: 8, fontSize: 13, textAlign: 'center' },
  th: { fontWeight: '700' },
});
