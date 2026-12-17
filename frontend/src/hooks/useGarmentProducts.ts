import { useEffect, useMemo, useState } from 'react';
import { API_BASE_URL } from '../api/config';
import { bodyBuilderApi } from '../api/bodyBuilderApi';
import { Product } from '../data/mockProducts';
import { customGarmentStorage } from '../services/customGarmentStorage';
import { demoProductIllustration, PRODUCT_PRESENTATION, shouldIllustrateMissingDemoImage } from '../data/garmentPresentation';
import { parseMoney } from '../api/money';

const labels: Record<Product['category'], string> = {
  t_shirt: 'Áo thun',
  shirt: 'Áo sơ mi',
  dress: 'Váy đầm',
  jacket: 'Áo khoác',
  pants: 'Quần',
  shoes: 'Giày dép 3D',
  accessories: 'Phụ kiện 3D',
};

export const BUILTIN_ACCESSORIES: Product[] = [
  {
    id: 'acc-cyber-sneaker',
    name: 'Giày Sneaker Cyber Pulse Low-top',
    brand: 'Neo-Fit Kicks',
    category: 'shoes',
    accessoryType: 'shoes',
    categoryLabel: 'Giày dép 3D',
    tagline: 'Chunky Sneaker thể thao • Đế đệm khí êm ái',
    price: '890000',
    material: 'Da nhân tạo & Cao su lưu hóa',
    imageUrl: '/images/acc-cyber-sneaker.svg',
    gender: 'unisex',
    sizes: ['39', '40', '41', '42'],
    colors: [{ name: 'Trắng Cyan', hex: '#00f0ff' }, { name: 'Đen Stealth', hex: '#111827' }],
    isNew: true,
  },
  {
    id: 'acc-cyber-glasses',
    name: 'Kính Mát Phi Công Cyber Aviator',
    brand: 'Neo-Fit Optics',
    category: 'accessories',
    accessoryType: 'glasses',
    categoryLabel: 'Phụ kiện kính mắt 3D',
    tagline: 'Gọng titan siêu nhẹ • Tròng phân cực chống UV',
    price: '450000',
    material: 'Hợp kim Titan & Tròng Polycarbonate',
    imageUrl: '/images/acc-cyber-glasses.svg',
    gender: 'unisex',
    sizes: ['Tiêu chuẩn'],
    colors: [{ name: 'Tròng Xanh Cyan', hex: '#00f0ff' }, { name: 'Tròng Đen Khói', hex: '#1e293b' }],
    isNew: true,
  },
  {
    id: 'acc-street-cap',
    name: 'Mũ Lưỡi Trai Classic Streetwear Cap',
    brand: 'Neo-Fit Headwear',
    category: 'accessories',
    accessoryType: 'hat',
    categoryLabel: 'Mũ nón 3D',
    tagline: 'Form cứng cáp • Vải kaki cotton cao cấp',
    price: '250000',
    material: '100% Kaki Cotton',
    imageUrl: '/images/acc-street-cap.svg',
    gender: 'unisex',
    sizes: ['Freesize'],
    colors: [{ name: 'Đen Slate', hex: '#1e293b' }, { name: 'Trắng Basic', hex: '#ffffff' }],
    isNew: true,
  },
];

type CatalogResult = {
  items: Product[];
  status: string;
};

let cachedCatalog: CatalogResult | null = null;
let inflightCatalogPromise: Promise<CatalogResult> | null = null;

export function invalidateCatalogCache(): void {
  cachedCatalog = null;
  inflightCatalogPromise = null;
}

function resolveProductImageUrl(url?: string | null): string {
  const raw = (url || '').trim();
  if (!raw) return '';
  if (raw.startsWith('/api/')) return `${API_BASE_URL}${raw}`;
  return raw;
}

