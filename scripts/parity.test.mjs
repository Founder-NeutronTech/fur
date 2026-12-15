// Fails unless the JavaScript evaluator gives the notebook's probabilities on the parity rows.
import { readFileSync } from "node:fs";
import { predictProba } from "../public/js/wait-model.js";

const dir = new URL("../public/models/", import.meta.url);
const model = JSON.parse(readFileSync(new URL("wait-model.json", dir)));
const parity = JSON.parse(readFileSync(new URL("wait-model.parity.json", dir)));

if (JSON.stringify(parity.features) !== JSON.stringify(model.features)) {
  console.error("parity: feature lists differ");
  process.exit(1);
}

let worst = 0;
parity.rows.forEach((row, r) => {
  const js = predictProba(model, row);
  js.forEach((p, k) => {
    worst = Math.max(worst, Math.abs(p - parity.proba[r][k]));
  });
});

const tolerance = 1e-6;
console.log(`parity: ${parity.rows.length} rows, worst difference ${worst.toExponential(2)}`);
if (!(worst <= tolerance)) {
  console.error(`parity: FAILED, over ${tolerance}`);
  process.exit(1);
}
