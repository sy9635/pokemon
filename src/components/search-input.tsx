import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useColors } from '@/hooks/use-colors';

type Props = {
  value: string;
  onChangeText: (t: string) => void;
  onSubmit: () => void;
  autoFocus?: boolean;
  placeholder: string;
  busy?: boolean;
};

export function SearchInput({ value, onChangeText, onSubmit, autoFocus, placeholder, busy }: Props) {
  const c = useColors();
  return (
    <View style={[styles.box, { backgroundColor: c.backgroundElement, borderColor: c.border }]}>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        autoFocus={autoFocus}
        returnKeyType="search"
        placeholder={placeholder}
        placeholderTextColor={c.textSecondary}
        accessibilityLabel="공연 검색"
        style={[styles.input, { color: c.text }]}
      />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="검색"
        onPress={onSubmit}
        disabled={busy}
        style={({ pressed }) => [styles.send, { backgroundColor: c.accent, opacity: busy ? 0.5 : pressed ? 0.8 : 1 }]}>
        <Text style={[styles.sendText, { color: c.onAccent }]}>{busy ? '찾는 중' : '검색'}</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 18,
    paddingRight: 6,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
  },
  input: { flex: 1, fontSize: 16, paddingVertical: 10, minWidth: 0 },
  send: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: 999 },
  sendText: { fontSize: 15, fontWeight: '700' },
});
