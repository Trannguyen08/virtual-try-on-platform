import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ArPoseTracker, type PoseDetectionResult, type PoseLandmark } from '../../utils/ar/poseTracker';
import { capturePortraitForCatVton, buildPoseGarmentMaskBlob, assessCatVtonFraming } from '../../utils/ar/catvtonCapture';
import { Landmark3DFilter } from '../../utils/ar/oneEuroFilter';
import { compositeGarmentWithBodyMask } from '../../utils/ar/bodyMaskCompositor';
import { ForegroundOcclusion, type ShirtBounds } from '../../utils/ar/foregroundOcclusion';
import { DeformableClothMesh, GarmentAnchors, PantsOverlayMesh } from '../../utils/ar/clothWarpEngine';
import { readStudioArOutfit, writeStudioArOutfit, selectSingleTopSelection, STUDIO_AR_KEY, type StudioArItem } from '../../utils/ar/studioOutfit';
import { AR_TOP_TEMPLATES, AR_PANTS_ANCHORS, AR_PANTS_TEMPLATES, catalogCutout, visualSizeScale } from '../../utils/ar/productTemplates';
import { useGarmentProducts } from '../../hooks/useGarmentProducts';
import { evaluateProductFit, type ProductFit } from '../../api/productFitApi';
import { bodyBuilderApi } from '../../api/bodyBuilderApi';
import { arVtonApi, type ArVtonResult, type ArVtonStatus } from '../../api/arVtonApi';
import '../../styles/arTryon.css';

export interface ArGarment {
  id: string;
  name: string;
  category: string;
  material?: string;
  color: string;
  hexColor: string;
  tag: string;
  imageUrl: string;
  anchors: GarmentAnchors;
  size?: string;
}

export interface ArPants {
  id: string;
  name: string;
  category?: string;
  material?: string;
  color: string;
  hexColor?: string;
  tag: string;
  imageUrl: string;
  size?: string;
}

export const AR_PANTS: ArPants[] = [
  {
    id: 'pants-jeans',
    name: 'Quần Jean Xanh Đậm',
    color: 'Xanh Denim',
    tag: 'Phổ Biến',
    imageUrl: '/images/makehuman/elvs_jeans_bootcut.png',
  },
  {
    id: 'pants-trouser',
    name: 'Quần Tây Đen Ống Đứng',
    color: 'Đen Than',
    tag: 'Thanh Lịch',
    imageUrl: '/images/makehuman/elvs_male_trouser.png',
  },
  {
    id: 'pants-cargo',
    name: 'Quần Túi Hộp Cargo',
    color: 'Xám Rêu',
    tag: 'Năng Động',
    imageUrl: '/images/makehuman/cortu_cargo_pants.png',
  },
];

export const AR_GARMENTS: ArGarment[] = [
  {
    id: 'real-royal-blue',
    name: 'Áo Thun Xanh Royal Thật',
    category: 'T-Shirt',
    color: 'Xanh Royal',
    hexColor: '#066bc3',
    tag: 'Ảnh Thật 100%',
    imageUrl: '/images/ar-real/real-royal-blue.png',
    anchors: {
      collarDip: [0.483, 0.274],
      shoulderLeft: [0.285, 0.293],
      shoulderRight: [0.715, 0.293],
      torsoLeftX: 0.2513,
      torsoRightX: 0.7474,
      armpitY: 0.455,
      restSleeveAngleDeg: 20,
    },
  },
  {
    id: 'real-crimson',
    name: 'Áo Kẻ Caro Đỏ Xanh',
    category: 'T-Shirt',
    color: 'Caro Đỏ Xanh',
    hexColor: '#c0412e',
    tag: 'Nổi Bật',
    imageUrl: '/images/ar-real/real-crimson.png',
    anchors: {
      collarDip: [0.504, 0.376],
      shoulderLeft: [0.32, 0.3672],
      shoulderRight: [0.68, 0.3672],
      torsoLeftX: 0.2956,
      torsoRightX: 0.7031,
      armpitY: 0.495,
      restSleeveAngleDeg: 38,
    },
  },
  {
    id: 'real-pastel-sky',
    name: 'Áo Thun Xanh Pastel Gân',
    category: 'T-Shirt',
    color: 'Xanh Pastel',
    hexColor: '#b8dcf2',
    tag: 'Thanh Lịch',
    imageUrl: '/images/ar-real/real-pastel-sky.png',
    anchors: {
      collarDip: [0.491, 0.332],
      shoulderLeft: [0.325, 0.3516],
      shoulderRight: [0.675, 0.3516],
      torsoLeftX: 0.3099,
      torsoRightX: 0.6849,
      armpitY: 0.51,
      restSleeveAngleDeg: 24,
    },
  },
  {
    id: 'real-sage-mint',
    name: 'Áo Thun Xanh Cổ Vịt',
    category: 'T-Shirt',
    color: 'Xanh Cổ Vịt',
    hexColor: '#045156',
    tag: 'Mới',
    imageUrl: '/images/ar-real/real-sage-mint.png',
    anchors: {
      collarDip: [0.482, 0.294],
      shoulderLeft: [0.28, 0.3086],
      shoulderRight: [0.72, 0.3086],
      torsoLeftX: 0.2422,
      torsoRightX: 0.7565,
      armpitY: 0.455,
      restSleeveAngleDeg: 38,
    },
  },
  {
    id: 'real-warm-sand',
    name: 'Áo Thun Be Kem Ấm',
    category: 'T-Shirt',
    color: 'Be Kem',
    hexColor: '#f2eadb',
    tag: 'Basic',
    imageUrl: '/images/ar-real/real-warm-sand.png',
    anchors: {
      collarDip: [0.4975, 0.354],
      shoulderLeft: [0.34, 0.3652],
      shoulderRight: [0.66, 0.3652],
      torsoLeftX: 0.3268,
      torsoRightX: 0.6719,
      armpitY: 0.505,
      restSleeveAngleDeg: 22,
    },
  },
];

interface ArLiveTryOnPageProps {
  onNavigateToTryOn?: () => void;
}

