// 앱 색상 (라이트/다크). 화면에서는 useColors() 훅으로 가져다 쓴다.

export const Colors = {
  light: {
    text: '#16171A',
    background: '#FAFAFB',
    backgroundElement: '#FFFFFF',
    backgroundSelected: '#ECEDF0',
    textSecondary: '#60646C',
    border: '#E2E3E7',
    accent: '#E5484D',
    accentSoft: '#FDECEC',
    onAccent: '#FFFFFF',
    saturday: '#2563EB', // 달력 토요일 글자
  },
  dark: {
    text: '#EDEEF0',
    background: '#111113',
    backgroundElement: '#1C1D20',
    backgroundSelected: '#2A2C30',
    textSecondary: '#A6A9B0',
    border: '#2E3035',
    accent: '#FF6369',
    accentSoft: '#3B1D1F',
    onAccent: '#1A0B0C',
    saturday: '#7AA7FF',
  },
} as const;
