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
  bottom?: StudioArItem;
}

export function readStudioArOutfit(): StudioArOutfit | null {
  try {
    const outfit = JSON.parse(localStorage.getItem(STUDIO_AR_KEY) || 'null') as StudioArOutfit | null;
    return outfit?.version === 2 && (outfit.top || outfit.bottom) ? outfit : null;
  } catch {
    return null;
  }
}
