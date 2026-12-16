// The photo model the site ships gives the notebook's outputs, run by the same onnxruntime-web the browser loads.
// Fails if public/models/photo-model.onnx differs from the model the notebook exported.
import { readFileSync } from "node:fs";
import * as ort from "onnxruntime-web";

const root = new URL("../", import.meta.url);
const meta = JSON.parse(readFileSync(new URL("public/models/photo-model.json", root)));
const parity = JSON.parse(readFileSync(new URL("scripts/photo-model.parity.json", root)));

ort.env.wasm.numThreads = 1;
const session = await ort.InferenceSession.create(readFileSync(new URL("public/models/photo-model.onnx", root)));

// The notebook's fixed_input(k).
function fixedInput(k) {
  const n = 3 * meta.input_size * meta.input_size;
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) x[i] = Math.fround(Math.sin(i * 0.0007 * (k + 1) + k)) * 2;
  return x;
}

let failed = 0;
const maxDiff = (a, b) => a.reduce((m, x, i) => Math.max(m, Math.abs(x - b[i])), 0);
for (let k = 0; k < parity.length; k++) {
  const input = new ort.Tensor("float32", fixedInput(k), [1, 3, meta.input_size, meta.input_size]);
  const out = await session.run({ image: input });
  const v = Array.from(out.vector.data), f = Array.from(out.flags.data), s = out.score.data[0];
  const dv = maxDiff(v, parity[k].vector), df = maxDiff(f, parity[k].flags), ds = Math.abs(s - parity[k].score);
  const ok = v.length === meta.dim && f.length === meta.flags.length && dv < 1e-3 && df < 1e-3 && ds < 1e-2;
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} case ${k}: vector ${dv.toExponential(1)}, flags ${df.toExponential(1)}, score ${ds.toExponential(1)}`);
}
if (meta.dim !== parity[0].vector.length) { console.error("FAIL photo-model.json dim disagrees with the model"); failed++; }
if (!(meta.copy_threshold > 0 && meta.copy_threshold < 1)) { console.error("FAIL copy_threshold out of range"); failed++; }
process.exit(failed ? 1 : 0);
