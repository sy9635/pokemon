import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Chip } from '@/components/chip';
import { DateRangeCalendar } from '@/components/date-range-calendar';
import { RangeSlider } from '@/components/range-slider';
import { useColors } from '@/hooks/use-colors';
import {
  Conditions,
  DATE_PRESETS,
  NO_DATE,
  PRICE_SLIDER_MAX,
  PRICE_SLIDER_STEP,
  RADIUS_PRESETS,
  dateChipLabel,
  datePreset,
  hasPrice,
  manwon,
  priceRangeLabel,
  shortArea,
} from '@/lib/conditions';

export type Count = { name: string; count: number };

const POP = '대중음악';

type Panel = 'genre' | 'area' | 'price' | 'date' | null;

type Props = {
  conditions: Conditions;
  genres: Count[]; // 대중음악·연극·뮤지컬
  areas: Count[];
  subGenres: Record<string, Count[]>; // 장르별로 분류가 끝난 세부 장르
  priceHistogram: number[]; // 가격 슬라이더 위 분포 막대
  // 내 주변: 위치는 부모(useMyLocation)가 받아 온다
  locating: boolean;
  locationError: string | null;
  onLocate: () => Promise<{ lat: number; lng: number } | null>;
  onChange: (next: Conditions) => void;
};

const NO_PRICE = { minPrice: null, maxPrice: null };

