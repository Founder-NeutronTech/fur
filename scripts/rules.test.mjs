// The shared rules: what an appeal and a gift may contain, and the vector encoding the copy check relies on.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkAppeal, checkGift, encodeVector, decodeVector, similarity, LIMITS } from "../public/js/rules.js";

let failed = 0, passed = 0;
function test(name, fn) {
  try { fn(); passed++; } catch (e) { failed++; console.error(`FAIL ${name}\n  ${e.message}`); }
}

const good = {
  name: "Milo", species: "cat", story: "Found by the roadside in Kepong with a broken leg.", rescuer: "Aisyah",
  clinicId: "demo-pj", items: [{ label: "Surgery", myr: 900 }, { label: "Ward stay", myr: 150 }], cover: 1,
};

test("a complete appeal passes and totals its bill", () => {
  const r = checkAppeal(good);
  assert.equal(r.ok, true);
  assert.equal(r.appeal.bill, 1050);
  assert.equal(r.appeal.cover, 1);
});
test("whitespace is collapsed", () => {
  assert.equal(checkAppeal({ ...good, name: "  Milo \n  the cat " }).appeal.name, "Milo the cat");
});
for (const [why, change] of [
  ["no name", { name: " " }],
  ["unknown species", { species: "rabbit" }],
  ["story too short", { story: "Hurt leg." }],
  ["story too long", { story: "x".repeat(LIMITS.story + 1) }],
  ["no rescuer", { rescuer: "" }],
  ["bad clinic id", { clinicId: "../etc" }],
  ["no items", { items: [] }],
  ["too many items", { items: Array.from({ length: LIMITS.items[1] + 1 }, () => ({ label: "Pill", myr: 10 })) }],
  ["fractional ringgit", { items: [{ label: "Surgery", myr: 99.5 }] }],
  ["item below the minimum", { items: [{ label: "Surgery", myr: 5 }] }],
  ["item label missing", { items: [{ label: "", myr: 100 }] }],
  ["bill over the cap", { items: [{ label: "A", myr: 20000 }, { label: "B", myr: 20000 }] }],
]) {
  test(`refuses an appeal with ${why}`, () => assert.equal(checkAppeal({ ...good, ...change }).ok, false));
}

test("a gift passes with an item and a share code", () => {
  assert.deepEqual(checkGift({ amount: 50, tip: 2, item: 1, via: "abcd2345" }).gift, { amount: 50, tip: 2, item: 1, via: "abcd2345" });
});
test("an untidy share code is dropped, not refused", () => {
  assert.equal(checkGift({ amount: 50, via: "<script>" }).gift.via, null);
});
for (const [why, g] of [
  ["below the minimum", { amount: 4 }],
  ["over the maximum", { amount: LIMITS.giftMyr[1] + 1 }],
  ["fractional", { amount: 10.5 }],
  ["a negative tip", { amount: 10, tip: -1 }],
  ["an item out of range", { amount: 10, item: 99 }],
  ["a non-number", { amount: "fifty" }],
]) {
  test(`refuses a gift ${why}`, () => assert.equal(checkGift(g).ok, false));
}

// The vectors the browser sends survive encoding: quantised similarity stays within 0.01 of the float similarity,
// so the threshold the notebook chose on floats means the same thing in the Worker.
const parity = JSON.parse(readFileSync(new URL("./photo-model.parity.json", import.meta.url)));
const cos = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0) / Math.sqrt(a.reduce((s, x) => s + x * x, 0) * b.reduce((s, x) => s + x * x, 0));
test("encoding round-trips and keeps the length", () => {
  const v = parity[0].vector;
  const q = decodeVector(encodeVector(v));
  assert.equal(q.length, v.length);
  assert.ok(similarity(q, q) > 0.9999);
});
test("quantised similarity matches float similarity", () => {
  // Pairs at every level: each parity vector, nudged by noise, against itself and the others.
  let worst = 0;
  for (let k = 0; k < 200; k++) {
    const a = parity[k % 3].vector;
    const t = (k % 20) / 20;
    const b = a.map((x, i) => (1 - t) * x + t * parity[(k + 1) % 3].vector[i] + 0.02 * Math.sin(i * (k + 1)));
    worst = Math.max(worst, Math.abs(similarity(decodeVector(encodeVector(a)), decodeVector(encodeVector(b))) - cos(a, b)));
  }
  assert.ok(worst < 0.01, `worst error ${worst.toFixed(4)}`);
});

console.log(`rules: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
