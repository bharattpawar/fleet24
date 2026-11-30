declare global {
  interface Window {
    google?: any;
    __fleet24AdminMaps?: Promise<any>;
  }
}

/** Browser Maps JavaScript API key (restrict it by HTTP referrer in Google Cloud). */
export const MAPS_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined;

/** Loads the Google Maps JavaScript API once per page and resolves with `google.maps`. */
export function loadMaps(key: string): Promise<any> {
  if (window.google?.maps) return Promise.resolve(window.google.maps);
  if (!window.__fleet24AdminMaps) {
    window.__fleet24AdminMaps = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly`;
      script.async = true;
      script.onload = () => (window.google?.maps ? resolve(window.google.maps) : reject(new Error('Maps failed to load')));
      script.onerror = () => {
        window.__fleet24AdminMaps = undefined;
        reject(new Error('Maps failed to load'));
      };
      document.head.appendChild(script);
    });
  }
  return window.__fleet24AdminMaps;
}
