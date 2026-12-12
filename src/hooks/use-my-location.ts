// 기기(브라우저)의 현재 위치를 한 번 받아 온다. 위치 권한은 버튼을 누를 때만 묻는다.
// 문서: https://docs.expo.dev/versions/v58.0.0/sdk/location/

import * as Location from 'expo-location';
import { useState } from 'react';

export type LatLng = { lat: number; lng: number };

export function useMyLocation() {
  const [location, setLocation] = useState<LatLng | null>(null);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const locate = async (): Promise<LatLng | null> => {
    if (location) return location;
    setLocating(true);
    setError(null);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setError('위치 권한이 없어 내 주변 공연을 찾을 수 없어요. 브라우저나 기기 설정에서 위치를 허용해 주세요.');
        return null;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      const here = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      setLocation(here);
      return here;
    } catch {
      setError('현재 위치를 가져오지 못했어요. 잠시 뒤 다시 시도해 주세요.');
      return null;
    } finally {
      setLocating(false);
    }
  };

  return { location, locating, error, locate };
}
