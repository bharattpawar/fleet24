import { useEffect, useRef, useState } from 'react';
import { ApiError, apiRequest } from '../api/client';
import { onlySection, sectionOf, withSection } from '../api/section';
import { useSection } from '../context/SectionContext';
import type { OutletSummary } from '../components/RestaurantCard';
import type { FeedDish, VegFacts } from '../utils/homeFeed';

export interface SearchResult {
  query: string;
  outlets: OutletSummary[];
  dishes: { outlet: OutletSummary; dish: FeedDish }[];
  vegByOutlet: Record<string, VegFacts>;
  cuisinesByOutlet: Record<string, string[]>;
  categoriesByOutlet: Record<string, string[]>;
}

export type SearchState =
  | { status: 'idle' }
  /** `previous` is what the last search found, to keep on screen meanwhile. */
  | { status: 'loading'; query: string; previous?: SearchResult }
  | { status: 'done'; result: SearchResult }
  | { status: 'error'; query: string; offline: boolean };

/**
 * Backend search (restaurants, cuisines, categories, dishes) with a short debounce.
 * `submit` runs immediately (keyboard search button). Stale responses are ignored.
 */
export function useHomeSearch(query: string, coordinates: string, delayMs = 350) {
  const [state, setState] = useState<SearchState>({ status: 'idle' });
  const [nonce, setNonce] = useState(0);
  const latest = useRef(0);
  const term = query.trim();
  const section = useSection();

  useEffect(() => {
    const id = ++latest.current;
    if (term.length < 2) {
      void Promise.resolve().then(() => { if (id === latest.current) setState({ status: 'idle' }); });
      return;
    }
    const run = () => {
      setState(current => ({ status: 'loading', query: term, previous: current.status === 'done' ? current.result : current.status === 'loading' ? current.previous : undefined }));
      const params = `q=${encodeURIComponent(term)}${coordinates ? '&' + coordinates.replace(/^\?/, '') : ''}`;
      apiRequest<SearchResult>(withSection(`/public/search?${params}`, section))
        .then(result => { if (id === latest.current) setState({ status: 'done', result: section === 'food' ? result : { ...result, outlets: onlySection(result.outlets, section), dishes: result.dishes.filter(({ outlet }) => sectionOf(outlet) === section) } }); })
        .catch(error => { if (id === latest.current) setState({ status: 'error', query: term, offline: error instanceof ApiError && error.statusCode === 0 }); });
    };
    const timer = setTimeout(run, nonce ? 0 : delayMs);
    return () => clearTimeout(timer);
  }, [term, coordinates, delayMs, nonce, section]);

  return { search: state, submitSearch: () => setNonce(n => n + 1) };
}
