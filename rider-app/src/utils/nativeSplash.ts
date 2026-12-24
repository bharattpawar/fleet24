import * as SplashScreen from 'expo-splash-screen';

/** The phone's own splash must never outlive this, whatever happens to the app's splash. */
const LIMIT = 4000;

/** Call once as the app loads: keeps the phone's splash up until the app has drawn its own. */
export function holdNativeSplash() {
  SplashScreen.preventAutoHideAsync().catch(() => {});
  setTimeout(releaseNativeSplash, LIMIT);
}

export function releaseNativeSplash() {
  try { SplashScreen.hide(); } catch {}
}
