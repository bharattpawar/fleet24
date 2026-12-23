import { useEffect, useState } from 'react';

/** Whole seconds until `time` (from Date.now()), counting down to 0. */
export function useSecondsLeft(time: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = () => {
      setNow(Date.now());
      if (Date.now() >= time) clearInterval(timer);
    };
    const timer = setInterval(tick, 1000);
    const first = setTimeout(tick, 0);
    return () => {
      clearInterval(timer);
      clearTimeout(first);
    };
  }, [time]);
  return Math.max(0, Math.ceil((time - now) / 1000));
}
