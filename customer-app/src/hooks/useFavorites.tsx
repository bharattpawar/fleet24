import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';

/**
 * Hearted restaurants, stored on the server per customer.
 * Toggle is optimistic and rolls back if the request fails.
 */
function useSavedFavorites(isAuthenticated: boolean) {
  const [ids, setIds] = useState<Set<string>>(new Set());
  /** As the server last sent them, without the hearts tapped since. */
  const [loadedIds, setLoadedIds] = useState(ids);
  const [error, setError] = useState('');
  const version = useRef(0);

  useEffect(() => {
    const current = ++version.current;
    if (!isAuthenticated) {
      void Promise.resolve().then(() => { if (current === version.current) { setIds(new Set()); setLoadedIds(new Set()); } });
      return;
    }
    apiRequest<{ outletIds: string[] }>('/customer/favorites')
      .then(data => {
        if (current !== version.current) return;
        const saved = new Set(data.outletIds);
        setIds(saved);
        setLoadedIds(saved);
      })
      .catch(() => { /* hearts simply start empty */ });
  }, [isAuthenticated]);

  const toggle = useCallback(async (outletId: string) => {
    const wasFavorite = ids.has(outletId);
    const apply = (favorite: boolean) => setIds(prev => {
      const next = new Set(prev);
      if (favorite) next.add(outletId); else next.delete(outletId);
      return next;
    });
    apply(!wasFavorite);
    setError('');
    try {
      await apiRequest(`/customer/favorites/${outletId}`, { method: wasFavorite ? 'DELETE' : 'PUT' });
    } catch {
      apply(wasFavorite);
      setError('Couldn’t update favourites. Try again.');
    }
  }, [ids]);

  return useMemo(() => ({ favoriteIds: ids, loadedIds, toggleFavorite: toggle, favoritesError: error }), [ids, loadedIds, toggle, error]);
}

const FavoritesContext = createContext<ReturnType<typeof useSavedFavorites> | null>(null);

/** Home and search show the same hearts. */
export function FavoritesProvider({ children }: { children: React.ReactNode }) {
  const favorites = useSavedFavorites(useAuth().isAuthenticated);
  return <FavoritesContext.Provider value={favorites}>{children}</FavoritesContext.Provider>;
}

export function useFavorites() {
  const favorites = useContext(FavoritesContext);
  if (!favorites) throw new Error('useFavorites needs a FavoritesProvider');
  return favorites;
}
