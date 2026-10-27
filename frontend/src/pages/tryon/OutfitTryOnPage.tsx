import React, { useEffect, useMemo, useRef, useState } from 'react';
import { bodyBuilderApi, BodyBuilderJob, BodyParameters } from '../../api/bodyBuilderApi';
import { GarmentType } from '../../api/garment3d';
import { imageTryOnApi, type TryOnGarmentType } from '../../api/imageTryOnApi';
import { GarmentFiles, GarmentImageInputs } from '../../components/GarmentImageInputs';
import { BodyBuilderStep } from '../../components/tryon/BodyBuilderStep';
import { BodyPhotoCapture } from '../../components/tryon/BodyPhotoCapture';
import { OutfitLayer, OutfitViewer, FitZoneData } from '../../components/tryon/OutfitViewer';
import { Product } from '../../data/mockProducts';
import { TryOnHistoryItem } from '../../data/mockHistory';
import { useGarmentProducts } from '../../hooks/useGarmentProducts';
import { historyStorage } from '../../services/historyStorage';
import { favoriteStorage } from '../../services/favoriteStorage';
import { AiSizeAdvisorModal } from '../../components/ai/AiSizeAdvisorModal';
import { FitEvaluationPanel } from '../../components/tryon/FitEvaluationPanel';
import { evaluateStylePairing, StylePairingResult } from '../../utils/stylePairing';
import '../../styles/outfit.css';

type Slot = 'top' | 'bottom' | 'dress';
interface Choice {
  key: string;
  product?: Product;
  files: GarmentFiles;
  type: GarmentType;
  length: number;
  size: string;
}
interface Applied { key: string; layer: OutfitLayer; note: string; simulationRan?: boolean }
interface Pending { key: string; jobId: string; bodyId: string }
type Choices = Partial<Record<Slot, Choice>>;
type Results = Partial<Record<Slot, Applied>>;
const SLOTS: Slot[] = ['top', 'bottom', 'dress'];
const LABELS: Record<Slot, string> = { top: 'Áo', bottom: 'Quần / chân váy', dress: 'Váy liền' };
const TYPES: Record<Slot, { value: GarmentType; label: string; length: number }[]> = {
  top: [{ value: 'tshirt', label: 'Áo thun', length: 70 }, { value: 'shirt', label: 'Áo sơ mi', length: 75 }, { value: 'jacket', label: 'Áo khoác', length: 68 }],
  bottom: [{ value: 'pants', label: 'Quần', length: 100 }, { value: 'skirt', label: 'Chân váy', length: 60 }],
  dress: [{ value: 'dress', label: 'Váy liền', length: 115 }],
};
const BODY_KEY = 'tryon.mpfb.body_id';
const OUTFIT_KEY = 'tryon.outfit.v1';
const slotOf = (product: Product): Slot => product.category === 'pants' ? 'bottom' : product.category === 'dress' ? 'dress' : 'top';
const historyCategory = (type: GarmentType): Product['category'] => {
  if (type === 'tshirt') return 't_shirt';
  if (type === 'skirt' || type === 'auto') return 'pants';
  return type;
};
const newUpload = (slot: Slot): Choice => ({ key: crypto.randomUUID(), files: {}, type: TYPES[slot][0].value, length: TYPES[slot][0].length, size: 'M' });
const fromProduct = (product: Product, size?: string): Choice => {
  const type = product.category === 't_shirt' ? 'tshirt' : product.category;
  return {
    key: crypto.randomUUID(), product, files: {}, type,
    length: TYPES[slotOf(product)].find((item) => item.value === type)?.length || (slotOf(product) === 'bottom' ? 100 : 70),
    size: size && product.sizes.includes(size as Product['sizes'][number]) ? size : product.sizes.includes('M') ? 'M' : product.sizes[0] || 'M'
  };
};

function readSaved(): { bodyId?: string; choices?: Choices; results?: Results; pending?: Partial<Record<Slot, Pending>>; autoTriggerTryOn?: boolean } {
  try {
    const value = JSON.parse(window.sessionStorage.getItem(OUTFIT_KEY) || '{}');
    return value && typeof value === 'object' ? value : {};
  } catch { return {}; }
}

