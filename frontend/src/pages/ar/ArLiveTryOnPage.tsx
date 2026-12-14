import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ArPoseTracker, PoseDetectionResult } from '../../utils/ar/poseTracker';
import { Landmark3DFilter } from '../../utils/ar/oneEuroFilter';
import { compositeGarmentWithBodyMask } from '../../utils/ar/bodyMaskCompositor';
import { ForegroundOcclusion, type ShirtBounds } from '../../utils/ar/foregroundOcclusion';
import { DeformableClothMesh, GarmentAnchors, PantsOverlayMesh } from '../../utils/ar/clothWarpEngine';
import { AR_3D_GARMENTS, Garment3DEngine, Garment3DPreset } from '../../utils/ar/garment3DEngine';
import { solvePose3DForMirror } from '../../utils/ar/pose3DSolver';
import { readStudioArOutfit } from '../../utils/ar/studioOutfit';
import { AR_TOP_TEMPLATES, AR_PANTS_TEMPLATES, catalogCutout, visualSizeScale } from '../../utils/ar/productTemplates';
import { useGarmentProducts } from '../../hooks/useGarmentProducts';
import { evaluateProductFit, type ProductFit } from '../../api/productFitApi';
import { bodyBuilderApi } from '../../api/bodyBuilderApi';
import '../../styles/arTryon.css';

export interface ArGarment {
  id: string;
  name: string;
  category: string;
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
  color: string;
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
  const [engineMode, setEngineMode] = useState<'3d-pro' | '2d-photo'>('2d-photo');
  const [tryOnMode, setTryOnMode] = useState<'shirt' | 'full'>('shirt');
  const [alignmentStatus, setAlignmentStatus] = useState<'aligning' | 'captured' | 'locked'>('aligning');
  const [alignHint, setAlignHint] = useState('Đưa khuôn mặt vào vòng oval và 2 vai vào khung');
  const [isPoseInFrame, setIsPoseInFrame] = useState(false);
  const [gestureEnabled, setGestureEnabled] = useState(true);
  const [gestureNotice, setGestureNotice] = useState<string | null>(null);

  const [studioOutfit] = useState(readStudioArOutfit);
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
  const [pantsList, setPantsList] = useState<ArPants[]>(AR_PANTS);
  const [selectedGarment, setSelectedGarment] = useState<ArGarment>(AR_GARMENTS[0]);
  const [selected3DPreset, setSelected3DPreset] = useState<Garment3DPreset>(AR_3D_GARMENTS[0]);
  const [selectedPants, setSelectedPants] = useState<ArPants>(AR_PANTS[0]);
  const [isShoulderLocked, setIsShoulderLocked] = useState(false);

  // Hardcoded calibrated mirror parameters per mode (full live shoulder follow)
  const zoomLevel = tryOnMode === 'shirt' ? 0.76 : 0.66;
  const CALIBRATED_OFFSET_Y = -0.03;
  const CALIBRATED_SCALE = 1.06;

  // Three.js & 3D Pro / 2.5D Engine refs
  const sceneRef = useRef<THREE.Scene | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const garment3DRef = useRef<Garment3DEngine | null>(null);
  const clothMeshRef = useRef<DeformableClothMesh | null>(null);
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
  const cameraRequest = useRef(0);
  const [cameraAspect, setCameraAspect] = useState(16 / 9);
  const [trackingStats, setTrackingStats] = useState('');
  const [timingDetails, setTimingDetails] = useState('');
  const [textureError, setTextureError] = useState('');
  const foregroundOcclusionRef = useRef(new ForegroundOcclusion());
  const chestToShoulder = useRef<number | undefined>(undefined);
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
  const lastFrameTimeRef = useRef<number>(performance.now());
  const gestureHoldStartRef = useRef<number>(0);
  const lastGestureTriggerRef = useRef<number>(0);

