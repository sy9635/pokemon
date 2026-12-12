// 두 손잡이로 최솟값·최댓값을 끄는 범위 슬라이더 (항공권 가격 필터 방식)
// - 끄는 동안에는 화면 숫자만 바뀌고, 손을 뗄 때 onChange 로 한 번만 알린다 (검색 요청을 아끼기 위해)
// - histogram 을 주면 위에 분포 막대를 그리고, 고른 범위 안의 막대를 강조한다
// - 부모가 값을 바꾸면(예: 초기화) key 를 바꿔 다시 그리게 한다

import { useEffect, useRef, useState } from 'react';
import { GestureResponderEvent, StyleSheet, Text, View } from 'react-native';

import { useColors } from '@/hooks/use-colors';

type Props = {
  min: number;
  max: number;
  step: number;
  low: number;
  high: number;
  histogram?: number[]; // 왼쪽부터 같은 폭의 칸별 개수
  format: (v: number, edge: 'low' | 'high') => string;
  onChange: (low: number, high: number) => void;
};

const THUMB = 26;

export function RangeSlider({ min, max, step, low, high, histogram, format, onChange }: Props) {
  const c = useColors();
  const [vals, setVals] = useState<[number, number]>([low, high]);
  const [width, setWidth] = useState(0);
  // 제스처 처리기 안에서 최신 값을 읽기 위한 저장소 (화면 그리기에는 쓰지 않음)
  const live = useRef({
    width: 0,
    vals: [low, high] as [number, number],
    active: 0 as 0 | 1,
    startX: 0,
    startPageX: 0,
  });
  // 부모가 다시 그려져 onChange 가 새 함수가 되어도, 끄는 중인 제스처가 끊기지 않게 최신 함수만 보관한다
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  // ---- 제스처 (터치·마우스 모두 React Native 응답자 이벤트로 받는다) ----
  const toValue = (x: number) => {
    const w = Math.max(live.current.width - THUMB, 1);
    const ratio = Math.min(Math.max((x - THUMB / 2) / w, 0), 1);
    return Math.round((min + ratio * (max - min)) / step) * step;
  };
  const toX = (v: number) => THUMB / 2 + ((v - min) / (max - min)) * Math.max(live.current.width - THUMB, 1);
  const update = (x: number) => {
    const v = toValue(x);
    const [lo, hi] = live.current.vals;
    const next: [number, number] = live.current.active === 0 ? [Math.min(v, hi), hi] : [lo, Math.max(v, lo)];
    live.current.vals = next;
    setVals(next);
  };
  const onGrant = (e: GestureResponderEvent) => {
    const x = e.nativeEvent.locationX;
    const [lo, hi] = live.current.vals;
    // 누른 곳에서 가까운 손잡이를 잡는다 (두 손잡이가 겹치면 누른 방향으로)
    const dLo = Math.abs(x - toX(lo));
    const dHi = Math.abs(x - toX(hi));
    live.current.active = dLo < dHi || (dLo === dHi && x < toX(lo)) ? 0 : 1;
    live.current.startX = x;
    live.current.startPageX = e.nativeEvent.pageX;
    update(x);
  };
  const onMove = (e: GestureResponderEvent) =>
    update(live.current.startX + (e.nativeEvent.pageX - live.current.startPageX));
  const onEnd = () => onChangeRef.current(...live.current.vals);

  const usable = Math.max(width - THUMB, 1);
  const pos = (v: number) => THUMB / 2 + ((v - min) / (max - min)) * usable;
  const [lo, hi] = vals;
  const peak = Math.max(1, ...(histogram ?? [1]));

  return (
    <View style={styles.wrap}>
      <View style={styles.values}>
        <Text style={[styles.value, { color: c.text }]}>{format(lo, 'low')}</Text>
        <Text style={{ color: c.textSecondary }}>—</Text>
        <Text style={[styles.value, { color: c.text }]}>{format(hi, 'high')}</Text>
      </View>

      {histogram && (
        <View style={[styles.histogram, { paddingHorizontal: THUMB / 2 }]}>
          {histogram.map((n, i) => {
            const from = min + (i / histogram.length) * (max - min);
            const to = min + ((i + 1) / histogram.length) * (max - min);
            const inRange = to > lo && from <= hi;
            return (
              <View
                key={i}
                style={[
                  styles.bar,
                  { height: 4 + (n / peak) * 40, backgroundColor: inRange ? c.accent : c.border },
                ]}
              />
            );
          })}
        </View>
      )}

      {/* 제스처는 이 상자 하나가 받는다 (손잡이는 pointerEvents="none" 이라 위치 계산이 상자 기준이 됨) */}
      <View
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderTerminationRequest={() => false}
        onResponderGrant={onGrant}
        onResponderMove={onMove}
        onResponderRelease={onEnd}
        onResponderTerminate={onEnd}
        accessibilityRole="adjustable"
        accessibilityLabel={`가격 범위 ${format(lo, 'low')}부터 ${format(hi, 'high')}까지`}
        onLayout={(e) => {
          live.current.width = e.nativeEvent.layout.width;
          setWidth(e.nativeEvent.layout.width);
        }}
        style={styles.touch}>
        <View pointerEvents="none" style={[styles.track, { backgroundColor: c.border, left: THUMB / 2, right: THUMB / 2 }]} />
        {width > 0 && (
          <>
            <View
              pointerEvents="none"
              style={[styles.track, { backgroundColor: c.accent, left: pos(lo), width: Math.max(pos(hi) - pos(lo), 0) }]}
            />
            {[lo, hi].map((v, i) => (
              <View
                key={i}
                pointerEvents="none"
                style={[
                  styles.thumb,
                  { left: pos(v) - THUMB / 2, backgroundColor: c.backgroundElement, borderColor: c.accent },
                ]}
              />
            ))}
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  values: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 },
  value: { fontSize: 16, fontWeight: '700' },
  histogram: { flexDirection: 'row', alignItems: 'flex-end', gap: 2, height: 48 },
  bar: { flex: 1, borderTopLeftRadius: 2, borderTopRightRadius: 2 },
  touch: { height: 40, justifyContent: 'center', cursor: 'pointer' },
  track: { position: 'absolute', height: 4, borderRadius: 2, top: 18 },
  thumb: { position: 'absolute', top: 7, width: THUMB, height: THUMB, borderRadius: THUMB / 2, borderWidth: 3 },
});
