// Classic worker: tasks-vision 0.10 loads its WASM bootstrap with importScripts.
// The ESM bundle URL and model paths are supplied by the Vite application.
let segmenter;
let delegate;
let upgrade;
let slow = 0;

self.onmessage = async ({ data }) => {
  const { bitmap } = data;
  try {
    if (data.runtime) {
      const { FilesetResolver, ImageSegmenter } = await import(data.vision);
      const files = await FilesetResolver.forVisionTasks(data.runtime + '/wasm');
      const create = (device) => ImageSegmenter.createFromOptions(files, {
        baseOptions: {
          modelAssetPath: data.runtime + '/selfie_multiclass_256x256.tflite',
          delegate: device,
        },
        runningMode: 'VIDEO', outputCategoryMask: true, outputConfidenceMasks: false,
      });
      // Keep segmentation off the pose GPU by default. Try GPU if CPU cannot
      // deliver usable masks on this device, once, between jobs.
      delegate = 'CPU';
      segmenter = await create(delegate);
      upgrade = () => create('GPU');
      self.postMessage({ ready: delegate });
      return;
    }
    const start = performance.now();
    let width = 0, height = 0, buffer = data.buffer;
    // Window and worker have different time origins. Include transfer and queue time.
    if (performance.timeOrigin + start >= data.deadline) {
      self.postMessage({ buffer, ms: null }, buffer ? [buffer] : []);
      return;
    }
    segmenter.segmentForVideo(bitmap, data.time, ({ categoryMask }) => {
      if (!categoryMask || performance.timeOrigin + performance.now() >= data.deadline) return;
      width = categoryMask.width;
      height = categoryMask.height;
      const labels = categoryMask.getAsUint8Array();
      // MediaPipe owns labels only for the callback. Recycle the transfer buffer.
      if (buffer?.byteLength !== labels.length) buffer = new ArrayBuffer(labels.length);
      new Uint8Array(buffer).set(labels);
    });
    const ms = performance.now() - start;
    slow = ms > 90 ? slow + 1 : 0;
    const switching = !!upgrade && slow >= 3;
    self.postMessage({ width, height, buffer, ms, switching }, buffer ? [buffer] : []);
    if (switching) {
      try {
        const faster = await upgrade();
        segmenter.close();
        segmenter = faster;
        delegate = 'GPU';
      } catch {
        // Retain the existing CPU task on systems without worker GPU support.
      }
      upgrade = null;
      self.postMessage({ ready: delegate });
    }
  } catch (error) {
    self.postMessage({ error: String(error) });
  } finally {
    bitmap?.close();
  }
};
