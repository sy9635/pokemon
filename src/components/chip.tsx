import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useColors } from '@/hooks/use-colors';

type Props = {
  label: string;
  selected?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  onClear?: () => void; // 있으면 오른쪽에 ✕ 버튼 표시
};

// 버튼 안에 버튼을 넣을 수 없어서(웹 HTML 규칙), 테두리 상자 안에 본문 버튼과 ✕ 버튼을 나란히 둔다.
export function Chip({ label, selected, disabled, onPress, onClear }: Props) {
  const c = useColors();
  const fg = selected ? c.accent : c.text;
  return (
    <View
      style={[
        styles.chip,
        {
          backgroundColor: selected ? c.accentSoft : c.backgroundElement,
          borderColor: selected ? c.accent : c.border,
          opacity: disabled ? 0.45 : 1,
        },
      ]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected, disabled }}
        disabled={disabled || !onPress}
        onPress={onPress}
        style={({ pressed }) => [styles.main, onClear && styles.mainWithClear, { opacity: pressed ? 0.6 : 1 }]}>
        <Text style={[styles.label, { color: fg }]} numberOfLines={1}>
          {label}
        </Text>
      </Pressable>
      {onClear && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${label} 조건 지우기`}
          hitSlop={6}
          onPress={onClear}
          style={({ pressed }) => [styles.clearBtn, { opacity: pressed ? 0.6 : 1 }]}>
          <Text style={[styles.clear, { color: fg }]}>✕</Text>
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  chip: { flexDirection: 'row', alignItems: 'center', borderRadius: 999, borderWidth: 1 },
  main: { paddingHorizontal: 12, paddingVertical: 7 },
  mainWithClear: { paddingRight: 4 },
  label: { fontSize: 14, fontWeight: '500' },
  clearBtn: { paddingLeft: 4, paddingRight: 10, paddingVertical: 7 },
  clear: { fontSize: 12, fontWeight: '700' },
});
