/**
 * MediaPipe Pose Landmarker wrapper for real-time webcam pose detection.
 * Detects 33 human skeletal landmarks with GPU acceleration.
 */

export interface PoseLandmark {
  x: number; // Normalized [0, 1] across video width
  y: number; // Normalized [0, 1] across video height
  z: number; // Normalized depth relative to hips
  visibility?: number;
}

export interface PoseDetectionResult {
  landmarks: PoseLandmark[];
  worldLandmarks?: PoseLandmark[];
  timestampMs: number;
}

const MEDIAPIPE_ASSETS = `${import.meta.env.BASE_URL}ar-runtime`;

export class ArPoseTracker {
  private poseLandmarker: any = null;
  private isInitializing: boolean = false;
  lastInferenceMs = 0;
  private generation = 0;

  async init(): Promise<void> {
    if (this.poseLandmarker || this.isInitializing) return;
    this.isInitializing = true;
    const generation = this.generation;

    try {
      const visionModule = await import('@mediapipe/tasks-vision');

      const vision = await visionModule.FilesetResolver.forVisionTasks(
        `${MEDIAPIPE_ASSETS}/wasm`
      );

      const settings = {
        baseOptions: {
          modelAssetPath: `${MEDIAPIPE_ASSETS}/pose_landmarker_lite.task`,
        },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
        outputSegmentationMasks: false,
      } as const;
      let landmarker;
      try {
        landmarker = await visionModule.PoseLandmarker.createFromOptions(vision, {
          ...settings, baseOptions: {...settings.baseOptions, delegate: 'GPU'},
        });
      } catch {
        landmarker = await visionModule.PoseLandmarker.createFromOptions(vision, {
          ...settings, baseOptions: {...settings.baseOptions, delegate: 'CPU'},
        });
      }
      if (generation !== this.generation) landmarker.close();
      else this.poseLandmarker = landmarker;

      console.log('[ArPoseTracker] MediaPipe PoseLandmarker initialized.');
    } catch (err) {
      console.error('[ArPoseTracker] Failed to initialize MediaPipe PoseLandmarker:', err);
      throw err;
    } finally {
      this.isInitializing = false;
    }
  }

  isReady(): boolean {
    return this.poseLandmarker !== null;
  }

  detectForVideo(videoEl: HTMLVideoElement, timestampMs: number): PoseDetectionResult | null {
    if (!this.poseLandmarker || !videoEl || videoEl.readyState < 2) return null;

    // The page schedules one call per presented frame. Hold the rendered mesh
    // on loss, never feed a previous detection into filters or segmentation.
    const start = performance.now();
    try {
      const result = this.poseLandmarker.detectForVideo(videoEl, timestampMs);
      if (!result?.landmarks?.length) return null;
      return { landmarks: result.landmarks[0], worldLandmarks: result.worldLandmarks?.[0], timestampMs };
    } catch (err) {
      console.warn('[ArPoseTracker] Frame detection warning:', err);
      return null;
    } finally {
      this.lastInferenceMs = performance.now() - start;
    }
  }

  close(): void {
    this.generation++;
    this.lastInferenceMs = 0;
    if (this.poseLandmarker) {
      this.poseLandmarker.close();
      this.poseLandmarker = null;
    }
  }
}
