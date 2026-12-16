// Runs Fur's photo model in the browser: one call per photo returns the copy-check vector, the coach's score and
// the 12 composition flags. The model and its metadata come from notebook/fur-models.ipynb.

let loading = null;

export function loadPhotoModel(onProgress = () => {}) {
  loading ??= (async () => {
    onProgress("Loading the photo check…");
    const meta = await (await fetch("/models/photo-model.json")).json();
    const ort = await import("/vendor/ort/ort.wasm.min.mjs");
    ort.env.wasm.wasmPaths = "/vendor/ort/";
    ort.env.wasm.numThreads = 1;
    const session = await ort.InferenceSession.create("/models/photo-model.onnx", { executionProviders: ["wasm"] });
    onProgress("");
    return { ort, session, meta };
  })();
  return loading;
}

// The centre square, 224 x 224, ImageNet-normalised, channels first: the notebook's to_tensor().
export function toTensor(source, meta) {
  const size = meta.input_size;
  const w = source.width, h = source.height, s = Math.min(w, h);
  const canvas = new OffscreenCanvas(size, size);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, (w - s) / 2, (h - s) / 2, s, s, 0, 0, size, size);
  const { data } = ctx.getImageData(0, 0, size, size);
  const out = new Float32Array(3 * size * size);
  const plane = size * size;
  for (let i = 0; i < plane; i++) {
    for (let c = 0; c < 3; c++) out[c * plane + i] = (data[i * 4 + c] / 255 - meta.mean[c]) / meta.std[c];
  }
  return out;
}

export async function runModel(model, tensor) {
  const { ort, session, meta } = model;
  const input = new ort.Tensor("float32", tensor, [1, 3, meta.input_size, meta.input_size]);
  const out = await session.run({ image: input });
  return {
    vector: Array.from(out.vector.data),
    score: out.score.data[0],
    flags: Object.fromEntries(meta.flags.map((f, i) => [f, out.flags.data[i]])),
  };
}

// What the coach says about a photo. Only flags the notebook found reliable (AUC >= 0.75) are used.
const ADVICE = {
  Blur: { when: (p) => p > 0.5, tip: "Blurry: hold steady or tap to focus" },
  Face: { when: (p) => p < 0.35, tip: "Face not clear: show the face" },
  Eyes: { when: (p) => p < 0.3, tip: "Eyes not visible" },
  Near: { when: (p) => p < 0.35, tip: "Too far: fill the frame" },
  Human: { when: (p) => p > 0.6, tip: "A person is in the photo" },
  Info: { when: (p) => p > 0.5, tip: "Text on the photo: use the original" },
  Collage: { when: (p) => p > 0.5, tip: "Collage: post single photos" },
  Occlusion: { when: (p) => p > 0.6, tip: "Something covers the animal" },
};

export function advice(result, meta) {
  return Object.entries(ADVICE)
    .filter(([flag, a]) => meta.usable_flags.includes(flag) && a.when(result.flags[flag]))
    .map(([, a]) => a.tip);
}
