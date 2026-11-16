const FAVORITES_KEY = 'vfit_favorites';
const EVENT_NAME = 'vfit_favorites_changed';

// Danh sách trang phục mặc định có sẵn trong Tủ đồ khi người dùng mới vào phòng thử đồ
const DEFAULT_FAVORITES = [
  'mpfb-tshirt',
  'mpfb-pants',
  'mh-male-polo',
  'mpfb-aotest-hoodie',
  'prod-coolmate-tshirt',
  'prod-levis-511',
];

export const favoriteStorage = {
  getFavorites(): string[] {
    try {
      const data = localStorage.getItem(FAVORITES_KEY);
      if (data === null) {
        localStorage.setItem(FAVORITES_KEY, JSON.stringify(DEFAULT_FAVORITES));
        return DEFAULT_FAVORITES;
      }
      return JSON.parse(data) as string[];
    } catch {
      return DEFAULT_FAVORITES;
    }
  },

  isFavorite(productId: string): boolean {
    const favs = this.getFavorites();
    return favs.includes(productId);
  },

  addFavorite(productId: string): void {
    try {
      const favs = this.getFavorites();
      if (!favs.includes(productId)) {
        const updated = [...favs, productId];
        localStorage.setItem(FAVORITES_KEY, JSON.stringify(updated));
        window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: updated }));
      }
    } catch {}
  },

  removeFavorite(productId: string): void {
    try {
      const favs = this.getFavorites();
      if (favs.includes(productId)) {
        const updated = favs.filter((id) => id !== productId);
        localStorage.setItem(FAVORITES_KEY, JSON.stringify(updated));
        window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: updated }));
      }
    } catch {}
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
