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

export class ArPoseTracker {
  private poseLandmarker: any = null;
  private isInitializing: boolean = false;
  private lastVideoTime: number = -1;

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
        visionModule = await import(/* @vite-ignore */ 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest');
      }

      const vision = await visionModule.FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm'
      );

      this.poseLandmarker = await visionModule.PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
          delegate: 'GPU',
        },
        runningMode: 'VIDEO',
        numPoses: 1,
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
        minTrackingConfidence: 0.5,
        outputSegmentationMasks: true,
      });

      console.log('[ArPoseTracker] MediaPipe PoseLandmarker initialized on GPU successfully.');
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

    if (videoEl.currentTime !== this.lastVideoTime) {
      this.lastVideoTime = videoEl.currentTime;
      try {
        const result = this.poseLandmarker.detectForVideo(videoEl, timestampMs);
        if (result && result.landmarks && result.landmarks.length > 0) {
          return {
            landmarks: result.landmarks[0],
            worldLandmarks: result.worldLandmarks?.[0],
            segmentationMasks: result.segmentationMasks,
            timestampMs,
          };
        }
      } catch (err) {
        console.warn('[ArPoseTracker] Frame detection warning:', err);
      }
    }
    return null;
  }

  close(): void {
    if (this.poseLandmarker) {
      this.poseLandmarker.close();
      this.poseLandmarker = null;
    }
  }
}
