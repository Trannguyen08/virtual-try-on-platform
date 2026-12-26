import { compareProductFits, evaluateProductFit, evaluateExternalFit, evaluateImageGeometry, productFitZones,
  type DemoFabricGroup, type FitComparison, type ProductFit } from '../../api/productFitApi';
import { FIT_DIMENSIONS, FitMeasurementForm, manualFitMeasurement } from '../../components/tryon/FitMeasurementForm';
import { formatMoney } from '../../api/money';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { bodyBuilderApi, BodyBuilderJob, BodyParameters } from '../../api/bodyBuilderApi';
import { GarmentType } from '../../api/garment3d';
import { imageTryOnApi, type TryOnGarmentType } from '../../api/imageTryOnApi';
import { GarmentFiles, GarmentImageInputs } from '../../components/GarmentImageInputs';
import { BodyBuilderStep } from '../../components/tryon/BodyBuilderStep';
import { BodyPhotoCapture } from '../../components/tryon/BodyPhotoCapture';
import { OutfitLayer, OutfitViewer, FitZoneData, OutfitViewerHandle, ViewerAccessoryItem } from '../../components/tryon/OutfitViewer';
import { Product } from '../../data/mockProducts';
import { writeStudioArOutfit, type StudioArOutfit, type StudioArItem } from '../../utils/ar/studioOutfit';
import { setProductImageFallback } from '../../data/garmentPresentation';
import { TryOnHistoryItem } from '../../data/mockHistory';
import { useGarmentProducts } from '../../hooks/useGarmentProducts';
import { historyStorage } from '../../services/historyStorage';
import { favoriteStorage } from '../../services/favoriteStorage';
import { AiSizeAdvisorModal } from '../../components/ai/AiSizeAdvisorModal';
import { evaluateStylePairing, StylePairingResult } from '../../utils/stylePairing';
import { PoseType } from '../../utils/poseEngine';
import '../../styles/outfit.css';

type Slot = 'top' | 'outerwear' | 'bottom' | 'dress' | 'shoes' | 'accessories';
export type WardrobeCategory = 'top' | 'bottom' | 'dress' | 'outerwear' | 'shoes' | 'accessories';

export interface WardrobeCategoryConfig {
  id: WardrobeCategory;
  slot: Slot | null;
  label: string;
  icon: string;
  badge?: string;
}

export const WARDROBE_CATEGORIES: WardrobeCategoryConfig[] = [
  { id: 'top', slot: 'top', label: 'Tops', icon: '👕' },
  { id: 'bottom', slot: 'bottom', label: 'Bottoms', icon: '👖' },
  { id: 'dress', slot: 'dress', label: 'Dresses', icon: '👗' },
  { id: 'outerwear', slot: 'outerwear', label: 'Outerwear', icon: '🧥' },
  { id: 'shoes', slot: 'shoes', label: 'Shoes', icon: '👟' },
  { id: 'accessories', slot: 'accessories', label: 'Accessories', icon: '🧢' },
];

export interface SubCategoryFilter {
  id: string;
  label: string;
}

export const SUB_CATEGORIES: Record<WardrobeCategory, SubCategoryFilter[]> = {
  top: [
    { id: 'all', label: 'All' },
    { id: 't_shirt', label: 'T-shirt' },
    { id: 'shirt', label: 'Shirt' },
    { id: 'hoodie', label: 'Hoodie' },
    { id: 'sweater', label: 'Sweater' },
    { id: 'tank_top', label: 'Tank Top' },
  ],
  bottom: [
    { id: 'all', label: 'All' },
    { id: 'pants', label: 'Pants' },
    { id: 'jeans', label: 'Jeans' },
    { id: 'shorts', label: 'Shorts' },
    { id: 'skirt', label: 'Skirt' },
  ],
  dress: [
    { id: 'all', label: 'All' },
    { id: 'casual', label: 'Casual' },
    { id: 'party', label: 'Party' },
  ],
  outerwear: [
    { id: 'all', label: 'All' },
    { id: 'jacket', label: 'Jacket' },
    { id: 'blazer', label: 'Blazer' },
    { id: 'coat', label: 'Coat' },
  ],
  shoes: [
    { id: 'all', label: 'All' },
    { id: 'sneakers', label: 'Sneakers' },
    { id: 'boots', label: 'Boots' },
  ],
  accessories: [
    { id: 'all', label: 'All' },
    { id: 'hat', label: 'Hats' },
    { id: 'bag', label: 'Bags' },
  ],
};

export function matchesCategory(product: Product, cat: WardrobeCategory): boolean {
  if (cat === 'top') return product.category === 't_shirt' || product.category === 'shirt';
  if (cat === 'bottom') return product.category === 'pants';
  if (cat === 'outerwear') return product.category === 'jacket';
  if (cat === 'dress') return product.category === 'dress';
  if (cat === 'shoes') return (product.category as string) === 'shoes';
  if (cat === 'accessories') return (product.category as string) === 'accessories';
  return false;
}

interface Choice {
  key: string;
  product?: Product;
  files: GarmentFiles;
  type: GarmentType;
  length: number;
  size: string;
}
interface Applied { garmentJobId?: string; fit?: ProductFit; fitError?: string; key: string; layer: OutfitLayer; note: string; simulationRan?: boolean; choice?: Choice; refitContext?: string }
interface Pending { key: string; jobId: string; bodyId: string }
type Choices = Partial<Record<Slot, Choice>>;
type Results = Partial<Record<Slot, Applied>>;
const SLOTS: Slot[] = ['top', 'outerwear', 'bottom', 'dress', 'shoes', 'accessories'];
const REFIT_CONTEXT_VERSION = 'tops-v4-jackets-v9';

function collectionUnderlayer(choices: Choices, slot: Slot = 'top') {
  if (slot === 'outerwear') {
    const innerTop = choices.top;
    if (innerTop?.product?.id.startsWith('studio-')) {
      return { productId: innerTop.product.id, size: innerTop.size || 'M' };
    }
  }
  const bottom = choices.bottom;
  if (!bottom?.product?.id.startsWith('studio-')) return undefined;
  return { productId: bottom.product.id, size: bottom.size || 'M' };
}

function collectionSecondaryUnderlayer(choices: Choices, slot: Slot = 'top') {
  if (slot !== 'outerwear') return undefined;
  const innerTop = choices.top;
  const bottom = choices.bottom;
  if (innerTop?.product?.id.startsWith('studio-') && bottom?.product?.id.startsWith('studio-')) {
    return { productId: bottom.product.id, size: bottom.size || 'M' };
  }
  return undefined;
}

function refitContext(slot: Slot, choices: Choices) {
  const product = choices[slot]?.product;
  if (!product || !['top', 'outerwear', 'bottom', 'dress'].includes(slot)) return undefined;
  const underlayer = ['top', 'outerwear'].includes(slot) ? collectionUnderlayer(choices, slot) : undefined;
  const secondary = slot === 'outerwear' ? collectionSecondaryUnderlayer(choices, slot) : undefined;
  return `${REFIT_CONTEXT_VERSION}:${underlayer?.productId ?? ''}:${secondary?.productId ?? ''}`;
}
const LABELS: Record<Slot, string> = {
  top: 'Áo',
  outerwear: 'Áo khoác',
  bottom: 'Quần / chân váy',
  dress: 'Váy',
  shoes: 'Giày dép 3D',
  accessories: 'Phụ kiện 3D',
};
const TYPES: Record<Slot, { value: GarmentType; label: string; length: number }[]> = {
  outerwear: [{ value: 'jacket', label: 'Áo khoác', length: 68 }],
  top: [{ value: 'tshirt', label: 'Áo thun', length: 70 }, { value: 'shirt', label: 'Áo sơ mi', length: 75 }],
  bottom: [{ value: 'pants', label: 'Quần', length: 100 }, { value: 'skirt', label: 'Chân váy', length: 60 }],
  dress: [{ value: 'dress', label: 'Váy liền', length: 115 }],
  shoes: [{ value: 'auto', label: 'Giày sneaker / boots', length: 30 }],
  accessories: [{ value: 'auto', label: 'Kính mát / Mũ', length: 15 }],
};
const BODY_KEY = 'tryon.mpfb.body_id';
const OUTFIT_KEY = 'tryon.outfit.v1';
const slotOf = (product: Product): Slot => {
  if (product.category === 'jacket') return 'outerwear';
  if (product.category === 'pants') return 'bottom';
  if (product.category === 'dress') return 'dress';
  if ((product.category as string) === 'accessories') return 'accessories';
  if ((product.category as string) === 'shoes') return 'shoes';
  return 'top';
};
const historyCategory = (type: GarmentType): Product['category'] => {
  if (type === 'tshirt') return 't_shirt';
  if (type === 'skirt' || type === 'auto') return 'pants';
  return type;
};
const newUpload = (slot: Slot): Choice => ({ key: crypto.randomUUID(), files: {}, type: TYPES[slot][0].value, length: TYPES[slot][0].length, size: 'M' });
const fromProduct = (product: Product, size?: string): Choice => {
  const type = product.category === 't_shirt' ? 'tshirt' : product.category === 'pants' ? 'pants' : (product.category as GarmentType);
  const targetSlot = slotOf(product);
  return {
    key: crypto.randomUUID(),
    product,
    files: {},
    type,
    length: TYPES[targetSlot]?.find((item) => item.value === type)?.length || (targetSlot === 'bottom' ? 100 : 70),
    size: size && product.sizes?.includes(size as Product['sizes'][number]) ? size : product.sizes?.includes('M') ? 'M' : product.sizes?.[0] || 'M'
  };
};

function readSaved(): { bodyId?: string; choices?: Choices; results?: Results; pending?: Partial<Record<Slot, Pending>>; autoTriggerTryOn?: boolean } {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(OUTFIT_KEY) || '{}');
    const oldJacket = value?.choices?.dress;
    if (oldJacket?.type === 'jacket' || oldJacket?.product?.category === 'jacket') {
      if (!value.choices.top) {
        value.choices.top = oldJacket;
        if (value.pending?.dress) value.pending.top = value.pending.dress;
      }
      delete value.choices.dress;
      if (value.pending) delete value.pending.dress;
    }
    if (value?.choices?.top?.product?.category === 'jacket' || value?.choices?.top?.type === 'jacket') {
      value.choices.outerwear = value.choices.top;
      delete value.choices.top;
      // Old results predate the separate layering context; rebuild on demand.
      if (value.results) delete value.results.top;
    }
    return value && typeof value === 'object' ? value : {};
  } catch { return {}; }
}

