// Copies the browser runtime and fonts from node_modules into public/vendor. Run after npm install.
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";

const files = [
  ["onnxruntime-web/dist/ort.wasm.min.mjs", "ort/ort.wasm.min.mjs"],
  ["onnxruntime-web/dist/ort-wasm-simd-threaded.mjs", "ort/ort-wasm-simd-threaded.mjs"],
  ["onnxruntime-web/dist/ort-wasm-simd-threaded.wasm", "ort/ort-wasm-simd-threaded.wasm"],
  ["@fontsource-variable/fraunces/files/fraunces-latin-wght-normal.woff2", "fonts/fraunces.woff2"],
  ["@fontsource-variable/fraunces/files/fraunces-latin-wght-italic.woff2", "fonts/fraunces-italic.woff2"],
  ["@fontsource-variable/inter/files/inter-latin-wght-normal.woff2", "fonts/inter.woff2"],
  ["@fontsource-variable/fraunces/LICENSE", "fonts/LICENSE-fraunces.txt"],
  ["@fontsource-variable/inter/LICENSE", "fonts/LICENSE-inter.txt"],
];
for (const [from, to] of files) {
  const dest = new URL(`../public/vendor/${to}`, import.meta.url);
  mkdirSync(new URL(".", dest), { recursive: true });
  copyFileSync(new URL(`../node_modules/${from}`, import.meta.url), dest);
}
// onnxruntime-web's package declares MIT but ships no licence file; its notice travels with the copied runtime.
writeFileSync(new URL("../public/vendor/ort/LICENSE.txt", import.meta.url), `onnxruntime-web (https://github.com/microsoft/onnxruntime)

MIT License

Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`);
console.log(`vendor: copied ${files.length} files`);
