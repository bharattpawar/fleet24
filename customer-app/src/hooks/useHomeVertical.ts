import { useCallback, useEffect, useRef, useState } from 'react';
import { preferenceStorage } from '../api/storage';
import type { Section } from '../api/section';

export type Vertical = Section;

export const VERTICAL_KEY = 'fleet24_home_vertical';

/** The section chosen on Home (Food or Grocery), remembered between app launches. */
export function useHomeVertical() {
  const [vertical, setVertical] = useState<Vertical>('food');
  const [isReady, setIsReady] = useState(false);
  const chosen = useRef(false);

  useEffect(() => {
    void preferenceStorage.get(VERTICAL_KEY).then(saved => {
      // A tap made while the saved choice was loading wins.
      if (saved === 'grocery' && !chosen.current) setVertical('grocery');
      setIsReady(true);
    });
  }, []);

  const chooseVertical = useCallback((next: Vertical) => {
    chosen.current = true;
    setVertical(next);
    void preferenceStorage.set(VERTICAL_KEY, next);
  }, []);

  return { vertical, chooseVertical, isReady };
}