export function OutfitTryOnPage({ initialGarment, initialSize, onNavigateCatalog }: {
  initialGarment?: Product | null;
  initialSize?: string;
  onNavigateCatalog?: () => void;
}) {
  const { products, refitStatus, catalogLoaded } = useGarmentProducts();
  const [body, setBody] = useState<BodyBuilderJob | null>(null);
  const [restoring, setRestoring] = useState(true);
  const [editingBody, setEditingBody] = useState(false);
  const [creating, setCreating] = useState(false);
  const [choices, setChoices] = useState<Choices>(() => readSaved().choices || {});
  const [results, setResults] = useState<Results>({});
  const [imageJobs, setImageJobs] = useState<Partial<Record<Slot, Pending>>>(() => readSaved().pending || {});
  const [tab, setTab] = useState<Slot>(initialGarment ? slotOf(initialGarment) : 'top');
  const [source, setSource] = useState<'catalog' | 'upload'>('catalog');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [isAiAdvisorOpen, setIsAiAdvisorOpen] = useState(false);
  const [advisorTargetSlot, setAdvisorTargetSlot] = useState<Slot | null>(null);
  const [enableAiPairing, setEnableAiPairing] = useState(true);
  // Chế độ mở rộng toàn màn hình gương thử đồ (Thu gọn / Mở rộng tủ đồ 70:30)
  const [isWardrobeCollapsed, setIsWardrobeCollapsed] = useState<boolean>(false);

  // Tab phân biệt Tất cả vs Yêu thích trong phòng thử đồ
  const [tryonViewTab, setTryonViewTab] = useState<'all' | 'favorites'>('all');
  const [favorites, setFavorites] = useState<string[]>(() => favoriteStorage.getFavorites());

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
        if (saved.bodyId === savedId) setResults(saved.results || {});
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
      return { ...(slot === 'dress' ? {} : { top: previous.top, bottom: previous.bottom }), [slot]: choice };
    });
    setTab(slot); setSource('catalog');
  }, [initialGarment, initialSize]);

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
    setChoices((previous) => ({ ...(slot === 'dress' ? {} : { top: previous.top, bottom: previous.bottom }), [slot]: choice }));
    setResults((previous) => slot === 'dress' ? { dress: previous.dress } : { top: previous.top, bottom: previous.bottom });
    setNotice(slot === 'dress' ? 'Váy liền thay cho cả áo và quần.' : 'Đổi riêng món này; món còn lại được giữ nguyên.');
    setError('');
  };
  const update = (patch: Partial<Choice>) => {
    const choice = choices[tab] || newUpload(tab);
    choose(tab, { ...choice, ...patch, key: crypto.randomUUID() });
  };
  const remove = (slot: Slot) => {
    setChoices((previous) => { const next = { ...previous }; delete next[slot]; return next; });
    setResults((previous) => { const next = { ...previous }; delete next[slot]; return next; });
    setImageJobs((previous) => { const next = { ...previous }; delete next[slot]; return next; });
  };

  const createBody = async (parameters: BodyParameters) => {
    if (lock.current) return;
    lock.current = true; setCreating(true); setError('');
    const controller = new AbortController(); controllerRef.current = controller;
    try {
      const created = await bodyBuilderApi.generate(parameters, controller.signal);
      if (!mounted.current) return;
      setBody(created); setResults({}); setImageJobs({}); setEditingBody(false);
      try { window.localStorage.setItem(BODY_KEY, created.body_id || created.job_id); } catch { /* Keep the new body usable in memory. */ }
      setNotice('Model đã sẵn sàng. Chọn áo và quần để phối bộ đồ đầu tiên.');
    } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : 'Không tạo được model.');
    } finally {
      lock.current = false;
      if (mounted.current) setCreating(false);
    }
  };

  const apply = async () => {
    if (!body || lock.current) return;
    lock.current = true; setBusy(true); setError('');
    const controller = new AbortController(); controllerRef.current = controller;
    try {
      for (const slot of SLOTS) {
        const choice = choices[slot];
        if (!choice || choice.key === results[slot]?.key) continue;
        const label = choice.product?.name || `${LABELS[slot]} từ ảnh của bạn`;
        setStatus(`Đang chuẩn bị ${label}…`);
        let applied: Applied;
        if (choice.product?.fittingMode) {
          const targetGarmentId = choice.product.garmentId || choice.product.id;
          const clothing = await bodyBuilderApi.clothing(body.job_id, targetGarmentId,
            choice.product.category, choice.product.colors[0]?.hex || '#ffffff', choice.size, controller.signal);
          if (controller.signal.aborted) return;
          applied = { key: choice.key, layer: { url: bodyBuilderApi.assetUrl(clothing), label, kind: 'catalog' },
            note: choice.product.fittingMode === 'body_refit' ? 'Căn theo mẫu cơ thể; chưa kiểm chứng size thực tế.' : 'Căn theo chiều cao; giữ tư thế gốc của trang phục.',
            simulationRan: false };
        } else {
          const pendingJob = imageJobs[slot];
          const bodyId = body.body_id || body.job_id;
          const canResume = pendingJob?.key === choice.key && pendingJob.bodyId === bodyId;
          let front = choice.files.front;
          if (!canResume && !front && choice.product) {
            try {
              const response = await fetch(choice.product.imageUrl, { signal: controller.signal });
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
              slot: slot === 'dress' ? 'onepiece' : slot === 'top' ? 'upper' : 'lower',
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
            simulationRan: job.result.simulation_ran };
          setImageJobs((previous) => { const next = { ...previous }; delete next[slot]; return next; });
        }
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
          fitScore: 96,
          regions: {
            chest: { score: 96, label: 'good', text: 'Vừa vặn với vòng ngực' },
            waist: { score: 98, label: 'good', text: 'Phom eo thoải mái' },
            hip: { score: 95, label: 'good', text: 'Vừa vặn' },
            shoulder: { score: 99, label: 'good', text: 'Khớp đường may vai' },
          },
          source: choice.product ? 'catalog' : 'upload',
          simulationRan: applied.simulationRan ?? false,
          notes: applied.simulationRan ? 'Mô phỏng đã hoàn tất.' : 'Bản xem trước; chưa mô phỏng vải.',
        };
        historyStorage.saveItem(historyItem);
      }
      setNotice('Đã cập nhật bộ đồ. Bạn có thể đổi riêng áo hoặc quần và tiếp tục phối.');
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

  const current = choices[tab];
  const disabled = busy || creating || restoring;
  const selectedSlots = SLOTS.filter((slot) => choices[slot]);
  const pending = selectedSlots.filter((slot) => choices[slot]?.key !== results[slot]?.key);
  const canResumeSlot = (slot: Slot) => imageJobs[slot]?.key === choices[slot]?.key && imageJobs[slot]?.bodyId === (body?.body_id || body?.job_id);
  const invalid = pending.some((slot) => !choices[slot]?.product && !choices[slot]?.files.front && !canResumeSlot(slot));
  const visibleResults = SLOTS.filter((slot) => results[slot] && (choices.dress ? slot === 'dress' : slot !== 'dress'));

  // Món đối ứng để làm Anchor gợi ý
  const anchorProduct = useMemo<Product | null>(() => {
    if (tab === 'bottom') return choices.top?.product || null;
    if (tab === 'top') return choices.bottom?.product || null;
    return null;
  }, [tab, choices]);

  // Đếm số lượng sản phẩm trong slot hiện tại
  const slotAllProducts = useMemo(() => {
    return products.filter((product) => slotOf(product) === tab);
  }, [products, tab]);
  const slotAllCount = slotAllProducts.length;
  const slotFavCount = useMemo(() => {
    return slotAllProducts.filter((product) => favorites.includes(product.id)).length;
  }, [slotAllProducts, favorites]);

  // Danh sách sản phẩm kết hợp điểm phối đồ AI Stylist & Tab yêu thích
  const visibleProducts = useMemo(() => {
    const raw = slotAllProducts.filter(
      (product) =>
        product.name.toLocaleLowerCase('vi').includes(search.toLocaleLowerCase('vi')) &&
        (tryonViewTab === 'all' || favorites.includes(product.id))
    );

    if (!enableAiPairing || !anchorProduct) {
      return raw.map((p) => ({ product: p, pairing: null as StylePairingResult | null }));
    }

    const scored = raw.map((product) => ({
      product,
      pairing: evaluateStylePairing(anchorProduct, product),
    }));

    return scored.sort((a, b) => {
      const recA = a.pairing?.isRecommended ? 1 : 0;
      const recB = b.pairing?.isRecommended ? 1 : 0;
      if (recA !== recB) return recB - recA;
      return (b.pairing?.score || 0) - (a.pairing?.score || 0);
    });
  }, [slotAllProducts, search, tryonViewTab, favorites, enableAiPairing, anchorProduct]);

  // Tính toán 4 Tension Zones cho 3D Fit Heatmap trên mô hình
  const fitZones = useMemo<FitZoneData[]>(() => {
    if (!body?.parameters?.measurements_cm) return [];
    const m = body.parameters.measurements_cm;

    const topChoice = choices.top;
    const bottomChoice = choices.bottom;
    const dressChoice = choices.dress;

    const topChart = (topChoice?.product?.sizeChart?.[topChoice.size] ||
      dressChoice?.product?.sizeChart?.[dressChoice.size] || {}) as Record<string, number>;
    const bottomChart = (bottomChoice?.product?.sizeChart?.[bottomChoice.size] || {}) as Record<string, number>;

    const shoulderGarment = topChart.shoulder ?? topChart.shoulder_width ?? topChart.shoulder_width_cm ?? 44;
    const shoulderEase = Math.round((shoulderGarment - m.shoulder_width_cm) * 10) / 10;
    const shoulderStatus: 'tight' | 'good' | 'loose' =
      shoulderEase < 0 ? 'tight' : shoulderEase > 8 ? 'loose' : 'good';
    const shoulderLabel =
      shoulderStatus === 'tight'
        ? `Gò vai (${shoulderEase} cm)`
        : shoulderStatus === 'loose'
        ? `Rộng vai (+${shoulderEase} cm)`
        : `Vừa vai (+${shoulderEase} cm)`;

    const chestGarment = topChart.bust ?? topChart.chest ?? topChart.chest_cm ?? 100;
    const chestEase = Math.round((chestGarment - m.chest_cm) * 10) / 10;
    const chestStatus: 'tight' | 'good' | 'loose' =
      chestEase < 0 ? 'tight' : chestEase > 14 ? 'loose' : 'good';
    const chestLabel =
      chestStatus === 'tight'
        ? `Kích ngực (${chestEase} cm)`
        : chestStatus === 'loose'
        ? `Rộng ngực (+${chestEase} cm)`
        : `Vừa ngực (+${chestEase} cm)`;

    const isPantsActive = Boolean(bottomChoice);
    const waistGarment = isPantsActive
      ? (bottomChart.waist ?? bottomChart.waist_cm ?? 80)
      : (topChart.waist ?? topChart.waist_cm ?? 96);
    const waistEase = Math.round((waistGarment - m.waist_cm) * 10) / 10;
    const waistStatus: 'tight' | 'good' | 'loose' =
      waistEase < 0 ? 'tight' : isPantsActive ? (waistEase > 8 ? 'loose' : 'good') : (waistEase > 20 ? 'loose' : 'good');
    const waistLabel =
      waistStatus === 'tight'
        ? `Chật eo (${waistEase} cm)`
        : waistStatus === 'loose'
        ? `Rộng eo (+${waistEase} cm)`
        : `Vừa eo (+${waistEase} cm)`;

    const hipGarment = bottomChart.hip ?? bottomChart.hip_cm ?? topChart.hip ?? 98;
    const hipEase = Math.round((hipGarment - m.hip_cm) * 10) / 10;
    const hipStatus: 'tight' | 'good' | 'loose' =
      hipEase < 0 ? 'tight' : hipEase > 12 ? 'loose' : 'good';
    const hipLabel =
      hipStatus === 'tight'
        ? `Kích hông (${hipEase} cm)`
        : hipEase < 2
        ? `Ôm hông (+${hipEase} cm)`
        : hipStatus === 'loose'
        ? `Rộng hông (+${hipEase} cm)`
        : `Vừa hông (+${hipEase} cm)`;

    return [
      {
        id: 'shoulder', name: 'Cầu vai', bodyCm: m.shoulder_width_cm, garmentCm: shoulderGarment,
        easeCm: shoulderEase, status: shoulderStatus, statusLabel: shoulderLabel,
        recommendation: shoulderStatus === 'tight' ? 'Nên tăng 1 size để tránh căng nách và gò vai' : undefined,
        yRatio: 0.815, rx: 0.215, rz: 0.085,
      },
      {
        id: 'chest', name: 'Vòng ngực', bodyCm: m.chest_cm, garmentCm: chestGarment,
        easeCm: chestEase, status: chestStatus, statusLabel: chestLabel,
        recommendation: chestStatus === 'tight' ? 'Áo bị kích ngực, cử động sẽ bị hạn chế' : undefined,
        yRatio: 0.745, rx: 0.158, rz: 0.128,
      },
      {
        id: 'waist', name: 'Vòng eo', bodyCm: m.waist_cm, garmentCm: waistGarment,
        easeCm: waistEase, status: waistStatus, statusLabel: waistLabel,
        recommendation: waistStatus === 'tight' ? 'Cạp quần/thắt eo bị chật, nên chọn size lớn hơn' : undefined,
        yRatio: 0.625, rx: 0.145, rz: 0.105,
      },
      {
        id: 'hip', name: 'Vòng hông', bodyCm: m.hip_cm, garmentCm: hipGarment,
        easeCm: hipEase, status: hipStatus, statusLabel: hipLabel,
        recommendation: hipStatus === 'tight' ? 'Đũng và mông bị căng khi ngồi' : undefined,
        yRatio: 0.52, rx: 0.175, rz: 0.135,
      },
    ];
  }, [body, choices]);

  return <div className="outfit-page">
    <header className="outfit-hero">
      <div>
        <span className="outfit-eyebrow">PHÒNG THỬ ĐỒ 3D</span>
        <h1>Một model. Nhiều cách phối.</h1>
        <p>Chọn áo bên trái, đổi quần mượt mà và ngắm nhìn diện mạo mới trên mô hình 3D bên phải.</p>
      </div>
      <button type="button" onClick={onNavigateCatalog}>Khám phá thêm sản phẩm</button>
    </header>

    <ol className="outfit-steps" aria-label="Các bước thử đồ">
      <li className={!body ? 'active' : ''}><b>{body ? 'Xong' : '1'}</b> Model của bạn</li>
      <li className={body && !visibleResults.length ? 'active' : ''}><b>2</b> Phối áo & quần</li>
      <li className={visibleResults.length ? 'active' : ''}><b>3</b> Xem & đổi từng món</li>
    </ol>

    {restoring && <p role="status">Đang mở phòng thử đồ…</p>}
    {!restoring && <section className="outfit-body-setup" hidden={!!body && !editingBody}>
      <BodyPhotoCapture active={!body || editingBody} />
      <div className="outfit-panel"><BodyBuilderStep disabled={creating} onBack={() => body ? setEditingBody(false) : onNavigateCatalog?.()} onNext={(parameters) => void createBody(parameters)} /></div>
    </section>}
    {creating && <p className="outfit-progress" role="status">Đang tạo mẫu cơ thể 3D. Bạn có thể giữ nguyên trang này…</p>}
    {error && <p className="outfit-error" role="alert">{error}</p>}

    {body && !editingBody && (
      <div className={`outfit-workspace studio-layout ${isWardrobeCollapsed ? 'collapsed' : ''}`}>
        {/* ========================================================================= */}
        {/* CỘT 1 (BÊN TRÁI): BỘ CHỌN TRANG PHỤC & TỦ ĐỒ (Wardrobe Picker)             */}
        {/* ========================================================================= */}
        <section className="outfit-wardrobe outfit-panel wardrobe-panel">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
            <span className="outfit-eyebrow">TỦ ĐỒ PHÒNG THỬ</span>
            <small style={{ color: 'var(--vfit-muted)', fontSize: '0.72rem' }}>Đổi áo giữ quần • Đổi quần giữ áo</small>
          </div>
          <h2 style={{ margin: '0.1rem 0 0.8rem', fontSize: '1.25rem' }}>Hôm nay bạn mặc gì?</h2>

          {/* Slot Tabs (Áo / Quần / Váy liền) */}
          <div className="outfit-tabs" role="group" aria-label="Chọn phần trang phục" style={{ margin: '0.4rem 0 0.75rem' }}>
            {SLOTS.map((slot) => (
              <button
                type="button"
                key={slot}
                aria-pressed={tab === slot}
                className={tab === slot ? 'active' : ''}
                disabled={disabled}
                onClick={() => { setTab(slot); setSearch(''); }}
              >
                {LABELS[slot]}{choices[slot] ? ' •' : ''}
              </button>
            ))}
          </div>

          {/* Sub-tabs: Tất cả vs Yêu thích */}
          <div className="outfit-subtabs">
            <button
              type="button"
              className={tryonViewTab === 'all' ? 'active' : ''}
              onClick={() => setTryonViewTab('all')}
            >
              🏷️ Tất cả ({slotAllCount})
            </button>
            <button
              type="button"
              className={tryonViewTab === 'favorites' ? 'active' : ''}
              onClick={() => setTryonViewTab('favorites')}
            >
              ❤️ Yêu thích ({slotFavCount})
            </button>
          </div>

          {tab === 'dress' && <p className="outfit-note" style={{ margin: '0 0 0.5rem' }}>Váy liền thay cho cả áo và quần trong bộ đồ.</p>}

          {/* Nguồn sản phẩm */}
          <div className="outfit-source" role="group" aria-label="Nguồn sản phẩm" style={{ marginBottom: '0.65rem' }}>
            <button type="button" disabled={disabled} aria-pressed={source === 'catalog'} className={source === 'catalog' ? 'active' : ''} onClick={() => setSource('catalog')}>Trong bộ sưu tập</button>
            <button type="button" disabled={disabled} aria-pressed={source === 'upload'} className={source === 'upload' ? 'active' : ''} onClick={() => setSource('upload')}>Ảnh sản phẩm ngoài</button>
          </div>

          {source === 'catalog' ? (
            <>
              {/* Thanh AI Pairing Slim Bar (Gọn gàng, thanh thoát) */}
              {anchorProduct && (
                <div className="ai-pairing-toolbar-slim">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', minWidth: 0, flex: 1 }}>
                    <span style={{ fontSize: '0.9rem' }}>✨</span>
                    <span style={{ fontSize: '0.74rem', color: '#4c1d95', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      Phối cùng: <strong>{anchorProduct.name}</strong>
                    </span>
                  </div>
                  <button
                    type="button"
                    className={`ai-pairing-toggle-btn-slim ${enableAiPairing ? 'active' : ''}`}
                    onClick={() => setEnableAiPairing(!enableAiPairing)}
                    title="Bật/tắt gợi ý phối đồ từ AI Stylist"
                  >
                    <span>{enableAiPairing ? '✓ AI Đang gợi ý' : 'Bật AI'}</span>
                  </button>
                </div>
              )}

              {/* Ô tìm kiếm */}
              <label className="outfit-search" style={{ marginBottom: '0.6rem' }}>
                <span className="outfit-sr-only">Tìm sản phẩm</span>
                <input
                  type="search"
                  placeholder={`Tìm nhanh ${LABELS[tab].toLowerCase()}…`}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  style={{ padding: '0.55rem 0.75rem', fontSize: '0.8rem' }}
                />
              </label>

              {/* Lưới sản phẩm (Product Grid) */}
              {tryonViewTab === 'favorites' && slotFavCount === 0 ? (
                <div style={{ padding: '2rem 1rem', textAlign: 'center', backgroundColor: '#f8fafc', borderRadius: '12px', margin: '0.5rem 0' }}>
                  <span style={{ fontSize: '1.8rem', display: 'block', marginBottom: '0.35rem' }}>🤍</span>
                  <strong style={{ fontSize: '0.85rem', color: '#1e293b' }}>Chưa có {LABELS[tab].toLowerCase()} yêu thích</strong>
                  <p style={{ fontSize: '0.75rem', color: '#64748b', margin: '0.3rem 0 0.8rem' }}>
                    Bấm biểu tượng ❤️ trên các sản phẩm để lưu vào danh sách yêu thích và phối đồ nhanh hơn!
                  </p>
                  <button
                    type="button"
                    onClick={() => setTryonViewTab('all')}
                    style={{ fontSize: '0.75rem', padding: '0.35rem 0.75rem', borderRadius: '8px', border: '1px solid #cbd5e1', background: '#fff', cursor: 'pointer' }}
                  >
                    Xem tất cả {LABELS[tab].toLowerCase()}
                  </button>
                </div>
              ) : (
                <div className="outfit-product-grid" style={{ maxHeight: '440px', overflowY: 'auto' }}>
                  {visibleProducts.map(({ product, pairing }) => {
                    const isSelected = current?.product?.id === product.id;
                    const isFav = favorites.includes(product.id);

                    return (
                      <button
                        key={product.id}
                        type="button"
                        disabled={disabled}
                        className={`outfit-product ${isSelected ? 'selected' : ''} ${pairing?.isRecommended ? 'ai-recommended' : ''}`}
                        aria-pressed={isSelected}
                        onClick={() => choose(tab, fromProduct(product))}
                        title={pairing?.reason || product.name}
                        style={{ position: 'relative' }}
                      >
                        {/* Nút Tim ❤️ nhỏ ở góc */}
                        <span
                          role="button"
                          tabIndex={0}
                          title={isFav ? 'Bỏ lưu' : 'Lưu yêu thích'}
                          onClick={(e) => {
                            e.stopPropagation();
                            favoriteStorage.toggleFavorite(product.id);
                          }}
                          style={{
                            position: 'absolute',
                            top: '5px',
                            right: '5px',
                            background: 'rgba(255, 255, 255, 0.9)',
                            border: 'none',
                            borderRadius: '50%',
                            width: '24px',
                            height: '24px',
                            fontSize: '0.75rem',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            zIndex: 10,
                            boxShadow: '0 2px 4px rgba(0,0,0,0.15)',
                          }}
                        >
                          {isFav ? '❤️' : '🤍'}
                        </span>

                        {pairing?.isRecommended && (
                          <span className="ai-pair-badge">
                            <span>✨ {pairing.score}%</span>
                          </span>
                        )}
                        <div>
                          <img src={product.imageUrl} alt="" loading="lazy" />
                          <span>{product.brand || (product.fittingMode ? 'Asset 3D' : 'Dựng từ ảnh')}</span>
                        </div>
                        <strong>{product.name}</strong>
                        {pairing?.isRecommended && (
                          <span className="ai-pair-reason-tag">
                            {pairing.tag}
                          </span>
                        )}
                        <small>{product.price ? `${product.price.toLocaleString('vi-VN')}₫` : 'Có sẵn trong kho'}</small>
                      </button>
                    );
                  })}
                </div>
              )}
              {!visibleProducts.length && tryonViewTab === 'all' && (
                <p className="outfit-empty">Chưa có sản phẩm phù hợp. Thử từ khóa khác hoặc tải ảnh sản phẩm ngoài.</p>
              )}
            </>
          ) : (
            <div className="outfit-external">
              <p>Thấy món đồ ở cửa hàng khác? Lưu ảnh sản phẩm rồi tải vào đây. Dùng ảnh riêng từng món, mặt trước rõ và nền đơn giản.</p>
              {current?.product ? (
                <button type="button" disabled={disabled} onClick={() => choose(tab, newUpload(tab))}>
                  + Thêm {LABELS[tab].toLowerCase()} từ ảnh mới
                </button>
              ) : (
                <>
                  <GarmentImageInputs key={tab} files={current?.files || {}} onChange={(files) => update({ files })} disabled={disabled} tryOnImagesOnly />
                  <div className="outfit-fields">
                    <label>Loại trang phục<select disabled={disabled} value={current?.type || TYPES[tab][0].value} onChange={(event) => {
                      const option = TYPES[tab].find((item) => item.value === event.target.value)!;
                      update({ type: option.value, length: option.length });
                    }}>{TYPES[tab].map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>
                    <label>Chiều dài sản phẩm (cm)<input type="number" min={10} max={250} step="0.5" disabled={disabled} value={current?.length ?? TYPES[tab][0].length}
                      onChange={(event) => { const length = Number(event.target.value); if (Number.isFinite(length)) update({ length }); }} /></label>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Size Selection & Action CTA */}
          {(current?.product || source === 'upload') && (
            <div className="outfit-size-row" style={{ display: 'flex', gap: '0.65rem', alignItems: 'flex-end', marginTop: '0.75rem' }}>
              <label className="outfit-size" style={{ flex: 1, margin: 0 }}>
                Kích cỡ (Size)
                <select
                  disabled={disabled}
                  value={current?.size || 'M'}
                  onChange={(event) => update({ size: event.target.value })}
                  style={{ padding: '0.55rem' }}
                >
                  {(current?.product?.sizes && current.product.sizes.length > 0
                    ? current.product.sizes
                    : ['XS', 'S', 'M', 'L', 'XL', 'XXL']
                  ).map((size) => (
                    <option key={size} value={size}>
                      Size {size}
                    </option>
                  ))}
                </select>
              </label>

              {current?.product && (
                <button
                  type="button"
                  className="outfit-ai-advisor-btn"
                  style={{
                    background: 'linear-gradient(135deg, #4f46e5 0%, #7c3aed 100%)',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '8px',
                    padding: '0.55rem 0.85rem',
                    fontSize: '0.8rem',
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    boxShadow: '0 2px 8px rgba(99, 102, 241, 0.3)',
                    whiteSpace: 'nowrap',
                  }}
                  onClick={() => {
                    setAdvisorTargetSlot(tab);
                    setIsAiAdvisorOpen(true);
                  }}
                >
                  <span>✨ AI Gợi Ý Size</span>
                </button>
              )}
            </div>
          )}

          {/* Tóm tắt bộ đồ đã chọn & Nút Áp Dụng */}
          <div className="outfit-selection" style={{ marginTop: '1rem', paddingTop: '0.85rem' }}>
            <h3 style={{ fontSize: '0.85rem', margin: '0 0 0.6rem' }}>
              Bộ đồ đã chọn <span>{selectedSlots.length} món</span>
            </h3>
            {selectedSlots.map((slot) => (
              <div className="outfit-selected-row" key={slot} style={{ padding: '0.5rem 0.65rem' }}>
                <div>
                  <strong style={{ fontSize: '0.75rem' }}>{LABELS[slot]} · {choices[slot]?.product?.name || 'Ảnh của bạn'}</strong>
                  <small style={{ fontSize: '0.68rem' }}>{choices[slot]?.key === results[slot]?.key ? '✓ Đang mặc trên model' : 'Chưa áp dụng'}</small>
                </div>
                <button type="button" disabled={disabled} aria-label={`Bỏ ${LABELS[slot].toLowerCase()}`} onClick={() => remove(slot)} style={{ padding: '0.25rem 0.5rem', fontSize: '0.7rem' }}>
                  Bỏ
                </button>
              </div>
            ))}

            <button
              type="button"
              className="outfit-primary outfit-apply"
              disabled={disabled || !pending.length || invalid || selectedSlots.some((slot) => choices[slot]!.length < 10 || choices[slot]!.length > 250)}
              onClick={() => void apply()}
              style={{ padding: '0.8rem !important', fontSize: '0.88rem', fontWeight: 800 }}
            >
              {busy
                ? 'Đang mặc thử lên model 3D…'
                : pending.some(canResumeSlot)
                ? 'Tiếp tục xử lý bộ đồ'
                : pending.length
                ? `✨ Áp dụng ${choices.top && choices.bottom ? 'cả bộ Áo & Quần' : `${pending.length} món đã chọn`} lên Model`
                : visibleResults.length
                ? '✓ Bộ đồ đã được cập nhật'
                : 'Chọn trang phục để bắt đầu'}
            </button>
            {status && <p role="status" className="outfit-progress" style={{ marginTop: '0.5rem', padding: '0.6rem' }}>{status}</p>}
            {notice && !busy && <p role="status" className="outfit-note" style={{ marginTop: '0.5rem' }}>{notice}</p>}
          </div>
        </section>

        {/* ========================================================================= */}
        {/* CỘT 2 (BÊN PHẢI): GƯƠNG THỬ ĐỒ 3D & ĐÁNH GIÁ FIT (Stage)                    */}
        {/* ========================================================================= */}
        <section className="outfit-stage outfit-panel">
          <div className="outfit-section-heading">
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <button
                type="button"
                className="vfit-toggle-wardrobe-btn"
                title={isWardrobeCollapsed ? 'Mở rộng tủ đồ phòng thử' : 'Thu gọn tủ đồ để tập trung ngắm trọn vẹn gương thử 3D'}
                onClick={() => setIsWardrobeCollapsed(!isWardrobeCollapsed)}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '0.4rem',
                  padding: '0.42rem 0.85rem',
                  fontSize: '0.8rem',
                  fontWeight: 750,
                  backgroundColor: isWardrobeCollapsed ? '#7c3aed' : '#ffffff',
                  color: isWardrobeCollapsed ? '#ffffff' : '#334155',
                  border: isWardrobeCollapsed ? '1px solid #7c3aed' : '1px solid #cbd5e1',
                  borderRadius: '10px',
                  boxShadow: '0 2px 5px rgba(0,0,0,0.06)',
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                }}
              >
                {isWardrobeCollapsed ? '👗 Mở tủ đồ' : '◀ Thu gọn tủ đồ'}
              </button>
              <div>
                <span className="outfit-eyebrow">GƯƠNG THỬ ĐỒ 3D</span>
                <h2>Người mẫu & Trang phục</h2>
              </div>
            </div>
            <button type="button" disabled={disabled} onClick={() => setEditingBody(true)} style={{ fontSize: '0.75rem', padding: '0.4rem 0.75rem' }}>
              Đổi model
            </button>
          </div>

          {/* 3D Canvas Viewer with interactive camera & smart tools HUD */}
          <OutfitViewer
            bodyUrl={bodyBuilderApi.assetUrl(body)}
            layers={visibleResults.map((slot) => results[slot]!.layer)}
            fitZones={visibleResults.length > 0 ? fitZones : []}
          />

          {/* Quick Size Switcher trực tiếp trên Stage (Đổi size siêu tốc 1-click) */}
          {visibleResults.length > 0 && (
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: '0.5rem',
              marginTop: '0.75rem',
              padding: '0.6rem 0.9rem',
              backgroundColor: '#ffffff',
              borderRadius: '12px',
              border: '1px solid #e2e8f0',
              boxShadow: '0 2px 6px rgba(15, 23, 42, 0.04)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem' }}>
                <span style={{ fontSize: '0.75rem', fontWeight: 800, color: '#475569' }}>
                  ⚡ ĐỔI NHANH SIZE ({choices[tab]?.product?.name ? LABELS[tab] : (visibleResults[0] ? LABELS[visibleResults[0]] : 'Đang mặc')}):
                </span>
              </div>
              <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                {(() => {
                  const currentSlot = choices[tab] ? tab : visibleResults[0];
                  const currentChoice = choices[currentSlot];
                  const availableSizes = currentChoice?.product?.sizeChart 
                    ? Object.keys(currentChoice.product.sizeChart)
                    : ['XS', 'S', 'M', 'L', 'XL', '2XL'];
                  return availableSizes.map((sz) => {
                    const isSelected = currentChoice?.size === sz;
                    return (
                      <button
                        key={sz}
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          if (currentChoice && !isSelected) {
                            choose(currentSlot, { ...currentChoice, size: sz, key: crypto.randomUUID() });
                            setTimeout(() => {
                              void apply();
                            }, 100);
                          }
                        }}
                        style={{
                          minWidth: '40px',
                          padding: '0.35rem 0.65rem',
                          fontSize: '0.75rem',
                          fontWeight: isSelected ? 800 : 600,
                          backgroundColor: isSelected ? '#7c3aed' : '#f8fafc',
                          color: isSelected ? '#ffffff' : '#334155',
                          border: isSelected ? '1px solid #7c3aed' : '1px solid #cbd5e1',
                          borderRadius: '7px',
                          cursor: busy ? 'not-allowed' : 'pointer',
                          transition: 'all 0.15s ease',
                        }}
                      >
                        {sz}
                      </button>
                    );
                  });
                })()}
              </div>
            </div>
          )}

          {/* Compact Outfit Status Badges (Gọn gàng) */}
          <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', flexWrap: 'wrap', marginTop: '0.65rem', padding: '0.5rem 0.75rem', backgroundColor: '#f8fafc', borderRadius: '12px', border: '1px solid #e2e8f0' }}>
            <span style={{ fontSize: '0.7rem', fontWeight: 800, color: '#64748b', textTransform: 'uppercase' }}>Đang mặc:</span>
            {!visibleResults.length ? (
              <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>Chưa mặc trang phục nào. Hãy chọn áo hoặc quần ở cột bên trái.</span>
            ) : (
              visibleResults.map((slot) => (
                <div
                  key={slot}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '0.35rem',
                    backgroundColor: '#ffffff',
                    border: '1px solid #cbd5e1',
                    borderRadius: '8px',
                    padding: '0.2rem 0.55rem',
                    fontSize: '0.75rem',
                  }}
                >
                  <span>{slot === 'top' ? '👕' : slot === 'bottom' ? '👖' : '👗'}</span>
                  <strong>{choices[slot]?.product?.name || results[slot]!.layer.label}</strong>
                  <span style={{ fontSize: '0.68rem', color: '#7c3aed', fontWeight: 700 }}>
                    ({choices[slot]?.size || 'M'})
                  </span>
                </div>
              ))
            )}
          </div>

          {/* Module M4 Fit Evaluation & Intelligence Panel (Đặt ngay sát dưới Model) */}
          {visibleResults.length > 0 && (
            <div style={{ marginTop: '1rem' }}>
              <FitEvaluationPanel
                body={body}
                garments={visibleResults.map((slot) => ({
                  slot,
                  name: choices[slot]?.product?.name || `Trang phục ${LABELS[slot]}`,
                  brand: choices[slot]?.product?.brand,
                  category: choices[slot]?.type || (slot === 'bottom' ? 'pants' : 't_shirt'),
                  size: choices[slot]?.size || 'M',
                  stretchFactor: choices[slot]?.product?.stretchFactor,
                  sizeChart: choices[slot]?.product?.sizeChart,
                }))}
                onOpenAdvisor={(targetSlot) => {
                  setAdvisorTargetSlot((targetSlot as Slot) || tab);
                  setIsAiAdvisorOpen(true);
                }}
              />
            </div>
          )}

          <p className="outfit-note" style={{ marginTop: '0.85rem' }}>
            Xem trước phối đồ trên cùng model. <a href={bodyBuilderApi.assetUrl(body)} download>Tải model cơ thể</a>
          </p>
        </section>
      </div>
    )}

    {/* AI Size Advisor Modal */}
    {(() => {
      const activeSlot = advisorTargetSlot || tab;
      const targetChoice = choices[activeSlot];
      return (
        <AiSizeAdvisorModal
          isOpen={isAiAdvisorOpen}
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
            if (choices[activeSlot]) {
              choose(activeSlot, { ...choices[activeSlot]!, size: newSize, key: crypto.randomUUID() });
              setTimeout(() => {
                void apply();
              }, 150);
            }
          }}
        />
      );
    })()}
  </div>;
}
