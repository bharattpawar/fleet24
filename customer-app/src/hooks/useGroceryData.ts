import { useCallback, useEffect, useEffectEvent, useState } from 'react';

/** Loads data for `key`, ignoring answers that arrive after the key has changed. */
export function useGroceryData<T>(key: string, load: () => Promise<T>) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: T; error?: unknown }>();
  const requestKey = `${key}#${attempt}`;
  const runLoad = useEffectEvent(load);

  useEffect(() => {
    let live = true;
    runLoad().then(
      data => { if (live) setResult({ key: requestKey, data }); },
      (error: unknown) => { if (live) setResult({ key: requestKey, error }); },
    );
    return () => { live = false; };
  }, [requestKey]);

  const current = result?.key === requestKey ? result : undefined;
  return {
    data: current?.data,
    error: current?.error,
    isLoading: !current,
    hasError: Boolean(current && current.data === undefined),
    retry: useCallback(() => setAttempt(value => value + 1), []),
  };
}
