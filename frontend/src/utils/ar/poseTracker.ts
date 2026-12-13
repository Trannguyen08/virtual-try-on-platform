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
  segmentationMasks?: any[];
  timestampMs: number;
}

const VISION_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.17';

export class ArPoseTracker {
  private poseLandmarker: any = null;
  private isInitializing: boolean = false;
  private lastVideoTime: number = -1;
  private lastPose: PoseDetectionResult | null = null;

  async init(): Promise<void> {
    if (this.poseLandmarker || this.isInitializing) return;
    this.isInitializing = true;

    try {
      let visionModule: any;
      try {
        visionModule = await import('@mediapipe/tasks-vision');
      } catch {
        // Fallback to CDN ESM import if local npm package is not yet compiled
        // @ts-ignore
        visionModule = await import(/* @vite-ignore */ VISION_CDN);
      }

      const vision = await visionModule.FilesetResolver.forVisionTasks(
        `${VISION_CDN}/wasm`
      );

      const settings = {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
        },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
        outputSegmentationMasks: true,
      };
      try {
        this.poseLandmarker = await visionModule.PoseLandmarker.createFromOptions(vision, {
          ...settings, baseOptions: {...settings.baseOptions, delegate: 'GPU'},
        });
      } catch {
        this.poseLandmarker = await visionModule.PoseLandmarker.createFromOptions(vision, {
          ...settings, baseOptions: {...settings.baseOptions, delegate: 'CPU'},
        });
      }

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

    const recent = () => this.lastPose && timestampMs - this.lastPose.timestampMs <= 120;
    if (videoEl.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = videoEl.currentTime;
      try {
        const result = this.poseLandmarker.detectForVideo(videoEl, timestampMs);
        if (result && result.landmarks && result.landmarks.length > 0) {
          const detection = {
            landmarks: result.landmarks[0],
            worldLandmarks: result.worldLandmarks?.[0],
            segmentationMasks: result.segmentationMasks,
            timestampMs,
          };
          // Display frames may run faster than the source camera. Reuse only
          // pose values, as segmentation masks are released after processing.
          this.lastPose = { ...detection, segmentationMasks: undefined };
          return detection;
        }
        result?.segmentationMasks?.forEach((mask: { close: () => void }) => mask.close());
      } catch (err) {
        console.warn('[ArPoseTracker] Frame detection warning:', err);
      }
    }
    return recent() ? this.lastPose : null;
  }

  close(): void {
    this.lastPose = null;
    this.lastVideoTime = -1;
    if (this.poseLandmarker) {
      this.poseLandmarker.close();
      this.poseLandmarker = null;
    }
  }
}
