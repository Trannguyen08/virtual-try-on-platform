import { Product } from '../data/mockProducts';

const DOCK_KEY = 'vfit_outfit_dock';
const EVENT_NAME = 'vfit_dock_changed';
const OUTFIT_KEY = 'tryon.outfit.v1';

export type DockSlot = 'top' | 'bottom' | 'shoes' | 'accessories';

export interface DockItem {
  product: Product;
  size: string;
}

export interface DockState {
  top: DockItem | null;
  bottom: DockItem | null;
  shoes: DockItem | null;
  accessories: DockItem | null;
}

export function dockSlotOf(product: Product): DockSlot {
  if (product.category === 'shoes' || product.accessoryType === 'shoes') return 'shoes';
  if (product.category === 'accessories' || product.accessoryType) return 'accessories';
  if (product.category === 'pants') return 'bottom';
  return 'top';
}

export const outfitDockStorage = {
  getDock(): DockState {
    try {
      const data = sessionStorage.getItem(DOCK_KEY);
      if (data) {
        const parsed = JSON.parse(data);
        return {
          top: parsed.top || null,
          bottom: parsed.bottom || null,
          shoes: parsed.shoes || null,
          accessories: parsed.accessories || null,
        };
      }
    } catch {}
    return { top: null, bottom: null, shoes: null, accessories: null };
  },

  saveDock(dock: DockState) {
    try {
      sessionStorage.setItem(DOCK_KEY, JSON.stringify(dock));
      window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: dock }));
    } catch {}
  },

  setItem(product: Product, size?: string): DockState {
    const dock = this.getDock();
    const defaultSize = size || (product.sizes?.includes('M' as any) ? 'M' : product.sizes?.[0] || 'M');
    const slot = dockSlotOf(product);

    if (product.category === 'dress') {
      dock.top = { product, size: defaultSize };
      dock.bottom = null;
    } else {
      dock[slot] = { product, size: defaultSize };
    }
    this.saveDock(dock);
    return dock;
  },

  updateSize(slot: DockSlot, size: string): DockState {
    const dock = this.getDock();
    if (dock[slot]) {
      dock[slot] = { ...dock[slot]!, size };
      this.saveDock(dock);
    }
    return dock;
  },

  removeItem(slot: DockSlot): DockState {
    const dock = this.getDock();
    dock[slot] = null;
    this.saveDock(dock);
    return dock;
  },

  clear(): DockState {
    const empty: DockState = { top: null, bottom: null, shoes: null, accessories: null };
    this.saveDock(empty);
    return empty;
  },

  hasAnyItem(): boolean {
    const dock = this.getDock();
    return Boolean(dock.top || dock.bottom || dock.shoes || dock.accessories);
  },

  // Chuẩn bị payload cho phòng thử đồ 3D và lưu vào sessionStorage
  prepareTryOn(autoTrigger: boolean = true): { primaryProduct: Product | null; choicesCount: number } {
    const dock = this.getDock();
    const TYPES: Record<string, { type: string; length: number }> = {
      t_shirt: { type: 'tshirt', length: 70 },
      shirt: { type: 'shirt', length: 75 },
      jacket: { type: 'jacket', length: 68 },
      pants: { type: 'pants', length: 100 },
      dress: { type: 'dress', length: 115 },
    };

    const choices: Record<string, any> = {};
    let choicesCount = 0;

    if (dock.top) {
      const p = dock.top.product;
      const tInfo = TYPES[p.category] || { type: 'tshirt', length: 70 };
      choices.top = {
        key: crypto.randomUUID(),
        product: p,
        files: {},
        type: tInfo.type,
        length: tInfo.length,
        size: dock.top.size,
      };
      choicesCount += 1;
    }

    if (dock.bottom) {
      const p = dock.bottom.product;
      const tInfo = TYPES[p.category] || { type: 'pants', length: 100 };
      choices.bottom = {
        key: crypto.randomUUID(),
        product: p,
        files: {},
        type: tInfo.type,
        length: tInfo.length,
        size: dock.bottom.size,
      };
      choicesCount += 1;
    }

    if (dock.shoes) {
      const p = dock.shoes.product;
      choices.shoes = {
        key: crypto.randomUUID(),
        product: p,
        files: {},
        type: 'auto',
        length: 30,
        size: dock.shoes.size,
      };
      choicesCount += 1;
    }

    if (dock.accessories) {
      const p = dock.accessories.product;
      choices.accessories = {
        key: crypto.randomUUID(),
        product: p,
        files: {},
        type: 'auto',
        length: 15,
        size: dock.accessories.size,
      };
      choicesCount += 1;
    }

    try {
      window.sessionStorage.setItem(
        OUTFIT_KEY,
        JSON.stringify({
          choices,
          results: {},
          pending: {},
          autoTriggerTryOn: autoTrigger,
        })
      );
    } catch {}

    const primaryProduct =
      dock.top?.product || dock.bottom?.product || dock.shoes?.product || dock.accessories?.product || null;
    return { primaryProduct, choicesCount };
  },

  subscribe(listener: () => void): () => void {
    window.addEventListener(EVENT_NAME, listener);
    return () => window.removeEventListener(EVENT_NAME, listener);
  },
};