  // A Studio outfit keeps the original catalog identity and assessment.
  useEffect(() => {
    const { top, bottom } = studioOutfit ?? {};
    if (top) {
      const anchors = AR_TOP_TEMPLATES[top.id];
      const garment: ArGarment = {...top, imageUrl: anchors ? catalogCutout(top.id) : '',
        tag: anchors ? `Size ${top.size} · Studio` : 'Chưa có mẫu AR',
        anchors: anchors ?? AR_GARMENTS[0].anchors};
      setSelectedGarment(garment);
    } else if (bottom) {
      setSelectedGarment({ ...AR_GARMENTS[0], id: '', name: 'Chưa chọn áo', imageUrl: '' });
    }
    if (bottom) {
      const supported = AR_PANTS_TEMPLATES.includes(bottom.id);
      const pants: ArPants = {...bottom, imageUrl: supported ? catalogCutout(bottom.id) : '',
        tag: supported ? `Size ${bottom.size} · Studio` : 'Chưa có mẫu AR'};
      setSelectedPants(pants);
      setTryOnMode('full');
    }
    if (top || bottom) setEngineMode('2d-photo');
  }, [studioOutfit]);

  useEffect(() => {
    const onBodyChange = (event: StorageEvent) => {
      if (event.key === 'tryon.mpfb.body_id' || event.key === null) setBodyId(event.newValue);
    };
    window.addEventListener('storage', onBodyChange);
    return () => window.removeEventListener('storage', onBodyChange);
  }, []);

  useEffect(() => {
    setLiveFit({});
    setFitNotice('');
    return () => fitRequest.current?.abort();
  }, [bodyId, selectedGarment.id, selectedGarment.size, selectedPants.id, selectedPants.size, tryOnMode, engineMode]);

  const evaluateSelection = async (item: ArGarment | ArPants) => {
    if (!bodyId || !item.size) return;
    fitRequest.current?.abort();
    const controller = new AbortController();
    fitRequest.current = controller;
    setFitNotice('Đang đánh giá theo hồ sơ cơ thể…');
    try {
      const fit = await evaluateProductFit(bodyId, item.id, item.size, controller.signal, {}, 'regular');
      if (!controller.signal.aborted) {
        setLiveFit(previous => ({ ...previous, [JSON.stringify([bodyId, item.id, item.size])]: fit }));
        setFitNotice(fit.fit_score == null ? 'Hồ sơ cơ thể chưa đủ dữ liệu để đánh giá.' : '');
      }
    } catch {
      if (!controller.signal.aborted) setFitNotice('Chưa đánh giá được. Kiểm tra hồ sơ cơ thể trong Outfit Studio.');
    }
  };

  useEffect(() => {
    const tops = products.flatMap((product): ArGarment[] => {
      const anchors = AR_TOP_TEMPLATES[product.id];
      if (!anchors) return [];
      const transferred = studioOutfit?.top?.id === product.id ? studioOutfit.top : null;
      return [{ ...product, imageUrl: catalogCutout(product.id), anchors,
        color: product.colors[0]?.name ?? '', hexColor: product.colors[0]?.hex ?? '#fff',
        size: transferred?.size ?? (product.sizes.includes('M') ? 'M' : product.sizes[0]),
        tag: 'Catalog' }];
    });
    const bottoms = products.flatMap((product): ArPants[] => {
      if (!AR_PANTS_TEMPLATES.includes(product.id)) return [];
      const transferred = studioOutfit?.bottom?.id === product.id ? studioOutfit.bottom : null;
      return [{ ...product, imageUrl: catalogCutout(product.id),
        color: product.colors[0]?.name ?? '', tag: 'Catalog',
        size: transferred?.size ?? (product.sizes.includes('M') ? 'M' : product.sizes[0]) }];
    });
    setGarmentsList(tops.length ? tops : AR_GARMENTS);
    setPantsList(bottoms.length ? bottoms : AR_PANTS);
    if (tops.length && !studioOutfit?.top) setSelectedGarment(current =>
      AR_GARMENTS.some(sample => sample.id === current.id) ? tops[0] : current);
    if (bottoms.length && !studioOutfit?.bottom) setSelectedPants(current =>
      AR_PANTS.some(sample => sample.id === current.id) ? bottoms[0] : current);
  }, [products, studioOutfit]);

  // Initialize Three.js Scene with PerspectiveCamera + 3D Pro Engine + 2.5D Fallback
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
      preserveDrawingBuffer: true,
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

    const engine3D = new Garment3DEngine(scene);
    garment3DRef.current = engine3D;
    void engine3D.init(selected3DPreset);

