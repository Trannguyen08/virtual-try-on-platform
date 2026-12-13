import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { ArPoseTracker, PoseDetectionResult } from '../../utils/ar/poseTracker';
import { Landmark3DFilter } from '../../utils/ar/oneEuroFilter';
import {
  HandOcclusionPoint,
  compositeGarmentWithBodyMask,
  updateBodyCollarMask,
} from '../../utils/ar/bodyMaskCompositor';
import { DeformableClothMesh, GarmentAnchors, PantsOverlayMesh } from '../../utils/ar/clothWarpEngine';
import { AR_3D_GARMENTS, Garment3DEngine, Garment3DPreset } from '../../utils/ar/garment3DEngine';
import { solvePose3DForMirror } from '../../utils/ar/pose3DSolver';
import { readStudioArOutfit } from '../../utils/ar/studioOutfit';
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
}

export interface ArPants {
  id: string;
  name: string;
  color: string;
  tag: string;
  imageUrl: string;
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
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [fps, setFps] = useState(0);

  // Active Garment & Manual-Confirm Biometric Alignment Mode
  const [engineMode, setEngineMode] = useState<'3d-pro' | '2d-photo'>('3d-pro');
  const [tryOnMode, setTryOnMode] = useState<'shirt' | 'full'>('shirt');
  const [alignmentStatus, setAlignmentStatus] = useState<'aligning' | 'captured' | 'locked'>('aligning');
  const [alignHint, setAlignHint] = useState('Đưa khuôn mặt vào vòng oval và 2 vai vào khung');
  const [isPoseInFrame, setIsPoseInFrame] = useState(false);
  const [gestureEnabled, setGestureEnabled] = useState(true);
  const [gestureNotice, setGestureNotice] = useState<string | null>(null);

  const [studioOutfit] = useState(readStudioArOutfit);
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
  const leftShFilterRef = useRef<Landmark3DFilter>(new Landmark3DFilter(0.45, 0.015));
  const rightShFilterRef = useRef<Landmark3DFilter>(new Landmark3DFilter(0.45, 0.015));
  const leftElbowFilterRef = useRef<Landmark3DFilter>(new Landmark3DFilter(1.2, 0.15));
  const rightElbowFilterRef = useRef<Landmark3DFilter>(new Landmark3DFilter(1.2, 0.15));
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hasValidMaskRef = useRef<boolean>(false);

