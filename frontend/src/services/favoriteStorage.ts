import { API_BASE_URL } from '../api/config';
import { privateFetch } from '../api/privateClient';

const EVENT_NAME = 'vfit_favorites_changed';

interface FavoritesPayload {
  data: {
    product_ids: string[];
    count: number;
    is_favorite?: boolean;
  } | null;
  error: { code: string; message: string } | null;
}

// In-memory cache synced with PostgreSQL `user_favorites` (zero hardcoded mock data!)
let cachedFavorites: string[] = [];

function notify(next: string[]): void {
  cachedFavorites = [...next];
  window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: cachedFavorites }));
}

export const favoriteStorage = {
  getFavorites(): string[] {
    return cachedFavorites;
  },

  isFavorite(productId: string): boolean {
    return cachedFavorites.includes(productId);
  },

  clear(): void {
    notify([]);
  },

  async syncFromServer(): Promise<string[]> {
    try {
      const res = await privateFetch(`${API_BASE_URL}/api/v1/favorites`);
      if (!res.ok) {
        if (res.status === 401) notify([]);
        return cachedFavorites;
      }
      const payload = (await res.json()) as FavoritesPayload;
      const ids = payload.data?.product_ids ?? [];
      notify(ids);
      return ids;
    } catch {
      return cachedFavorites;
    }
  },

  async toggleFavoriteAsync(productId: string): Promise<boolean> {
    const res = await privateFetch(
      `${API_BASE_URL}/api/v1/favorites/${encodeURIComponent(productId)}/toggle`,
      { method: 'POST' },
    );
    const payload = (await res.json()) as FavoritesPayload;
    if (!res.ok || payload.error || !payload.data) {
      throw new Error(payload.error?.message ?? 'Vui lòng đăng nhập để lưu sản phẩm yêu thích.');
    }
    notify(payload.data.product_ids);
    return Boolean(payload.data.is_favorite);
  },

  // Backward-compatible sync wrapper that optimistically toggles and persists to DB
  toggleFavorite(productId: string): boolean {
    const exists = cachedFavorites.includes(productId);
    const optimistic = exists
      ? cachedFavorites.filter((id) => id !== productId)
      : [productId, ...cachedFavorites];
    notify(optimistic);
    void this.toggleFavoriteAsync(productId).catch(() => {
      // Roll back to server truth on failure (e.g. unauthenticated)
      void this.syncFromServer();
    });
    return !exists;
  },

  addFavorite(productId: string): void {
    if (!cachedFavorites.includes(productId)) {
      this.toggleFavorite(productId);
    }
  },

  removeFavorite(productId: string): void {
    if (cachedFavorites.includes(productId)) {
      this.toggleFavorite(productId);
    }
  },

  subscribe(listener: () => void): () => void {
    window.addEventListener(EVENT_NAME, listener);
    return () => window.removeEventListener(EVENT_NAME, listener);
  },
};
