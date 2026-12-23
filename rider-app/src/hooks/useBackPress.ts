import { useEffect, useRef } from 'react';
import { BackHandler, Platform } from 'react-native';

/** Android back button. Return true when the press was used; otherwise Android leaves the app. */
export function useBackPress(onBack: () => boolean) {
  const latest = useRef(onBack);
  useEffect(() => {
    latest.current = onBack;
  });
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => latest.current());
    return () => subscription.remove();
  }, []);
}
