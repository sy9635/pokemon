// 시작일과 종료일을 차례로 눌러 기간을 고르는 달력 (항공권 날짜 선택 방식)
// - 넓은 화면은 두 달, 좁은 화면은 한 달씩 보여 주고 ‹ › 로 넘긴다
// - 첫 번째 누름 = 시작일, 두 번째 누름 = 종료일 (시작일보다 앞을 누르면 그날이 새 시작일, 같은 날을 다시 누르면 하루만)
// - 오늘 이전 날짜는 고를 수 없다

import { useState } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useColors } from '@/hooks/use-colors';
import { isoDate } from '@/lib/conditions';

type Props = {
  from: string | null;
  to: string | null;
  onChange: (from: string, to: string) => void;
};

const WEEK = ['일', '월', '화', '수', '목', '금', '토'];

const monthStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1);
const addMonths = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, 1);

export function DateRangeCalendar({ from, to, onChange }: Props) {
  const c = useColors();
  const { width } = useWindowDimensions();
  const twoMonths = width >= 640;
  const today = isoDate(new Date());
  const thisMonth = monthStart(new Date());

  // 이미 고른 기간이 있으면 그 달부터 보여 준다
  const [view, setView] = useState(() => (from ? monthStart(new Date(`${from}T00:00:00`)) : thisMonth));
  const [pending, setPending] = useState<string | null>(null); // 시작일만 고른 상태

  const pick = (day: string) => {
    if (!pending || day < pending) return setPending(day);
    onChange(pending, day);
    setPending(null);
  };

  // 강조할 기간: 고르는 중이면 시작일만, 아니면 확정된 기간
  const start = pending ?? from;
  const end = pending ? null : to;

  const months = twoMonths ? [view, addMonths(view, 1)] : [view];
  const canPrev = view > thisMonth;

  return (
    <View style={styles.wrap}>
      <View style={styles.nav}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="이전 달"
          disabled={!canPrev}
          onPress={() => setView(addMonths(view, -1))}
          style={[styles.navBtn, { opacity: canPrev ? 1 : 0.3 }]}>
          <Text style={[styles.navText, { color: c.text }]}>‹</Text>
        </Pressable>
        <Text style={{ color: c.textSecondary, fontSize: 13 }}>
          {pending ? '끝나는 날을 골라 주세요 (같은 날을 누르면 하루만)' : '시작하는 날을 골라 주세요'}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="다음 달"
          onPress={() => setView(addMonths(view, 1))}
          style={styles.navBtn}>
          <Text style={[styles.navText, { color: c.text }]}>›</Text>
        </Pressable>
      </View>

      <View style={styles.months}>
        {months.map((m) => {
          const first = m.getDay();
          const days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
          const cells: (string | null)[] = [
            ...Array.from({ length: first }, () => null),
            ...Array.from({ length: days }, (_, i) => isoDate(new Date(m.getFullYear(), m.getMonth(), i + 1))),
          ];
          while (cells.length % 7) cells.push(null);
          const weeks = Array.from({ length: cells.length / 7 }, (_, i) => cells.slice(i * 7, i * 7 + 7));

          return (
            <View key={m.toISOString()} style={styles.month}>
              <Text style={[styles.monthTitle, { color: c.text }]}>
                {m.getFullYear()}년 {m.getMonth() + 1}월
              </Text>
              <View style={styles.week}>
                {WEEK.map((w, i) => (
                  <Text
                    key={w}
                    style={[
                      styles.weekday,
                      { color: i === 0 ? c.accent : i === 6 ? c.saturday : c.textSecondary },
                    ]}>
                    {w}
                  </Text>
                ))}
              </View>
              {weeks.map((week, wi) => (
                <View key={wi} style={styles.week}>
                  {week.map((day, di) => {
                    if (!day) return <View key={di} style={styles.cell} />;
                    const past = day < today;
                    const isStart = day === start;
                    const isEnd = day === end;
                    const inRange = !!(start && end && day > start && day < end);
                    const edge = isStart || isEnd;
                    const color = edge
                      ? c.onAccent
                      : past
                        ? c.textSecondary
                        : di === 0
                          ? c.accent
                          : di === 6
                            ? c.saturday
                            : c.text;
                    return (
                      <View
                        key={di}
                        style={[
                          styles.cell,
                          inRange && { backgroundColor: c.accentSoft },
                          // 시작·종료일 사이를 이어서 칠한다
                          isStart && end && end !== start && { backgroundColor: c.accentSoft, borderTopLeftRadius: 20, borderBottomLeftRadius: 20 },
                          isEnd && start !== end && { backgroundColor: c.accentSoft, borderTopRightRadius: 20, borderBottomRightRadius: 20 },
                        ]}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`${day}${isStart ? ' 시작일' : ''}${isEnd ? ' 종료일' : ''}`}
                          accessibilityState={{ disabled: past, selected: edge }}
                          disabled={past}
                          onPress={() => pick(day)}
                          style={({ pressed }) => [
                            styles.day,
                            edge && { backgroundColor: c.accent },
                            day === today && !edge && { borderWidth: 1, borderColor: c.border },
                            { opacity: past ? 0.35 : pressed ? 0.6 : 1 },
                          ]}>
                          <Text style={[styles.dayText, { color, fontWeight: edge ? '700' : '500' }]}>
                            {Number(day.slice(8))}
                          </Text>
                        </Pressable>
                      </View>
                    );
                  })}
                </View>
              ))}
            </View>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  nav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  navBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  navText: { fontSize: 24, lineHeight: 28 },
  months: { flexDirection: 'row', gap: 24 },
  month: { flex: 1, gap: 2 },
  monthTitle: { fontSize: 15, fontWeight: '700', textAlign: 'center', marginBottom: 6 },
  week: { flexDirection: 'row' },
  weekday: { flex: 1, textAlign: 'center', fontSize: 12, paddingVertical: 4 },
  cell: { flex: 1, height: 40, alignItems: 'center', justifyContent: 'center' },
  day: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  dayText: { fontSize: 14 },
});
