export interface Product {
  id: string;
  name: string;
  brand?: string;
  category: 't_shirt' | 'shirt' | 'dress' | 'jacket' | 'pants' | 'shoes' | 'accessories';
  accessoryType?: 'shoes' | 'glasses' | 'hat' | 'watch';
  categoryLabel: string;
  tagline: string;
  price: string;
  originalPrice?: string;
  material: string;
  stretchFactor?: number;
  sizeChart?: Record<string, Record<string, number>>;
  chartProductId?: string;
  imageUrl: string;
  gridImageUrl?: string;
  gender: 'womenswear' | 'menswear' | 'unisex';
  sizes: string[];
  colors: { name: string; hex: string }[];
  isHot?: boolean;
  isNew?: boolean;
  tryCount?: number;
  fittingMode?: 'body_refit' | 'reference_alignment';
  asset3dId?: string;
  garmentId?: string;
  author?: string;
  license?: string;
  sourceUrl?: string;
  description?: string;
  preview3dUrl?: string;
  photoReference?: boolean;
  photoView?: string;
  collection?: string;
  customGlbUrl?: string;
  customTextureUrl?: string;
  isCustom?: boolean;
}

/** Retained for legacy imports; products now come exclusively from the API. */
export const MOCK_PRODUCTS: Product[] = [];