// 입력창 위에 놓이는 조건 버튼 줄.
// 버튼을 누르면 아래에 선택지가 펼쳐지고, 고르면 닫힌다. 문장에서 뽑은 조건도 여기에 그대로 표시된다.
// 세부 장르 버튼은 공연 장르를 고른 뒤에 나타난다 (기획서 4장).
export function ConditionBar({
  conditions: c,
  genres,
  areas,
  subGenres,
  priceHistogram,
  locating,
  locationError,
  onLocate,
  onChange,
}: Props) {
  const colors = useColors();
  const [open, setOpen] = useState<Panel>(null);
  const toggle = (p: Panel) => setOpen((cur) => (cur === p ? null : p));
  const set = (patch: Partial<Conditions>, close = true) => {
    onChange({ ...c, ...patch });
    if (close) setOpen(null);
  };
  const toggleSubGenre = (g: string) =>
    set({ subGenres: c.subGenres.includes(g) ? c.subGenres.filter((x) => x !== g) : [...c.subGenres, g] }, false);

  const hasDate = !!(c.dateFrom || c.dateTo);
  // 대중음악은 '대중음악'으로 묶지 않고 발라드·힙합 같은 세부 장르를 바로 보여 준다.
  // 연극·뮤지컬은 고른 뒤에 그 아래 세부 장르(코미디, 로맨스 등)가 나타난다.
  const isPop = c.genre === POP;
  const genreLabel = !c.genre
    ? '장르'
    : c.subGenres.length
      ? isPop
        ? c.subGenres.join(', ')
        : `${c.genre} · ${c.subGenres.join(', ')}`
      : isPop
        ? '콘서트 전체'
        : c.genre;
  const popList = subGenres[POP] ?? [];
  const otherGenres = genres.filter((g) => g.name !== POP);
  const subList = c.genre && !isPop ? (subGenres[c.genre] ?? []) : [];

  // 내 주변 반경 고르기: 위치가 없으면 먼저 위치를 받아 온다. 내 주변을 쓰면 시도 조건은 지운다
  const pickRadius = async (radiusKm: number) => {
    const here = c.near ?? (await onLocate());
    if (!here) return;
    set({ near: { lat: here.lat, lng: here.lng, radiusKm }, area: null });
  };
  const areaLabel = c.near ? `내 주변 ${c.near.radiusKm}km` : c.area ? shortArea(c.area) : '지역';

  // 대중음악 세부 장르 버튼: 다른 장르가 골라져 있으면 대중음악으로 바꾸고, 대중음악이면 켜고 끈다
  const togglePop = (g: string) => {
    if (!isPop) return set({ genre: POP, subGenres: [g] }, false);
    const next = c.subGenres.includes(g) ? c.subGenres.filter((x) => x !== g) : [...c.subGenres, g];
    set({ genre: next.length ? POP : null, subGenres: next }, false);
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.row}>
        <Chip
          label={genreLabel}
          selected={!!c.genre || open === 'genre'}
          onPress={() => toggle('genre')}
          onClear={c.genre ? () => set({ genre: null, subGenres: [] }) : undefined}
        />
        <Chip
          label={areaLabel}
          selected={!!c.area || !!c.near || open === 'area'}
          onPress={() => toggle('area')}
          onClear={c.area || c.near ? () => set({ area: null, near: null }) : undefined}
        />
        <Chip
          label={hasPrice(c) ? priceRangeLabel(c.minPrice, c.maxPrice) : '가격대'}
          selected={hasPrice(c) || open === 'price'}
          onPress={() => toggle('price')}
          onClear={hasPrice(c) ? () => set(NO_PRICE) : undefined}
        />
        <Chip
          label={hasDate ? dateChipLabel(c) : '날짜'}
          selected={hasDate || open === 'date'}
          onPress={() => toggle('date')}
          onClear={hasDate ? () => set(NO_DATE) : undefined}
        />
      </View>

      {open && (
        <View style={[styles.panel, { backgroundColor: colors.backgroundElement, borderColor: colors.border }]}>
          {open === 'genre' && (
            <>
              <View style={styles.row}>
                <Chip label="전체" selected={!c.genre} onPress={() => set({ genre: null, subGenres: [] })} />
                {popList.map((g) => (
                  <Chip
                    key={`pop-${g.name}`}
                    label={`${g.name === '기타' ? '기타 콘서트' : g.name} ${g.count}`}
                    selected={isPop && c.subGenres.includes(g.name)}
                    onPress={() => togglePop(g.name)}
                  />
                ))}
                {otherGenres.map((g) => (
                  <Chip
                    key={g.name}
                    label={`${g.name} ${g.count}`}
                    selected={c.genre === g.name}
                    // 연극·뮤지컬을 고르면 세부 장르는 초기화하고, 세부 장르를 고를 수 있게 패널은 열어 둔다
                    onPress={() => set({ genre: g.name, subGenres: c.genre === g.name ? c.subGenres : [] }, false)}
                  />
                ))}
              </View>
              <Text style={[styles.note, { color: colors.textSecondary }]}>
                콘서트 장르는 여러 개를 함께 고를 수 있어요.
              </Text>
              {c.genre &&
                !isPop &&
                (subList.length > 0 ? (
                  <>
                    <Text style={[styles.label, { color: colors.textSecondary }]}>
                      {c.genre} 세부 장르 (여러 개 고를 수 있어요)
                    </Text>
                    <View style={styles.row}>
                      {subList.map((g) => (
                        <Chip
                          key={g.name}
                          label={`${g.name} ${g.count}`}
                          selected={c.subGenres.includes(g.name)}
                          onPress={() => toggleSubGenre(g.name)}
                        />
                      ))}
                    </View>
                  </>
                ) : (
                  <Text style={[styles.note, { color: colors.textSecondary }]}>
                    {c.genre} 세부 장르는 `npm run classify`로 분류를 마치면 이곳에 나타납니다.
                  </Text>
                ))}
            </>
          )}
          {open === 'area' && (
            <View style={styles.section}>
              <Text style={[styles.label, { color: colors.textSecondary }]}>
                📍 내 주변 (가까운 순으로 보여 줘요)
              </Text>
              <View style={styles.row}>
                {RADIUS_PRESETS.map((r) => (
                  <Chip
                    key={r}
                    label={`${r}km 이내`}
                    selected={c.near?.radiusKm === r}
                    disabled={locating}
                    onPress={() => pickRadius(r)}
                  />
                ))}
                {locating && <Text style={[styles.note, { color: colors.textSecondary }]}>위치 확인 중…</Text>}
              </View>
              {locationError && <Text style={[styles.note, { color: colors.accent }]}>{locationError}</Text>}
              <Text style={[styles.label, { color: colors.textSecondary }]}>지역</Text>
              <View style={styles.row}>
                <Chip label="전체" selected={!c.area && !c.near} onPress={() => set({ area: null, near: null })} />
                {areas.map((a) => (
                  <Chip
                    key={a.name}
                    label={`${shortArea(a.name)} ${a.count}`}
                    selected={c.area === a.name}
                    onPress={() => set({ area: a.name, near: null })}
                  />
                ))}
              </View>
            </View>
          )}
          {open === 'price' && (
            <View style={styles.section}>
              <RangeSlider
                // 값이 바뀌면(초기화, 문장 검색) 슬라이더를 새로 그린다
                key={`${c.minPrice}-${c.maxPrice}`}
                min={0}
                max={PRICE_SLIDER_MAX}
                step={PRICE_SLIDER_STEP}
                low={Math.min(c.minPrice ?? 0, PRICE_SLIDER_MAX)}
                high={Math.min(c.maxPrice ?? PRICE_SLIDER_MAX, PRICE_SLIDER_MAX)}
                histogram={priceHistogram}
                format={(v, edge) =>
                  edge === 'high' && v >= PRICE_SLIDER_MAX ? `${manwon(v)} 원 이상` : `${manwon(v)} 원`
                }
                // 왼쪽 끝은 '하한 없음', 오른쪽 끝은 '상한 없음'
                onChange={(lo, hi) =>
                  set({ minPrice: lo > 0 ? lo : null, maxPrice: hi < PRICE_SLIDER_MAX ? hi : null }, false)
                }
              />
              <View style={styles.footer}>
                <Text style={[styles.note, { color: colors.textSecondary, flex: 1 }]}>
                  손잡이를 끌어 가격 범위를 정하세요. 막대는 공연 최저가 분포예요.
                </Text>
                {hasPrice(c) && <Chip label="상관없음" onPress={() => set(NO_PRICE, false)} />}
              </View>
            </View>
          )}
          {open === 'date' && (
            <View style={styles.section}>
              <View style={styles.row}>
                <Chip label="상관없음" selected={!hasDate} onPress={() => set(NO_DATE)} />
                {DATE_PRESETS.map((d) => (
                  <Chip
                    key={d.key}
                    label={d.label}
                    selected={c.dateLabel === d.label}
                    onPress={() => set(datePreset(d.key))}
                  />
                ))}
              </View>
              <DateRangeCalendar
                from={c.dateFrom}
                to={c.dateTo}
                onChange={(from, to) => set({ dateFrom: from, dateTo: to, dateLabel: null })}
              />
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 8 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  panel: { gap: 10, padding: 12, borderRadius: 16, borderWidth: 1 },
  label: { fontSize: 13, fontWeight: '600' },
  section: { gap: 12 },
  footer: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  note: { fontSize: 13, lineHeight: 19 },
});