async function fetchCatalogDeduped(): Promise<CatalogResult> {
  if (cachedCatalog) return cachedCatalog;
  if (inflightCatalogPromise) return inflightCatalogPromise;

  inflightCatalogPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/products`);
      const credits: Record<string, { author?: string; license?: string; source_url?: string; original_file?: string; preview_3d_url?: string; view?: string }> = await fetch('/images/fashion-fit/photo-credits.json')
        .then((response) => (response.ok ? response.json() : {}))
        .catch(() => ({}));
      if (res.ok) {
        const json = await res.json();
        if (json.data && Array.isArray(json.data) && json.data.length > 0) {
          const mapped: Product[] = json.data.map((item: any): Product => {
            parseMoney(item.price);
            if (item.original_price !== null && item.original_price !== undefined) {
              parseMoney(item.original_price);
            }
            const presentation = PRODUCT_PRESENTATION[item.id];
            const photo = credits[item.id];
            const asset3dId = presentation?.disable3dAsset
              ? undefined
              : presentation?.asset3dId || item.asset_3d_id;
            const category = item.category === 'tshirt' ? 't_shirt' : item.category;
            const illustrativeProductImage = shouldIllustrateMissingDemoImage(item.name, String(item.id), item.image_url);
            const isStudioProduct = String(item.id).startsWith('studio-');
            const catalogImage = resolveProductImageUrl(item.image_url);
            const collectionPreview = `/images/fashion-fit/collection/${item.id}.png`;
            const displayImage = isStudioProduct && (!catalogImage || catalogImage.includes('/photo-pending.svg'))
              ? collectionPreview
              : catalogImage;
            const gridImageUrl = photo?.original_file
              ? `/images/fashion-fit/originals/${item.id}.jpg`
              : displayImage;
            return {
              id: item.id,
              name: item.name,
              brand: item.brand,
              category,
              categoryLabel: labels[category as Product['category']] || 'Trang phục',
              tagline: String(item.id).startsWith('studio-')
                ? `${item.brand} • ${item.material}`
                : presentation?.disable3dAsset
                  ? `${item.brand} • Chưa có mô hình 3D váy`
                  : `${item.brand} • ${item.material}`,
              price: item.price ?? '0',
              originalPrice: item.original_price,
              material: item.material || 'Cotton',
              stretchFactor: item.stretch_factor || 1.0,
              sizeChart: item.size_chart,
              imageUrl: illustrativeProductImage
                ? demoProductIllustration({
                    id: item.id,
                    name: item.name,
                    category,
                    colors: item.colors?.length ? item.colors : [{ name: 'Demo', hex: '#54788a' }],
                  } as Product)
                : displayImage || presentation?.imageUrl || '/images/mpfb-tshirt.svg',
              gridImageUrl,
              gender: item.gender || 'unisex',
              sizes: item.available_sizes || ['S', 'M', 'L'],
              colors: item.colors?.length ? item.colors : [{ name: 'Mặc định', hex: '#ffffff' }],
              fittingMode: item.fitting_mode || 'body_refit',
              asset3dId,
              garmentId: asset3dId || item.id,
              isNew: true,
              collection: item.brand,
              description: item.description,
              author: photo?.author,
              license: photo?.license,
              sourceUrl: photo?.source_url,
              photoReference: Boolean(photo),
              photoView: photo?.view,
              preview3dUrl:
                photo?.preview_3d_url ||
                (String(item.id).startsWith('studio-')
                  ? `/images/fashion-fit/collection/${item.id}.png`
                  : undefined),
            };
          });
          const result: CatalogResult = {
            items: mapped,
            status: `Đã nạp ${mapped.length} sản phẩm thương mại từ Database kèm bảng Size Chart.`,
          };
          cachedCatalog = result;
          return result;
        }
      }
    } catch (err) {
      console.warn('Không thể nạp từ /api/v1/products, chuyển sang fallback MakeHuman:', err);
    }

    try {
      const entries = await bodyBuilderApi.garments();
      const ready: Product[] = entries
        .filter((item) => item.available && (!item.assets || item.assets.length === 1))
        .sort((a, b) => Number(b.collection === 'makehuman-20') - Number(a.collection === 'makehuman-20'))
        .map((item): Product => ({
          id: item.id,
          name: item.name,
          category: item.category,
          categoryLabel: labels[item.category],
          tagline: item.mode === 'reference_alignment'
            ? 'Căn theo chiều cao • giữ tư thế gốc'
            : item.thumbnail_url
              ? 'MakeHuman Community • ảnh asset gốc'
              : 'Refit theo body • ảnh biểu tượng',
          price: '0',
          material: 'Chất liệu gốc của asset',
          imageUrl: item.thumbnail_url || (item.category === 'pants' ? '/images/mpfb-pants.svg' : '/images/mpfb-tshirt.svg'),
          gender: item.gender || 'unisex',
          sizes: item.sizes,
          colors: [{ name: 'Chất liệu gốc', hex: '#ffffff' }],
          fittingMode: item.mode,
          isNew: true,
          author: item.author,
          license: item.license,
          sourceUrl: item.source?.startsWith('https://') ? item.source : undefined,
          collection: item.collection,
        }));
      const result: CatalogResult = {
        items: ready,
        status: `Có ${ready.length} mẫu sẵn sàng từ kho trang phục.`,
      };
      cachedCatalog = result;
      return result;
    } catch {
      return {
        items: [],
        status: 'Không tải được danh sách trang phục. Vui lòng thử lại sau.',
      };
    } finally {
      inflightCatalogPromise = null;
    }
  })();

  return inflightCatalogPromise;
}

export function useGarmentProducts() {
  const [baseProducts, setBaseProducts] = useState<Product[]>(() => cachedCatalog?.items ?? []);
  const [customGarments, setCustomGarments] = useState<Product[]>(() => customGarmentStorage.getCustomGarments());
  const [catalogLoaded, setCatalogLoaded] = useState(() => cachedCatalog !== null);
  const [refitStatus, setRefitStatus] = useState(() => cachedCatalog?.status ?? 'Đang tải danh sách trang phục…');

  useEffect(() => {
    return customGarmentStorage.subscribe(() => {
      setCustomGarments(customGarmentStorage.getCustomGarments());
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchCatalogDeduped().then((res) => {
      if (cancelled) return;
      setBaseProducts(res.items);
      setRefitStatus(res.status);
      setCatalogLoaded(true);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const products = useMemo(() => {
    return [...customGarments, ...baseProducts, ...BUILTIN_ACCESSORIES];
  }, [customGarments, baseProducts]);

  return { products, refitStatus, catalogLoaded };
}
