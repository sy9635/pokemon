import { useSyncExternalStore } from 'react';
import { useColorScheme } from 'react-native';

import { Colors } from '@/constants/theme';

export type Palette = (typeof Colors)['light'] | (typeof Colors)['dark'];

const noopSubscribe = () => () => {};

// 웹은 서버에서 먼저 그린 HTML을 브라우저가 이어받는데(hydration), 서버는 사용자의
// 다크 모드 설정을 모른다. 서버 렌더링과 hydration 중에는 라이트로 그리고, 그 뒤 실제 설정을 적용한다.
export function useColors(): Palette {
  const scheme = useColorScheme();
  const hydrated = useSyncExternalStore(
    noopSubscribe,
    () => true, // 브라우저(hydration 이후)·앱
    () => false, // 서버 렌더링·hydration 중
  );
  return Colors[hydrated && scheme === 'dark' ? 'dark' : 'light'];
}