export function OutfitTryOnPage({ initialGarment, initialSize, onNavigateCatalog, onNavigateModel, onNavigateArTryOn }: {
  initialGarment?: Product | null;
  initialSize?: string;
  onNavigateCatalog?: () => void;
  onNavigateModel?: () => void;
  onNavigateArTryOn?: () => void;
}) {
  const { products, refitStatus, catalogLoaded } = useGarmentProducts();
  const [body, setBody] = useState<BodyBuilderJob | null>(null);
  const [fitValues, setFitValues] = useState<Record<string, string>>({});
  const [waistPosition, setWaistPosition] = useState('natural_waist');
  const [fitPreference, setFitPreference] = useState('regular');
  const [demoFabric, setDemoFabric] = useState<DemoFabricGroup>();
  const [comparison, setComparison] = useState<{ key: string; products: FitComparison[] }>();
  const [comparing, setComparing] = useState(false);
  const [confirmedFitChartKey, setConfirmedFitChartKey] = useState<string>();
  const [evaluatingFit, setEvaluatingFit] = useState(false);
  const [restoring, setRestoring] = useState(true);
  const [editingBody, setEditingBody] = useState(false);
  const [creating, setCreating] = useState(false);
  const [choices, setChoices] = useState<Choices>(() => readSaved().choices || {});
  const [results, setResults] = useState<Results>({});
  const [imageJobs, setImageJobs] = useState<Partial<Record<Slot, Pending>>>(() => readSaved().pending || {});
  const [tab, setTab] = useState<Slot>(initialGarment ? slotOf(initialGarment) : 'top');
  const [evalSlot, setEvalSlot] = useState<Slot>(() => initialGarment ? slotOf(initialGarment) : 'top');
  const [activeCategory, setActiveCategory] = useState<WardrobeCategory>('top');
  const [subCategory, setSubCategory] = useState<string>('all');
  const [wardrobePage, setWardrobePage] = useState<number>(1);
  const [source, setSource] = useState<'catalog' | 'upload'>('catalog');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmRemoveProduct, setConfirmRemoveProduct] = useState<Product | null>(null);
  const [isAiAdvisorOpen, setIsAiAdvisorOpen] = useState(false);
  const [advisorTargetSlot, setAdvisorTargetSlot] = useState<Slot | null>(null);
  const [enableAiPairing, setEnableAiPairing] = useState(true);
  // Chế độ mở rộng toàn màn hình gương thử đồ (Thu gọn / Mở rộng tủ đồ)
  const [isWardrobeCollapsed, setIsWardrobeCollapsed] = useState<boolean>(false);
  // Thu gọn / Mở rộng bảng đánh giá bên trái
  const [isLeftPanelCollapsed, setIsLeftPanelCollapsed] = useState<boolean>(false);
  // Thu gọn / Mở rộng khay đồ dọc 4 ô bám viền khung hình
  const [isVerticalDockCollapsed, setIsVerticalDockCollapsed] = useState<boolean>(false);

  // Trạng thái đồng bộ thanh công cụ đáy
  const [isAutoRotating, setIsAutoRotating] = useState(false);
  const [isBareBody, setIsBareBody] = useState(false);
  const [isHeatmapOn, setIsHeatmapOn] = useState(false);
  const [showBottomBar, setShowBottomBar] = useState(true);
  const [activePose, setActivePose] = useState<PoseType>('stand');

  // Tự động tắt thông báo sau 3.5 giây
  useEffect(() => {
    if (!notice && !error) return;
    if (status) return; // Không tự tắt khi đang bận tải/mặc đồ
    const t = window.setTimeout(() => {
      setNotice('');
      setError('');
    }, 3500);
    return () => window.clearTimeout(t);
  }, [notice, error, status]);

  const [favorites, setFavorites] = useState<string[]>(() => favoriteStorage.getFavorites());

  const viewerRef = useRef<OutfitViewerHandle>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const lock = useRef(false);
  const mounted = useRef(true);

  useEffect(() => {
    return favoriteStorage.subscribe(() => {
      setFavorites(favoriteStorage.getFavorites());
    });
  }, []);

  useEffect(() => {
    mounted.current = true;
    let savedId: string | null = null;
    try { savedId = window.localStorage.getItem(BODY_KEY); } catch { /* Browser storage can be disabled. */ }
    if (savedId) {
      void bodyBuilderApi.getBody(savedId).then((restored) => {
        if (!mounted.current) return;
        setBody(restored);
        const saved = readSaved();
        if (saved.bodyId === savedId) setResults({});
      }).catch(() => {
        if (mounted.current) setError('Không tải được mẫu cơ thể đã lưu. Hãy tạo mẫu mới rồi thử lại.');
      }).finally(() => { if (mounted.current) setRestoring(false); });
    } else setRestoring(false);
    return () => { mounted.current = false; controllerRef.current?.abort(); };
  }, []);

  // Re-entering from a product page replaces only its slot, preserving the other piece.
  useEffect(() => {
    if (!initialGarment) return;
    const slot = slotOf(initialGarment);
    setChoices((previous) => {
      const existing = previous[slot];
      const choice = existing?.product?.id === initialGarment.id && (!initialSize || existing.size === initialSize)
        ? existing : fromProduct(initialGarment, initialSize);
      return {
        ...(slot === 'dress' ? { shoes: previous.shoes, accessories: previous.accessories } : previous),
        [slot]: choice,
      };
    });
    setTab(slot); setEvalSlot(slot); setSource('catalog');
  }, [initialGarment, initialSize]);

  useEffect(() => {
    setResults((previous) => {
      let changed = false;
      const next = { ...previous };
      for (const slot of SLOTS) {
        if (previous[slot]?.choice?.key !== choices[slot]?.key
            && choices[slot]?.product && previous[slot]?.choice?.product?.id === choices[slot]?.product?.id
            && previous[slot]?.fit) {
          next[slot] = { ...previous[slot]!, fit: undefined, fitError: undefined };
          changed = true;
        }
        if (previous[slot] && previous[slot]?.choice?.key !== choices[slot]?.key
            && !(choices[slot]?.product && previous[slot]?.choice?.product?.id === choices[slot]?.product?.id)) {
          delete next[slot];
          changed = true;
        }
      }
      return changed ? next : previous;
    });
  }, [choices]);

  useEffect(() => {
    if (!catalogLoaded || restoring) return;
    const allowed = new Set(products.map((product) => product.id));
    const removed = SLOTS.filter((slot) => choices[slot]?.product && !allowed.has(choices[slot]!.product!.id));
    if (!removed.length) return;
    setChoices((previous) => { const next = { ...previous }; removed.forEach((slot) => delete next[slot]); return next; });
    setResults((previous) => { const next = { ...previous }; removed.forEach((slot) => delete next[slot]); return next; });
    setImageJobs((previous) => { const next = { ...previous }; removed.forEach((slot) => delete next[slot]); return next; });
    setNotice('Sản phẩm cũ đã được gỡ khỏi thư viện. Chọn mẫu mới để tiếp tục phối đồ.');
  }, [catalogLoaded, products, restoring, choices]);

  useEffect(() => {
    if (restoring) return;
    const savedChoices: Choices = {};
    SLOTS.forEach((slot) => { if (choices[slot]) savedChoices[slot] = { ...choices[slot]!, files: {} }; });
    try {
      window.sessionStorage.setItem(OUTFIT_KEY, JSON.stringify({ bodyId: body?.body_id || body?.job_id, choices: savedChoices, results, pending: imageJobs }));
    } catch { /* The live fitting room still works when browser storage is unavailable. */ }
  }, [choices, results, body, restoring, imageJobs]);

  const choose = (slot: Slot, choice: Choice) => {
    setChoices((previous) => ({ ...previous, [slot]: choice }));
    if (slot !== 'shoes' && slot !== 'accessories') setEvalSlot(slot);
    setError('');
  };
  const update = (patch: Partial<Choice>) => {
    const choice = choices[tab] || newUpload(tab);
    choose(tab, { ...choice, ...patch, key: crypto.randomUUID() });
  };
  const remove = (slot: Slot) => {
    controllerRef.current?.abort();
    setChoices((previous) => { const next = { ...previous }; delete next[slot]; return next; });
    setResults((previous) => { const next = { ...previous }; delete next[slot]; return next; });
    setImageJobs((previous) => { const next = { ...previous }; delete next[slot]; return next; });
    setNotice(`Đã cởi ${LABELS[slot].toLowerCase()} ra khỏi người mẫu.`);
  };
  const removeAll = () => {
    setChoices({});
    setResults({});
    setImageJobs({});
    setNotice('Đã cởi toàn bộ trang phục, người mẫu trở về cơ thể mộc.');
  };

  const createBody = async (parameters: BodyParameters) => {
    if (lock.current) return;
    lock.current = true; setCreating(true); setError('');
    const controller = new AbortController(); controllerRef.current = controller;
    try {
      const created = await bodyBuilderApi.generate(parameters, controller.signal);
      if (!mounted.current) return;
      const savedBody = await bodyBuilderApi.getBody(created.body_id || created.job_id);
      if (!mounted.current) return;
      setBody(savedBody); setFitValues({}); setWaistPosition('natural_waist');
      setResults({}); setImageJobs({}); setEditingBody(false);
      try { window.localStorage.setItem(BODY_KEY, created.body_id || created.job_id); } catch { /* Keep the new body usable in memory. */ }
      setNotice('Model đã sẵn sàng. Chọn áo và quần để phối bộ đồ đầu tiên.');
    } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : 'Không tạo được model.');
    } finally {
      lock.current = false;
      if (mounted.current) setCreating(false);
    }
  };

  const assessChoice = (bodyId: string, choice: Choice, signal: AbortSignal, preference = fitPreference) => {
    const position = (key: string, standard: string) => key === 'waist' ? waistPosition : standard;
    const bodyMeasurements = Object.fromEntries(FIT_DIMENSIONS.flatMap(([key, , standard]) => {
      const value = Number(fitValues[key]);
      return Number.isFinite(value) && value > 0 ? [[key, manualFitMeasurement(key, value, position(key, standard))]] : [];
    }));
    if (choice.product && !choice.product.isCustom) {
      return evaluateProductFit(bodyId, choice.product.id, choice.size, signal, bodyMeasurements, preference);
    }
    const chart = confirmedFitChartKey === choice.key && choice.product?.sizeChart
      ? Object.fromEntries(Object.entries(choice.product.sizeChart).map(([size, specs]) =>
        [size, Object.fromEntries(FIT_DIMENSIONS.flatMap(([key, , standard]) =>
          specs[key] > 0 ? [[key, manualFitMeasurement(key, specs[key], position(key, standard))]] : []))]))
      : undefined;
    return evaluateExternalFit(bodyId, choice.type, choice.size, signal, bodyMeasurements, preference,
      chart, choice.product?.chartProductId, demoFabric);
  };

  const apply = async (requestedChoices = choices) => {
    if (!body || lock.current) return;

    const selectedSlots = SLOTS.filter((s) => requestedChoices[s]);
    if (selectedSlots.length === 0) {
      setNotice('Vui lòng chọn ít nhất 1 món trang phục từ tủ đồ để thử 3D!');
      return;
    }

    lock.current = true;
    setBusy(true);
    setError('');
    const controller = new AbortController();
    controllerRef.current = controller;
    const startTime = Date.now();

    try {
      let newlyAppliedCount = 0;
      const orderedSlots: Slot[] = ['bottom', 'top', 'outerwear', 'dress', 'shoes', 'accessories'];
      for (const slot of orderedSlots) {
        const choice = requestedChoices[slot];
        if (!choice) continue;
        const existingResult = results[slot];
        const pairingContext = refitContext(slot, requestedChoices);
        if (existingResult && pairingContext === existingResult.refitContext
            && (choice.key === existingResult.key || (choice.product?.id
              && choice.product.id === existingResult.choice?.product?.id
              && choice.size !== existingResult.choice?.size))) {
          // Reapplying the worn item refreshes its Fit assessment from the current API/data.
          if (slot !== 'shoes' && slot !== 'accessories') {
            setStatus(`Đang cập nhật đánh giá Fit cho ${choice.product?.name || LABELS[slot]}…`);
            const refreshedFit = await assessChoice(body.body_id || body.job_id, choice, controller.signal);
            if (!mounted.current || controller.signal.aborted) return;
            setResults(previous => previous[slot]?.layer.url === existingResult.layer.url ? {
              ...previous, [slot]: { ...existingResult, key: choice.key, choice, fit: refreshedFit, fitError: undefined },
            } : previous);
            const historyEntry = historyStorage.getHistory().find(item =>
              item.productId === (choice.product?.id || choice.key)
              && item.size === (choice.product?.fittingMode ? choice.size : undefined)
              && item.resultAssetUrl === existingResult.layer.url);
            if (historyEntry) historyStorage.saveItem({
              ...historyEntry,
              timestamp: Date.now(),
              fitScore: refreshedFit.fit_score ?? undefined,
              fitMethod: refreshedFit.method,
              fitAssessmentId: refreshedFit.assessment_id,
              fitChart: refreshedFit.chart,
              fitMeasurements: { body: refreshedFit.body_measurements, garment: refreshedFit.garment_specs },
              regions: Object.fromEntries(productFitZones(refreshedFit).map(zone =>
                [zone.id, { label: zone.status, text: zone.statusLabel }])),
              notes: refreshedFit.notes.join(' '),
            });
          }
          continue;
        }
        newlyAppliedCount++;
        const label = choice.product?.name || `${LABELS[slot]} từ ảnh của bạn`;
        setStatus(`Đang thử ${label} lên người mẫu 3D…`);
        let applied: Applied;

        if (slot === 'shoes' || slot === 'accessories') {
          // Phụ kiện 3D / Giày dép Three.js Procedural
          applied = {
            key: choice.key,
            layer: { url: '', label, kind: 'catalog' },
            note: `${label} được gắn chuẩn xác vào điểm neo 3D trên cơ thể.`,
            simulationRan: false,
            choice,
          };
        } else if (choice.product) {
          // Cách 1: Template Texture Projection ("Mượn xác MakeHuman & Chiếu Texture")
          // Toàn bộ trang phục (kể cả đồ tự tạo từ ảnh) mượn Template MakeHuman 3D chuẩn giải phẫu để không bị đâm xuyên da
          const currentProduct = products.find((product) => product.id === choice.product?.id);
          const catalogProduct = currentProduct ?? choice.product;
          const savedGarmentId = choice.product.garmentId !== choice.product.id
            ? choice.product.garmentId : undefined;
          const targetGarmentId = currentProduct?.asset3dId || choice.product.asset3dId || savedGarmentId || (
            choice.product.category === 'pants' ? 'mpfb-pants' :
            choice.product.category === 'dress' ? 'dress' :
            choice.product.category === 'shirt' ? 'mh-polo-shirt' :
            choice.product.category === 'jacket' ? 'mpfb-aotest-hoodie' :
            choice.product.category === 't_shirt' ? 'mpfb-tshirt' : undefined
          );
          if (!targetGarmentId) {
            setNotice(`${label} chưa có mẫu 3D đúng loại trong kho trang phục. Hệ thống không thay bằng mesh áo khác loại.`);
            setStatus('Chưa có asset 3D phù hợp cho sản phẩm này.');
            continue;
          }
          const bodyId = body.body_id || body.job_id;
          const customTex = choice.product.customTextureUrl || (choice.product.isCustom ? choice.product.imageUrl : undefined);
          try {
            const primaryUnderlayer = ['top', 'outerwear'].includes(slot)
              ? collectionUnderlayer(requestedChoices, slot)
              : undefined;
            const secondaryUnderlayer = slot === 'outerwear'
              ? collectionSecondaryUnderlayer(requestedChoices, slot)
              : undefined;
            const clothing = await bodyBuilderApi.clothing(
              bodyId,
              targetGarmentId,
              currentProduct?.category || choice.product.category,
              choice.product.colors[0]?.hex || '#ffffff',
              choice.size || 'M',
              controller.signal,
              catalogProduct.sizeChart && !catalogProduct.isCustom ? catalogProduct.id : undefined,
              primaryUnderlayer,
              secondaryUnderlayer,
            );
            if (controller.signal.aborted) return;
            applied = {
              key: choice.key,
              garmentJobId: clothing.job_id,
              refitContext: pairingContext,
              layer: {
                url: bodyBuilderApi.assetUrl(clothing),
                label,
                kind: 'catalog',
                customTextureUrl: customTex,
              },
              note: choice.product.isCustom
                ? 'Mượn phom MakeHuman chuẩn giải phẫu & chiếu texture ảnh tự tạo (không đâm xuyên da).'
                : (choice.product.fittingMode === 'body_refit'
                    ? 'Mesh 3D minh họa, được refit theo body và size đang chọn.'
                    : 'Căn theo chiều cao; giữ tư thế gốc của trang phục.'),
              simulationRan: false,
              choice,
            };
          } catch (clothingErr) {
            throw clothingErr instanceof Error ? clothingErr : new Error('Không tạo được trang phục cho body này.');
          }
        } else {
          const pendingJob = imageJobs[slot];
          const bodyId = body.body_id || body.job_id;
          const canResume = pendingJob?.key === choice.key && pendingJob.bodyId === bodyId;
          let front = choice.files.front;
          if (!canResume && !front && (choice as any).product) {
            try {
              const response = await fetch((choice as any).product.imageUrl, { signal: controller.signal });
              if (!response.ok) throw new Error('Image unavailable');
              const blob = await response.blob();
              if (!['image/jpeg', 'image/png', 'image/webp'].includes(blob.type)) throw new Error('Unsupported image');
              front = new File([blob], 'product-front.image', { type: blob.type });
            } catch (reason) {
              if (controller.signal.aborted) throw reason;
              throw new Error(`Không tải được ảnh ${label}. Chọn “Ảnh sản phẩm ngoài” và tải ảnh mặt trước từ thiết bị.`);
            }
          }
          if (!canResume && !front) throw new Error(`Hãy tải ảnh mặt trước cho ${LABELS[slot].toLowerCase()}.`);
          let job = canResume
            ? await imageTryOnApi.get(pendingJob.jobId, controller.signal)
            : await imageTryOnApi.create(bodyId, [{
              slot: slot === 'dress' ? 'onepiece' : ['top', 'outerwear'].includes(slot) ? 'upper' : 'lower',
              garment_type: choice.type as TryOnGarmentType,
              reference_value_cm: choice.length,
              fit_mode: 'auto',
              ease_cm: 0,
              front: front!,
              back: choice.files.back,
            }], controller.signal);
          if (!mounted.current || controller.signal.aborted) return;
          setImageJobs((previous) => ({ ...previous, [slot]: { key: choice.key, jobId: job.job_id, bodyId } }));
          const deadline = Date.now() + 20 * 60 * 1000;
          while (job.status === 'pending' || job.status === 'running') {
            if (Date.now() > deadline) throw new Error(`Hết thời gian chờ ${label}. Kiểm tra worker rồi thử lại.`);
            setStatus(`${LABELS[slot]} đang ${job.status === 'pending' ? 'được chuẩn bị' : 'được tạo và căn theo mẫu cơ thể'}…`);
            await new Promise((resolve) => window.setTimeout(resolve, 2500));
            controller.signal.throwIfAborted();
            job = await imageTryOnApi.get(job.job_id, controller.signal);
          }
          if (job.status !== 'completed' || !job.result) {
            setImageJobs((previous) => { const next = { ...previous }; delete next[slot]; return next; });
            throw new Error(`${label}: ${job.error?.message || 'Không thể xử lý trang phục.'}`);
          }
          applied = { key: choice.key, layer: { url: imageTryOnApi.assetUrl(job.result.tryon_mesh.url), label, kind: 'image' },
            note: `${job.result.source === 'mock' ? 'Kết quả minh họa. ' : ''}${job.result.simulation_ran ? 'Đã mô phỏng riêng món này.' : 'Xem trước tĩnh, chưa mô phỏng vải.'}${job.result.warnings.length ? ` ${job.result.warnings.join(', ')}` : ''}`,
            simulationRan: job.result.simulation_ran,
            choice };
          setImageJobs((previous) => { const next = { ...previous }; delete next[slot]; return next; });
        }
        if (!mounted.current || controller.signal.aborted) return;
        try {
          if (slot !== 'shoes' && slot !== 'accessories') {
            applied.fit = await assessChoice(body.body_id || body.job_id, choice, controller.signal);
            if (!choice.product) {
              try {
                const geometry = await evaluateImageGeometry(body.body_id || body.job_id, applied.layer.url, controller.signal);
                applied.fit.geometry = geometry.geometry;
              } catch (reason) {
                controller.signal.throwIfAborted();
                applied.fit.geometry_unavailable = reason instanceof Error ? reason.message : 'Chưa đánh giá được mesh';
              }
            }
          }
        } catch (reason) {
          controller.signal.throwIfAborted();
          applied.fitError = reason instanceof Error ? reason.message : 'Chưa đánh giá được';
        }
        if (applied.fit?.geometry) applied.layer.geometryHeatmap = applied.fit.geometry.heatmap;
        if (!mounted.current || controller.signal.aborted) return;
        setResults((previous) => ({ ...previous, [slot]: applied }));
        const timestamp = Date.now();
        const historyItem: TryOnHistoryItem = {
          id: `tryon-${crypto.randomUUID()}`,
          productId: choice.product?.id || choice.key,
          productName: choice.product?.name || `${LABELS[slot]} từ ảnh tải lên`,
          category: historyCategory(choice.type),
          categoryLabel: TYPES[slot].find((item) => item.value === choice.type)?.label || LABELS[slot],
          date: new Date(timestamp).toLocaleString('vi-VN'),
          timestamp,
          resultPhotoUrl: choice.product?.imageUrl,
          resultAssetUrl: applied.layer.url,
          size: choice.product?.fittingMode ? choice.size : undefined,
          colorName: choice.product?.colors[0]?.name,
          colorHex: choice.product?.colors[0]?.hex,
          inCart: false,
          fitScore: applied.fit?.fit_score ?? undefined,
          fitMethod: applied.fit?.method,
          fitAssessmentId: applied.fit?.assessment_id,
          fitChart: applied.fit?.chart,
          fitMeasurements: applied.fit ? { body: applied.fit.body_measurements, garment: applied.fit.garment_specs } : undefined,
          regions: applied.fit ? Object.fromEntries(productFitZones(applied.fit).map((z) =>
            [z.id, { label: z.status, text: z.statusLabel }])) : undefined,
          source: choice.product ? 'catalog' : 'upload',
          simulationRan: applied.simulationRan ?? false,
          notes: applied.fit?.notes.join(' ') || (applied.simulationRan ? 'Mô phỏng đã hoàn tất.' : 'Bản xem trước; chưa mô phỏng vải.'),
        };
        historyStorage.saveItem(historyItem);
      }

      // Giữ hiệu ứng xoay tối thiểu 650ms để người dùng cảm nhận rõ quá trình xử lý
      const elapsed = Date.now() - startTime;
      if (elapsed < 650) {
        await new Promise((r) => window.setTimeout(r, 650 - elapsed));
      }

      const appliedNames = selectedSlots
        .map((slot) => requestedChoices[slot]?.product?.name || results[slot]?.choice?.product?.name || LABELS[slot])
        .filter(Boolean)
        .join(', ');
      setNotice(`Đang mặc "${appliedNames}"`);

    } catch (reason) {
      if (mounted.current && !controller.signal.aborted) setError(reason instanceof Error ? reason.message : 'Không thể cập nhật bộ đồ.');
    } finally {
      lock.current = false;
      if (mounted.current) { setBusy(false); setStatus(''); }
    }
  };

  // Tự động kích hoạt thử đồ khi được chuyển sang từ trang Catalog với cờ autoTriggerTryOn
  const autoTriggerFired = useRef(false);
  useEffect(() => {
    if (restoring || !body || busy || lock.current || autoTriggerFired.current) return;
    const saved = readSaved();
    if (saved.autoTriggerTryOn) {
      autoTriggerFired.current = true;
      try {
        window.sessionStorage.setItem(
          OUTFIT_KEY,
          JSON.stringify({ ...saved, autoTriggerTryOn: false })
        );
      } catch {}
      void apply();
    }
  }, [restoring, body, busy, choices]);

  useEffect(() => {
    if (choices[evalSlot]) return;
    const fallback = (['outerwear', 'top', 'bottom', 'dress'] as Slot[]).find((slot) => Boolean(choices[slot]));
    if (fallback && fallback !== evalSlot) setEvalSlot(fallback);
  }, [choices, evalSlot]);

  const current = choices[tab];
  const disabled = busy || creating || restoring;
  const selectedSlots = SLOTS.filter((slot) => choices[slot]);
  const pending = selectedSlots.filter((slot) => choices[slot]?.key !== results[slot]?.key
    || refitContext(slot, choices) !== results[slot]?.refitContext);
  const canResumeSlot = (slot: Slot) => imageJobs[slot]?.key === choices[slot]?.key && imageJobs[slot]?.bodyId === (body?.body_id || body?.job_id);
  const invalid = pending.some((slot) => !choices[slot]?.product && !choices[slot]?.files.front && !canResumeSlot(slot));
  const isDressWorn = Boolean(results.dress);
  const visibleResults = SLOTS.filter((slot) => results[slot] && (isDressWorn ? (slot === 'dress' || slot === 'outerwear' || slot === 'shoes' || slot === 'accessories') : slot !== 'dress'));

  // Món đối ứng để làm Anchor gợi ý phối đồ AI
  const anchorProduct = useMemo<Product | null>(() => {
    if (tab === 'bottom') return choices.top?.product || choices.dress?.product || null;
    if (tab === 'top') return choices.bottom?.product || choices.dress?.product || null;
    if (tab === 'dress') return choices.bottom?.product || choices.top?.product || null;
    if (tab === 'shoes') return choices.bottom?.product || choices.top?.product || null;
    return choices.top?.product || choices.bottom?.product || choices.dress?.product || null;
  }, [tab, choices]);

  // Khay trang phục đang chọn (Top, Outerwear, Bottom, Dress, Shoes, Accessories) phục vụ Vertical Equipment Rail
  const dockTop = choices.top?.product;
  const dockOuterwear = choices.outerwear?.product;
  const dockBottom = choices.bottom?.product;
  const dockDress = choices.dress?.product;
  const dockShoes = choices.shoes?.product;
  const dockAccessories = choices.accessories?.product;
  const hasAnyChoice = Boolean(dockTop || dockOuterwear || dockBottom || dockDress || dockShoes || dockAccessories);
  const selectedCount = (dockTop ? 1 : 0) + (dockOuterwear ? 1 : 0) + (dockBottom ? 1 : 0) + (dockDress ? 1 : 0) + (dockShoes ? 1 : 0) + (dockAccessories ? 1 : 0);
  const dockPairing = useMemo(() => {
    if (dockTop && dockBottom) {
      return evaluateStylePairing(dockTop, dockBottom);
    }
    return null;
  }, [dockTop, dockBottom]);

  // Đồng bộ danh sách Phụ kiện 3D Three.js Procedural (Giày Sneaker, Kính mát, Mũ) lên người mẫu
  const activeAccessories = useMemo(() => {
    const list: ViewerAccessoryItem[] = [];

    const shoeProd = results.shoes?.choice?.product;
    if (shoeProd) {
      list.push({
        id: shoeProd.id,
        category: 'shoes',
        name: shoeProd.name,
        color: shoeProd.id.includes('black') ? 0x111827 : 0xf8fafc,
        accentColor: 0x00f0ff,
      });
    }

    const accProd = results.accessories?.choice?.product;
    if (accProd) {
      const isHat = accProd.name.toLowerCase().includes('mũ') || (accProd.accessoryType === 'hat');
      list.push({
        id: accProd.id,
        category: isHat ? 'hat' : 'glasses',
        name: accProd.name,
        color: isHat ? 0x1e293b : 0x111827,
        accentColor: 0x00f0ff,
      });
    }

    return list;
  }, [results.shoes, results.accessories]);

  // Lọc sản phẩm theo category và sub-category: hiển thị trang phục YÊU THÍCH (có tym) hoặc đang được chọn/mặc
  const slotAllProducts = useMemo(() => {
    return products.filter((product) => {
      const targetSlot = slotOf(product);
      const isChosenOrWorn =
        choices[targetSlot]?.product?.id === product.id ||
        results[targetSlot]?.choice?.product?.id === product.id;
      if (!favorites.includes(product.id) && !isChosenOrWorn) return false;
      if (!matchesCategory(product, activeCategory)) return false;
      if (subCategory !== 'all') {
        const nameLower = product.name.toLowerCase();
        const catLower = product.category.toLowerCase();
        if (subCategory === 't_shirt') return catLower === 't_shirt' || nameLower.includes('thun') || nameLower.includes('tee');
        if (subCategory === 'shirt') return catLower === 'shirt' || nameLower.includes('sơ mi') || nameLower.includes('shirt') || nameLower.includes('polo');
        if (subCategory === 'hoodie') return nameLower.includes('hoodie');
        if (subCategory === 'sweater') return nameLower.includes('sweater') || nameLower.includes('len') || nameLower.includes('cardigan');
        if (subCategory === 'tank_top') return nameLower.includes('tank') || nameLower.includes('ba lỗ') || nameLower.includes('hai dây');
        if (subCategory === 'jeans') return nameLower.includes('jean');
        if (subCategory === 'pants') return catLower === 'pants' || nameLower.includes('quần');
        if (subCategory === 'shorts') return nameLower.includes('short') || nameLower.includes('ngắn');
        if (subCategory === 'skirt') return nameLower.includes('chân váy') || nameLower.includes('skirt');
        if (subCategory === 'jacket') return catLower === 'jacket' || nameLower.includes('khoác') || nameLower.includes('parka');
        if (subCategory === 'blazer') return nameLower.includes('blazer') || nameLower.includes('vest');
        if (subCategory === 'coat') return nameLower.includes('măng tô') || nameLower.includes('coat');
        if (subCategory === 'sneakers') return (product.accessoryType === 'shoes' || catLower === 'shoes') && (nameLower.includes('sneaker') || nameLower.includes('thể thao') || nameLower.includes('kicks'));
        if (subCategory === 'boots') return nameLower.includes('boot');
        if (subCategory === 'glasses') return product.accessoryType === 'glasses' || nameLower.includes('kính');
        if (subCategory === 'hats') return product.accessoryType === 'hat' || nameLower.includes('mũ') || nameLower.includes('nón');
        if (subCategory === 'watches') return product.accessoryType === 'watch' || nameLower.includes('đồng hồ');
      }
      return true;
    });
  }, [products, favorites, activeCategory, subCategory, choices, results]);

  // Danh sách sản phẩm kết hợp điểm phối đồ AI Stylist
  const visibleProducts = useMemo(() => {
    const raw = slotAllProducts.filter((product) =>
      product.name.toLocaleLowerCase('vi').includes(search.toLocaleLowerCase('vi'))
    );

    if (!enableAiPairing || !anchorProduct) {
      return raw.map((p) => ({ product: p, pairing: null as StylePairingResult | null }));
    }

    const scored = raw.map((product) => ({
      product,
      pairing: evaluateStylePairing(anchorProduct, product),
    }));

    return scored;
  }, [slotAllProducts, search, enableAiPairing, anchorProduct]);

  // Phân trang chuẩn Hình 3: 3 cột x 3 hàng = 9 card mỗi trang
  const ITEMS_PER_PAGE = 9;
  const totalPages = Math.max(1, Math.ceil(visibleProducts.length / ITEMS_PER_PAGE));
  const currentPage = Math.min(wardrobePage, totalPages);
  const pagedProducts = useMemo(() => {
    const start = (currentPage - 1) * ITEMS_PER_PAGE;
    return visibleProducts.slice(start, start + ITEMS_PER_PAGE);
  }, [visibleProducts, currentPage]);

  // Tính toán Tension Zones cho 3D Fit Heatmap trên mô hình
  // QUAN TRỌNG: Chỉ tính toán khi người mẫu ĐÃ MẶC TRANG PHỤC THỰC TẾ TRÊN 3D (nằm trong results)
  const fitZones = useMemo<FitZoneData[]>(() =>
    Object.values(results).flatMap((result) => productFitZones(result?.fit)), [results]);
  const panelResult = results[evalSlot];
  const comparisonKey = `${body?.body_id ?? body?.job_id}:${panelResult?.key}:${fitPreference}`;
  const compareSizes = async () => {
    const category = panelResult?.choice?.product?.category;
    if (!body || !category || comparing) return;
    setComparing(true);
    try {
      const matches = await compareProductFits(body.body_id || body.job_id, category, fitPreference);
      setComparison({ key: comparisonKey, products: matches });
    } catch (reason) {
      setNotice(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setComparing(false);
    }
  };
  const modelFitValues: Record<string, string> = {};
  if (body?.parameters?.measurements_cm) {
    const measurements = body.parameters.measurements_cm;
    const addModelValue = (key: string, value: unknown) => {
      if (typeof value === 'number' && Number.isFinite(value) && value > 0) modelFitValues[key] = String(value);
    };
    addModelValue('bust', measurements.bust_cm ?? measurements.chest_cm);
    addModelValue('shoulder', measurements.shoulder_width_cm);
    addModelValue('waist', measurements.natural_waist_cm ?? measurements.waist_cm);
    addModelValue('hip', measurements.hip_cm);
  }
  const reevaluateFit = async () => {
    if (!body || !panelResult?.choice || evaluatingFit) return;
    const slot = evalSlot;
    const current = panelResult;
    const choice = panelResult.choice;
    setEvaluatingFit(true);
    try {
      const fit = await assessChoice(body.body_id || body.job_id, choice, new AbortController().signal);
      setResults(previous => previous[slot] === current ? {
        ...previous, [slot]: { ...current, fit: { ...fit, geometry: current.fit?.geometry }, fitError: undefined },
      } : previous);
    } catch (reason) {
      setResults(previous => previous[slot] === current ? {
        ...previous, [slot]: { ...current, fit: undefined, fitError: reason instanceof Error ? reason.message : String(reason) },
      } : previous);
    } finally {
      setEvaluatingFit(false);
    }
  };
  const invalidateCurrentFit = () => {
    controllerRef.current?.abort();
    setResults(previous => Object.fromEntries(Object.entries(previous).map(([slot, result]) =>
      [slot, result ? { ...result, fit: undefined,
        fitError: 'Thông số đã đổi. Cập nhật đánh giá Fit để xem kết quả mới.' } : result])));
  };
  useEffect(() => {
    if (!body) return;
    const pending = SLOTS.flatMap(slot => {
      const result = results[slot];
      return slot !== 'shoes' && slot !== 'accessories' && result?.choice && !result.fit
        ? [{ slot, result, choice: result.choice }] : [];
    });
    if (!pending.length) return;
    const controller = new AbortController();
    const timeout = window.setTimeout(async () => {
      for (const { slot, result, choice } of pending) {
        try {
          const fit = await assessChoice(body.body_id || body.job_id, choice, controller.signal);
          if (controller.signal.aborted) return;
          setResults(previous => previous[slot] === result
            ? { ...previous, [slot]: { ...result, fit, fitError: undefined } } : previous);
        } catch (reason) {
          if (controller.signal.aborted) return;
          setResults(previous => previous[slot] === result
            ? { ...previous, [slot]: { ...result, fitError: String(reason) } } : previous);
        }
      }
    }, 220);
    return () => { window.clearTimeout(timeout); controller.abort(); };
  }, [body, fitPreference, fitValues, waistPosition, demoFabric, confirmedFitChartKey]);
  const panelFitData = {
    score: panelResult?.fit?.fit_score ?? null,
    statusTitle: panelResult?.fit?.status === 'insufficient_data' ? 'Chưa đủ dữ liệu'
      : panelResult?.fit?.fit_class === 'Too Tight' ? 'Chật'
      : panelResult?.fit?.fit_class === 'Too Loose' ? 'Rộng'
      : panelResult?.fit?.fit_class === 'Good' ? 'Vừa' : 'Chưa có đánh giá',
    statusDesc: panelResult?.fit
      ? panelResult.fit.notes.join(' ')
      : panelResult?.fitError || 'Mặc trang phục để đánh giá.',
    zones: productFitZones(panelResult?.fit),
  };
  const recommendedSize = panelResult?.fit?.recommendation?.recommended_size;
  const closestSize = panelResult?.fit?.recommendation?.closest_available_size;
  const recommendedScore = recommendedSize
    ? panelResult?.fit?.recommendation?.score_by_size?.[recommendedSize] : null;
  const recommendedClass = recommendedSize
    ? panelResult?.fit?.recommendation?.fit_class_by_size?.[recommendedSize] : null;
  const missingRegionLabels: Record<string, string> = {
    bust: 'ngực', shoulder: 'vai', waist: 'eo', hip: 'hông',
  };
  const chartUnavailable = panelResult?.fit?.status === 'insufficient_data'
    && panelResult.fit.notes.some(note => /no compatible chart|reference product has no verified chart/i.test(note));
  const matchingFitRegions = panelFitData.zones.filter(zone => zone.statusLabel === panelFitData.statusTitle);
  const selectedFitComment = panelResult?.fit?.status === 'insufficient_data'
    ? chartUnavailable
      ? `Chưa có bảng số đo Fit dùng được cho ${panelResult.choice?.product?.name || 'trang phục'} · size ${panelResult.choice?.size}. Số đo body đã lấy từ model; cần ánh xạ chart của sản phẩm.`
      : `Chưa đủ số đo tương thích${panelResult.fit.missing_data?.length
      ? ` ở ${panelResult.fit.missing_data.map(key => missingRegionLabels[key] || key).join(', ')}` : ''}.`
    : panelResult?.fit?.fit_class === 'Good'
      ? `Size ${panelResult.choice?.size} phù hợp với các số đo đang có${recommendedSize && recommendedSize !== panelResult.choice?.size
        ? `. Thuật toán đề xuất thêm size ${recommendedSize}` : '.'}`
      : panelResult?.fit?.fit_class
        ? `Size ${panelResult.choice?.size} ${panelFitData.statusTitle.toLowerCase()}${matchingFitRegions.length
          ? ` ở ${matchingFitRegions.map(zone => zone.name.toLowerCase()).join(', ')}` : ''}${recommendedSize
          ? `. Size đề xuất: ${recommendedSize}${recommendedScore != null ? ` (${Math.round(recommendedScore)}/100)` : ''}` : '. Không có size phù hợp trong bảng size.'}`
        : 'Mặc trang phục để nhận kết quả Fit.';

  const handleAskAiFitAnalysis = () => {
    if (!panelResult?.fit) { setNotice(panelFitData.statusDesc); return; }
    const activeChoice = panelResult?.choice;
    if (!activeChoice?.product) {
      setNotice(`Vui lòng chọn hoặc mặc ${LABELS[evalSlot]?.toLowerCase() || 'trang phục'} để Trợ lý AI phân tích cảm giác.`);
      return;
    }

    const fitDiagnostics = {
      garment_name: activeChoice.product.name,
      category: evalSlot === 'bottom' ? 'pants' : (evalSlot === 'dress' ? 'dress' : 'top'),
      selected_size_assessment: {
        size: activeChoice.size,
        score: panelResult.fit.fit_score,
        status: panelResult.fit.fit_class,
        regions: panelResult.fit.regions,
      },
      recommendation: panelResult.fit.recommendation ? {
        status: panelResult.fit.recommendation.status,
        recommended_size: recommendedSize,
        recommended_size_assessment: recommendedSize ? {
          size: recommendedSize,
          score: recommendedScore,
          status: recommendedClass,
          regions: panelResult.fit.recommendation.region_evaluations?.[recommendedSize],
        } : null,
      } : null,
      // Keep the selected-size result as the one source of truth for current fit.
      overall_score: panelResult.fit.fit_score,
      overall_status: panelResult.fit.fit_class,
      regions: panelFitData.zones.map((z) => ({
        id: z.id,
        name: z.name,
        body_cm: z.bodyCm,
        garment_cm: z.garmentCm,
        ease_cm: z.easeCm,
        status: z.status,
      })),
      fit_preference: panelResult.fit.fit_preference || fitPreference,
      material_adjustment: panelResult.fit.material_adjustment,
      body_measurement_provenance: panelResult.fit.data_quality?.body_measurement_provenance,
    };

    const currentTrialSpecs = {
      product_name: activeChoice.product.name,
      size: activeChoice.size,
      category: activeChoice.product.category,
      brand: activeChoice.product.brand,
    };

    const bodyMeasurements = body?.parameters?.measurements_cm || {};
    const heightCm = body?.parameters?.height_cm;
    const weightKg = body?.parameters?.weight_kg;

    window.dispatchEvent(
      new CustomEvent('vfit:open-stylist-with-fit', {
        detail: {
          query: `Giải thích kết quả Fit đã tính cho ${activeChoice.product.name}, size ${activeChoice.size}. Chỉ dùng selected_size_assessment để mô tả size đang mặc; nếu có recommended_size_assessment thì trình bày riêng size được đề xuất. Không tự tạo số đo, điểm, nhãn hoặc nhận định về đứng/ngồi/vận động vì hệ thống chưa đo các trạng thái đó. Nếu status là no_suitable_size, nói rõ không có size phù hợp trong chart.`,
          garmentCategory: evalSlot === 'bottom' ? 'pants' : (evalSlot === 'dress' ? 'dress' : 'tshirt'),
          fitPreference,
          heightCm,
          weightKg,
          bodyMeasurements,
          currentTrialSpecs,
          fitDiagnostics,
        },
      })
    );
  };

  const handleJumpToArLive = () => {
    const item = (slot: 'top' | 'outerwear' | 'bottom'): StudioArItem | undefined => {
      const worn = results[slot];
      const product = worn?.choice?.product;
      if (!product) return undefined;
      return {
        id: product.id,
        name: product.name,
        category: product.category,
        size: worn.choice?.size || 'M',
        material: product.material || '',
        color: product.colors?.[0]?.name || 'Mặc định',
        hexColor: product.colors?.[0]?.hex || '#1e293b',
        imageUrl: product.imageUrl,
        fit: worn.fit ?? null,
      };
    };
    const outfit: StudioArOutfit = {
      version: 2,
      bodyId: body?.body_id || body?.job_id || null,
      top: item('top'),
      outerwear: item('outerwear'),
      bottom: item('bottom'),
      fitPreference,
    };
    writeStudioArOutfit(outfit);
    if (onNavigateArTryOn) {
      onNavigateArTryOn();
    }
  };

  if (restoring) {
    return (
      <div className="outfit-page neo-fit-mode" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', height: '100vh', gap: '1.2rem', background: '#070b14', color: '#00f0ff' }}>
        <div className="vfit-restoring-orbit-spinner" />
        <span style={{ fontSize: '0.96rem', fontWeight: 800, color: '#00f0ff', letterSpacing: '0.06em' }}>
          ⚡ Đang nạp mô hình cơ thể 3D Studio…
        </span>
      </div>
    );
  }

  if (!body) {
    return (
      <div className="outfit-page neo-fit-mode" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', textAlign: 'center', padding: '2rem' }}>
        <div style={{
          maxWidth: '520px',
          background: 'rgba(11, 18, 33, 0.92)',
          padding: '2.5rem',
          borderRadius: '24px',
          border: '1px solid rgba(0, 240, 255, 0.3)',
          backdropFilter: 'blur(20px)',
          WebkitBackdropFilter: 'blur(20px)',
          boxShadow: '0 16px 40px rgba(0, 0, 0, 0.6)',
        }}>
          <div style={{ fontSize: '3.2rem', marginBottom: '1rem' }}>👤</div>
          <h2 style={{ color: '#ffffff', fontSize: '1.5rem', fontWeight: 900, marginBottom: '0.6rem' }}>Chưa Có Model Cơ Thể 3D</h2>
          <p style={{ color: '#94a3b8', fontSize: '0.92rem', lineHeight: 1.6, marginBottom: '1.8rem' }}>
            Bạn chưa tạo model 3D hoặc chưa lưu số đo cơ thể. Hãy tạo model của riêng bạn trên trang chuyên biệt để bắt đầu trải nghiệm thử đồ 3D!
          </p>
          <div style={{ display: 'flex', gap: '0.85rem', justifyContent: 'center' }}>
            <button
              type="button"
              className="vfit-btn-cyber-primary"
              onClick={onNavigateModel ? onNavigateModel : () => setEditingBody(true)}
              style={{ padding: '0.75rem 1.75rem', fontSize: '0.95rem', fontWeight: 800 }}
            >
              ⚡ Tạo Model 3D Ngay
            </button>
            {onNavigateCatalog && (
              <button
                type="button"
                className="vfit-btn-cyber-secondary"
                onClick={onNavigateCatalog}
                style={{ padding: '0.75rem 1.25rem', fontSize: '0.95rem' }}
              >
                Xem Sản Phẩm
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="outfit-page neo-fit-mode">
      {/* Topbar: Brand VIRTUAL TRY-ON + NEO-FIT LAB badge + Active Outfit Chips + Action buttons */}
      <header className="vfit-cyber-topbar">
        <div className="vfit-brand-group">
          <span className="vfit-brand-title">VIRTUAL TRY-ON</span>
          <span className="vfit-neo-fit-badge">⚡ NEO-FIT STUDIO</span>
        </div>

        <div className="vfit-outfit-chips">
          {visibleResults.length === 0 ? (
            <span style={{ fontSize: '0.74rem', color: '#94a3b8' }}>Chưa mặc trang phục nào</span>
          ) : (
            <>
              {visibleResults.map((s) => (
                <div key={s} className="vfit-outfit-chip active" style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <span>{s === 'top' ? '👕' : s === 'outerwear' ? '🧥' : s === 'bottom' ? '👖' : s === 'shoes' ? '👟' : s === 'accessories' ? '🕶️' : '👗'}</span>
                  <strong>{results[s]?.choice?.product?.name || results[s]?.layer?.label || LABELS[s]}</strong>
                  <span style={{ color: '#00f0ff', fontWeight: 800 }}>({results[s]?.choice?.size || 'M'})</span>
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={() => remove(s)}
                    title={`Cởi ${LABELS[s]} ra khỏi người mẫu`}
                    style={{ cursor: 'pointer', color: '#f87171', fontWeight: 900, marginLeft: '4px', fontSize: '0.8rem' }}
                  >
                    ✕
                  </span>
                </div>
              ))}
              <button
                type="button"
                className="vfit-btn-remove-all-topbar"
                onClick={removeAll}
                title="Cởi toàn bộ trang phục ra khỏi người mẫu"
                style={{
                  background: 'rgba(239, 68, 68, 0.15)',
                  border: '1px solid rgba(239, 68, 68, 0.45)',
                  color: '#fca5a5',
                  borderRadius: '20px',
                  padding: '0.2rem 0.65rem',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '4px',
                  transition: 'all 0.2s ease',
                  marginLeft: '6px',
                }}
              >
                ↺ Cởi hết
              </button>
            </>
          )}
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          <button
            type="button"
            className="vfit-btn-cyber-secondary"
            onClick={onNavigateModel ? onNavigateModel : () => setEditingBody(true)}
            title="Mở trang tạo hoặc đổi model 3D chuyên biệt"
          >
            👤 Đổi Model
          </button>
          <button
            type="button"
            className="vfit-btn-cyber-primary"
            onClick={onNavigateCatalog}
            title="Khám phá thêm sản phẩm trên giá treo 3D"
          >
            Khám phá kho đồ ⮞
          </button>
        </div>
      </header>

      {/* Main Fullscreen 3D Stage & Floating Glassmorphic Overlays */}
      <div className="vfit-cyber-fullscreen-container">
        {/* ------------------------------------------------------------- */}
        {/* ZONE 1 (LEFT): FLOATING ASSESSMENT DRAWER — FIT MATRIX       */}
        {/* CHỈ HIỂN THỊ KHI ĐÃ CÓ TRANG PHỤC MẶC LÊN NGƯỜI MẪU 3D       */}
        {/* ------------------------------------------------------------- */}
        {visibleResults.length > 0 && (
          isLeftPanelCollapsed ? (
            <button
              type="button"
              className="vfit-floating-left-collapsed-btn"
              onClick={() => setIsLeftPanelCollapsed(false)}
              title="Mở rộng bảng đánh giá độ vừa & Fit Matrix"
            >
              <span>📊 Fit Matrix</span>
              <span style={{ color: '#00f0ff', fontSize: '0.9rem' }}>⮞</span>
            </button>
          ) : (
            <aside className="vfit-holo-body-card vfit-floating-assessment-panel">
              <div className="vfit-holo-card-header">
                <span className="vfit-holo-title">
                  <span style={{ color: '#00f0ff' }}>◉</span> ĐÁNH GIÁ ĐỘ VỪA & FIT MATRIX
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                  <span style={{ fontSize: '0.68rem', color: '#64748b', fontWeight: 700 }}>M4 AI</span>
                  <button
                    type="button"
                    className="vfit-panel-toggle-btn"
                    onClick={() => setIsLeftPanelCollapsed(true)}
                    title="Thu gọn bảng đánh giá"
                  >
                    ⮜
                  </button>
                </div>
              </div>

            {choices[evalSlot]?.product?.id?.startsWith('studio-') && (
              <p style={{ margin: '4px 12px 8px', color: '#a9bfd0', fontSize: '0.72rem' }}>
                3D minh họa kiểu dáng; điểm Fit và size đề xuất dựa trên số đo.
              </p>
            )}

            {/* Body Quick Specs */}
            <div className="vfit-body-quick-specs">
              <div className="vfit-spec-item">
                <strong>{body.parameters?.height_cm ? `${body.parameters.height_cm} cm` : '—'}</strong>
                <span>Chiều cao</span>
              </div>
              <div className="vfit-spec-item">
                <strong>{body.parameters?.weight_kg ? `${body.parameters.weight_kg} kg` : '—'}</strong>
                <span>Cân nặng</span>
              </div>
              <div className="vfit-spec-item">
                <strong>{body.parameters?.gender === 'female' ? 'Nữ'
                  : body.parameters?.gender === 'male' ? 'Nam' : 'Trung tính'}</strong>
                <span>{(body.parameters as any)?.body_shape?.split(' ')[0] || 'Model 3D'}</span>
              </div>
            </div>

            {/* Fit Score Dial */}
            <div className="vfit-fit-score-box">
              <div className="vfit-fit-dial-circle">
                <span className="score-num">{panelFitData.score ?? '—'}</span>
                <span className="score-max">/100</span>
              </div>
              <div className="vfit-fit-status-text">
                <strong>{panelFitData.statusTitle}</strong>
                <p>{selectedFitComment}</p>
              </div>
            </div>

            {panelResult?.choice && <div className="vfit-fit-summary" aria-live="polite">
              <div className="vfit-fit-summary-size">
                <span>Đang mặc <strong>{panelResult.choice.size}</strong></span>
                <span>Đề xuất <strong>{recommendedSize || (panelResult.fit?.status === 'success'
                  ? 'Không có size phù hợp' : 'Chưa có đánh giá')}</strong>
                  {recommendedScore != null && ` · ${recommendedScore}/100`}
                  {recommendedClass && ` · ${recommendedClass}`}
                </span>
              </div>
              {closestSize && <p>Size gần nhất {closestSize} · {panelResult.fit?.recommendation?.closest_size_reasons?.join(' · ')}</p>}
              <p>{selectedFitComment}</p>
              {panelResult.fit?.fit_score === 0 && <p>
                Điểm tổng đã chạm mức thấp nhất 0/100. Xem điểm và số đo từng vùng ở phần chi tiết bên dưới.
              </p>}
              {panelFitData.zones.some(zone => zone.status !== 'good') && <p>
                Vùng cần chú ý: {panelFitData.zones.filter(zone => zone.status !== 'good')
                  .map(zone => `${zone.name} (${zone.statusLabel.toLowerCase()})`).join(', ')}
              </p>}
              <button type="button" onClick={reevaluateFit} disabled={busy || evaluatingFit}>
                {evaluatingFit ? 'Đang cập nhật…' : 'Cập nhật đánh giá Fit'}
              </button>
            </div>}

            <details className="vfit-fit-details">
              <summary>Chi tiết số đo, chất liệu và so sánh size</summary>
            {panelResult?.choice && <FitMeasurementForm values={{ ...modelFitValues, ...fitValues }}
              category={evalSlot === 'bottom' ? 'pants' : 'tops'}
              needsMeasurements={panelResult.fit?.status === 'insufficient_data'
                && (!panelResult.choice.product || panelResult.choice.product.isCustom)}
              change={(key, value) => {
                setFitValues(previous => ({ ...previous, [key]: value }));
                invalidateCurrentFit();
              }}
              waistPosition={waistPosition} setWaistPosition={(value) => {
                setWaistPosition(value); setConfirmedFitChartKey(undefined);
                invalidateCurrentFit();
              }}
              preference={fitPreference} setPreference={(value) => {
                setFitPreference(value); invalidateCurrentFit();
              }}
              confirmedGarment={confirmedFitChartKey === panelResult.choice.key}
              setConfirmedGarment={(value) => {
                setConfirmedFitChartKey(value ? panelResult.choice?.key : undefined);
                invalidateCurrentFit();
              }}
              hasManualChart={Boolean(panelResult.choice.product?.isCustom && panelResult.choice.product.sizeChart
                && !panelResult.choice.product.chartProductId)}
              onEvaluate={reevaluateFit} busy={busy || evaluatingFit} />}
            {panelResult?.choice && (!panelResult.choice.product || panelResult.choice.product.isCustom) &&
              <label>Chất liệu demo
                <select id="demo-fabric-select" name="demoFabric" value={demoFabric ?? ''} onChange={event =>
                  { setDemoFabric(event.target.value as DemoFabricGroup || undefined); invalidateCurrentFit(); }}>
                  <option value="">Tự chọn theo loại đồ</option><option value="knit">Cotton dệt kim</option>
                  <option value="woven">Vải dệt thoi</option><option value="denim">Denim</option>
                  <option value="stretch">Vải co giãn</option><option value="sport">Polyester thể thao</option>
                  <option value="jacket">Vải pha len</option>
                </select>
              </label>}
            {panelResult?.choice && <p>{panelResult.choice.product?.brand} {panelResult.choice.product?.name} · Size {panelResult.choice.size}</p>}
            {panelResult?.fit?.recommendation && <div>
              <strong>Size đề xuất {panelResult.fit.recommendation.recommended_size ?? '—'}</strong>
              {panelResult.fit.recommendation.recommended_size && panelResult.fit.recommendation.recommendation_reason &&
                <p>Điểm cao nhất trong các size đạt mức Vừa.</p>}
              {!panelResult.fit.recommendation.recommended_size && <p>
                {panelResult.fit.status === 'insufficient_data' ? 'Chưa đủ số đo để đề xuất.' : 'Không có size phù hợp.'}
              </p>}
              {panelResult.fit.recommendation.alternative_sizes.length > 0 && <p>
                Size thay thế {panelResult.fit.recommendation.alternative_sizes.join(', ')}
              </p>}
              {Object.entries(panelResult.fit.recommendation.score_by_size ?? {}).map(([size, score]) => <p key={size}>
                {size} · {score ?? '—'}/100 {panelResult.fit?.recommendation?.reasons?.[size]?.join(' · ')}
              </p>)}
            </div>}
            {panelResult?.fit && panelResult.choice?.product && !panelResult.choice.product.isCustom &&
              <button type="button" onClick={compareSizes} disabled={comparing}>So sánh size các hãng</button>}
            {comparison?.key === comparisonKey && (comparison.products.length > 0
              ? comparison.products.map(item => <p key={item.product_id}>
                {item.brand} · {item.name} · {item.recommendation.recommended_size ?? 'Chưa có size phù hợp'}
              </p>) : <p>Chưa có bảng size để so sánh cho loại đồ này.</p>)}
            {panelResult?.fit?.ml?.status === 'applied' && <p>Model {panelResult.fit.ml.version} · Số đo model có thể là ước lượng</p>}
            {panelResult?.fit?.ml?.status === 'fallback' && <p>Model ML chưa khả dụng. Kết quả dùng quy tắc Fit.</p>}
            {(panelResult?.fit?.fabric_source === 'demo_synthetic' || panelResult?.fit?.chart?.source === 'demo_synthetic') &&
              <p>Có dữ liệu demo tổng hợp.</p>}
            {Object.entries(panelResult?.fit?.regions ?? {}).map(([region, evaluation]) => <p key={region}>
              {region} · {evaluation.label} · {evaluation.score}/100
              {panelResult?.fit?.body_measurements[region] != null && ` · Body ${panelResult.fit.body_measurements[region]} cm`}
              {panelResult?.fit?.garment_specs[region] != null && ` · Đồ ${panelResult.fit.garment_specs[region]} cm`}
              {panelResult?.fit?.garment_measurement_sources?.[region] === 'demo_synthetic' && ' · Số đo demo'}
            </p>)}
            {panelResult?.fit?.data_quality && <p>
              Phủ số đo {Math.round(panelResult.fit.data_quality.measurement_coverage * 100)}% ·
              {panelResult.fit.material_adjustment === 'applied' ? ' Có điều chỉnh theo vải' : ' Chỉ đánh giá theo số đo'} ·
              Quy tắc chưa hiệu chuẩn
            </p>}
            {panelResult?.fit?.chart?.url && <a href={panelResult.fit.chart.url} target="_blank" rel="noreferrer">Nguồn bảng size</a>}
            {/* Measurement Gauges based on active fit zones */}
            <div className="vfit-zone-matrix">
              <span style={{ fontSize: '0.68rem', fontWeight: 800, color: '#94a3b8', textTransform: 'uppercase' }}>
                Độ dôi cử động (Ease Matrix):
              </span>
              {panelResult?.fit?.geometry && (
                <p>Điểm hình học mesh {panelResult.fit.geometry.fit_score}/100 · tư thế xuất model</p>
              )}
              {panelResult?.fit?.geometry_unavailable && <p>{panelResult.fit.geometry_unavailable}</p>}
              {panelFitData.zones.map((z) => {
                const isPoseStress = false;

                return (
                  <div key={z.id} className={`vfit-zone-row ${isPoseStress ? 'pose-stress' : ''}`}>
                    <div className="vfit-zone-label">
                      <span className={`vfit-zone-status-led ${z.status}`} />
                      <span>{z.name}</span>
                      {panelResult?.fit?.regions?.[z.id === 'chest' ? 'bust' : z.id] && (
                        <span>{panelResult.fit.regions[z.id === 'chest' ? 'bust' : z.id].score.toFixed(1)}/100</span>
                      )}
                      {isPoseStress && z.status === 'tight' && (
                        <span className="vfit-zone-alert-chip">
                          {activePose === 'sit' && z.id === 'inseam'
                            ? '🚨 KÍCH ĐÁY'
                            : activePose === 'sit' && z.id === 'hip'
                            ? '🚨 CĂNG MÔNG'
                            : activePose === 'reach' && z.id === 'length'
                            ? '🚨 HỞ CẠP LƯNG'
                            : activePose === 'reach' && z.id === 'shoulder'
                            ? '⚠️ CĂNG NÁCH'
                            : '⚠️ CĂNG'}
                        </span>
                      )}
                      {activePose === 'sit' && z.id === 'length' && z.easeCm < 0 && (
                        <span className="vfit-zone-alert-chip warning">⚠️ LỘ MẮT CÁ</span>
                      )}
                    </div>
                    <div className="vfit-zone-values">
                      <span style={{ color: '#94a3b8' }}>
                        {z.bodyCm}cm / <strong style={{ color: '#e2e8f0' }}>{z.garmentCm}cm</strong>
                      </span>
                      <span className={`vfit-zone-ease ${z.status}`}>
                        {z.easeCm >= 0 ? `+${z.easeCm}` : z.easeCm}cm
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
            </details>

            {/* Bộ chuyển đổi phân loại Áo / Quần / Đầm để đánh giá và chọn size */}
            <div className="vfit-panel-garment-tabs">
              <button type="button"
                className={`vfit-panel-garment-tab ${evalSlot === 'outerwear' ? 'active' : ''}`}
                onClick={() => { setEvalSlot('outerwear'); setTab('outerwear'); }}>
                🧥 Áo khoác {choices.outerwear?.size}
              </button>
              <button
                type="button"
                className={`vfit-panel-garment-tab ${evalSlot === 'top' ? 'active' : ''}`}
                onClick={() => {
                  setEvalSlot('top');
                  setTab('top');
                }}
                title="Xem đánh giá và đổi size Áo"
              >
                <span>👕 Áo</span>
                {choices.top?.size && <span className="vfit-panel-tab-size">{choices.top.size}</span>}
              </button>
              <button
                type="button"
                className={`vfit-panel-garment-tab ${evalSlot === 'bottom' ? 'active' : ''}`}
                onClick={() => {
                  setEvalSlot('bottom');
                  setTab('bottom');
                }}
                title="Xem đánh giá và đổi size Quần / Váy"
              >
                <span>👖 Quần</span>
                {choices.bottom?.size && <span className="vfit-panel-tab-size">{choices.bottom.size}</span>}
              </button>
              {choices.dress && (
                <button
                  type="button"
                  className={`vfit-panel-garment-tab ${evalSlot === 'dress' ? 'active' : ''}`}
                  onClick={() => {
                    setEvalSlot('dress');
                    setTab('dress');
                  }}
                  title="Xem đánh giá và đổi size Đầm"
                >
                  <span>👗 Đầm</span>
                  {choices.dress.size && <span className="vfit-panel-tab-size">{choices.dress.size}</span>}
                </button>
              )}
            </div>

            {/* Quick Size Switcher */}
            {choices[evalSlot]?.product ? (
              <div className="vfit-quick-size-section">
                <span>Đổi nhanh Size ({LABELS[evalSlot]}):</span>
                <div className="vfit-quick-size-pills">
                  {(choices[evalSlot]?.product?.sizes && choices[evalSlot]!.product!.sizes.length > 0
                    ? choices[evalSlot]!.product!.sizes
                    : ['XS', 'S', 'M', 'L', 'XL', '2XL']
                  ).map((sz) => {
                    const isSelected = choices[evalSlot]?.size === sz;
                    return (
                      <button
                        key={sz}
                        type="button"
                        disabled={busy}
                        className={`vfit-size-pill ${isSelected ? 'active' : ''}`}
                        onClick={() => {
                          if (choices[evalSlot] && !isSelected) {
                            const next = { ...choices[evalSlot]!, size: sz, key: crypto.randomUUID() };
                            choose(evalSlot, next);
                            void apply({ ...choices, [evalSlot]: next });
                          }
                        }}
                      >
                        {sz}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '0.5rem 0', color: '#94a3b8', fontSize: '0.74rem' }}>
                Chưa chọn {LABELS[evalSlot]?.toLowerCase() || 'món đồ'} nào trong tủ đồ.
              </div>
            )}

            {/* Left Card Action CTAs */}
            <div className="vfit-holo-actions">
              <button
                type="button"
                className="vfit-btn-cyber-primary"
                onClick={() => {
                  setAdvisorTargetSlot(evalSlot);
                  setIsAiAdvisorOpen(true);
                }}
              >
                <span>✨ AI Gợi Ý Size Thông Minh</span>
              </button>

              {/* Nút Chuyển Sang Gương AR Live (Option 1) */}
              <button
                type="button"
                className="vfit-btn-cyber-ar-live"
                onClick={handleJumpToArLive}
                title="Mặc trực tiếp món đồ đang chọn lên cơ thể bạn qua Webcam thời gian thực"
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem' }}>
                  <span style={{ fontSize: '1.15rem' }}>🪞</span>
                  <span style={{ fontWeight: 800 }}>Soi Gương AR Live</span>
                </div>
                <div style={{ fontSize: '0.68rem', color: '#00f0ff', fontWeight: 600, marginTop: '2px' }}>
                  Thử Trực Tiếp Qua Webcam • Bám Chuyển Động
                </div>
              </button>

              {/* Nút Hỏi Cảm Giác Mặc 3 Tư Thế (Linh Vật Chibi) */}
              <button
                type="button"
                className="vfit-btn-cyber-ai-assistant"
                onClick={handleAskAiFitAnalysis}
                title="Hỏi trợ lý phân tích cảm giác mặc thực tế khi Đứng, Ngồi, Vận động (Chật/Rộng chỗ nào)"
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.45rem' }}>
                  <span style={{ fontSize: '1.05rem' }}>✨</span>
                  <span style={{ fontWeight: 800 }}>Cảm Giác Mặc 3 Tư Thế</span>
                </div>
                <div style={{ fontSize: '0.68rem', color: '#94a3b8', fontWeight: 500, marginTop: '2px' }}>
                  Đứng • Ngồi • Vận Động • Độ Vừa Vặn
                </div>
              </button>
            </div>
          </aside>
          )
        )}

        {/* ------------------------------------------------------------- */}
        {/* ZONE 2 (FULLSCREEN BACKGROUND): HOLO-PODIUM 3D STAGE & CAPSULE */}
        {/* ------------------------------------------------------------- */}
        <main className="vfit-cyber-stage-fullscreen">
          {/* 3D Canvas Viewer with Holo-Podium */}
          <OutfitViewer
            ref={viewerRef}
            bodyUrl={bodyBuilderApi.assetUrl(body)}
            layers={visibleResults.flatMap(slot => {
              const result = results[slot];
              return result ? [{ ...result.layer, fitRegions: productFitZones(result.fit), fitBottom: slot === 'bottom' }] : [];
            })}
            accessories={activeAccessories}
            fitZones={visibleResults.length > 0 ? fitZones : []}
            initialHeatmap={false}
            isWardrobeOpen={!isWardrobeCollapsed}
            enableAiPairing={enableAiPairing}
            onToggleAiPairing={() => setEnableAiPairing((prev) => !prev)}
            showBottomBar={showBottomBar}
            onToggleBottomBar={setShowBottomBar}
            onRotateChange={setIsAutoRotating}
            onGarmentsChange={(show) => setIsBareBody(!show)}
            onHeatmapChange={setIsHeatmapOn}
            activePose={activePose}
            onPoseChange={setActivePose}
          />

          {/* VERTICAL EQUIPMENT RAIL (4 KHAY ĐỒ DỌC BÁM VIỀN KHUNG HÌNH) */}
          <div className={`vfit-vertical-equipment-rail ${isVerticalDockCollapsed ? 'collapsed' : ''}`}>
            {/* Nút Toggle Mũi Tên Đóng / Mở bám mép khung */}
            <button
              type="button"
              className="vfit-rail-toggle-btn"
              onClick={() => setIsVerticalDockCollapsed(!isVerticalDockCollapsed)}
              title={isVerticalDockCollapsed ? "Mở khay đồ thử 3D" : "Thu gọn khay đồ vào viền"}
            >
              <span>{isVerticalDockCollapsed ? '›' : '‹'}</span>
              {isVerticalDockCollapsed && selectedCount > 0 && (
                <span className="vfit-rail-badge-mini">{selectedCount}</span>
              )}
            </button>

            {/* Nội dung thanh ray 4 khay đồ dọc */}
            <div className="vfit-rail-body">
              <div className="vfit-rail-header">
                <span className="vfit-rail-title">KHAY ĐỒ</span>
                {selectedCount > 0 && (
                  <button
                    type="button"
                    className="vfit-rail-clear-all"
                    onClick={removeAll}
                    title="Xóa toàn bộ khay đồ"
                  >
                    Xóa
                  </button>
                )}
              </div>

              <div className="vfit-rail-slots">
                {/* KHAY 1: Áo (Tops) */}
                <div className="vfit-rail-slot-wrapper">
                  {choices.top?.product ? (
                    <div className="vfit-rail-slot filled" title={choices.top.product.name}>
                      <img src={choices.top.product.imageUrl} alt="" className="vfit-rail-slot-img"
                        onError={(event) => setProductImageFallback(event.currentTarget, choices.top!.product!)} />
                      <button
                        type="button"
                        className="vfit-rail-remove-btn"
                        onClick={() => remove('top')}
                        title="Bỏ áo"
                      >
                        ✕
                      </button>
                    </div>
                  ) : (
                    <div
                      className="vfit-rail-slot empty"
                      onClick={() => { setActiveCategory('top'); setTab('top'); setIsWardrobeCollapsed(false); }}
                      title="Khay 1: Áo (Tops) - Bấm để chọn mẫu"
                    >
                      <span className="vfit-rail-empty-icon">👕</span>
                    </div>
                  )}
                </div>

                {/* AI Pairing Badge ở giữa Áo & Quần */}
                {dockTop && dockBottom && dockPairing ? (
                  <div
                    className="vfit-rail-ai-pill"
                    title={`AI Stylist ${dockPairing.tag}: ${dockPairing.reason}`}
                  >
                    ✨ {dockPairing.score}%
                  </div>
                ) : (
                  <div className="vfit-rail-slot-connector" />
                )}

                {/* KHAY 2: Quần (Bottoms) */}
                <div className="vfit-rail-slot-wrapper">
                  {choices.bottom?.product ? (
                    <div className="vfit-rail-slot filled" title={choices.bottom.product.name}>
                      <img src={choices.bottom.product.imageUrl} alt="" className="vfit-rail-slot-img"
                        onError={(event) => setProductImageFallback(event.currentTarget, choices.bottom!.product!)} />
                      <button
                        type="button"
                        className="vfit-rail-remove-btn"
                        onClick={() => remove('bottom')}
                        title="Bỏ quần"
                      >
                        ✕
                      </button>
                    </div>
                  ) : (
                    <div
                      className="vfit-rail-slot empty"
                      onClick={() => { setActiveCategory('bottom'); setTab('bottom'); setIsWardrobeCollapsed(false); }}
                      title="Khay 2: Quần (Bottoms) - Bấm để chọn mẫu"
                    >
                      <span className="vfit-rail-empty-icon">👖</span>
                    </div>
                  )}
                </div>

                <div className="vfit-rail-slot-connector" />

                {/* KHAY 3: Khoác / Váy (Outerwear / Dress) */}
                <div className="vfit-rail-slot-wrapper">
                  {choices.outerwear?.product ? (
                    <div className="vfit-rail-slot filled" title={choices.outerwear.product.name}>
                      <img src={choices.outerwear.product.imageUrl} alt="" className="vfit-rail-slot-img"
                        onError={(event) => setProductImageFallback(event.currentTarget, choices.outerwear!.product!)} />
                      <button
                        type="button"
                        className="vfit-rail-remove-btn"
                        onClick={() => remove('outerwear')}
                        title="Bỏ khoác / váy"
                      >
                        ✕
                      </button>
                    </div>
                  ) : (
                    <div
                      className="vfit-rail-slot empty"
                      onClick={() => { setActiveCategory('outerwear'); setTab('outerwear'); setIsWardrobeCollapsed(false); }}
                      title="Khay 3: Khoác / Váy (Outerwear / Dress) - Bấm để chọn mẫu"
                    >
                      <span className="vfit-rail-empty-icon">🧥</span>
                    </div>
                  )}
                </div>

                <div className="vfit-rail-slot-connector" />

                {/* KHAY 4: Giày (Shoes) */}
                <div className="vfit-rail-slot-wrapper">
                  {choices.shoes?.product ? (
                    <div className="vfit-rail-slot filled" title={choices.shoes.product.name}>
                      <img src={choices.shoes.product.imageUrl} alt="" className="vfit-rail-slot-img"
                        onError={(event) => setProductImageFallback(event.currentTarget, choices.shoes!.product!)} />
                      <button
                        type="button"
                        className="vfit-rail-remove-btn"
                        onClick={() => remove('shoes')}
                        title="Bỏ giày"
                      >
                        ✕
                      </button>
                    </div>
                  ) : (
                    <div
                      className="vfit-rail-slot empty"
                      onClick={() => { setActiveCategory('shoes'); setTab('shoes'); setIsWardrobeCollapsed(false); }}
                      title="Khay 4: Giày dép (Shoes) - Bấm để chọn mẫu"
                    >
                      <span className="vfit-rail-empty-icon">👟</span>
                    </div>
                  )}
                </div>

                <div className="vfit-rail-slot-connector" />

                {/* KHAY 5: Phụ kiện (Accessories: Kính / Mũ) */}
                <div className="vfit-rail-slot-wrapper">
                  {choices.accessories?.product ? (
                    <div className="vfit-rail-slot filled" title={choices.accessories.product.name}>
                      <img src={choices.accessories.product.imageUrl} alt="" className="vfit-rail-slot-img"
                        onError={(event) => setProductImageFallback(event.currentTarget, choices.accessories!.product!)} />
                      <button
                        type="button"
                        className="vfit-rail-remove-btn"
                        onClick={() => remove('accessories')}
                        title="Bỏ phụ kiện"
                      >
                        ✕
                      </button>
                    </div>
                  ) : (
                    <div
                      className="vfit-rail-slot empty"
                      onClick={() => { setActiveCategory('accessories'); setTab('accessories'); setIsWardrobeCollapsed(false); }}
                      title="Khay 5: Phụ kiện (Accessories: Kính / Mũ) - Bấm để chọn mẫu"
                    >
                      <span className="vfit-rail-empty-icon">🕶️</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Nút OK / Thử Đồ ở phía dưới cùng kèm hiệu ứng xoay xoay */}
              <button
                type="button"
                className={`vfit-rail-tryon-btn ${busy ? 'is-busy' : ''}`}
                disabled={busy}
                onClick={() => void apply()}
                title="Bấm để đưa toàn bộ trang phục đang chọn lên người mẫu 3D"
              >
                {busy ? (
                  <div className="vfit-rail-btn-loading">
                    <span className="vfit-btn-spinner" />
                    <span className="vfit-btn-loading-text">Đang thử…</span>
                  </div>
                ) : (
                  <div className="vfit-rail-btn-content">
                    <span className="vfit-rail-btn-icon">✨</span>
                    <span className="vfit-rail-btn-text">THỬ ĐỒ {selectedCount > 0 ? `(${selectedCount})` : ''}</span>
                  </div>
                )}
              </button>
            </div>
          </div>

          {/* Floating Toast thông báo trạng thái nổi trên Canvas */}
          {(notice || error || status) && (
            <div className={`vfit-floating-toast ${error ? 'error' : status ? 'status' : 'notice'}`}>
              <span>{error || status || notice}</span>
              <button
                type="button"
                className="vfit-floating-toast-close"
                onClick={() => { setError(''); setNotice(''); setStatus(''); }}
                title="Đóng thông báo"
              >
                ✕
              </button>
            </div>
          )}


          {/* Bottom Floating Command Capsule */}
          {showBottomBar && (
            <div className="vfit-bottom-command-capsule">
              <button
                type="button"
                className="vfit-command-btn"
                onClick={() => viewerRef.current?.resetCamera()}
                title="Reset lại góc nhìn 3D ban đầu"
              >
                ↺ Reset
              </button>
              <button
                type="button"
                className={`vfit-command-btn ${isAutoRotating ? 'active' : ''}`}
                onClick={() => viewerRef.current?.toggleRotate()}
                title="Tự động xoay 360 độ"
              >
                🔄 360°
              </button>
              <button
                type="button"
                className={`vfit-command-btn ${isBareBody ? 'active' : ''}`}
                onClick={() => viewerRef.current?.toggleGarments()}
                title="So sánh đồ mặc và body mộc"
              >
                👁️ Mộc
              </button>
              <button
                type="button"
                className={`vfit-command-btn ${isHeatmapOn ? 'active' : ''}`}
                onClick={() => viewerRef.current?.toggleHeatmap()}
                title={visibleResults.length > 0 ? "Bật / tắt màu Fit theo vùng trang phục" : "Cần mặc trang phục để hiển thị Heatmap"}
                style={{ opacity: visibleResults.length === 0 ? 0.45 : 1 }}
              >
                🔥 Heatmap
              </button>
              <button
                type="button"
                className="vfit-command-btn"
                onClick={() => viewerRef.current?.takeSnapshot()}
                title="Chụp ảnh Lookbook xuất file PNG"
              >
                📸 Lookbook
              </button>
            </div>
          )}
        </main>

        {/* ------------------------------------------------------------- */}
        {/* ZONE 3 (RIGHT): FLOATING CYBER-WARDROBE DECK                 */}
        {/* ------------------------------------------------------------- */}
        {isWardrobeCollapsed ? (
          <div
            className="vfit-cyber-wardrobe-collapsed-strip vfit-floating-wardrobe-strip"
            onClick={() => setIsWardrobeCollapsed(false)}
            title="Mở rộng Tủ đồ Cyber Wardrobe"
          >
            <span style={{ fontSize: '1.25rem' }}>👗</span>
            <span className="vfit-vertical-text">CYBER WARDROBE</span>
            <span style={{ fontSize: '1rem', color: '#00f0ff' }}>⮜</span>
          </div>
        ) : (
          <section className="vfit-cyber-wardrobe vfit-floating-wardrobe-panel">
            {/* Wardrobe Header with Collapse Button */}
            <div className="vfit-wardrobe-header">
              <div className="vfit-wardrobe-title">
                <span style={{ color: '#00f0ff' }}>⚡</span>
                <span>CYBER WARDROBE</span>
              </div>
              <button
                type="button"
                className="vfit-panel-toggle-btn"
                onClick={() => setIsWardrobeCollapsed(true)}
                title="Thu gọn tủ đồ để ngắm trọn vẹn màn hình 3D"
              >
                Thu gọn ⮞
              </button>
            </div>

            {/* Active Outfit Micro Capsule Bar */}
            <div className="vfit-active-capsule-bar">
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                <span style={{ color: '#00f0ff' }}>✨</span>
                <span style={{ fontWeight: 800, color: '#f1f5f9', whiteSpace: 'nowrap' }}>
                  Đang mặc ({visibleResults.length}):
                </span>
                <div className="vfit-active-capsule-tags">
                  {visibleResults.length === 0 ? (
                    <span style={{ color: '#64748b', fontSize: '0.68rem' }}>Body mộc</span>
                  ) : (
                    visibleResults.map((s) => {
                      const choice = choices[s];
                      const res = results[s];
                      const name = choice?.product?.name || res?.layer?.label || LABELS[s];
                      const size = choice?.size || 'M';
                      return (
                        <span key={s} className="vfit-active-tag" title={name}>
                          {s === 'top' ? '👕' : s === 'outerwear' ? '🧥' : s === 'bottom' ? '👖' : s === 'shoes' ? '👟' : s === 'accessories' ? '🕶️' : '👗'} {LABELS[s]} ({size})
                          <span
                            role="button"
                            tabIndex={0}
                            className="vfit-active-tag-remove"
                            onClick={() => remove(s)}
                            title={`Cởi ${LABELS[s]}`}
                          >
                            ✕
                          </span>
                        </span>
                      );
                    })
                  )}
                </div>
              </div>

            </div>

            {/* HÀNG 1: Danh mục lớn chuẩn Hình 3 (Tops, Bottoms, Dresses, Outerwear, Shoes, Accessories) */}
            <div className="vfit-wardrobe-main-categories">
              {WARDROBE_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className={`vfit-main-cat-btn ${activeCategory === cat.id ? 'active' : ''}`}
                  onClick={() => {
                    setActiveCategory(cat.id);
                    setSubCategory('all');
                    setWardrobePage(1);
                    if (cat.slot) {
                      setTab(cat.slot);
                    }
                  }}
                  title={cat.label}
                >
                  <span className="cat-icon">{cat.icon}</span>
                  <span className="cat-label">{cat.label}</span>
                </button>
              ))}
            </div>

            {/* HÀNG 2: Bộ lọc kiểu dáng (Sub-category Filter Pills: All, T-shirt, Shirt, Hoodie...) */}
            <div className="vfit-wardrobe-sub-pills">
              {(SUB_CATEGORIES[activeCategory] || [{ id: 'all', label: 'All' }]).map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  className={`vfit-sub-pill-btn ${subCategory === sub.id ? 'active' : ''}`}
                  onClick={() => {
                    setSubCategory(sub.id);
                    setWardrobePage(1);
                  }}
                >
                  {sub.label}
                </button>
              ))}
            </div>

            {/* HÀNG 3: Lưới sản phẩm 3 cột rộng rãi chuẩn Hình 3 */}
            {pagedProducts.length === 0 ? (
              <div className="vfit-category-empty-state">
                <span className="vfit-category-empty-state-icon">
                  {activeCategory === 'shoes' ? '👟' : activeCategory === 'accessories' ? '🕶️' : '🤍'}
                </span>
                <span className="vfit-category-empty-state-title">
                  {activeCategory === 'shoes'
                    ? 'Chưa có giày dép trong tủ thử'
                    : activeCategory === 'accessories'
                    ? 'Chưa có phụ kiện trong tủ thử'
                    : 'Chưa có trang phục yêu thích'}
                </span>
                <p className="vfit-category-empty-state-desc">
                  {activeCategory === 'shoes'
                    ? 'Hãy thả tim ❤️ ở Kho đồ hoặc đưa giày vào khay để mang thử lên người mẫu 3D!'
                    : activeCategory === 'accessories'
                    ? 'Hãy thả tim ❤️ ở Kho đồ hoặc đưa phụ kiện vào khay để đeo thử lên người mẫu 3D!'
                    : 'Tủ đồ thử chỉ hiển thị các món bạn đã thả tim hoặc thêm vào khay. Hãy nhấn ❤️ ở Kho đồ hoặc Tạo đồ 3D để thêm vào tủ thử!'}
                </p>
                {onNavigateCatalog && (
                  <button
                    type="button"
                    className="vfit-btn-cyber-primary"
                    onClick={onNavigateCatalog}
                    style={{ marginTop: '0.6rem', padding: '0.45rem 1rem', fontSize: '0.8rem' }}
                  >
                    Khám phá kho đồ ⮞
                  </button>
                )}
              </div>
            ) : (
              <div className="vfit-wardrobe-grid-3col">
                {pagedProducts.map(({ product, pairing }) => {
                  const targetSlot = slotOf(product);
                  const isSelected = choices[targetSlot]?.product?.id === product.id;
                  const isWorn = Boolean(
                    results[targetSlot] &&
                    results[targetSlot]?.key === choices[targetSlot]?.key &&
                    choices[targetSlot]?.product?.id === product.id
                  );
                  const isFav = favorites.includes(product.id);

                  const isAiRecommended = enableAiPairing && Boolean(pairing?.isRecommended);

                  return (
                    <div
                      key={product.id}
                      className={`vfit-wardrobe-card-square ${isSelected ? 'selected' : ''} ${isWorn ? 'is-worn' : ''} ${isAiRecommended && !isWorn && !isSelected ? 'is-ai-recommended' : ''}`}
                      onClick={() => {
                        if (!isSelected) {
                          // Chọn món đồ vào khay phối đồ
                          choose(targetSlot, fromProduct(product));
                        }
                      }}
                      title={`${product.name} • ${product.price !== '0' ? `${formatMoney(product.price)}` : 'Có sẵn'}${pairing?.score ? ` • AI Gợi ý: ${pairing.score}% hợp` : ''}`}
                    >
                      {/* Huy hiệu ĐANG CHỌN (CHECKMARK XANH NEON RỰC RỠ) */}
                      {isSelected && (
                        <span className="vfit-card-selected-badge" title="Món này đang được chọn vào khay thử">
                          ✓
                        </span>
                      )}

                      {/* Chấm LED xanh ngọc báo hiệu đồ đang mặc trên người mẫu */}
                      {isWorn && !isSelected && <span className="vfit-card-worn-dot" title="Đang mặc trên người mẫu 3D" />}

                      {/* Huy hiệu Trang phục 3D Tự tạo từ ảnh */}
                      {product.isCustom && (
                        <span
                          className="vfit-card-custom-badge"
                          title="Trang phục 3D tự tạo từ ảnh 2D"
                          style={{
                            position: 'absolute',
                            bottom: '6px',
                            left: '6px',
                            background: 'linear-gradient(135deg, #00f0ff 0%, #7c3aed 100%)',
                            color: '#ffffff',
                            fontSize: '0.58rem',
                            fontWeight: 800,
                            padding: '1px 5px',
                            borderRadius: '9999px',
                            zIndex: 4,
                            boxShadow: '0 2px 6px rgba(0, 240, 255, 0.4)',
                          }}
                        >
                          ✨ Tự tạo
                        </span>
                      )}

                      {/* Huy hiệu AI Gợi ý phối đồ */}
                      {enableAiPairing && pairing?.isRecommended && !isWorn && (
                        <span
                          className="vfit-card-ai-badge"
                          title={`AI Gợi ý phối đồ: ${pairing.score}% hợp • ${pairing.reason || ''}`}
                        >
                          ✨ {pairing.score}%
                        </span>
                      )}

                      {/* Nút lưu yêu thích mini */}
                      <span
                        role="button"
                        tabIndex={0}
                        title={isFav ? 'Bỏ lưu khỏi tủ đồ' : 'Lưu yêu thích'}
                        onClick={(e) => {
                          e.stopPropagation();
                          if (isFav) {
                            // Yêu cầu: Xác nhận xóa/bỏ khỏi tủ đồ thử áp dụng cho tất cả sản phẩm
                            setConfirmRemoveProduct(product);
                          } else {
                            favoriteStorage.addFavorite(product.id);
                          }
                        }}
                        className="vfit-card-fav-btn-mini"
                      >
                        {isFav ? '❤️' : '🤍'}
                      </span>

                      {/* Ảnh sản phẩm chuẩn studio 3D to rõ nét */}
                      <img
                        src={product.imageUrl}
                        alt={product.name}
                        className="vfit-wardrobe-card-img"
                        loading="lazy"
                        onError={(event) => setProductImageFallback(event.currentTarget, product)}
                      />

                      {/* Tooltip mờ khi hover ở đáy card */}
                      <div className="vfit-card-hover-tooltip">
                        <span>{product.name}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* HÀNG 4: Phân trang chuẩn Hình 3 (< 1 / 3 >) */}
            {totalPages > 1 && (
              <div className="vfit-wardrobe-pagination">
                <button
                  type="button"
                  className="vfit-pagination-btn"
                  disabled={currentPage <= 1}
                  onClick={() => setWardrobePage((p) => Math.max(1, p - 1))}
                  title="Trang trước"
                >
                  ‹
                </button>
                <span className="vfit-pagination-text">
                  {currentPage} / {totalPages}
                </span>
                <button
                  type="button"
                  className="vfit-pagination-btn"
                  disabled={currentPage >= totalPages}
                  onClick={() => setWardrobePage((p) => Math.min(totalPages, p + 1))}
                  title="Trang tiếp theo"
                >
                  ›
                </button>
              </div>
            )}
          </section>
        )}
      </div>

      {/* AI Size Advisor Modal */}
      {(() => {
        const activeSlot = advisorTargetSlot || tab;
        const targetChoice = choices[activeSlot];
        return (
          <AiSizeAdvisorModal
            isOpen={isAiAdvisorOpen}
            studio
            preference={fitPreference}
            onCalculate={body && targetChoice ? async (preference, signal) => {
              const fit = await assessChoice(body.body_id || body.job_id, targetChoice, signal, preference);
              if (!signal.aborted) {
                setFitPreference(preference);
                setResults(previous => Object.fromEntries(Object.entries(previous).map(([slot, result]) => {
                  if (!result) return [slot, result];
                  if (slot === activeSlot && result.key === targetChoice.key) return [slot, { ...result, fit, fitError: undefined }];
                  return [slot, preference !== fitPreference ? { ...result, fit: undefined } : result];
                })));
              }
              return fit;
            } : undefined}
            busy={busy || evaluatingFit}
            assessment={results[activeSlot]?.key === targetChoice?.key ? results[activeSlot]?.fit : undefined}
            onEvaluate={body && targetChoice ? () => void apply() : undefined}
            onClose={() => {
              setIsAiAdvisorOpen(false);
              setAdvisorTargetSlot(null);
            }}
            product={targetChoice?.product || null}
            body={body}
            currentSize={targetChoice?.size}
            onSelectSize={(newSize) => {
              if (choices[activeSlot]) {
                choose(activeSlot, { ...choices[activeSlot]!, size: newSize, key: crypto.randomUUID() });
              }
            }}
            onApplyTryOn={(newSize) => {
              if (targetChoice && !lock.current) {
                const next = { ...targetChoice, size: newSize, key: crypto.randomUUID() };
                choose(activeSlot, next);
                void apply({ ...choices, [activeSlot]: next });
              }
            }}
          />
        );
      })()}
      {/* ===================================================================
          CONFIRMATION MODAL KHI BỎ LƯU / XÓA KHỎI TỦ ĐỒ THỬ (ÁP DỤNG TẤT CẢ)
          =================================================================== */}
      {confirmRemoveProduct && (
        <div className="vfit-confirm-modal-overlay" onClick={() => setConfirmRemoveProduct(null)}>
          <div className="vfit-confirm-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="vfit-confirm-header">
              <div className="vfit-confirm-icon-box">🗑️</div>
              <div>
                <h3 className="vfit-confirm-title">Xác nhận bỏ khỏi Tủ đồ thử</h3>
                <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>Cyber Wardrobe • Quản lý tủ đồ</span>
              </div>
            </div>

            <p className="vfit-confirm-body">
              Bạn có chắc chắn muốn bỏ món <strong>"{confirmRemoveProduct.name}"</strong> khỏi danh sách yêu thích và tủ đồ thử không?
            </p>

            {SLOTS.some((s) => choices[s]?.product?.id === confirmRemoveProduct.id) && (
              <p className="vfit-confirm-subnote">
                ⚠️ Trang phục này đang được mặc trên người mẫu 3D và sẽ được cởi ra.
              </p>
            )}

            <div className="vfit-confirm-actions">
              <button
                type="button"
                className="vfit-confirm-btn-cancel"
                onClick={() => setConfirmRemoveProduct(null)}
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                className="vfit-confirm-btn-danger"
                onClick={() => {
                  const prod = confirmRemoveProduct;
                  setConfirmRemoveProduct(null);
                  favoriteStorage.removeFavorite(prod.id);
                  SLOTS.forEach((slot) => {
                    if (choices[slot]?.product?.id === prod.id) {
                      remove(slot);
                    }
                  });
                  setNotice(`Đã xóa "${prod.name}" khỏi tủ đồ thử.`);
                }}
              >
                Xác nhận xóa
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
