import type { ProductFit } from '../../api/productFitApi';

export const STUDIO_AR_KEY = 'vfit.ar_active_garment';

export interface StudioArItem {
  id: string;
  name: string;
  category: string;
  size: string;
  material: string;
  color: string;
  hexColor: string;
  imageUrl: string;
  fit: ProductFit | null;
}

export interface StudioArOutfit {
  version: 2;
  bodyId: string | null;
  top?: StudioArItem;
  outerwear?: StudioArItem;
  bottom?: StudioArItem;
  fitPreference?: string;
}

export function readStudioArOutfit(): StudioArOutfit | null {
  try {
    const outfit = JSON.parse(localStorage.getItem(STUDIO_AR_KEY) || 'null') as StudioArOutfit | null;
    return outfit?.version === 2 && (outfit.top || outfit.outerwear || outfit.bottom) ? outfit : null;
  } catch {
    return null;
  }
}

export function selectSingleTopSelection<T extends { id: string }>(
  slot: 'inner' | 'outer',
  item: T | null,
  emptyInner: T,
  fallbackInner: T,
): { inner: T; outer: T | null } {
  if (slot === 'inner') {
    return { inner: item ?? fallbackInner, outer: null };
  }
  if (item) {
    return { inner: emptyInner, outer: item };
  }
  return { inner: fallbackInner, outer: null };
}

export function writeStudioArOutfit(outfit: StudioArOutfit): void {
  try {
    if (outfit.top || outfit.outerwear || outfit.bottom) {
      localStorage.setItem(STUDIO_AR_KEY, JSON.stringify(outfit));
    } else {
      localStorage.removeItem(STUDIO_AR_KEY);
    }
  } catch {
    // Storage may be blocked in private browsing
  }
}
