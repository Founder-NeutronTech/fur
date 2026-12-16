// The Worker's abuse score matches scikit-learn's on the notebook's reference cases.
// worker/index.ts imports Cloudflare-only modules, so the formula is checked through a copy compiled on the fly:
// the function's source is read from the Worker and evaluated, never retyped here.
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const model = JSON.parse(readFileSync(new URL("public/models/abuse-model.json", root)));
const cases = JSON.parse(readFileSync(new URL("scripts/abuse-model.parity.json", root)));
const src = readFileSync(new URL("worker/index.ts", root), "utf8");

const match = src.match(/export function abuseScore\(x: [^)]*\): number \{([\s\S]*?)\n\}/);
if (!match) {
  console.error("FAIL abuseScore not found in worker/index.ts");
  process.exit(1);
}
const body = match[1].replace(/\(name: string, i: number\)/g, "(name, i)").replace(/: Record<string, number>/g, "");
const abuseScore = new Function("abuseModel", "x", body).bind(null, model);

let failed = 0;
for (const c of cases) {
  const got = abuseScore(c);
  const ok = Math.abs(got - c.risk) < 1e-4;
  if (!ok) failed++;
  console.log(`${ok ? "ok  " : "FAIL"} gifts ${c.gifts_1h}, appeals ${c.appeals_1h}, RM${c.amount}, ${c.age_hours} h: ${got.toFixed(5)} vs ${c.risk.toFixed(5)}`);
}
const held = cases.filter((c) => c.risk >= model.threshold).length;
if (held === 0 || held === cases.length) {
  console.error("FAIL the reference cases should include both held and passed gifts");
  failed++;
}
process.exit(failed ? 1 : 0);
