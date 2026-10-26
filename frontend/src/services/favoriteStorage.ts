const FAVORITES_KEY = 'vfit_favorites';
const EVENT_NAME = 'vfit_favorites_changed';

export const favoriteStorage = {
  getFavorites(): string[] {
    try {
      const data = localStorage.getItem(FAVORITES_KEY);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  },

  isFavorite(productId: string): boolean {
    const favs = this.getFavorites();
    return favs.includes(productId);
  },

  toggleFavorite(productId: string): boolean {
    try {
      const favs = this.getFavorites();
      const exists = favs.includes(productId);
      const updated = exists ? favs.filter((id) => id !== productId) : [...favs, productId];
      localStorage.setItem(FAVORITES_KEY, JSON.stringify(updated));
      window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: updated }));
      return !exists;
    } catch {
      return false;
    }
  },

  subscribe(listener: () => void): () => void {
    window.addEventListener(EVENT_NAME, listener);
    return () => window.removeEventListener(EVENT_NAME, listener);
  },
};
