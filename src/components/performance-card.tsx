import { Image } from 'expo-image';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import { useColors } from '@/hooks/use-colors';
import { formatKm, formatPeriod, formatPrice, shortArea } from '@/lib/conditions';

export type Performance = {
  id: string;
  title: string;
  startDate: string;
  endDate: string;
  venue: string;
  area: string;
  distanceKm?: number; // 내 주변으로 찾을 때만
  cast: string[];
  genre: string;
  subGenres: string[];
  priceText: string;
  priceMin: number | null;
  priceMax: number | null;
  poster: string;
  bookings: { name: string; url: string }[];
};

type Props = {
  item: Performance;
  reason: string; // 추천 이유: LLM 문장, 없으면 조건 일치 문구
  aiReason: boolean; // reason 이 LLM 이 쓴 문장인지
  reasonPending?: boolean; // 추천 이유를 쓰는 중 (카드 먼저 보여 주고 나중에 채움)
  compact: boolean; // 모바일: 포스터를 왼쪽에 작게
};

export function PerformanceCard({ item, reason, aiReason, reasonPending, compact }: Props) {
  const c = useColors();

  const info = (
    <View style={[styles.info, compact && styles.infoCompact]}>
      <Text style={[styles.title, { color: c.text }]} numberOfLines={2}>
        {item.title}
      </Text>
      <Text style={[styles.meta, { color: c.textSecondary }]} numberOfLines={1}>
        {formatPeriod(item.startDate, item.endDate)}
      </Text>
      <Text style={[styles.meta, { color: c.textSecondary }]} numberOfLines={1}>
        {item.distanceKm != null && (
          <Text style={{ color: c.accent, fontWeight: '700' }}>📍 {formatKm(item.distanceKm)} · </Text>
        )}
        {shortArea(item.area)} · {item.venue}
      </Text>
      {item.cast.length > 0 && (
        <Text style={[styles.meta, { color: c.textSecondary }]} numberOfLines={1}>
          출연 {item.cast.join(', ')}
        </Text>
      )}
      <Text style={[styles.price, { color: c.text }]} numberOfLines={1}>
        {formatPrice(item.priceMin, item.priceMax, item.priceText)}
      </Text>
      <Text style={[styles.meta, { color: c.textSecondary }]} numberOfLines={1}>
        #{[item.genre, ...item.subGenres].join(' #')}
      </Text>
      {reasonPending ? (
        <View style={[styles.reason, { backgroundColor: c.backgroundSelected }]}>
          <Text style={[styles.reasonText, { color: c.textSecondary }]}>✨ 추천 이유를 쓰는 중…</Text>
        </View>
      ) : reason !== '' && (
        <View style={[styles.reason, { backgroundColor: c.accentSoft }]}>
          <Text style={[styles.reasonText, { color: c.accent }]} numberOfLines={3}>
            {aiReason ? '✨ ' : '✓ '}
            {reason}
          </Text>
        </View>
      )}
      <View style={styles.bookings}>
        {item.bookings.slice(0, 3).map((b) => (
          <Pressable
            key={b.url}
            accessibilityRole="link"
            onPress={() => Linking.openURL(b.url)}
            style={({ pressed }) => [
              styles.bookBtn,
              { borderColor: c.accent, opacity: pressed ? 0.7 : 1 },
            ]}>
            <Text style={[styles.bookText, { color: c.accent }]} numberOfLines={1}>
              {b.name || '예매하기'}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );

  return (
    <View
      style={[
        styles.card,
        compact && styles.cardCompact,
        { backgroundColor: c.backgroundElement, borderColor: c.border },
      ]}>
      <Image
        source={item.poster ? { uri: item.poster } : undefined}
        contentFit="cover"
        transition={150}
        accessibilityLabel={`${item.title} 포스터`}
        style={[compact ? styles.posterCompact : styles.poster, { backgroundColor: c.backgroundSelected }]}
      />
      {info}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flex: 1, borderRadius: 16, borderWidth: 1, overflow: 'hidden' },
  cardCompact: { flexDirection: 'row', padding: 12, gap: 12 },
  poster: { width: '100%', aspectRatio: 3 / 4 },
  posterCompact: { width: 96, aspectRatio: 3 / 4, borderRadius: 10 },
  // flex: 1 은 웹에서 기준 높이를 0으로 잡아 세로 카드의 정보 영역이 사라지므로 flexGrow만 쓴다
  info: { flexGrow: 1, flexShrink: 1, gap: 4, padding: 14, paddingTop: 12, minWidth: 0 },
  infoCompact: { flex: 1, padding: 0 },
  title: { fontSize: 16, fontWeight: '700', lineHeight: 22 },
  meta: { fontSize: 13, lineHeight: 18 },
  price: { fontSize: 14, fontWeight: '600', marginTop: 2 },
  reason: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 5, borderRadius: 8, marginTop: 4 },
  reasonText: { fontSize: 12, fontWeight: '600', lineHeight: 17 },
  bookings: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  bookBtn: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 5 },
  bookText: { fontSize: 12, fontWeight: '600' },
});
