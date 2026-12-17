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
      // The generated front image preserves the uploaded garment appearance.
      // Older persisted blob URLs expire when the page is reloaded.
      let repaired = false;
      const products = parsed.map((product: Product) => {
        const normalizedProduct: Product = {
          ...product,
          price: normalizeLegacyMoney(product.price),
          originalPrice:
            product.originalPrice == null
              ? undefined
              : normalizeLegacyMoney(product.originalPrice),
        };
        const front = normalizedProduct.customGlbUrl?.replace(/\/model\.glb(?:\?.*)?$/, '/front.png');
        if (!front || front === normalizedProduct.customGlbUrl) return normalizedProduct;
        const needsRestoredPreview = (url: string | undefined) => Boolean(
          url?.startsWith('blob:')
          || /\/garment3d\/artifacts\/[^/]+\/thumbnail\.png$/.test(url || ''),
        );
        const imageUrl = needsRestoredPreview(normalizedProduct.imageUrl) ? front : normalizedProduct.imageUrl;
        const customTextureUrl = needsRestoredPreview(normalizedProduct.customTextureUrl)
          ? front : normalizedProduct.customTextureUrl;
        if (imageUrl === normalizedProduct.imageUrl && customTextureUrl === normalizedProduct.customTextureUrl) {
          return normalizedProduct;
        }
        repaired = true;
        return { ...normalizedProduct, imageUrl, customTextureUrl };
      });
      if (repaired) localStorage.setItem(STORAGE_KEY, JSON.stringify(products));
      return products;
    } catch (error) {
      console.error('Invalid stored garment data', error);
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

