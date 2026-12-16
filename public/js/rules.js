// Limits and checks shared by the browser and the Worker. One copy, so both refuse the same things.

export const LIMITS = {
  name: 40,          // the animal's name
  story: 280,        // one or two sentences
  rescuer: 60,
  photos: [1, 5],    // how many photos an appeal takes
  photoBytes: 1_500_000,
  items: [1, 8],
  itemLabel: 40,
  itemMyr: [10, 20_000],
  billMyr: 30_000,
  giftMyr: [5, 5_000],
  tipMyr: [0, 50],
  update: 400,
};

// What a bill is usually made of. Rescuers can type their own label too.
export const ITEM_PRESETS = [
  "Consultation", "Vaccination", "Deworming", "Blood test", "X-ray", "Surgery", "Sterilisation",
  "Medication", "Ward stay", "Wound care",
];

export const SPECIES = ["cat", "dog", "other"];

const text = (v) => String(v ?? "").trim().replace(/\s+/g, " ");

// Checks the appeal a rescuer submits. Returns { ok, appeal } or { ok: false, error }.
export function checkAppeal(input) {
  const name = text(input.name);
  const story = text(input.story);
  const rescuer = text(input.rescuer);
  const species = text(input.species);
  const clinicId = text(input.clinicId);
  if (!name) return fail("Give the animal a name, even a temporary one.");
  if (name.length > LIMITS.name) return fail(`Keep the name under ${LIMITS.name} characters.`);
  if (!SPECIES.includes(species)) return fail("Choose cat, dog or other.");
  if (story.length < 20) return fail("Write a sentence about what happened (at least 20 characters).");
  if (story.length > LIMITS.story) return fail(`Keep the story under ${LIMITS.story} characters.`);
  if (!rescuer) return fail("Add your name or your group's name.");
  if (rescuer.length > LIMITS.rescuer) return fail(`Keep your name under ${LIMITS.rescuer} characters.`);
  if (!/^[a-z0-9-]{1,40}$/.test(clinicId)) return fail("Choose the clinic treating the animal.");

  const items = Array.isArray(input.items) ? input.items : [];
  if (items.length < LIMITS.items[0] || items.length > LIMITS.items[1]) {
    return fail(`List between ${LIMITS.items[0]} and ${LIMITS.items[1]} items from the bill.`);
  }
  const clean = [];
  for (const it of items) {
    const label = text(it?.label);
    const myr = Number(it?.myr);
    if (!label || label.length > LIMITS.itemLabel) return fail("Each bill item needs a short label.");
    if (!Number.isInteger(myr) || myr < LIMITS.itemMyr[0] || myr > LIMITS.itemMyr[1]) {
      return fail(`Each item must be a whole amount between RM${LIMITS.itemMyr[0]} and RM${LIMITS.itemMyr[1].toLocaleString("en-MY")}.`);
    }
    clean.push({ label, myr });
  }
  const bill = clean.reduce((s, it) => s + it.myr, 0);
  if (bill > LIMITS.billMyr) return fail(`The bill can't be over RM${LIMITS.billMyr.toLocaleString("en-MY")}.`);

  const cover = Number(input.cover ?? 0);
  return { ok: /** @type {const} */ (true), appeal: { name, story, rescuer, species, clinicId, items: clean, bill, cover } };
}

export function checkGift(input) {
  const amount = Number(input.amount);
  const tip = Number(input.tip ?? 0);
  if (!Number.isInteger(amount) || amount < LIMITS.giftMyr[0] || amount > LIMITS.giftMyr[1]) {
    return fail(`Give a whole amount between RM${LIMITS.giftMyr[0]} and RM${LIMITS.giftMyr[1].toLocaleString("en-MY")}.`);
  }
  if (!Number.isInteger(tip) || tip < LIMITS.tipMyr[0] || tip > LIMITS.tipMyr[1]) return fail("The tip is not valid.");
  const item = input.item == null || input.item === "" ? null : Number(input.item);
  if (item !== null && (!Number.isInteger(item) || item < 0 || item >= LIMITS.items[1])) return fail("That item is not on the bill.");
  const via = text(input.via);
  return { ok: /** @type {const} */ (true), gift: { amount, tip, item, via: /^[a-z0-9]{8}$/.test(via) ? via : null } };
}

/** @param {string} error @returns {{ ok: false, error: string }} */
function fail(error) {
  return { ok: false, error };
}

// Photo vectors travel as base64 of signed bytes. Each vector is scaled so its largest component is 127: cosine
// similarity ignores scale, and this uses all 8 bits however the 256 components are spread.
export function encodeVector(floats) {
  const bytes = new Int8Array(floats.length);
  let peak = 0;
  for (const f of floats) peak = Math.max(peak, Math.abs(f));
  const k = peak > 0 ? 127 / peak : 0;
  for (let i = 0; i < floats.length; i++) bytes[i] = Math.round(floats[i] * k);
  let s = "";
  const u = new Uint8Array(bytes.buffer);
  for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
  return btoa(s);
}

export function decodeVector(b64) {
  const s = atob(b64);
  const bytes = new Int8Array(s.length);
  for (let i = 0; i < s.length; i++) bytes[i] = (s.charCodeAt(i) << 24) >> 24;
  return bytes;
}

// Cosine similarity of two quantised vectors.
export function similarity(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}