export const ArLiveTryOnPage: React.FC<ArLiveTryOnPageProps> = ({ onNavigateToTryOn }) => {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const compositeCanvasRef = useRef<HTMLCanvasElement>(null);
  const skeletonCanvasRef = useRef<HTMLCanvasElement>(null);
  const alignCanvasRef = useRef<HTMLCanvasElement>(null);

  const [isCameraActive, setIsCameraActive] = useState(false);
  const [isStartingCamera, setIsStartingCamera] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [fps, setFps] = useState(0);

  // Active Garment & Manual-Confirm Biometric Alignment Mode
  const [tryOnMode, setTryOnMode] = useState<'shirt' | 'full'>('shirt');
  const [alignmentStatus, setAlignmentStatus] = useState<'aligning' | 'captured' | 'locked'>('aligning');
  const [alignHint, setAlignHint] = useState('Đưa khuôn mặt vào vòng oval và 2 vai vào khung');
  const [isPoseInFrame, setIsPoseInFrame] = useState(false);
  const [gestureEnabled, setGestureEnabled] = useState(true);
  const [autoLockEnabled, setAutoLockEnabled] = useState(false);
  const [gestureNotice, setGestureNotice] = useState<string | null>(null);

  const [studioOutfit, setStudioOutfit] = useState(readStudioArOutfit);
  const [bodyId, setBodyId] = useState(() => {
    try {
      return localStorage.getItem('tryon.mpfb.body_id') || studioOutfit?.bodyId || null;
    } catch {
      return studioOutfit?.bodyId ?? null;
    }
  });
  const [liveFit, setLiveFit] = useState<Record<string, ProductFit>>({});
  const [fitNotice, setFitNotice] = useState('');
  const fitRequest = useRef<AbortController | null>(null);
  const { products } = useGarmentProducts();
  const [garmentsList, setGarmentsList] = useState<ArGarment[]>(AR_GARMENTS);
  const [outerwearList, setOuterwearList] = useState<ArGarment[]>([]);
  const [pantsList, setPantsList] = useState<ArPants[]>(AR_PANTS);
  const [selectedGarment, setSelectedGarment] = useState<ArGarment>(AR_GARMENTS[0]);
  const [selectedOuterwear, setSelectedOuterwear] = useState<ArGarment | null>(null);
  const [selectedPants, setSelectedPants] = useState<ArPants>(AR_PANTS[0]);
  const [isShoulderLocked, setIsShoulderLocked] = useState(false);

  // CatVTON (P1) Async AI Photo Try-On State
  const [vtonStatus, setVtonStatus] = useState<ArVtonStatus | null>(null);
  const [vtonRunning, setVtonRunning] = useState(false);
  const [vtonError, setVtonError] = useState('');
  const [vtonResult, setVtonResult] = useState<{
    originalDataUrl: string;
    result: ArVtonResult;
    garmentName: string;
    garmentImageUrl: string;
    garmentId: string;
  } | null>(null);
  const [framingHint, setFramingHint] = useState<string>('');
  const [copiedSetupCmd, setCopiedSetupCmd] = useState(false);

  // Full-stage mirror viewport without artificial shrink margins
  const zoomLevel = 1;
  const CALIBRATED_OFFSET_Y = -0.03;
  const CALIBRATED_SCALE = 1.06;
  const [videoSize, setVideoSize] = useState({ w: 1280, h: 720 });

  // Live refs consumed inside renderLoop so swapping garments/toggles never restarts the camera loop
  const tryOnModeRef = useRef(tryOnMode);
  tryOnModeRef.current = tryOnMode;
  const showSkeletonRef = useRef(showSkeleton);
  showSkeletonRef.current = showSkeleton;
  const gestureEnabledRef = useRef(gestureEnabled);
  gestureEnabledRef.current = gestureEnabled;
  const autoLockEnabledRef = useRef(autoLockEnabled);
  autoLockEnabledRef.current = autoLockEnabled;
  const autoLockStartRef = useRef<number>(0);
  const selectedGarmentRef = useRef(selectedGarment);
  selectedGarmentRef.current = selectedGarment;
  const selectedOuterwearRef = useRef(selectedOuterwear);
  selectedOuterwearRef.current = selectedOuterwear;
  const selectedPantsRef = useRef(selectedPants);
  selectedPantsRef.current = selectedPants;
  const studioOutfitRef = useRef(studioOutfit);
  studioOutfitRef.current = studioOutfit;
  const garmentsListRef = useRef(garmentsList);
  garmentsListRef.current = garmentsList;
  const bodyIdRef = useRef(bodyId);
  bodyIdRef.current = bodyId;

  // Three.js & 2.5D Cloth Engine refs
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const clothMeshRef = useRef<DeformableClothMesh | null>(null);
  const outerClothMeshRef = useRef<DeformableClothMesh | null>(null);
  const pantsMeshRef = useRef<PantsOverlayMesh | null>(null);
  const lightSampleCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // AR Tracker & One Euro Filters (stable shoulders + fast responsive elbows)
  const trackerRef = useRef<ArPoseTracker>(new ArPoseTracker());
  const jointFilters = useRef(new Map<number, Landmark3DFilter>());
  const turnRatio = useRef(0);
  const lastCameraFrame = useRef(-1);
  const maskDeadline = useRef(-Infinity);
  const lastTrackedAt = useRef(-Infinity);
  const lastPresentedPose = useRef(-Infinity);
  const lastPoseLandmarksRef = useRef<PoseLandmark[] | null>(null);
  const cameraRequest = useRef(0);
  const [cameraAspect, setCameraAspect] = useState(16 / 9);
  const [trackingStats, setTrackingStats] = useState('');
  const [timingDetails, setTimingDetails] = useState('');
  const [textureError, setTextureError] = useState('');
  const foregroundOcclusionRef = useRef(new ForegroundOcclusion());
  const chestToShoulder = useRef<number | undefined>(undefined);
  // Ensure navigating from Studio always lands at the top showing the full Mirror header cleanly
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);
  useEffect(() => {
    let active = true;
    chestToShoulder.current = undefined;
    if (!bodyId) return;
    void bodyBuilderApi.getBody(bodyId).then(body => {
      const m = body.parameters?.measurements_cm;
      if (!active || !m || body.source === 'mock') return;
      const ratio = (m.bust_cm ?? m.chest_cm) / m.shoulder_width_cm;
      if (ratio >= 1.5 && ratio <= 3.5) chestToShoulder.current = ratio;
    }).catch(() => {
      // A saved model is optional for camera alignment.
    });
    return () => { active = false; };
  }, [bodyId]);

  const animFrameIdRef = useRef<number | null>(null);
  const loopTickRef = useRef<number>(0);
  const hasCommentedRef = useRef<boolean>(false);
  const isShoulderLockedRef = useRef<boolean>(false);
  const alignmentStatusRef = useRef<'aligning' | 'captured' | 'locked'>('aligning');
  const gestureHoldStartRef = useRef<number>(0);
  const lastGestureTriggerRef = useRef<number>(0);

  // Probe CatVTON backend availability once on mount (non-blocking, zero-crash)
  useEffect(() => {
    const controller = new AbortController();
    void arVtonApi.getStatus(controller.signal)
      .then((status) => setVtonStatus(status))
      .catch(() => {
        // AI Photo Try-On is optional; live 2.5D Mirror continues uninterrupted.
      });
    return () => controller.abort();
  }, []);

  // A Studio outfit keeps the original catalog identity and enforces Single-Top-Only mode
  // (preferring outerwear if Studio sent both inner top and jacket so 2 tops never overlap).
  useEffect(() => {
    const { top, outerwear, bottom } = studioOutfit ?? {};
    const emptyInner: ArGarment = { ...AR_GARMENTS[0], id: '', name: '', imageUrl: '' };
    if (outerwear) {
      const anchors = AR_TOP_TEMPLATES[outerwear.id];
      setSelectedGarment(emptyInner);
      setSelectedOuterwear({
        ...outerwear,
        imageUrl: anchors ? catalogCutout(outerwear.id, outerwear.imageUrl) : '',
        tag: anchors ? `Size ${outerwear.size} · Studio` : 'Chưa có mẫu AR',
        anchors: anchors ?? AR_GARMENTS[0].anchors,
      });
    } else if (top) {
      const anchors = AR_TOP_TEMPLATES[top.id];
      const garment: ArGarment = {
        ...top,
        imageUrl: anchors ? catalogCutout(top.id, top.imageUrl) : '',
        tag: anchors ? `Size ${top.size} · Studio` : 'Chưa có mẫu AR',
        anchors: anchors ?? AR_GARMENTS[0].anchors,
      };
      setSelectedGarment(garment);
      setSelectedOuterwear(null);
    } else if (bottom) {
      setSelectedGarment(emptyInner);
      setSelectedOuterwear(null);
    }
    if (bottom) {
      const supported = AR_PANTS_TEMPLATES.includes(bottom.id);
      const pants: ArPants = {
        ...bottom,
        imageUrl: supported ? catalogCutout(bottom.id, bottom.imageUrl) : '',
        tag: supported ? `Size ${bottom.size} · Studio` : 'Chưa có mẫu AR',
      };
      setSelectedPants(pants);
      setTryOnMode('full');
    }
  }, [studioOutfit]);

  useEffect(() => {
    const onStorageChange = (event: StorageEvent) => {
      if (event.key === 'tryon.mpfb.body_id' || event.key === null) setBodyId(event.newValue);
      if (event.key === STUDIO_AR_KEY) setStudioOutfit(readStudioArOutfit());
    };
    window.addEventListener('storage', onStorageChange);
    return () => window.removeEventListener('storage', onStorageChange);
  }, []);

  // Bidirectional sync back to Studio localStorage whenever selection/size/fit changes in Mirror
  const syncMirrorToStudio = (
    topItem: ArGarment,
    outerItem: ArGarment | null,
    pantsItem: ArPants,
    fitMap: Record<string, ProductFit> = liveFit,
  ) => {
    const toStudioItem = (item: ArGarment | ArPants | null | undefined, slot: 'top' | 'outerwear' | 'bottom'): StudioArItem | undefined => {
      if (!item || !item.id || !item.size) return undefined;
      const prod = products.find((p) => p.id === item.id);
      if (!prod && studioOutfit?.[slot]?.id !== item.id) return undefined;
      const fit = fitMap[JSON.stringify([bodyId, item.id, item.size])]
        ?? (studioOutfit?.[slot]?.id === item.id && studioOutfit?.[slot]?.size === item.size ? studioOutfit?.[slot]?.fit ?? null : null);
      return {
        id: item.id,
        name: item.name,
        category: prod?.category ?? item.category ?? (slot === 'bottom' ? 'pants' : slot === 'outerwear' ? 'jacket' : 't_shirt'),
        size: item.size,
        material: prod?.material ?? item.material ?? studioOutfit?.[slot]?.material ?? '',
        color: item.color || prod?.colors?.[0]?.name || 'Mặc định',
        hexColor: item.hexColor || prod?.colors?.[0]?.hex || '#1e293b',
        imageUrl: prod?.imageUrl || item.imageUrl,
        fit,
      };
    };
    writeStudioArOutfit({
      version: 2,
      bodyId,
      top: toStudioItem(topItem, 'top'),
      outerwear: toStudioItem(outerItem, 'outerwear'),
      bottom: tryOnMode === 'full' ? toStudioItem(pantsItem, 'bottom') : undefined,
      fitPreference: studioOutfit?.fitPreference ?? 'regular',
    });
  };

  useEffect(() => {
    setFitNotice('');
    return () => fitRequest.current?.abort();
  }, [bodyId, selectedGarment.id, selectedGarment.size, selectedOuterwear?.id, selectedOuterwear?.size, selectedPants.id, selectedPants.size, tryOnMode]);

  const evaluateSelection = async (item: ArGarment | ArPants, silent = false) => {
    if (!bodyId || !item.size || !item.id) return;
    const prod = products.find((p) => p.id === item.id);
    if (!prod || prod.isCustom) return;
    fitRequest.current?.abort();
    const controller = new AbortController();
    fitRequest.current = controller;
    if (!silent) setFitNotice('Đang đánh giá theo hồ sơ cơ thể…');
    try {
      const pref = studioOutfit?.fitPreference ?? 'regular';
      const fit = await evaluateProductFit(bodyId, item.id, item.size, controller.signal, {}, pref);
      if (!controller.signal.aborted) {
        const key = JSON.stringify([bodyId, item.id, item.size]);
        setLiveFit((previous) => {
          const next = { ...previous, [key]: fit };
          syncMirrorToStudio(selectedGarment, selectedOuterwear, selectedPants, next);
          return next;
        });
        setFitNotice(fit.fit_score == null ? 'Hồ sơ cơ thể chưa đủ dữ liệu để đánh giá.' : '');
      }
    } catch {
      if (!controller.signal.aborted && !silent) {
        setFitNotice('Chưa đánh giá được. Kiểm tra hồ sơ cơ thể trong Outfit Studio.');
      }
    }
  };

  // Debounced auto-evaluation when active product or size changes in Mirror
  useEffect(() => {
    if (!bodyId || !products.length) return;
    const activeItems: (ArGarment | ArPants)[] = [];
    if (selectedGarment.id && selectedGarment.size) activeItems.push(selectedGarment);
    if (selectedOuterwear?.id && selectedOuterwear.size) activeItems.push(selectedOuterwear);
    if (tryOnMode === 'full' && selectedPants.id && selectedPants.size) activeItems.push(selectedPants);

    const pending = activeItems.filter((item) => {
      const prod = products.find((p) => p.id === item.id);
      if (!prod || prod.isCustom) return false;
      const key = JSON.stringify([bodyId, item.id, item.size]);
      if (liveFit[key]) return false;
      const slot = prod.category === 'pants' ? 'bottom' : prod.category === 'jacket' ? 'outerwear' : 'top';
      const studioItem = studioOutfit?.[slot];
      const hasStudioFit = bodyId === studioOutfit?.bodyId
        && studioItem?.id === item.id && studioItem.size === item.size && studioItem.fit != null;
      return !hasStudioFit;
    });

    if (!pending.length) return;
    const timer = window.setTimeout(() => {
      void evaluateSelection(pending[0], true);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [bodyId, products, selectedGarment.id, selectedGarment.size, selectedOuterwear?.id, selectedOuterwear?.size, selectedPants.id, selectedPants.size, tryOnMode, liveFit, studioOutfit]);

  useEffect(() => {
    const tops = products.flatMap((product): ArGarment[] => {
      if (product.category === 'jacket') return [];
      const anchors = AR_TOP_TEMPLATES[product.id];
      if (!anchors) return [];
      const transferred = studioOutfit?.top?.id === product.id ? studioOutfit.top : null;
      return [{
        ...product,
        imageUrl: catalogCutout(product.id, product.preview3dUrl || product.imageUrl),
        anchors,
        color: product.colors[0]?.name ?? '',
        hexColor: product.colors[0]?.hex ?? '#1e293b',
        size: transferred?.size ?? (product.sizes.includes('M') ? 'M' : product.sizes[0]),
        tag: product.category === 'shirt' ? 'Sơ mi' : 'Áo thun',
      }];
    });
    const outer = products.flatMap((product): ArGarment[] => {
      if (product.category !== 'jacket') return [];
      const anchors = AR_TOP_TEMPLATES[product.id];
      if (!anchors) return [];
      const transferred = studioOutfit?.outerwear?.id === product.id ? studioOutfit.outerwear : null;
      return [{
        ...product,
        imageUrl: catalogCutout(product.id, product.preview3dUrl || product.imageUrl),
        anchors,
        color: product.colors[0]?.name ?? '',
        hexColor: product.colors[0]?.hex ?? '#1e293b',
        size: transferred?.size ?? (product.sizes.includes('M') ? 'M' : product.sizes[0]),
        tag: 'Áo khoác',
      }];
    });
    const bottoms = products.flatMap((product): ArPants[] => {
      if (!AR_PANTS_TEMPLATES.includes(product.id)) return [];
      const transferred = studioOutfit?.bottom?.id === product.id ? studioOutfit.bottom : null;
      return [{
        ...product,
        imageUrl: catalogCutout(product.id, product.preview3dUrl || product.imageUrl),
        color: product.colors[0]?.name ?? '',
        hexColor: product.colors[0]?.hex ?? '#1e293b',
        tag: 'Quần',
        size: transferred?.size ?? (product.sizes.includes('M') ? 'M' : product.sizes[0]),
      }];
    });
    setGarmentsList(tops.length ? tops : AR_GARMENTS);
    setOuterwearList(outer);
    setPantsList(bottoms.length ? bottoms : AR_PANTS);
    if (tops.length && !studioOutfit?.top && !studioOutfit?.outerwear) setSelectedGarment(current =>
      AR_GARMENTS.some(sample => sample.id === current.id) ? tops[0] : current);
    if (bottoms.length && !studioOutfit?.bottom) setSelectedPants(current =>
      AR_PANTS.some(sample => sample.id === current.id) ? bottoms[0] : current);
  }, [products, studioOutfit]);

  // Initialize Three.js Scene with PerspectiveCamera + 2.5D Cloth Warp Engine
  useEffect(() => {
    if (!canvasRef.current) return;

    const width = canvasRef.current.clientWidth || 1280;
    const height = canvasRef.current.clientHeight || 720;
    const aspect = width / height;

    const scene = new THREE.Scene();
    sceneRef.current = scene;

    const camera = new THREE.PerspectiveCamera(45, aspect, 0.1, 100);
    camera.position.set(0, 0, 3.2);
    camera.lookAt(0, 0, 0);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      canvas: canvasRef.current,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: false,
    });
    // The compositor only consumes 1280×720. Avoid shading a full HiDPI
    // framebuffer and immediately shrinking it on every camera update.
    const sizeRenderer = (w: number, h: number) => {
      const scale = Math.min(window.devicePixelRatio, 2, 1280 / w, 720 / h);
      renderer.setDrawingBufferSize(w, h, scale);
    };
    sizeRenderer(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    rendererRef.current = renderer;

    const cloth = new DeformableClothMesh();
    scene.add(cloth.group);
    clothMeshRef.current = cloth;

    const outerCloth = new DeformableClothMesh(cloth.roomLight, cloth.cameraDetail, 3);
    outerCloth.group.position.z = 0.018;
    scene.add(outerCloth.group);
    outerClothMeshRef.current = outerCloth;

    const pants = new PantsOverlayMesh(cloth.roomLight, cloth.cameraDetail);
    scene.add(pants.mesh);
    pantsMeshRef.current = pants;

    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 32;
    sampleCanvas.height = 18;
    lightSampleCanvasRef.current = sampleCanvas;

    const handleResize = () => {
      if (!canvasRef.current || !rendererRef.current || !cameraRef.current) return;
      const w = canvasRef.current.parentElement?.clientWidth ?? 0;
      const h = canvasRef.current.parentElement?.clientHeight ?? 0;
      if (!w || !h) return;
      cameraRef.current.aspect = w / h;
      cameraRef.current.updateProjectionMatrix();
      sizeRenderer(w, h);
    };

    const resize = new ResizeObserver(handleResize);
    if (canvasRef.current.parentElement) resize.observe(canvasRef.current.parentElement);
    const video = videoRef.current;
    const tracker = trackerRef.current;
    const foregroundOcclusion = foregroundOcclusionRef.current;
    return () => {
      resize.disconnect();
      cameraRequest.current++;
      if (video?.srcObject instanceof MediaStream) video.srcObject.getTracks().forEach(track => track.stop());
      tracker.close();
      foregroundOcclusion.close();
      cloth.dispose();
      outerCloth.dispose();
      pants.dispose();
      renderer.dispose();
      scene.clear();
    };
  }, []);

  useEffect(() => {
    if (clothMeshRef.current) {
      let active = true;
      setTextureError('');
      void clothMeshRef.current.setGarmentTexture(selectedGarment.imageUrl, selectedGarment.anchors)
        .catch(() => { if (active) setTextureError('Không tải được ảnh áo AR.'); });
      return () => { active = false; };
    }
  }, [selectedGarment.imageUrl, selectedGarment.anchors]);

  useEffect(() => {
    const outer = outerClothMeshRef.current;
    if (!outer) return;
    if (!selectedOuterwear?.imageUrl) {
      outer.setVisible(false);
      return;
    }
    let active = true;
    void outer.setGarmentTexture(selectedOuterwear.imageUrl, selectedOuterwear.anchors)
      .catch(() => { if (active) setTextureError('Không tải được ảnh áo khoác AR.'); });
    return () => { active = false; };
  }, [selectedOuterwear?.imageUrl, selectedOuterwear?.anchors]);

  useEffect(() => {
    if (pantsMeshRef.current) {
      let active = true;
      void pantsMeshRef.current.setPantsTexture(selectedPants.imageUrl)
        .catch(() => { if (active) setTextureError('Không tải được ảnh quần AR.'); });
      return () => { active = false; };
    }
  }, [selectedPants.imageUrl]);

  // Draw unified biometric silhouette directly on 2D Canvas (100% reliable over <video>)
  useEffect(() => {
    const canvas = alignCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    if (!isCameraActive || alignmentStatus === 'locked') return;

    const color = alignmentStatus === 'captured' || isPoseInFrame ? '#10b981' : '#00f0ff';
    ctx.save();
    // Scale 800x450 design coordinates to 1280x720 canvas
    ctx.scale(w / 800, h / 450);

    const pathStr =
      tryOnMode === 'shirt'
        ? 'M 108 438 L 136 308 C 146 266 196 244 268 228 L 340 212 C 344 198 344 182 340 168 C 322 146 314 118 318 86 C 324 40 356 16 400 16 C 444 16 476 40 482 86 C 486 118 478 146 460 168 C 456 182 456 198 460 212 L 532 228 C 604 244 654 266 664 308 L 692 438'
        : 'M 340 438 L 348 270 L 320 265 L 306 165 C 310 132 334 118 370 110 L 378 96 C 370 84 366 68 368 52 C 370 30 384 18 400 18 C 416 18 430 30 432 52 C 434 68 430 84 422 96 L 430 110 C 466 118 490 132 494 165 L 480 265 L 452 270 L 460 438 M 400 285 L 400 438';

    const p = new Path2D(pathStr);
    ctx.fillStyle = alignmentStatus === 'captured' || isPoseInFrame ? 'rgba(16, 185, 129, 0.06)' : 'rgba(0, 240, 255, 0.05)';
    ctx.fill(p);

    ctx.strokeStyle = color;
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([12, 8]);
    ctx.shadowColor = color;
    ctx.shadowBlur = 14;
    ctx.stroke(p);

    // Draw subtle collarbone & shoulder guide arc for Shirt mode so user aligns neck cleanly
    if (tryOnMode === 'shirt') {
      const collarGuide = new Path2D('M 332 214 Q 400 248 468 214');
      ctx.setLineDash([6, 6]);
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = alignmentStatus === 'captured' || isPoseInFrame ? 'rgba(52, 211, 153, 0.8)' : 'rgba(0, 240, 255, 0.65)';
      ctx.stroke(collarGuide);
    }
    ctx.restore();
  }, [isCameraActive, alignmentStatus, tryOnMode, isPoseInFrame]);

  const handleSelectMode = (mode: 'shirt' | 'full') => {
    setTryOnMode(mode);
    if (videoRef.current && videoRef.current.paused) {
      void videoRef.current.play();
    }
    alignmentStatusRef.current = 'aligning';
    setAlignmentStatus('aligning');
    setIsPoseInFrame(false);
    setAlignHint(
      mode === 'shirt'
        ? 'Đưa khuôn mặt vào vòng oval và 2 vai vào khung'
        : 'Lùi ra xa hơn để lấy cả người vào khung hình'
    );
  };

  const handleCaptureForConfirm = () => {
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
    }
    alignmentStatusRef.current = 'captured';
    setAlignmentStatus('captured');
  };

  const handleRetakeSnapshot = () => {
    if (videoRef.current && videoRef.current.paused) {
      void videoRef.current.play();
    }
    alignmentStatusRef.current = 'aligning';
    setAlignmentStatus('aligning');
  };

  const handleConfirmAndDress = () => {
    if (videoRef.current && videoRef.current.paused) {
      void videoRef.current.play();
    }
    alignmentStatusRef.current = 'locked';
    setAlignmentStatus('locked');
  };

  const handleResetAlignment = () => {
    if (videoRef.current && videoRef.current.paused) {
      void videoRef.current.play();
    }
    alignmentStatusRef.current = 'aligning';
    setAlignmentStatus('aligning');
    setIsPoseInFrame(false);
    setAlignHint(
      tryOnMode === 'shirt'
        ? 'Đưa khuôn mặt vào vòng oval và 2 vai vào khung'
        : 'Lùi ra xa hơn để lấy cả người vào khung hình'
    );
  };

  const emptyInnerGarment: ArGarment = { ...AR_GARMENTS[0], id: '', name: '', imageUrl: '' };

  const handleSelectGarment = (garment: ArGarment) => {
    const next = selectSingleTopSelection('inner', garment, emptyInnerGarment, garment);
    setSelectedGarment(next.inner);
    setSelectedOuterwear(next.outer);
    hasCommentedRef.current = false;
    syncMirrorToStudio(next.inner, next.outer, selectedPants);
  };

  const handleSelectOuterwear = (outerwear: ArGarment | null) => {
    const fallbackInner = garmentsList[0] ?? AR_GARMENTS[0];
    const next = selectSingleTopSelection('outer', outerwear, emptyInnerGarment, fallbackInner);
    setSelectedGarment(next.inner);
    setSelectedOuterwear(next.outer);
    hasCommentedRef.current = false;
    syncMirrorToStudio(next.inner, next.outer, selectedPants);
  };

  const handleSelectPants = (pantsItem: ArPants) => {
    setSelectedPants(pantsItem);
    syncMirrorToStudio(selectedGarment, selectedOuterwear, pantsItem);
  };

  const handleCaptureCatVton = async () => {
    const video = videoRef.current;
    const activeGarment = selectedOuterwear ?? (selectedGarment.id ? selectedGarment : null);
    if (!video || video.readyState < 2 || !activeGarment?.id || vtonRunning) return;

    const framing = assessCatVtonFraming(
      lastPoseLandmarksRef.current,
      video.videoWidth || 1280,
      video.videoHeight || 720,
    );
    setFramingHint(framing.hint);

    setVtonRunning(true);
    setVtonError('');
    try {
      const { originalDataUrl, personBlob, crop } = await capturePortraitForCatVton(
        video,
        lastPoseLandmarksRef.current,
        576,
        768,
      );
      const maskBlob = await buildPoseGarmentMaskBlob(
        lastPoseLandmarksRef.current,
        crop,
        video.videoWidth || 1280,
        video.videoHeight || 720,
        Boolean(activeGarment.anchors.longSleeve),
        576,
        768,
      );

      const result = await arVtonApi.runTryOn({
        personBlob,
        maskBlob,
        garmentId: activeGarment.id,
        numSteps: 24,
        seed: 42,
      });
      setVtonResult({
        originalDataUrl,
        result,
        garmentName: activeGarment.name,
        garmentImageUrl: activeGarment.imageUrl,
        garmentId: activeGarment.id,
      });
    } catch (err: any) {
      const code = err?.code;
      if (code === 'NOT_READY') {
        setVtonError('CatVTON chưa tải model weights. Chạy script cài đặt RTX 3060 bên dưới rồi thử lại.');
      } else if (code === 'GPU_BUSY') {
        setVtonError('GPU RTX 3060 đang xử lý yêu cầu khác. Chờ vài giây rồi bấm lại.');
      } else {
        setVtonError(err?.message || 'Chụp ảnh AI (CatVTON) thất bại.');
      }
    } finally {
      setVtonRunning(false);
    }
  };

  const startCamera = async () => {
    if (isStartingCamera || isCameraActive) return;
    const request = ++cameraRequest.current;
    let stream: MediaStream | undefined;
    setIsStartingCamera(true);
    setTextureError('');
    try {
      await trackerRef.current.init();
      if (request !== cameraRequest.current) return;
      stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: 'user',
        },
        audio: false,
      });

      const video = videoRef.current;
      if (!video || request !== cameraRequest.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      video.srcObject = stream;
      await video.play();
      if (request !== cameraRequest.current) return;
      const vw = video.videoWidth || 1280;
      const vh = video.videoHeight || 720;
      setVideoSize({ w: vw, h: vh });
      const aspect = vw / vh || 16 / 9;
      setCameraAspect(aspect);
      if (cameraRef.current && rendererRef.current) {
        cameraRef.current.aspect = aspect;
        cameraRef.current.updateProjectionMatrix();
        const scale = Math.min(window.devicePixelRatio || 1, 2, 1280 / vw, 720 / vh);
        rendererRef.current.setDrawingBufferSize(vw, vh, scale);
      }
      alignmentStatusRef.current = 'aligning';
      setAlignmentStatus('aligning');
      setIsPoseInFrame(false);
      setIsCameraActive(true);
    } catch (err) {
      stream?.getTracks().forEach(track => track.stop());
      console.error('[ArLiveTryOn] Cannot access camera:', err);
      if (request === cameraRequest.current) setTextureError(
        'Không khởi động được AR. Kiểm tra quyền camera và tài nguyên MediaPipe cục bộ.',
      );
    } finally {
      if (request === cameraRequest.current) setIsStartingCamera(false);
    }
  };

  const stopCamera = () => {
    cameraRequest.current++;
    setIsStartingCamera(false);
    jointFilters.current.clear();
    lastCameraFrame.current = -1;
    maskDeadline.current = -Infinity;
    setTrackingStats('');
    setTimingDetails('');
    setFps(0);
    lastTrackedAt.current = -Infinity;
    lastPresentedPose.current = -Infinity;
    lastPoseLandmarksRef.current = null;
    gestureHoldStartRef.current = 0;
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach((track) => track.stop());
      videoRef.current.srcObject = null;
    }
    setIsCameraActive(false);
    if (clothMeshRef.current) clothMeshRef.current.setVisible(false);
    if (outerClothMeshRef.current) outerClothMeshRef.current.setVisible(false);
    if (pantsMeshRef.current) pantsMeshRef.current.mesh.visible = false;
    isShoulderLockedRef.current = false;
    foregroundOcclusionRef.current.close();
    alignmentStatusRef.current = 'aligning';
    setAlignmentStatus('aligning');
    setIsPoseInFrame(false);
    setIsShoulderLocked(false);
    if (compositeCanvasRef.current) {
      const compCtx = compositeCanvasRef.current.getContext('2d');
      if (compCtx) compCtx.clearRect(0, 0, compositeCanvasRef.current.width, compositeCanvasRef.current.height);
    }
  };

  useEffect(() => {
    if (!showSkeleton && skeletonCanvasRef.current) {
      skeletonCanvasRef.current.getContext('2d')?.clearRect(
        0, 0, skeletonCanvasRef.current.width, skeletonCanvasRef.current.height
      );
    }
  }, [showSkeleton]);

  useEffect(() => {
    if (!isCameraActive) return;
    const occlusion = foregroundOcclusionRef.current;
    // Keep off-main-thread Web Worker segmentation active across all modes
    void occlusion.init(true);
    return () => occlusion.close();
  }, [isCameraActive]);

  // Real-time 2.5D Photorealistic Cloth Warping + Biometric Alignment Lock
  useEffect(() => {
    if (!isCameraActive) return;

    let isMounted = true;
    foregroundOcclusionRef.current.invalidate();
    const source = videoRef.current;
    let frameId: number | undefined;
    let presentedFrames = -1;
    let cameraFrames = 0;
    let presentedAt = 0;
    // Coalesce camera callbacks. Never queue inference behind an older frame.
    if (source && typeof source.requestVideoFrameCallback === 'function') {
      const onFrame: VideoFrameRequestCallback = (_, meta) => {
        if (!isMounted) return;
        // Include frames presented while JS was busy, even if callbacks coalesced.
        cameraFrames += presentedFrames < 0 ? 1 : Math.max(0, meta.presentedFrames - presentedFrames);
        presentedFrames = meta.presentedFrames;
        presentedAt = meta.presentationTime;
        frameId = source.requestVideoFrameCallback(onFrame);
      };
      frameId = source.requestVideoFrameCallback(onFrame);
    }
    let since = performance.now(), renders = 0, poses = 0, attempts = 0, segments = 0;
    let inferenceMs = 0, segmentMs = 0, confidence = 0;
    let tracked = 0, warps = 0, warpMs = 0, maskMs = 0, skipped = 0, drawMs = 0, applied = 0;
    let recentSpan = 0;
    let distantFrames = 0;
    const mean = (sum: number, count: number) => count ? (sum / count).toFixed(1) + ' ms' : '—';
    const renderLoop = () => {
      if (!isMounted) return;

      const curTryOnMode = tryOnModeRef.current;
      const curShowSkeleton = showSkeletonRef.current;
      const curGestureEnabled = gestureEnabledRef.current;
      const curGarment = selectedGarmentRef.current;
      const curOuterwear = selectedOuterwearRef.current;
      const curPants = selectedPantsRef.current;
      const curStudioOutfit = studioOutfitRef.current;
      const curGarmentsList = garmentsListRef.current;
      const curBodyId = bodyIdRef.current;
      const shirtOnly = curTryOnMode === 'shirt';

      const now = performance.now();
      const seconds = (now - since) / 1000;
      if (seconds >= 1) {
        setFps(Math.round(renders / seconds));
        const cameraRate = frameId === undefined ? '—' : Math.round(cameraFrames / seconds);
        setTrackingStats(`Video ${cameraRate} FPS | Pose ${Math.round(poses / seconds)}/s · ${mean(inferenceMs, attempts)}`
          + ` | Mask ${Math.round(segments / seconds)}/s · ${mean(segmentMs, segments)} · ${foregroundOcclusionRef.current.backend}`
          + ` | Vai ${attempts ? Math.round(confidence * 100 / attempts) : 0}%`);
        setTimingDetails(`Trong ${seconds.toFixed(1)} s · Pose nhận/đạt/tổng: ${poses}/${tracked}/${attempts}`
          + ` · Warp: ${mean(warpMs, warps)} · Tách tay gồm đọc mask: ${mean(segmentMs, segments)}`
          + ` · Từ hình đến mask: ${mean(maskMs, segments)} · Ghép mask: ${applied} khung · Ngoài áo: ${skipped}`
          + ` · Render + ghép (CPU): ${mean(drawMs, renders)}`);
        since = now;
        cameraFrames = tracked = warps = warpMs = maskMs = skipped = drawMs = applied = 0;
        renders = poses = attempts = segments = inferenceMs = segmentMs = confidence = 0;
      }

      const video = videoRef.current;
      const camera = cameraRef.current;
      const renderer = rendererRef.current;
      const scene = sceneRef.current;
      const cloth = clothMeshRef.current;
      const outerCloth = outerClothMeshRef.current;
      const pants = pantsMeshRef.current;
      const skeletonCanvas = skeletonCanvasRef.current;

      const frame = frameId === undefined ? video?.currentTime : presentedFrames;
      const fresh = frame != null && frame >= 0 && frame !== lastCameraFrame.current;
      if (fresh && video && video.readyState >= 2 && camera && renderer && scene && cloth) {
        lastCameraFrame.current = frame;
        loopTickRef.current++;

        const detection: PoseDetectionResult | null = trackerRef.current.detectForVideo(video, now);
        attempts++;
        inferenceMs += trackerRef.current.lastInferenceMs;
        let accepted = false;
        let shirtBounds: ShirtBounds | undefined;

        const skCtx = curShowSkeleton ? skeletonCanvas?.getContext('2d') : null;
        if (skeletonCanvas && skCtx) {
          skCtx.clearRect(0, 0, skeletonCanvas.width, skeletonCanvas.height);
        }

        if (detection && detection.landmarks && detection.landmarks.length >= 13) {
          poses++;
          const lm = detection.landmarks;
          const leftShoulder = lm[11];
          const rightShoulder = lm[12];
          const nose = lm[0];
          const visL = leftShoulder.visibility ?? 1.0;
          const visR = rightShoulder.visibility ?? 1.0;

          const shoulderSpan = Math.hypot(leftShoulder.x - rightShoulder.x,
            (leftShoulder.y - rightShoulder.y) * video.videoHeight / video.videoWidth);
          const sideTurn = Math.abs(leftShoulder.z - rightShoulder.z) / Math.max(.08, shoulderSpan);
          const age = now - lastTrackedAt.current;
          const alreadyTracked = isShoulderLockedRef.current && now - lastPresentedPose.current < 300;
          const strongPair = Math.min(visL, visR) > .72;
          confidence += Math.min(visL, visR);
          const supported = alreadyTracked && strongPair && alignmentStatusRef.current === 'locked';
          const farFloor = Math.max(.055, 54 / video.videoWidth);
          const stableDistance = strongPair && shoulderSpan > farFloor && rightShoulder.x < leftShoulder.x
            && (nose?.visibility ?? 0) > .6 && sideTurn < .75;
          distantFrames = stableDistance ? Math.min(3, distantFrames + 1) : 0;
          const spanFloor = alreadyTracked ? .07 : .09;
          const reliableSpan = shirtOnly && alreadyTracked && age < 120 && strongPair
            && sideTurn < .75 && recentSpan > 0 && Math.abs(shoulderSpan - recentSpan) < .012;
          const gateSpan = reliableSpan
            ? THREE.MathUtils.lerp(recentSpan, shoulderSpan, 1 - Math.exp(-age / 65))
            : shoulderSpan;
          recentSpan = gateSpan;
          const turn = alreadyTracked ? THREE.MathUtils.lerp(turnRatio.current, sideTurn,
            1 - Math.exp(-age / 65)) : sideTurn;
          const frontView = Number.isFinite(shoulderSpan + turn) && rightShoulder.x < leftShoulder.x
            && ((nose?.visibility ?? 0) > (alreadyTracked ? .35 : .48) || (supported && sideTurn < .75))
            && Math.min(visL, visR) > (alreadyTracked ? .29 : .40)
            && (shoulderSpan > spanFloor || (supported && Math.max(gateSpan, shoulderSpan) > farFloor) || distantFrames >= 3)
            && turn < (alreadyTracked ? .98 : .82) && sideTurn < 1.4;
          if (frontView) {
            accepted = true;
            lastPoseLandmarksRef.current = lm;
            tracked++;
            turnRatio.current = turn;
            if (!alreadyTracked) jointFilters.current.clear();
            if (detection.timestampMs === now) {
              const sample = lightSampleCanvasRef.current?.getContext('2d', { willReadFrequently: true });
              if (sample) {
                cloth.updateLightingFromVideo(sample, video, leftShoulder, rightShoulder, now);
                pants?.syncLightingFrom(cloth);
              }
            }
            lastTrackedAt.current = detection.timestampMs;
            if (!isShoulderLockedRef.current) {
              isShoulderLockedRef.current = true;
              setIsShoulderLocked(true);
            }

            if (alignmentStatusRef.current === 'aligning') {
              cloth.setVisible(false);
              outerCloth?.setVisible(false);
              if (pants) pants.mesh.visible = false;

              const mirroredNoseX = nose ? 1.0 - nose.x : 0.5;
              const noseY = nose ? nose.y : 0.5;
              const midNormX = 1.0 - (leftShoulder.x + rightShoulder.x) * 0.5;
              const shSpanNorm = Math.hypot(rightShoulder.x - leftShoulder.x, rightShoulder.y - leftShoulder.y);

              let isAligned = false;
              if (curTryOnMode === 'shirt') {
                const faceInOval = Math.abs(mirroredNoseX - 0.5) < 0.14 && noseY > 0.08 && noseY < 0.44;
                const shCentered = Math.abs(midNormX - 0.5) < 0.15 && shSpanNorm > 0.20 && shSpanNorm < 0.66;
                isAligned = faceInOval && shCentered;
                if (!faceInOval) {
                  setAlignHint('Đưa khuôn mặt vào vòng oval phía trên');
                } else if (shSpanNorm <= 0.20) {
                  setAlignHint('Ngồi gần camera hơn một chút để rõ 2 vai');
                } else if (shSpanNorm >= 0.66) {
                  setAlignHint('Lùi ra xa nhẹ để lộ đủ 2 vai & tay áo');
                } else if (!shCentered) {
                  setAlignHint('Căn 2 vai cân giữa khung hình');
                } else {
                  setAlignHint('Vị trí chuẩn! Bấm "Chụp Kiểm Tra" để xem trước & xác nhận');
                }
              } else {
                const hipL = lm[23];
                const hipR = lm[24];
                const hipsVisible = Boolean(hipL && hipR && [23, 24, 25, 26, 27, 28].every(index => {
                  const point = lm[index];
                  return point && (point.visibility ?? 0) > .35 && point.y > 0 && point.y < 1;
                }));
                const faceInTop = Math.abs(mirroredNoseX - 0.5) < 0.14 && noseY > 0.05 && noseY < 0.32;
                const shCentered = Math.abs(midNormX - 0.5) < 0.15 && shSpanNorm > 0.10 && shSpanNorm < 0.44;
                isAligned = faceInTop && shCentered && hipsVisible;
                if (!hipsVisible) {
                  setAlignHint('Lùi ra xa để camera thấy từ đầu tới hông & chân');
                } else if (!faceInTop) {
                  setAlignHint('Đưa đầu vào vòng tròn phía trên khung toàn thân');
                } else {
                  setAlignHint('Toàn thân chuẩn! Bấm "Chụp Kiểm Tra" để xác nhận');
                }
              }

              setIsPoseInFrame(isAligned);
              if (autoLockEnabledRef.current && isAligned) {
                if (autoLockStartRef.current === 0) {
                  autoLockStartRef.current = now;
                } else if (now - autoLockStartRef.current >= 800) {
                  autoLockStartRef.current = 0;
                  alignmentStatusRef.current = 'locked';
                  setAlignmentStatus('locked');
                }
              } else {
                autoLockStartRef.current = 0;
              }
            } else if (alignmentStatusRef.current === 'captured') {
              cloth.setVisible(false);
              outerCloth?.setVisible(false);
              if (pants) pants.mesh.visible = false;
            } else {
              const halfH = Math.tan(THREE.MathUtils.degToRad(45 * 0.5)) * 3.2;
              const halfW = halfH * camera.aspect;
              const joint = (index: number, minVisibility = .4) => {
                const point = lm[index];
                if (!point || (point.visibility ?? 0) < minVisibility || !Number.isFinite(point.x + point.y + point.z)) {
                  return null;
                }
                let filter = jointFilters.current.get(index);
                if (!filter) {
                  // Steady anchor filter for shoulders/hips; faster low-latency filter for elbows/wrists
                  const isTorsoAnchor = index === 11 || index === 12 || index === 23 || index === 24;
                  filter = isTorsoAnchor
                    ? new Landmark3DFilter(1.15, .10)
                    : new Landmark3DFilter(1.90, .24);
                  jointFilters.current.set(index, filter);
                }
                return filter.filter({
                  x: (.5 - point.x) * 2 * halfW,
                  y: (.5 - point.y) * 2 * halfH, z: point.z
                }, detection.timestampMs, shoulderSpan * 2 * halfW);
              };
              const hipLeft = joint(23), hipRight = joint(24);

              const showTop = Boolean(curGarment.imageUrl)
                && (!curStudioOutfit?.bottom || !!curStudioOutfit.top || curGarmentsList.some(item => item.id === curGarment.id));
              const showOuter = Boolean(curOuterwear?.imageUrl);
              if (!showTop && !showOuter) {
                cloth.setVisible(false);
                outerCloth?.setVisible(false);
              } else {
                const sLeft = joint(11, .29);
                const sRight = joint(12, .29);

                if (!sLeft || !sRight) {
                  cloth.setVisible(false);
                  outerCloth?.setVisible(false);
                } else {
                  const warpBase = {
                    sLeft,
                    sRight,
                    timestampMs: detection.timestampMs,
                    shoulderDepth: (sRight.z - sLeft.z) * 2 * halfW,
                    face: joint(0),
                    chestToShoulder: chestToShoulder.current,
                    elbowLeft: joint(13),
                    elbowRight: joint(14),
                    wristLeft: joint(15),
                    wristRight: joint(16),
                    hipLeft,
                    hipRight,
                    offsetY: CALIBRATED_OFFSET_Y * halfH,
                  };
                  const measureTop = shirtOnly && !!curGarment.anchors.pattern;
                  const measureOuter = shirtOnly && !!curOuterwear?.anchors.pattern;
                  const start = performance.now();
                  if (showTop) {
                    cloth.updateWarp(
                      {
                        ...warpBase,
                        scaleMultiplier: CALIBRATED_SCALE,
                        sizeMultiplier: visualSizeScale(curGarment.size),
                      },
                      curGarment.anchors, measureTop
                    );
                  } else {
                    cloth.setVisible(false);
                  }
                  if (showOuter && outerCloth && curOuterwear) {
                    outerCloth.updateWarp(
                      {
                        ...warpBase,
                        scaleMultiplier: CALIBRATED_SCALE * 1.055,
                        sizeMultiplier: visualSizeScale(curOuterwear.size),
                      },
                      curOuterwear.anchors, measureOuter
                    );
                  } else {
                    outerCloth?.setVisible(false);
                  }
                  warpMs += performance.now() - start;
                  warps++;
                  if (shirtOnly) {
                    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
                    const includeBounds = (b: { minX: number; minY: number; maxX: number; maxY: number }) => {
                      if (Number.isFinite(b.minX + b.minY + b.maxX + b.maxY) && b.maxX > b.minX && b.maxY > b.minY) {
                        minX = Math.min(minX, b.minX);
                        minY = Math.min(minY, b.minY);
                        maxX = Math.max(maxX, b.maxX);
                        maxY = Math.max(maxY, b.maxY);
                      }
                    };
                    if (measureTop && cloth.group.visible) includeBounds(cloth.panelBounds);
                    if (measureOuter && outerCloth?.group.visible) includeBounds(outerCloth.panelBounds);
                    if (Number.isFinite(minX) && maxX > minX && maxY > minY) {
                      shirtBounds = {
                        left: .5 - maxX / (2 * halfW), right: .5 - minX / (2 * halfW),
                        top: .5 - maxY / (2 * halfH), bottom: .5 - minY / (2 * halfH),
                      };
                    }
                  }
                }
              }

              if (curGestureEnabled && lm[16] && (lm[16].visibility ?? 0) > 0.45) {
                const wristRaised = lm[16].y < rightShoulder.y - 0.08;
                if (!wristRaised) {
                  gestureHoldStartRef.current = 0;
                } else if (gestureHoldStartRef.current !== -1 && now - lastGestureTriggerRef.current > 2000) {
                  if (gestureHoldStartRef.current === 0) {
                    gestureHoldStartRef.current = now;
                  } else if (now - gestureHoldStartRef.current >= 700) {
                    lastGestureTriggerRef.current = now;
                    gestureHoldStartRef.current = -1;
                    setSelectedOuterwear(null);
                    setSelectedGarment((prev) => {
                      const idx = curGarmentsList.findIndex((g) => g.id === prev.id);
                      const next = curGarmentsList[(idx + 1) % curGarmentsList.length];
                      setGestureNotice(`👋 Cử chỉ tay: Đã đổi sang ${next.name}`);
                      setTimeout(() => setGestureNotice(null), 2200);
                      return next;
                    });
                  }
                }
              } else if (gestureHoldStartRef.current > 0) {
                gestureHoldStartRef.current = 0;
              }

              if (pants) {
                if (
                  curTryOnMode === 'full' &&
                  lm[23] &&
                  lm[24] &&
                  (lm[23].visibility ?? 0) > 0.35 &&
                  (lm[24].visibility ?? 0) > 0.35
                ) {
                  const hL = hipLeft ?? {
                    x: (1.0 - lm[23].x - 0.5) * 2 * halfW,
                    y: -(lm[23].y - 0.5) * 2 * halfH,
                  };
                  const hR = hipRight ?? {
                    x: (1.0 - lm[24].x - 0.5) * 2 * halfW,
                    y: -(lm[24].y - 0.5) * 2 * halfH,
                  };
                  const kneeL = joint(25), kneeR = joint(26);
                  const rawAnkleL = joint(27), rawAnkleR = joint(28);
                  if (kneeL && kneeR && curPants.imageUrl) {
                    // Fallback ankle estimation when knees are visible but feet/ankles are cropped near bottom edge
                    const ankleL = rawAnkleL ?? {
                      x: kneeL.x + (kneeL.x - hL.x) * 0.85,
                      y: kneeL.y + (kneeL.y - hL.y) * 0.92,
                    };
                    const ankleR = rawAnkleR ?? {
                      x: kneeR.x + (kneeR.x - hR.x) * 0.85,
                      y: kneeR.y + (kneeR.y - hR.y) * 0.92,
                    };
                    const pantsAnchors = AR_PANTS_ANCHORS[curPants.id];
                    pants.updateFromHips(
                      hL,
                      hR,
                      (ankleL.y + ankleR.y) / 2,
                      AR_PANTS_TEMPLATES.includes(curPants.id)
                        ? [{ knee: kneeL, ankle: ankleL }, { knee: kneeR, ankle: ankleR }]
                        : undefined,
                      visualSizeScale(curPants.size),
                      pantsAnchors,
                    );
                  } else pants.mesh.visible = false;
                } else {
                  pants.mesh.visible = false;
                }
              }

              if (!hasCommentedRef.current) {
                hasCommentedRef.current = true;
                const assessed = curStudioOutfit?.top;
                if (curBodyId && curStudioOutfit?.bodyId === curBodyId
                  && assessed?.id === curGarment.id && assessed.size === curGarment.size
                  && assessed.fit?.fit_score != null) window.dispatchEvent(
                    new CustomEvent('vfit:shimeji-auto-comment', {
                      detail: {
                        productName: curGarment.name,
                        size: assessed.size,
                        overallScore: assessed.fit.fit_score,
                        goodZones: Object.entries(assessed.fit.regions ?? {}).flatMap(([region, result]) => result.label === 'Good' ? [region] : []),
                      },
                    })
                  );
              }
            }

            if (curShowSkeleton && skeletonCanvas && skCtx) {
              const sw = skeletonCanvas.width;
              const sh = skeletonCanvas.height;
              const connections = [
                [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
                [11, 23], [12, 24], [23, 24],
              ];
              skCtx.lineWidth = 3;
              skCtx.strokeStyle = 'rgba(0, 240, 255, 0.7)';
              connections.forEach(([i, j]) => {
                if (lm[i] && lm[j] && (lm[i].visibility ?? 1) > 0.2 && (lm[j].visibility ?? 1) > 0.2) {
                  skCtx.beginPath();
                  skCtx.moveTo(lm[i].x * sw, lm[i].y * sh);
                  skCtx.lineTo(lm[j].x * sw, lm[j].y * sh);
                  skCtx.stroke();
                }
              });
              lm.forEach((pt, idx) => {
                if ((pt.visibility ?? 1) > 0.2 && (idx <= 22 || idx === 23 || idx === 24)) {
                  skCtx.beginPath();
                  skCtx.arc(pt.x * sw, pt.y * sh, idx === 11 || idx === 12 ? 6 : 3.5, 0, 2 * Math.PI);
                  skCtx.fillStyle = idx === 11 || idx === 12 ? '#f43f5e' : '#00f0ff';
                  skCtx.fill();
                }
              });
            }
          }
        }

        if (!accepted && gestureHoldStartRef.current > 0) gestureHoldStartRef.current = 0;
        if (!detection?.landmarks || detection.landmarks.length < 13) distantFrames = 0;
        const out = compositeCanvasRef.current;
        const layer = canvasRef.current;
        const garmentVisible = cloth.group.visible || Boolean(outerCloth?.group.visible)
          || Boolean(pants?.mesh.visible);
        if (accepted) {
          const start = performance.now();
          renderer.render(scene, camera);
          drawMs += performance.now() - start;
          renders++;
        }
        if (!accepted || !garmentVisible) foregroundOcclusionRef.current.invalidate();
        if (out && layer && (accepted || maskDeadline.current > -Infinity)) {
          const occlusion = foregroundOcclusionRef.current;
          const activeSleeveCloth = outerCloth?.group.visible && curOuterwear?.anchors.pattern?.elbows
            ? outerCloth
            : (cloth.group.visible && curGarment.anchors.pattern?.elbows ? cloth : null);
          const foregroundMask = accepted && garmentVisible
            ? occlusion.getMask(video, detection?.landmarks, now, presentedAt || now,
              activeSleeveCloth ? () => activeSleeveCloth.cuffPlanes(camera) : undefined, shirtBounds)
            : undefined;
          if (accepted && garmentVisible && occlusion.skippedOutside) skipped++;
          if (accepted && garmentVisible && occlusion.lastSegmentMs !== null) {
            maskMs += occlusion.lastTotalMs;
            segments++;
            segmentMs += occlusion.lastSegmentMs;
          }
          if (foregroundMask) applied++;
          maskDeadline.current = foregroundMask ? occlusion.expiresAt : -Infinity;
          const compositeStart = performance.now();
          compositeGarmentWithBodyMask(out, layer, foregroundMask, garmentVisible, shirtBounds);
          if (accepted) drawMs += performance.now() - compositeStart;
          if (accepted) lastPresentedPose.current = performance.now();
        }
      }

      const time = performance.now();
      const elapsed = time - lastPresentedPose.current;
      const output = compositeCanvasRef.current;
      if (output) {
        // Keep the last temporally smoothed foreground mask alive between worker frames
        // to prevent 5 Hz collar strobing; only clear when the pose is genuinely lost.
        if (elapsed >= 320 && maskDeadline.current !== -Infinity && canvasRef.current) {
          compositeGarmentWithBodyMask(output, canvasRef.current, undefined, false);
          maskDeadline.current = -Infinity;
        }
        // Smooth opacity fade (130ms -> 320ms) instead of jarring hard pop-out during brief pose jitter
        const fade = elapsed <= 130 ? 1 : Math.max(0, 1 - (elapsed - 130) / 190);
        const visibility = fade > 0.01 ? 'visible' : 'hidden';
        if (output.style.visibility !== visibility) output.style.visibility = visibility;
        const opStr = fade >= 0.99 ? '1' : fade.toFixed(2);
        if (output.style.opacity !== opStr) output.style.opacity = opStr;
      }
      if (elapsed >= 320 && isShoulderLockedRef.current) {
        cloth?.setVisible(false);
        outerCloth?.setVisible(false);
        if (pants) pants.mesh.visible = false;
        isShoulderLockedRef.current = false;
        setIsShoulderLocked(false);
        setIsPoseInFrame(false);
        setAlignHint('Quay mặt về camera để nhìn rõ cả hai vai.');
      }

      animFrameIdRef.current = requestAnimationFrame(renderLoop);
    };

    animFrameIdRef.current = requestAnimationFrame(renderLoop);
    return () => {
      isMounted = false;
      if (source && frameId !== undefined) source.cancelVideoFrameCallback(frameId);
      if (animFrameIdRef.current) cancelAnimationFrame(animFrameIdRef.current);
    };
  }, [isCameraActive]);

  return (
    <div className="vfit-ar-page">
      {/* Header */}
      <div className="vfit-ar-header">
        <div className="vfit-ar-title-group">
          <h1 className="vfit-ar-title">
            <span>📸</span> Gương Thử Đồ AR Live
          </h1>
          <p className="vfit-ar-subtitle">
            Ảnh áo thật 100% + Lưới biến dạng 2.5D theo vai & tay • Tự hòa trộn ánh sáng phòng
          </p>
        </div>

        <div className="vfit-ar-hud-badges">
          {onNavigateToTryOn && (
            <button
              type="button"
              className="vfit-ar-btn-jump-3d"
              onClick={onNavigateToTryOn}
              title="Quay lại Phòng thử đồ 3D để xem mô hình xoay 360"
            >
              <span>🧍</span>
              <span>Sang Phòng Thử 3D</span>
            </button>
          )}

          <div className={`vfit-ar-badge ${isCameraActive ? 'live' : ''}`}>
            <span className="vfit-ar-live-dot" />
            <span>{isCameraActive ? 'LIVE WEBCAM' : 'STANDBY'}</span>
          </div>
          <div className="vfit-ar-badge fps" title={timingDetails}>
            <span>Render {fps} FPS{trackingStats && ' · ' + trackingStats}</span>
          </div>
        </div>
      </div>

      {/* Main Layout */}
      <div className="vfit-ar-layout">
        {/* Mirror Stage */}
        <div className="vfit-ar-stage-card">
          <div
            className="vfit-ar-mirror-viewport"
            style={{
              width: `min(100cqw, ${cameraAspect * 100}cqh)`,
              height: `min(100cqh, ${100 / cameraAspect}cqw)`,
              transform: `scale(${zoomLevel})`,
              transformOrigin: 'center center',
            }}
          >
            <video
              ref={videoRef}
              className="vfit-ar-video"
              playsInline
              muted
              style={{
                display: isCameraActive ? 'block' : 'none',
              }}
            />

            <canvas
              ref={canvasRef}
              className="vfit-ar-three-canvas"
              width={videoSize.w}
              height={videoSize.h}
              style={{
                position: 'absolute',
                opacity: 0,
                pointerEvents: 'none',
              }}
            />

            <canvas
              ref={compositeCanvasRef}
              // Photo tops already shade contact in the shader. A post-mask
              // drop shadow would outline foreground hands as well.
              className={tryOnMode === 'shirt'
                ? 'vfit-ar-three-canvas' : 'vfit-ar-three-canvas vfit-ar-cloth-contact'}
              width={videoSize.w}
              height={videoSize.h}
              style={{
                display: isCameraActive ? 'block' : 'none',
              }}
            />

            <canvas
              ref={skeletonCanvasRef}
              className="vfit-ar-skeleton-canvas"
              width={videoSize.w}
              height={videoSize.h}
              style={{
                display: showSkeleton && isCameraActive ? 'block' : 'none',
              }}
            />

            <canvas
              ref={alignCanvasRef}
              className="vfit-ar-three-canvas"
              width={videoSize.w}
              height={videoSize.h}
              style={{
                display: isCameraActive && alignmentStatus !== 'locked' ? 'block' : 'none',
                zIndex: 20,
              }}
            />
          </div>

          {isCameraActive && alignmentStatus !== 'locked' && (
            <div
              style={{
                position: 'absolute',
                bottom: '64px',
                left: '50%',
                transform: 'translateX(-50%)',
                zIndex: 25,
                background: 'rgba(15, 23, 42, 0.92)',
                border: `1.5px solid ${alignmentStatus === 'captured' || isPoseInFrame ? '#10b981' : '#00f0ff'}`,
                borderRadius: '14px',
                padding: '0.65rem 1.15rem',
                color: '#f8fafc',
                fontSize: '0.84rem',
                fontWeight: 600,
                display: 'flex',
                alignItems: 'center',
                gap: '0.85rem',
                backdropFilter: 'blur(10px)',
                whiteSpace: 'nowrap',
              }}
            >
              {alignmentStatus === 'aligning' ? (
                <>
                  <span>{alignHint}</span>
                  <button
                    type="button"
                    onClick={handleCaptureForConfirm}
                    style={{
                      background: isPoseInFrame
                        ? 'linear-gradient(135deg, #10b981, #059669)'
                        : 'linear-gradient(135deg, #00f0ff, #0284c7)',
                      border: 'none',
                      color: '#020617',
                      borderRadius: '10px',
                      padding: '0.45rem 0.95rem',
                      fontSize: '0.82rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    📸 Chụp Kiểm Tra Vị Trí
                  </button>
                </>
              ) : (
                <>
                  <span>
                    {isPoseInFrame
                      ? '✓ Ảnh chụp khớp khung! Xác nhận để mặc đồ?'
                      : 'Ảnh đã dừng để kiểm tra — Bạn có thể chụp lại hoặc xác nhận mặc đồ'}
                  </span>
                  <button
                    type="button"
                    onClick={handleRetakeSnapshot}
                    style={{
                      background: 'rgba(148, 163, 184, 0.2)',
                      border: '1px solid rgba(148, 163, 184, 0.45)',
                      color: '#f8fafc',
                      borderRadius: '10px',
                      padding: '0.42rem 0.85rem',
                      fontSize: '0.8rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    🔄 Chụp Lại
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmAndDress}
                    style={{
                      background: 'linear-gradient(135deg, #10b981, #059669)',
                      border: 'none',
                      color: '#020617',
                      borderRadius: '10px',
                      padding: '0.45rem 0.95rem',
                      fontSize: '0.82rem',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    ✅ Xác Nhận & Mặc Đồ
                  </button>
                </>
              )}
            </div>
          )}

          {isCameraActive && (
            <div className="vfit-ar-shoulder-status-pill">
              {gestureNotice ? (
                <div className="vfit-ar-status-locked">
                  <span className="vfit-ar-status-dot green" />
                  <span>{gestureNotice}</span>
                </div>
              ) : alignmentStatus === 'locked' && isShoulderLocked ? (
                <div className="vfit-ar-status-locked">
                  <span className="vfit-ar-status-dot green" />
                  <span>
                    ✨ Ảnh 2.5D • {tryOnMode === 'shirt' ? 'Chỉ Áo' : 'Áo + Quần'}
                  </span>
                </div>
              ) : (
                <div className="vfit-ar-status-searching">
                  <span className="vfit-ar-status-dot yellow" />
                  <span>🎯 Đang căn khung sinh trắc học...</span>
                </div>
              )}
            </div>
          )}

          {!isCameraActive && (
            <div className="vfit-ar-empty-state">
              <span style={{ fontSize: '3rem' }}>🪞</span>
              <h2 style={{ margin: 0, fontSize: '1.25rem', color: '#00f0ff' }}>
                Bật Camera để soi Gương Thử Đồ AR
              </h2>
              <p style={{ margin: 0, fontSize: '0.88rem', color: '#94a3b8' }}>
                Sử dụng ảnh áo thật + Lưới biến dạng WebGL 2.5D và tự động hòa trộn ánh sáng phòng!
              </p>
              <button
                type="button"
                className="vfit-ar-camera-btn"
                onClick={startCamera}
                disabled={isStartingCamera}
              >
                <span>📷</span>
                <span>{isStartingCamera ? 'Đang chuẩn bị camera…' : 'Bật Camera AR Ngay'}</span>
              </button>
            </div>
          )}

          {isCameraActive && alignmentStatus === 'locked' && (() => {
            const activeTop = selectedOuterwear ?? (selectedGarment.id ? selectedGarment : null);
            return (
              <div className="vfit-ar-bottom-action-bar">
                {activeTop && (
                  <div className="vfit-ar-active-garment-chip" title={`Mẫu đang gửi tới CatVTON: ${activeTop.name}`}>
                    <img src={activeTop.imageUrl} alt={activeTop.name} />
                    <span>{activeTop.name}</span>
                  </div>
                )}
                <button
                  type="button"
                  className="vfit-ar-ai-capture-btn"
                  onClick={() => void handleCaptureCatVton()}
                  disabled={vtonRunning || !activeTop?.id}
                  title={
                    vtonStatus?.ready
                      ? `Chụp ảnh thử đồ AI bằng CatVTON (576×768) trên ${vtonStatus.gpu_name || 'GPU'}`
                      : 'Kiểm tra & chụp ảnh AI CatVTON (yêu cầu tải weights RTX 3060)'
                  }
                >
                  <span>{vtonRunning ? '⏳' : '✨'}</span>
                  <span>
                    {vtonRunning
                      ? 'Đang tạo ảnh AI (576×768)...'
                      : vtonStatus?.ready
                        ? 'Chụp Ảnh AI (CatVTON)'
                        : 'Chụp Ảnh AI (CatVTON · Cần Setup)'}
                  </span>
                </button>
              </div>
            );
          })()}

          {isCameraActive && (
            <div className="vfit-ar-guide-banner">
              <span>💡</span>
              <span>
                {!isShoulderLocked ? 'Quay mặt về camera và giữ cả hai vai trong khung hình.' : alignmentStatus === 'aligning'
                  ? 'Đứng/ngồi vào giữa vòng oval để gương tự khóa tỷ lệ chuẩn, sau đó áo sẽ tự mặc lên người!'
                  : framingHint
                    ? framingHint
                    : `Đang mặc: ${(selectedOuterwear ?? (selectedGarment.id ? selectedGarment : null))?.name ?? 'Chưa chọn áo'}${tryOnMode === 'full' ? ` + ${selectedPants.name}` : ''} • Đổi mẫu ở Tủ Đồ bên phải!`}
              </span>
            </div>
          )}
        </div>

        {/* Sidebar Controls */}
        <div className="vfit-ar-sidebar">
          {textureError && <p role="status">{textureError}</p>}
          {vtonError && (
            <div className="vfit-ar-panel-card vfit-ar-ai-alert" role="status">
              <h3 className="vfit-ar-panel-title">
                <span>⚡</span> AI Photo Try-On (CatVTON)
              </h3>
              <p style={{ margin: 0, fontSize: '0.78rem', color: '#fde68a' }}>{vtonError}</p>
              {vtonStatus && !vtonStatus.ready && (
                <div className="vfit-ar-setup-cmd-box">
                  <code>powershell -ExecutionPolicy Bypass -File {vtonStatus.setup_script}</code>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(`powershell -ExecutionPolicy Bypass -File ${vtonStatus.setup_script}`);
                      setCopiedSetupCmd(true);
                      window.setTimeout(() => setCopiedSetupCmd(false), 1800);
                    }}
                  >
                    {copiedSetupCmd ? 'Đã copy' : 'Copy'}
                  </button>
                </div>
              )}
            </div>
          )}
          {((!selectedGarment.imageUrl && selectedGarment.id) || (tryOnMode === 'full' && !selectedPants.imageUrl))
            && <p role="status">Trang phục từ Studio chưa có ảnh phù hợp để thử AR. Chọn mẫu hỗ trợ trong tủ đồ.</p>}
          <div className="vfit-ar-panel-card vfit-ar-fit-panel" aria-label="Fit theo hồ sơ cơ thể">
            <h3 className="vfit-ar-panel-title">
              <span>📏</span> Fit Theo Hồ Sơ Cơ Thể
            </h3>
            {([
              ...(selectedGarment.id ? [['top', selectedGarment] as const] : []),
              ...(selectedOuterwear ? [['outerwear', selectedOuterwear] as const] : []),
              ...(tryOnMode === 'full' ? [['bottom', selectedPants] as const] : []),
            ] as ['top' | 'outerwear' | 'bottom', ArGarment | ArPants][]).map(([slot, item]) => {
              const product = products.find(candidate => candidate.id === item.id);
              const studioItem = studioOutfit?.[slot];
              const studioFit = bodyId && bodyId === studioOutfit?.bodyId
                && studioItem?.id === item.id && studioItem.size === item.size ? studioItem.fit : null;
              const fit = liveFit[JSON.stringify([bodyId, item.id, item.size])] ?? studioFit;
              if (!product && studioItem?.id !== item.id) return null;
              const scoreLabel = fit?.fit_score == null
                ? 'Chưa đánh giá'
                : `${fit.fit_score}/100 · ${fit.fit_class}`;
              return (
                <div key={slot} className="vfit-ar-fit-item" data-product-id={item.id} data-size={item.size}>
                  <div className="vfit-ar-fit-item-info">
                    <div className="vfit-ar-fit-item-name">
                      {slot === 'outerwear' ? '🧥 ' : slot === 'bottom' ? '👖 ' : '👕 '}
                      {item.name}
                    </div>
                    <div className="vfit-ar-fit-item-meta">
                      {product?.material ?? studioItem?.material}
                    </div>
                    <div className={`vfit-ar-fit-score ${fit?.fit_score != null ? 'has-score' : ''}`}>
                      {scoreLabel}
                    </div>
                  </div>
                  <div className="vfit-ar-fit-item-actions">
                    {product?.sizes.length ? (
                      <select
                        id={`ar-fit-size-${slot}`}
                        name={`arFitSize_${slot}`}
                        className="vfit-ar-fit-select"
                        aria-label={slot === 'top' ? 'Cỡ áo' : slot === 'outerwear' ? 'Cỡ áo khoác' : 'Cỡ quần'}
                        value={item.size}
                        onChange={(event) => {
                          const size = event.target.value;
                          if (slot === 'top') {
                            const updated = { ...selectedGarment, size };
                            setSelectedGarment(updated);
                            syncMirrorToStudio(updated, selectedOuterwear, selectedPants);
                          } else if (slot === 'outerwear' && selectedOuterwear) {
                            const updated = { ...selectedOuterwear, size };
                            setSelectedOuterwear(updated);
                            syncMirrorToStudio(selectedGarment, updated, selectedPants);
                          } else {
                            const updated = { ...selectedPants, size };
                            setSelectedPants(updated);
                            syncMirrorToStudio(selectedGarment, selectedOuterwear, updated);
                          }
                        }}
                      >
                        {product.sizes.map((size) => <option key={size}>{size}</option>)}
                      </select>
                    ) : <span className="vfit-ar-fit-size-badge">{item.size}</span>}
                    {bodyId && product && !product.isCustom && item.size && (
                      <button
                        type="button"
                        className="vfit-ar-fit-eval-btn"
                        onClick={() => void evaluateSelection(item)}
                      >
                        Đánh giá Fit
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
            {fitNotice && <p className="vfit-ar-fit-note" role="status">{fitNotice}</p>}
            <p className="vfit-ar-fit-hint">
              Đổi size chỉ cập nhật đánh giá Fit AI — không làm biến dạng hình minh họa AR.
            </p>
          </div>
          <div className="vfit-ar-panel-card">
            <h3 className="vfit-ar-panel-title">
              <span>🎯</span> Chế Độ Gương AR
            </h3>
            <div className="vfit-ar-size-pills" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <button
                type="button"
                className={`vfit-ar-size-pill ${tryOnMode === 'shirt' ? 'active' : ''}`}
                onClick={() => handleSelectMode('shirt')}
              >
                👕 Chỉ Áo (Ngồi)
              </button>
              <button
                type="button"
                className={`vfit-ar-size-pill ${tryOnMode === 'full' ? 'active' : ''}`}
                onClick={() => handleSelectMode('full')}
              >
                🧍 Áo + Quần (Đứng)
              </button>
            </div>
          </div>

          <div className="vfit-ar-panel-card">
            <h3 className="vfit-ar-panel-title">
              <span>👕</span> Tủ Áo Trong ({garmentsList.length} Mẫu)
            </h3>
            <div className="vfit-ar-garment-grid">
              {garmentsList.map((g) => {
                const isSel = g.id === selectedGarment.id;
                return (
                  <div
                    key={g.id}
                    className={`vfit-ar-garment-card ${isSel ? 'selected' : ''}`}
                    onClick={() => handleSelectGarment(g)}
                  >
                    <div className="vfit-ar-garment-top">
                      <img src={g.imageUrl} alt={g.name} className="vfit-ar-garment-thumb" />
                      <span
                        style={{
                          fontSize: '0.62rem',
                          color: isSel ? '#00f0ff' : '#94a3b8',
                          fontWeight: 700,
                        }}
                      >
                        {g.tag}
                      </span>
                    </div>
                    <div className="vfit-ar-garment-name">{g.name}</div>
                    <div className="vfit-ar-garment-cat">{g.color}</div>
                  </div>
                );
              })}
            </div>
          </div>

          {outerwearList.length > 0 && (
            <div className="vfit-ar-panel-card">
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                <h3 className="vfit-ar-panel-title" style={{ margin: 0 }}>
                  <span>🧥</span> Áo Khoác ({outerwearList.length} Mẫu)
                </h3>
                {selectedOuterwear && (
                  <button
                    type="button"
                    className="vfit-ar-size-pill"
                    style={{ padding: '0.25rem 0.65rem', fontSize: '0.7rem', whiteSpace: 'nowrap', flexShrink: 0 }}
                    onClick={() => handleSelectOuterwear(null)}
                  >
                    Đổi về áo thun
                  </button>
                )}
              </div>
              <div className="vfit-ar-garment-grid">
                {outerwearList.map((g) => {
                  const isSel = selectedOuterwear?.id === g.id;
                  return (
                    <div
                      key={g.id}
                      className={`vfit-ar-garment-card ${isSel ? 'selected' : ''}`}
                      onClick={() => handleSelectOuterwear(isSel ? null : g)}
                    >
                      <div className="vfit-ar-garment-top">
                        <img src={g.imageUrl} alt={g.name} className="vfit-ar-garment-thumb" />
                        <span
                          style={{
                            fontSize: '0.62rem',
                            color: isSel ? '#00f0ff' : '#94a3b8',
                            fontWeight: 700,
                          }}
                        >
                          {isSel ? 'Đang khoác' : g.tag}
                        </span>
                      </div>
                      <div className="vfit-ar-garment-name">{g.name}</div>
                      <div className="vfit-ar-garment-cat">{g.color}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {tryOnMode === 'full' && (
            <div className="vfit-ar-panel-card">
              <h3 className="vfit-ar-panel-title">
                <span>👖</span> Tủ Quần ({pantsList.length} Mẫu)
              </h3>
              <div className="vfit-ar-garment-grid">
                {pantsList.map((p) => {
                  const isSel = p.id === selectedPants.id;
                  return (
                    <div
                      key={p.id}
                      className={`vfit-ar-garment-card ${isSel ? 'selected' : ''}`}
                      onClick={() => handleSelectPants(p)}
                    >
                      <div className="vfit-ar-garment-top">
                        <img src={p.imageUrl} alt={p.name} className="vfit-ar-garment-thumb" />
                        <span
                          style={{
                            fontSize: '0.62rem',
                            color: isSel ? '#00f0ff' : '#94a3b8',
                            fontWeight: 700,
                          }}
                        >
                          {p.tag}
                        </span>
                      </div>
                      <div className="vfit-ar-garment-name">{p.name}</div>
                      <div className="vfit-ar-garment-cat">{p.color}</div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Mirror Actions */}
          <div className="vfit-ar-panel-card">
            <h3 className="vfit-ar-panel-title">
              <span>🪞</span> Điều Khiển Gương
            </h3>

            <div className="vfit-ar-switch-row" style={{ marginTop: '0.1rem' }}>
              <span>Hiện Khung Xương & Tay</span>
              <input
                id="ar-show-skeleton"
                name="showSkeleton"
                type="checkbox"
                checked={showSkeleton}
                onChange={(e) => setShowSkeleton(e.target.checked)}
                style={{ accentColor: '#00f0ff', cursor: 'pointer', transform: 'scale(1.2)' }}
              />
            </div>

            <div className="vfit-ar-switch-row" style={{ marginTop: '0.2rem' }}>
              <span>👋 Giơ tay phải để đổi áo</span>
              <input
                id="ar-gesture-enabled"
                name="gestureEnabled"
                type="checkbox"
                checked={gestureEnabled}
                onChange={(e) => setGestureEnabled(e.target.checked)}
                style={{ accentColor: '#10b981', cursor: 'pointer', transform: 'scale(1.2)' }}
              />
            </div>

            <div className="vfit-ar-switch-row" style={{ marginTop: '0.2rem' }}>
              <span>⚡ Khóa nhanh (Auto-Lock)</span>
              <input
                id="ar-autolock-enabled"
                name="autoLockEnabled"
                type="checkbox"
                checked={autoLockEnabled}
                onChange={(e) => setAutoLockEnabled(e.target.checked)}
                style={{ accentColor: '#f59e0b', cursor: 'pointer', transform: 'scale(1.2)' }}
              />
            </div>

            {isCameraActive && alignmentStatus === 'locked' && (
              <button
                type="button"
                onClick={handleResetAlignment}
                style={{
                  background: 'rgba(0, 240, 255, 0.12)',
                  border: '1px solid rgba(0, 240, 255, 0.35)',
                  color: '#00f0ff',
                  borderRadius: '10px',
                  padding: '0.6rem',
                  fontWeight: 700,
                  fontSize: '0.82rem',
                  cursor: 'pointer',
                  marginTop: '0.35rem',
                }}
              >
                📐 Căn Lại Khung Sinh Trắc Học
              </button>
            )}

            {isCameraActive && (
              <button
                type="button"
                onClick={stopCamera}
                style={{
                  background: 'rgba(239, 68, 68, 0.15)',
                  border: '1px solid rgba(239, 68, 68, 0.4)',
                  color: '#ef4444',
                  borderRadius: '10px',
                  padding: '0.65rem',
                  fontWeight: 700,
                  fontSize: '0.84rem',
                  cursor: 'pointer',
                  marginTop: '0.45rem',
                }}
              >
                ✕ Tắt Camera AR
              </button>
            )}
          </div>
        </div>
      </div>

      {/* CatVTON AI Photo Result Modal */}
      {vtonResult && (
        <div
          className="vfit-ar-ai-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Kết quả chụp ảnh AI CatVTON"
          onClick={() => setVtonResult(null)}
        >
          <div className="vfit-ar-ai-modal" onClick={(e) => e.stopPropagation()}>
            <div className="vfit-ar-ai-modal-header">
              <div>
                <h2 style={{ margin: 0, fontSize: '1.15rem', color: '#00f0ff' }}>
                  ✨ Ảnh Thử Đồ AI (CatVTON) — {vtonResult.garmentName}
                </h2>
                <p style={{ margin: '0.25rem 0 0', fontSize: '0.78rem', color: '#94a3b8' }}>
                  Thời gian: {vtonResult.result.elapsed_sec}s · Độ phân giải {vtonResult.result.resolution[0]}×{vtonResult.result.resolution[1]} · {vtonResult.result.device} · License: {vtonStatus?.license || 'CC BY-NC-SA 4.0 (Non-Commercial Research)'}
                </p>
              </div>
              <button
                type="button"
                className="vfit-ar-modal-close"
                aria-label="Đóng"
                onClick={() => setVtonResult(null)}
              >
                ✕
              </button>
            </div>

            <div className="vfit-ar-ai-compare-grid">
              <div className="vfit-ar-ai-compare-card">
                <span>Sản Phẩm Đang Thử</span>
                <img
                  src={vtonResult.garmentImageUrl}
                  alt={vtonResult.garmentName}
                  style={{ background: '#f8fafc', padding: '0.5rem' }}
                />
              </div>
              <div className="vfit-ar-ai-compare-card">
                <span>Ảnh Camera Gốc</span>
                <img src={vtonResult.originalDataUrl} alt="Ảnh camera gốc" />
              </div>
              <div className="vfit-ar-ai-compare-card featured">
                <span>✨ Kết Quả AI CatVTON</span>
                <img src={vtonResult.result.image_data_url} alt="Kết quả thử đồ AI CatVTON" />
              </div>
            </div>

            <div className="vfit-ar-ai-modal-actions">
              <a
                href={vtonResult.result.image_data_url}
                download={`vfit-catvton-${Date.now()}.png`}
                className="vfit-ar-ai-capture-btn"
                style={{ textDecoration: 'none', padding: '0.55rem 1.2rem', fontSize: '0.84rem' }}
              >
                ⬇️ Tải Ảnh AI
              </a>
              <button
                type="button"
                className="vfit-ar-size-pill"
                style={{ padding: '0.55rem 1rem' }}
                onClick={() => setVtonResult(null)}
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