    const cloth = new DeformableClothMesh();
    scene.add(cloth.group);
    clothMeshRef.current = cloth;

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
      engine3D.dispose();
      cloth.dispose();
      pants.dispose();
      renderer.dispose();
      scene.clear();
    };
  }, []);

  // Swap 3D Pro preset or 2.5D garment texture instantaneously (0ms)
  useEffect(() => {
    if (garment3DRef.current) {
      garment3DRef.current.applyPreset(selected3DPreset);
    }
  }, [selected3DPreset]);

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

  const handleSelectGarment = (garment: ArGarment) => {
    setSelectedGarment(garment);
    hasCommentedRef.current = false;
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
      setCameraAspect(video.videoWidth / video.videoHeight || 16 / 9);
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
    gestureHoldStartRef.current = 0;
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach((track) => track.stop());
      videoRef.current.srcObject = null;
    }
    setIsCameraActive(false);
    if (clothMeshRef.current) clothMeshRef.current.setVisible(false);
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
    if (!isCameraActive) return;
    const occlusion = foregroundOcclusionRef.current;
    void occlusion.init(tryOnMode === 'shirt' && engineMode === '2d-photo');
    return () => occlusion.close();
  }, [isCameraActive, tryOnMode, engineMode]);

  // Real-time 2.5D Photorealistic Cloth Warping + Biometric Alignment Lock
  useEffect(() => {
    if (!isCameraActive) return;

    let isMounted = true;
    foregroundOcclusionRef.current.invalidate();
    const source = videoRef.current;
    let frameId: number | undefined;
    let presentedFrames = -1;
    let cameraFrames = 0;
    const shirtOnly = tryOnMode === 'shirt' && engineMode === '2d-photo';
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
    const skeleton = skeletonCanvasRef.current;
    if (!showSkeleton && skeleton) skeleton.getContext('2d')?.clearRect(0, 0, skeleton.width, skeleton.height);
    const mean = (sum: number, count: number) => count ? (sum / count).toFixed(1) + ' ms' : '—';
    const renderLoop = () => {
      if (!isMounted) return;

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
      const pants = pantsMeshRef.current;
      const skeletonCanvas = skeletonCanvasRef.current;

      const frame = frameId === undefined ? video?.currentTime : presentedFrames;
      const fresh = frame != null && frame >= 0 && frame !== lastCameraFrame.current;
      if (fresh && video && video.readyState >= 2 && camera && renderer && scene && cloth) {
        lastCameraFrame.current = frame;
        loopTickRef.current++;
        if (engineMode === '3d-pro' && loopTickRef.current % 6 === 0 && lightSampleCanvasRef.current) {
          const sCtx = lightSampleCanvasRef.current.getContext('2d', { willReadFrequently: true });
          if (sCtx) {
            garment3DRef.current?.updateRoomLighting(sCtx, video);
          }
        }

        const detection: PoseDetectionResult | null = trackerRef.current.detectForVideo(video, now);
        attempts++;
        inferenceMs += trackerRef.current.lastInferenceMs;
        let accepted = false;
        let shirtBounds: ShirtBounds | undefined;

        const skCtx = showSkeleton ? skeletonCanvas?.getContext('2d') : null;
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
          const sideTurn = Math.abs(leftShoulder.z-rightShoulder.z) / Math.max(.08, shoulderSpan);
          const age = now - lastTrackedAt.current;
          const alreadyTracked = isShoulderLockedRef.current && now - lastPresentedPose.current < 300;
          const strongPair = Math.min(visL, visR) > .72;
          confidence += Math.min(visL, visR);
          // Keep acquisition strict. Once locked, require two consistent shoulders
          // when the face is briefly covered or a distant span is near the limit.
          const supported = alreadyTracked && strongPair && alignmentStatusRef.current === 'locked';
          const farFloor = Math.max(.055, 54 / video.videoWidth);
          const stableDistance = strongPair && shoulderSpan > farFloor && rightShoulder.x < leftShoulder.x
            && (nose?.visibility ?? 0) > .6 && sideTurn < .75;
          distantFrames = stableDistance ? Math.min(3, distantFrames + 1) : 0;
          const spanFloor = alreadyTracked ? .07 : .09;
          // At distance a few pixels of landmark jitter can cross the span gate.
          // Stabilize only the gate, never resize or filter the actual garment here.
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
            && Math.min(visL,visR) > (alreadyTracked ? .29 : .40)
            && (shoulderSpan > spanFloor || (supported && Math.max(gateSpan, shoulderSpan) > farFloor) || distantFrames >= 3)
            && turn < (alreadyTracked ? .98 : .82) && sideTurn < 1.4;
          if (frontView) {
            accepted = true;
            tracked++;
            turnRatio.current = turn;
            if (!alreadyTracked) jointFilters.current.clear();
            if (engineMode === '2d-photo' && detection.timestampMs === now) {
              const sample = lightSampleCanvasRef.current?.getContext('2d', { willReadFrequently: true });
              if (sample) cloth.updateLightingFromVideo(sample, video, leftShoulder, rightShoulder, now);
            }
            lastTrackedAt.current = detection.timestampMs;
            if (!isShoulderLockedRef.current) {
              isShoulderLockedRef.current = true;
              setIsShoulderLocked(true);
            }

            // Step 1: Manual Biometric Alignment Check (stays in 'aligning' / 'captured' until user confirms)
            if (alignmentStatusRef.current === 'aligning') {
              cloth.setVisible(false);
              garment3DRef.current?.setVisible(false);
              if (pants) pants.mesh.visible = false;

              const mirroredNoseX = nose ? 1.0 - nose.x : 0.5;
              const noseY = nose ? nose.y : 0.5;
              const midNormX = 1.0 - (leftShoulder.x + rightShoulder.x) * 0.5;
              const shSpanNorm = Math.hypot(rightShoulder.x - leftShoulder.x, rightShoulder.y - leftShoulder.y);

              let isAligned = false;
              if (tryOnMode === 'shirt') {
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
            } else if (alignmentStatusRef.current === 'captured') {
              cloth.setVisible(false);
              garment3DRef.current?.setVisible(false);
              if (pants) pants.mesh.visible = false;
            } else {
              // Step 2: Locked — Render 3D Pro (Kalidokit + Occluder + Cloth Physics) or 2.5D Photo Fallback
              const dtSec = Math.min(0.05, Math.max(0.001, (now - lastFrameTimeRef.current) / 1000));
              lastFrameTimeRef.current = now;

              const halfH = Math.tan(THREE.MathUtils.degToRad(45 * 0.5)) * 3.2;
              const halfW = halfH * camera.aspect;
              const joint = (index: number, minVisibility = .4) => {
                const point = lm[index];
                if (!point || (point.visibility ?? 0) < minVisibility || !Number.isFinite(point.x + point.y + point.z)) {
                  return null;
                }
                let filter = jointFilters.current.get(index);
                if (!filter) {
                  filter = new Landmark3DFilter(1.45, .16);
                  jointFilters.current.set(index, filter);
                }
                return filter.filter({ x: (.5 - point.x) * 2 * halfW,
                  y: (.5 - point.y) * 2 * halfH, z: point.z }, detection.timestampMs, shoulderSpan * 2 * halfW);
              };
              const hipLeft = joint(23), hipRight = joint(24);

              const showTop = engineMode === '3d-pro' || Boolean(selectedGarment.imageUrl)
                && (!studioOutfit?.bottom || !!studioOutfit.top || garmentsList.some(item => item.id === selectedGarment.id));
              if (!showTop) {
                cloth.setVisible(false);
                garment3DRef.current?.setVisible(false);
              } else if (engineMode === '3d-pro' && garment3DRef.current) {
                cloth.setVisible(false);
                const pose3d = solvePose3DForMirror(lm, detection.worldLandmarks, 45, 3.2);
                garment3DRef.current.updateFromPose(pose3d, dtSec);
              } else {
                garment3DRef.current?.setVisible(false);
                const sLeft = joint(11, .29);
                const sRight = joint(12, .29);

                if (!sLeft || !sRight) cloth.setVisible(false);
                else {
                  const measure = shirtOnly && !!selectedGarment.anchors.pattern;
                  const start = performance.now();
                  cloth.updateWarp(
                    {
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
                      scaleMultiplier: CALIBRATED_SCALE,
                      sizeMultiplier: visualSizeScale(selectedGarment.size),
                    },
                    selectedGarment.anchors, measure
                  );
                  warpMs += performance.now() - start;
                  warps++;
                  if (measure && cloth.group.visible) {
                    // All calibrated panels are at z=0. Undo the camera mirror once.
                    const b = cloth.panelBounds;
                    shirtBounds = {
                      left: .5 - b.maxX / (2 * halfW), right: .5 - b.minX / (2 * halfW),
                      top: .5 - b.maxY / (2 * halfH), bottom: .5 - b.minY / (2 * halfH),
                    };
                  }
                }
              }

              // Hands-free gesture: raise right wrist above shoulder for 700ms to cycle next garment
              if (gestureEnabled && lm[16] && (lm[16].visibility ?? 0) > 0.45) {
                const wristRaised = lm[16].y < rightShoulder.y - 0.08;
                if (!wristRaised) {
                  gestureHoldStartRef.current = 0;
                } else if (gestureHoldStartRef.current !== -1 && now - lastGestureTriggerRef.current > 2000) {
                  if (gestureHoldStartRef.current === 0) {
                    gestureHoldStartRef.current = now;
                  } else if (now - gestureHoldStartRef.current >= 700) {
                    lastGestureTriggerRef.current = now;
                    // A held arm is one gesture. Require lowering before another swap.
                    gestureHoldStartRef.current = -1;
                    if (engineMode === '3d-pro') {
                      setSelected3DPreset((prev) => {
                        const idx = AR_3D_GARMENTS.findIndex((g) => g.id === prev.id);
                        const next = AR_3D_GARMENTS[(idx + 1) % AR_3D_GARMENTS.length];
                        setGestureNotice(`👋 Cử chỉ tay: Đã đổi sang ${next.name}`);
                        setTimeout(() => setGestureNotice(null), 2200);
                        return next;
                      });
                    } else {
                      setSelectedGarment((prev) => {
                        const idx = garmentsList.findIndex((g) => g.id === prev.id);
                        const next = garmentsList[(idx + 1) % garmentsList.length];
                        setGestureNotice(`👋 Cử chỉ tay: Đã đổi sang ${next.name}`);
                        setTimeout(() => setGestureNotice(null), 2200);
                        return next;
                      });
                    }
                  }
                }
              } else if (gestureHoldStartRef.current > 0) {
                gestureHoldStartRef.current = 0;
              }

              if (pants) {
                if (
                  tryOnMode === 'full' &&
                  lm[23] &&
                  lm[24] &&
                  (lm[23].visibility ?? 0) > 0.3 &&
                  (lm[24].visibility ?? 0) > 0.3
                ) {
                  const hL = {
                    x: (1.0 - lm[23].x - 0.5) * 2 * halfW,
                    y: -(lm[23].y - 0.5) * 2 * halfH,
                  };
                  const hR = {
                    x: (1.0 - lm[24].x - 0.5) * 2 * halfW,
                    y: -(lm[24].y - 0.5) * 2 * halfH,
                  };
                  const kneeL = joint(25), kneeR = joint(26);
                  const ankleL = joint(27), ankleR = joint(28);
                  if (kneeL && kneeR && ankleL && ankleR && selectedPants.imageUrl) {
                    pants.updateFromHips(hipLeft ?? hL, hipRight ?? hR, (ankleL.y + ankleR.y) / 2,
                      AR_PANTS_TEMPLATES.includes(selectedPants.id)
                        ? [{ knee: kneeL, ankle: ankleL }, { knee: kneeR, ankle: ankleR }] : undefined,
                      visualSizeScale(selectedPants.size));
                  } else pants.mesh.visible = false;
                } else {
                  pants.mesh.visible = false;
                }
              }

              if (!hasCommentedRef.current) {
                hasCommentedRef.current = true;
                const assessed = studioOutfit?.top;
                if (bodyId && studioOutfit?.bodyId === bodyId && engineMode === '2d-photo'
                  && assessed?.id === selectedGarment.id && assessed.size === selectedGarment.size
                  && assessed.fit?.fit_score != null) window.dispatchEvent(
                  new CustomEvent('vfit:shimeji-auto-comment', {
                    detail: {
                      productName: selectedGarment.name,
                      size: assessed.size,
                      overallScore: assessed.fit.fit_score,
                      goodZones: Object.entries(assessed.fit.regions ?? {}).flatMap(([region, result]) => result.label === 'Good' ? [region] : []),
                    },
                  })
                );
              }
            }

            if (showSkeleton && skeletonCanvas && skCtx) {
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
        const garmentVisible = cloth.group.visible || Boolean(garment3DRef.current?.rootGroup.visible)
          || Boolean(pants?.mesh.visible);
        // On a missed detection retain the last clean WebGL layer, never the hand cutout.
        if (accepted) {
          const start = performance.now();
          renderer.render(scene, camera);
          drawMs += performance.now() - start;
          renders++;
        }
        if (!accepted || !garmentVisible) foregroundOcclusionRef.current.invalidate();
        if (out && layer && (accepted || maskDeadline.current > -Infinity)) {
          const occlusion = foregroundOcclusionRef.current;
          const foregroundMask = accepted && garmentVisible
            ? occlusion.getMask(video, detection?.landmarks, now, presentedAt || now,
              engineMode === '2d-photo' && cloth.group.visible && selectedGarment.anchors.pattern?.elbows
                ? () => cloth.cuffPlanes(camera) : undefined, shirtBounds)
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
          // Only a new accepted pose refreshes visibility. Inference and compositing
          // time must not make the frame we just finished appear partially transparent.
          if (accepted) lastPresentedPose.current = performance.now();
        }
      }

      // This watchdog also runs if the video stalls or drops below HAVE_CURRENT_DATA.
      const time = performance.now();
      const elapsed = time - lastPresentedPose.current;
      const output = compositeCanvasRef.current;
      if (output) {
        if (maskDeadline.current !== -Infinity && time >= maskDeadline.current && canvasRef.current) {
          compositeGarmentWithBodyMask(output, canvasRef.current, undefined, elapsed < 300);
          maskDeadline.current = -Infinity;
        }
        const visibility = elapsed < 300 ? 'visible' : 'hidden';
        if (output.style.visibility !== visibility) output.style.visibility = visibility;
      }
      if (elapsed >= 300 && isShoulderLockedRef.current) {
        cloth?.setVisible(false);
        garment3DRef.current?.setVisible(false);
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
  }, [isCameraActive, engineMode, tryOnMode, showSkeleton, gestureEnabled, selectedGarment, selectedPants, studioOutfit, garmentsList, bodyId]);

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
              width={1280}
              height={720}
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
              className={tryOnMode === 'shirt' && engineMode === '2d-photo'
                ? 'vfit-ar-three-canvas' : 'vfit-ar-three-canvas vfit-ar-cloth-contact'}
              width={1280}
              height={720}
              style={{
                display: isCameraActive ? 'block' : 'none',
              }}
            />

            <canvas
              ref={skeletonCanvasRef}
              className="vfit-ar-skeleton-canvas"
              width={1280}
              height={720}
              style={{
                display: showSkeleton && isCameraActive ? 'block' : 'none',
              }}
            />

            <canvas
              ref={alignCanvasRef}
              className="vfit-ar-three-canvas"
              width={1280}
              height={720}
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
                    ✨ {engineMode === '3d-pro' ? '3D Pro (Kalidokit + Occluder)' : 'Ảnh 2.5D'} •{' '}
                    {tryOnMode === 'shirt' ? 'Chỉ Áo' : 'Áo + Quần'}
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

          {isCameraActive && (
            <div className="vfit-ar-guide-banner">
              <span>💡</span>
              <span>
                {!isShoulderLocked ? 'Quay mặt về camera và giữ cả hai vai trong khung hình.' : alignmentStatus === 'aligning'
                  ? 'Đứng/ngồi vào giữa vòng oval để gương tự khóa tỷ lệ chuẩn, sau đó áo sẽ tự mặc lên người!'
                  : `Đang mặc: ${selectedGarment.name}${tryOnMode === 'full' ? ` + ${selectedPants.name}` : ''} • Đổi mẫu ở Tủ Đồ bên phải!`}
              </span>
            </div>
          )}
        </div>

        {/* Sidebar Controls */}
        <div className="vfit-ar-sidebar">
          {textureError && <p role="status">{textureError}</p>}
          {engineMode === '2d-photo' && ((!selectedGarment.imageUrl && selectedGarment.id) || (tryOnMode === 'full' && !selectedPants.imageUrl))
            && <p role="status">Trang phục từ Studio chưa có ảnh phù hợp để thử AR. Chọn mẫu hỗ trợ trong tủ đồ.</p>}
          {engineMode === '2d-photo' && (
            <div className="vfit-ar-panel-card" aria-label="Fit theo hồ sơ cơ thể">
              <h3 className="vfit-ar-panel-title">Fit theo hồ sơ cơ thể</h3>
              {([['top', selectedGarment], ...(tryOnMode === 'full' ? [['bottom', selectedPants]] : [])] as
                ['top' | 'bottom', ArGarment | ArPants][]).map(([slot, item]) => {
                const product = products.find(candidate => candidate.id === item.id);
                const studioItem = studioOutfit?.[slot];
                const studioFit = bodyId && bodyId === studioOutfit?.bodyId
                  && studioItem?.id === item.id && studioItem.size === item.size ? studioItem.fit : null;
                const fit = liveFit[JSON.stringify([bodyId, item.id, item.size])] ?? studioFit;
                if (!product && studioItem?.id !== item.id) return null;
                return <div key={slot} className="vfit-ar-switch-row" data-product-id={item.id} data-size={item.size}>
                  <span>{item.name}<br />{product?.material ?? studioItem?.material}</span>
                  <span>
                    {product?.sizes.length ? <select aria-label={slot === 'top' ? 'Cỡ áo' : 'Cỡ quần'}
                      value={item.size} onChange={event => {
                        const size = event.target.value;
                        if (slot === 'top') setSelectedGarment(current => ({ ...current, size }));
                        else setSelectedPants(current => ({ ...current, size }));
                      }}>{product.sizes.map(size => <option key={size}>{size}</option>)}</select> : item.size}
                    <br />{fit?.fit_score == null ? 'Chưa đánh giá' : `${fit.fit_score}/100 · ${fit.fit_class}`}
                    {bodyId && product && !product.isCustom && item.size && <button type="button"
                      onClick={() => void evaluateSelection(item)}>Đánh giá Fit</button>}
                  </span>
                </div>;
              })}
              {fitNotice && <p role="status">{fitNotice}</p>}
              <p>Camera theo dõi tư thế để hiển thị trang phục. Fit sử dụng số đo từ hồ sơ cơ thể.</p>
            </div>
          )}
          <div className="vfit-ar-panel-card">
            <h3 className="vfit-ar-panel-title">
              <span>⚡</span> Công Nghệ Hiển Thị AR
            </h3>
            <div className="vfit-ar-size-pills" style={{ gridTemplateColumns: '1fr 1fr' }}>
              <button
                type="button"
                className={`vfit-ar-size-pill ${engineMode === '3d-pro' ? 'active' : ''}`}
                onClick={() => setEngineMode('3d-pro')}
              >
                3D minh họa
              </button>
              <button
                type="button"
                className={`vfit-ar-size-pill ${engineMode === '2d-photo' ? 'active' : ''}`}
                onClick={() => setEngineMode('2d-photo')}
              >
                🎨 Ảnh Thật 2.5D
              </button>
            </div>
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
              <span>👕</span>{' '}
              {engineMode === '3d-pro'
                ? `Tủ Đồ 3D PBR (${AR_3D_GARMENTS.length} Mẫu)`
                : `Tủ Đồ Áo Thật (${garmentsList.length} Mẫu)`}
            </h3>
            <div className="vfit-ar-garment-grid">
              {engineMode === '3d-pro'
                ? AR_3D_GARMENTS.map((g) => {
                    const isSel = g.id === selected3DPreset.id;
                    return (
                      <div
                        key={g.id}
                        className={`vfit-ar-garment-card ${isSel ? 'selected' : ''}`}
                        onClick={() => setSelected3DPreset(g)}
                      >
                        <div className="vfit-ar-garment-top">
                          <img src={g.previewImage} alt={g.name} className="vfit-ar-garment-thumb" />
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
                  })
                : garmentsList.map((g) => {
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
                      onClick={() => setSelectedPants(p)}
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
                type="checkbox"
                checked={showSkeleton}
                onChange={(e) => setShowSkeleton(e.target.checked)}
                style={{ accentColor: '#00f0ff', cursor: 'pointer', transform: 'scale(1.2)' }}
              />
            </div>

            <div className="vfit-ar-switch-row" style={{ marginTop: '0.2rem' }}>
              <span>👋 Giơ tay phải để đổi áo</span>
              <input
                type="checkbox"
                checked={gestureEnabled}
                onChange={(e) => setGestureEnabled(e.target.checked)}
                style={{ accentColor: '#10b981', cursor: 'pointer', transform: 'scale(1.2)' }}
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
    </div>
  );
};
