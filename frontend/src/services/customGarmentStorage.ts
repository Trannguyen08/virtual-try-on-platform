import { Product } from '../data/mockProducts';
import { normalizeLegacyMoney } from '../api/money';

const STORAGE_KEY = 'vfit.custom_garments';
type Listener = () => void;
const listeners = new Set<Listener>();

function notify() {
  listeners.forEach((fn) => {
    try {
      fn();
    } catch (e) {
      console.error('Error in customGarmentStorage listener:', e);
    }
  });
}

export const customGarmentStorage = {
  getCustomGarments(): Product[] {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return [];
      // Older uploads may point at an opaque front image, a persistent data URL,
      // or an expired blob: URL. The generated thumbnail is the alpha cutout.
      let repaired = false;
      const products = parsed.map((product: Product) => {
        const thumbnail = product.customGlbUrl?.replace(/\/model\.glb(?:\?.*)?$/, '/thumbnail.png');
        if (!thumbnail || thumbnail === product.customGlbUrl) return product;
        const generatedPreview = (url: string | undefined) => Boolean(
          url?.startsWith('blob:') || url?.startsWith('data:image/')
          || /\/garment3d\/artifacts\/[^/]+\/(front|thumbnail)\.png$/.test(url || ''),
        );
        const imageUrl = generatedPreview(product.imageUrl) ? thumbnail : product.imageUrl;
        const customTextureUrl = generatedPreview(product.customTextureUrl)
          ? thumbnail : product.customTextureUrl;
        if (imageUrl === product.imageUrl && customTextureUrl === product.customTextureUrl) return product;
        repaired = true;
        return { ...product, imageUrl, customTextureUrl };
      });
      if (repaired) localStorage.setItem(STORAGE_KEY, JSON.stringify(products));
      return products;
    } catch {
      return [];
    }
  },

  saveCustomGarment(product: Product): void {
    try {
      const current = this.getCustomGarments();
      // Loại bỏ trùng id nếu có
      const filtered = current.filter((p) => p.id !== product.id);
      // Đưa sản phẩm mới lên đầu danh sách
      const updated = [product, ...filtered];
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      notify();
    } catch (err) {
      console.error('Failed to save custom garment to localStorage:', err);
    }
  },

  removeCustomGarment(id: string): void {
    try {
      const current = this.getCustomGarments();
      const updated = current.filter((p) => p.id !== id);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
      notify();
    } catch (err) {
      console.error('Failed to remove custom garment from localStorage:', err);
    }
  },

  subscribe(callback: Listener): () => void {
    listeners.add(callback);
    return () => {
      listeners.delete(callback);
    };
  },
};

