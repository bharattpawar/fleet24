import { useEffect, useEffectEvent } from 'react';
import { BackHandler, Platform } from 'react-native';
import { useIsActive } from '../navigation/LayerStack';

/** Returns true when it dealt with the press. */
type Handler = () => boolean;

const screens: Handler[] = [];
const shells: Handler[] = [];
let subscription: { remove: () => void } | null = null;

const newestFirst = (handlers: Handler[]) => [...handlers].reverse();

/** Screens go before the shell. When nobody handles the press, Android closes the app. */
const onPress = () => [...newestFirst(screens), ...newestFirst(shells)].some((handler) => handler());

/**
 * Handles Android's back button while this screen is the one in front. Screens step back inside
 * themselves; the app's shell (`shell: true`) then closes layers and switches tabs. Android does
 * not send back presses here while a Modal is open: a Modal handles them in `onRequestClose`.
 */
export function useAndroidBack(handler: Handler, { shell = false }: { shell?: boolean } = {}) {
  const active = useIsActive();
  const handle = useEffectEvent(handler);

  useEffect(() => {
    if (Platform.OS !== 'android' || !active) return;
    const list = shell ? shells : screens;
    const entry: Handler = () => handle();
    list.push(entry);
    subscription ??= BackHandler.addEventListener('hardwareBackPress', onPress);
    return () => {
      list.splice(list.indexOf(entry), 1);
      if (screens.length + shells.length === 0) {
        subscription?.remove();
        subscription = null;
      }
    };
  }, [active, shell]);
}
