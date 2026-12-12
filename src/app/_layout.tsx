import { DefaultTheme, Stack, ThemeProvider } from 'expo-router';

import { useColors } from '@/hooks/use-colors';

export default function RootLayout() {
  const c = useColors();
  return (
    <ThemeProvider
      value={{ ...DefaultTheme, colors: { ...DefaultTheme.colors, background: c.background, text: c.text } }}>
      <Stack
        screenOptions={{ headerShown: false, title: '티켓-gpt', contentStyle: { backgroundColor: c.background } }}
      />
    </ThemeProvider>
  );
}