  const animFrameIdRef = useRef<number | null>(null);
  const lastFpsTimeRef = useRef<number>(performance.now());
  const frameCountRef = useRef<number>(0);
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
      const garment: ArGarment = {...top, tag: `Size ${top.size} · Studio`, anchors: {
        collarDip: [.5, .16], shoulderLeft: [.29,.19], shoulderRight: [.71,.19],
        torsoLeftX: .26, torsoRightX: .74, armpitY: .43,
        restSleeveAngleDeg: top.category === 't_shirt' ? 18 : 35,
      }};
      setGarmentsList([garment, ...AR_GARMENTS.filter(sample => sample.id !== garment.id)]);
      setSelectedGarment(garment);
    }
    if (bottom) {
      const pants: ArPants = {...bottom, tag: `Size ${bottom.size} · Studio`};
      setPantsList([pants, ...AR_PANTS.filter(sample => sample.id !== pants.id)]);
      setSelectedPants(pants);
      setTryOnMode('full');
    }
    if (top || bottom) setEngineMode('2d-photo');
  }, [studioOutfit]);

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
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    rendererRef.current = renderer;

    const engine3D = new Garment3DEngine(scene);
    garment3DRef.current = engine3D;
    void engine3D.init(selected3DPreset);

    const cloth = new DeformableClothMesh();
    scene.add(cloth.group);
    clothMeshRef.current = cloth;
    void cloth.setGarmentTexture(selectedGarment.imageUrl, selectedGarment.anchors);

    const pants = new PantsOverlayMesh();
    scene.add(pants.mesh);
    pantsMeshRef.current = pants;
    void pants.setPantsTexture(selectedPants.imageUrl);

    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 32;
    sampleCanvas.height = 18;
    lightSampleCanvasRef.current = sampleCanvas;

    const handleResize = () => {
      if (!canvasRef.current || !rendererRef.current || !cameraRef.current) return;
      const w = canvasRef.current.clientWidth;
      const h = canvasRef.current.clientHeight;
      if (!w || !h) return;
      cameraRef.current.aspect = w / h;
      cameraRef.current.updateProjectionMatrix();
      rendererRef.current.setSize(w, h);
    };

    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('resize', handleResize);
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
      void clothMeshRef.current.setGarmentTexture(selectedGarment.imageUrl, selectedGarment.anchors);
    }
  }, [selectedGarment]);

  useEffect(() => {
    if (pantsMeshRef.current) {
      void pantsMeshRef.current.setPantsTexture(selectedPants.imageUrl);
    }
  }, [selectedPants]);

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
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280 },
          height: { ideal: 720 },
          facingMode: 'user',
        },
        audio: false,
      });

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.onloadedmetadata = () => {
          videoRef.current?.play();
          alignmentStatusRef.current = 'aligning';
          setAlignmentStatus('aligning');
          setIsPoseInFrame(false);
          setIsCameraActive(true);
        };
      }
      await trackerRef.current.init();
    } catch (err) {
      console.error('[ArLiveTryOn] Cannot access camera:', err);
      alert('Không thể mở Camera. Vui lòng cấp quyền truy cập Camera trên trình duyệt nhé!');
    }
  };

  const stopCamera = () => {
    if (videoRef.current && videoRef.current.srcObject) {
      const stream = videoRef.current.srcObject as MediaStream;
      stream.getTracks().forEach((track) => track.stop());
      videoRef.current.srcObject = null;
    }
    setIsCameraActive(false);
    if (clothMeshRef.current) clothMeshRef.current.setVisible(false);
    if (pantsMeshRef.current) pantsMeshRef.current.mesh.visible = false;
    isShoulderLockedRef.current = false;
    hasValidMaskRef.current = false;
    alignmentStatusRef.current = 'aligning';
    setAlignmentStatus('aligning');
    setIsPoseInFrame(false);
    setIsShoulderLocked(false);
    if (compositeCanvasRef.current) {
      const compCtx = compositeCanvasRef.current.getContext('2d');
      if (compCtx) compCtx.clearRect(0, 0, compositeCanvasRef.current.width, compositeCanvasRef.current.height);
    }
  };

  // Real-time 2.5D Photorealistic Cloth Warping + Biometric Alignment Lock
  useEffect(() => {
    if (!isCameraActive) return;

    let isMounted = true;
    const renderLoop = () => {
      if (!isMounted) return;

      const now = performance.now();
      frameCountRef.current++;
      loopTickRef.current++;
      if (now - lastFpsTimeRef.current >= 1000) {
        setFps(frameCountRef.current);
        frameCountRef.current = 0;
        lastFpsTimeRef.current = now;
      }

      const video = videoRef.current;
      const camera = cameraRef.current;
      const renderer = rendererRef.current;
      const scene = sceneRef.current;
      const cloth = clothMeshRef.current;
      const pants = pantsMeshRef.current;
      const skeletonCanvas = skeletonCanvasRef.current;

      if (video && video.readyState >= 2 && camera && renderer && scene && cloth) {
        if (loopTickRef.current % 6 === 0 && lightSampleCanvasRef.current) {
          const sCtx = lightSampleCanvasRef.current.getContext('2d', { willReadFrequently: true });
          if (sCtx) {
            cloth.updateLightingFromVideo(sCtx, video);
            garment3DRef.current?.updateRoomLighting(sCtx, video);
          }
        }

        const detection: PoseDetectionResult | null = trackerRef.current.detectForVideo(video, now);

        const skCtx = skeletonCanvas?.getContext('2d');
        if (skeletonCanvas && skCtx) {
          skCtx.clearRect(0, 0, skeletonCanvas.width, skeletonCanvas.height);
        }

        const handPoints: HandOcclusionPoint[] = [];
        let activeShSpan = 0.38;

        if (detection && detection.landmarks && detection.landmarks.length >= 13) {
          const lm = detection.landmarks;
          const leftShoulder = lm[11];
          const rightShoulder = lm[12];
          const nose = lm[0];
          const visL = leftShoulder.visibility ?? 1.0;
          const visR = rightShoulder.visibility ?? 1.0;

          const shoulderSpan = Math.hypot(leftShoulder.x-rightShoulder.x, leftShoulder.y-rightShoulder.y);
          activeShSpan = shoulderSpan;
          const segmentation = detection.segmentationMasks?.[0];
          if (segmentation) {
            maskCanvasRef.current ??= document.createElement('canvas');
            hasValidMaskRef.current = updateBodyCollarMask(maskCanvasRef.current, segmentation, {
              shoulderSpan, midX: (leftShoulder.x+rightShoulder.x)/2,
              midY: (leftShoulder.y+rightShoulder.y)/2, noseY: nose?.y ?? 0,
            });
          }
          const torsoDepth = (leftShoulder.z+rightShoulder.z)/2;
          for (const [elbowIndex, wristIndex] of [[13,15],[14,16]]) {
            const elbow = lm[elbowIndex];
            const wrist = lm[wristIndex];
            if (wrist && (wrist.visibility ?? 0) > .6 && wrist.z < torsoDepth-.05) {
              handPoints.push({ x: wrist.x, y: wrist.y,
                elbow: elbow && (elbow.visibility ?? 0) > .55 && elbow.z < torsoDepth-.05 ? elbow : undefined });
            }
          }
          const sideTurn = Math.abs(leftShoulder.z-rightShoulder.z) / Math.max(.08, shoulderSpan);
          const alreadyTracked = isShoulderLockedRef.current;
          const frontView = Math.min(visL,visR) > (alreadyTracked ? .29 : .40)
            && shoulderSpan > (alreadyTracked ? .07 : .09)
            && sideTurn < (alreadyTracked ? .98 : .82);
          if (frontView) {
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
                const hipsVisible = Boolean(hipL && hipR && (hipL.visibility ?? 0) > 0.3 && (hipR.visibility ?? 0) > 0.3);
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

              const showTop = !studioOutfit || !!studioOutfit.top || selectedGarment.id !== AR_GARMENTS[0].id;
              if (!showTop) {
                cloth.setVisible(false);
                garment3DRef.current?.setVisible(false);
              } else if (engineMode === '3d-pro' && garment3DRef.current) {
                cloth.setVisible(false);
                const pose3d = solvePose3DForMirror(lm, detection.worldLandmarks, 45, 3.2);
                garment3DRef.current.updateFromPose(pose3d, dtSec);
              } else {
                garment3DRef.current?.setVisible(false);
                const rawSL = {
                  x: (1.0 - leftShoulder.x - 0.5) * 2 * halfW,
                  y: -(leftShoulder.y - 0.5) * 2 * halfH,
                  z: 0,
                };
                const rawSR = {
                  x: (1.0 - rightShoulder.x - 0.5) * 2 * halfW,
                  y: -(rightShoulder.y - 0.5) * 2 * halfH,
                  z: 0,
                };

                const sLeft = leftShFilterRef.current.filter(rawSL, now);
                const sRight = rightShFilterRef.current.filter(rawSR, now);

                cloth.updateWarp(
                  {
                    sLeft,
                    sRight,
                    elbowLeft: null,
                    elbowRight: null,
                    offsetY: CALIBRATED_OFFSET_Y * halfH,
                    scaleMultiplier: CALIBRATED_SCALE,
                    sizeMultiplier: 1.0,
                  },
                  selectedGarment.anchors
                );
              }

              // Hands-free gesture: raise right wrist above shoulder for 700ms to cycle next garment
              if (gestureEnabled && lm[16] && (lm[16].visibility ?? 0) > 0.45) {
                const wristRaised = lm[16].y < rightShoulder.y - 0.08;
                if (wristRaised && now - lastGestureTriggerRef.current > 2000) {
                  if (gestureHoldStartRef.current === 0) {
                    gestureHoldStartRef.current = now;
                  } else if (now - gestureHoldStartRef.current >= 700) {
                    lastGestureTriggerRef.current = now;
                    gestureHoldStartRef.current = 0;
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
                        const idx = AR_GARMENTS.findIndex((g) => g.id === prev.id);
                        const next = AR_GARMENTS[(idx + 1) % AR_GARMENTS.length];
                        setGestureNotice(`👋 Cử chỉ tay: Đã đổi sang ${next.name}`);
                        setTimeout(() => setGestureNotice(null), 2200);
                        return next;
                      });
                    }
                  }
                } else {
                  gestureHoldStartRef.current = 0;
                }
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
                  const ankleY =
                    lm[27] && (lm[27].visibility ?? 0) > 0.3 ? -(lm[27].y - 0.5) * 2 * halfH : null;
                  pants.updateFromHips(hL, hR, ankleY);
                } else {
                  pants.mesh.visible = false;
                }
              }

              if (!hasCommentedRef.current) {
                hasCommentedRef.current = true;
                const assessed = studioOutfit?.top;
                if (assessed?.id === selectedGarment.id && assessed.fit?.fit_score != null) window.dispatchEvent(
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
          } else {
            cloth.setVisible(false);
            garment3DRef.current?.setVisible(false);
            if (pants) pants.mesh.visible = false;
            if (isShoulderLockedRef.current) {
              isShoulderLockedRef.current = false;
              setIsShoulderLocked(false);
                setAlignHint('Quay mặt về camera để nhìn rõ cả hai vai.');
            }
          }
        } else {
          cloth.setVisible(false);
          garment3DRef.current?.setVisible(false);
          if (pants) pants.mesh.visible = false;
          if (isShoulderLockedRef.current) {
            isShoulderLockedRef.current = false;
            setIsShoulderLocked(false);
          }
        }

        renderer.render(scene, camera);

        if (compositeCanvasRef.current && canvasRef.current) {
          compositeGarmentWithBodyMask(
            compositeCanvasRef.current,
            canvasRef.current,
            maskCanvasRef.current,
            hasValidMaskRef.current,
            cloth.group.visible || Boolean(garment3DRef.current?.rootGroup.visible) || Boolean(pants?.mesh.visible),
            video,
            handPoints,
            activeShSpan
          );
        }
      }

      animFrameIdRef.current = requestAnimationFrame(renderLoop);
    };

    animFrameIdRef.current = requestAnimationFrame(renderLoop);
    return () => {
      isMounted = false;
      if (animFrameIdRef.current) cancelAnimationFrame(animFrameIdRef.current);
    };
  }, [isCameraActive, engineMode, tryOnMode, showSkeleton, gestureEnabled, selectedGarment, selectedPants, studioOutfit]);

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
          <div className="vfit-ar-badge fps">
            <span>⚡ {fps} FPS</span>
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
              className="vfit-ar-three-canvas vfit-ar-cloth-contact"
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
              >
                <span>📷</span>
                <span>Bật Camera AR Ngay</span>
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
          {engineMode === '2d-photo' && studioOutfit && (
            <div className="vfit-ar-panel-card" aria-label="Fit từ Outfit Studio">
              <h3 className="vfit-ar-panel-title">Fit từ Outfit Studio</h3>
              {[studioOutfit.top, studioOutfit.bottom].filter(item => item && (
                item.id === selectedGarment.id || (tryOnMode === 'full' && item.id === selectedPants.id)
              )).map(item => item && (
                <div key={item.id} className="vfit-ar-switch-row" data-product-id={item.id} data-size={item.size}>
                  <span>{item.name} · Size {item.size}<br />{item.material}</span>
                  <span>{item.fit?.fit_score == null ? 'Chưa có đánh giá'
                    : `${item.fit.fit_score}/100 · ${item.fit.fit_class}`}</span>
                </div>
              ))}
              <p>Ảnh AR đi theo tư thế nhìn thẳng camera. Điểm Fit dùng số đo từ Outfit Studio.</p>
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
                🧊 3D Pro (VIP)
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
