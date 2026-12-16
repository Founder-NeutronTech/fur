// Fur's API, photo serving and security headers. Pages and model files come from ./public.
import photoModel from "../public/models/photo-model.json";
import abuseModel from "../public/models/abuse-model.json";
import { checkAppeal, checkGift, decodeVector, similarity, LIMITS } from "../public/js/rules.js";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  PHOTOS: R2Bucket;
  POST_LIMIT: RateLimit;
  GIFT_LIMIT: RateLimit;
  ACTION_LIMIT: RateLimit;
  TURNSTILE_SITE_KEY: string;
  TURNSTILE_SECRET: string;
  IP_SALT: string;
}

type Row = Record<string, unknown>;

const CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' https://challenges.cloudflare.com https://static.cloudflareinsights.com",
  "frame-src https://challenges.cloudflare.com",
  "connect-src 'self' https://cloudflareinsights.com",
  "img-src 'self' blob: data:",
  "style-src 'self'",
  "font-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    let response: Response;
    try {
      if (url.pathname.startsWith("/api/")) response = await api(request, env, url);
      else if (url.pathname.startsWith("/photos/") || url.pathname.startsWith("/updates/")) {
        response = await photo(env, url.pathname.slice(1));
      } else response = await env.ASSETS.fetch(request);
    } catch (e) {
      if (e instanceof HttpError) response = json({ error: e.message }, e.status);
      else {
        console.error(e);
        response = json({ error: "Something went wrong on our side. Try again." }, 500);
      }
    }
    const headers = new Headers(response.headers);
    headers.set("Content-Security-Policy", CSP);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    headers.set("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
    return new Response(response.body, { status: response.status, headers });
  },
} satisfies ExportedHandler<Env>;

class HttpError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function api(request: Request, env: Env, url: URL): Promise<Response> {
  const { pathname: path } = url;
  const m = request.method;
  let p: RegExpMatchArray | null;

  if (m === "GET" && path === "/api/config") {
    return json({ turnstileSiteKey: env.TURNSTILE_SITE_KEY, limits: LIMITS });
  }
  if (m === "GET" && path === "/api/clinics") {
    const { results } = await env.DB.prepare(`SELECT id, name, city FROM clinics ORDER BY name`).all();
    return json({ clinics: results });
  }
  if (m === "GET" && path === "/api/appeals") return listAppeals(env);
  if (m === "POST" && path === "/api/appeals") return createAppeal(request, env);
  if (m === "GET" && (p = path.match(/^\/api\/appeals\/([a-f0-9-]{36})$/))) return getAppeal(env, p[1]);
  if (m === "POST" && (p = path.match(/^\/api\/appeals\/([a-f0-9-]{36})\/gifts$/))) return createGift(request, env, p[1]);
  if (m === "GET" && path === "/api/shares") return shareStats(env, url.searchParams.get("via") ?? "");

  // Demo consoles. In production a clinic and a reviewer sign in; here anyone may play those roles,
  // and every action still passes Turnstile and a rate limit.
  if (m === "GET" && (p = path.match(/^\/api\/clinic\/([a-z0-9-]{1,40})$/))) return clinicQueue(env, p[1]);
  if (m === "POST" && (p = path.match(/^\/api\/clinic\/appeals\/([a-f0-9-]{36})\/(confirm|decline)$/))) {
    return clinicDecision(request, env, p[1], p[2] as "confirm" | "decline");
  }
  if (m === "POST" && (p = path.match(/^\/api\/clinic\/appeals\/([a-f0-9-]{36})\/update$/))) return postUpdate(request, env, p[1]);
  if (m === "GET" && path === "/api/review") return reviewQueue(env);
  if (m === "POST" && (p = path.match(/^\/api\/review\/([a-f0-9-]{36})\/(approve|reject)$/))) {
    return reviewDecision(request, env, p[1], p[2] as "approve" | "reject");
  }
  return json({ error: "Not found." }, 404);
}

// ---------- Appeals ----------

async function listAppeals(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT a.id, a.name, a.species, a.story, a.bill_myr, a.raised_myr, a.status, a.cover_photo, a.created_at,
            c.name AS clinic, c.city
       FROM appeals a JOIN clinics c ON c.id = a.clinic_id
      WHERE a.status IN ('live', 'funded', 'recovered')
      ORDER BY CASE a.status WHEN 'live' THEN 0 WHEN 'funded' THEN 1 ELSE 2 END,
               (a.bill_myr - a.raised_myr) DESC, a.created_at DESC
      LIMIT 60`,
  ).all();
  const totals = await env.DB.prepare(
    `SELECT COUNT(*) AS appeals, COALESCE(SUM(raised_myr), 0) AS raised,
            COALESCE(SUM(CASE WHEN status = 'recovered' THEN 1 ELSE 0 END), 0) AS recovered
       FROM appeals WHERE status IN ('live', 'funded', 'recovered')`,
  ).first();
  return json({ appeals: results, totals });
}

async function createAppeal(request: Request, env: Env): Promise<Response> {
  const client = await clientId(request, env);
  await limit(env.POST_LIMIT, client, "Too many appeals from this connection. Try again in a minute.");
  const form = await request.formData().catch(() => null);
  if (!form) throw new HttpError(400, "Send the appeal as a form.");
  await human(form.get("turnstileToken"), request, env);

  let meta: Row;
  try {
    meta = JSON.parse(String(form.get("meta") ?? ""));
  } catch {
    throw new HttpError(400, "The appeal details are missing.");
  }
  const checked = checkAppeal(meta);
  if (!checked.ok) throw new HttpError(400, checked.error);
  const appeal = checked.appeal;

  const clinic = await env.DB.prepare(`SELECT id FROM clinics WHERE id = ?`).bind(appeal.clinicId).first();
  if (!clinic) throw new HttpError(400, "Choose a clinic from the list.");

  const files = form.getAll("photos").filter((f): f is File => f instanceof File);
  const vectorsRaw = form.getAll("vectors").map(String);
  const scores = form.getAll("scores").map(Number);
  if (files.length < LIMITS.photos[0] || files.length > LIMITS.photos[1]) {
    throw new HttpError(400, `Add between ${LIMITS.photos[0]} and ${LIMITS.photos[1]} photos.`);
  }
  if (vectorsRaw.length !== files.length) throw new HttpError(400, "Each photo needs its check. Reload and try again.");
  const vectors = vectorsRaw.map((v) => {
    let vec: Int8Array;
    try {
      vec = decodeVector(v);
    } catch {
      throw new HttpError(400, "A photo check is damaged. Reload and try again.");
    }
    if (vec.length !== photoModel.dim) throw new HttpError(400, "A photo check is damaged. Reload and try again.");
    return vec;
  });
  for (const f of files) {
    if (f.type !== "image/jpeg") throw new HttpError(400, "Photos must be JPEG. The page converts them; reload and try again.");
    if (f.size > LIMITS.photoBytes) throw new HttpError(400, "A photo is too large.");
  }
  const cover = Number.isInteger(appeal.cover) && appeal.cover >= 0 && appeal.cover < files.length ? appeal.cover : 0;

  // The copy check: every photo against every photo of every earlier appeal that was not rejected.
  const { results: earlier } = await env.DB.prepare(
    `SELECT p.id, p.vector FROM photos p JOIN appeals a ON a.id = p.appeal_id WHERE a.status != 'rejected'`,
  ).all<{ id: string; vector: ArrayBuffer }>();
  const earlierVecs = earlier.map((e) => ({ id: e.id, vec: new Int8Array(e.vector) }));
  const matches = vectors.map((v) => {
    let best: { id: string; sim: number } | null = null;
    for (const e of earlierVecs) {
      const sim = similarity(v, e.vec);
      if (!best || sim > best.sim) best = { id: e.id, sim };
    }
    return best && best.sim >= photoModel.copy_threshold ? best : null;
  });
  const copies = matches.filter(Boolean).length;
  const status = copies > 0 ? "held" : "awaiting_clinic";
  const holdReason = copies > 0
    ? `${copies === 1 ? "A photo matches" : `${copies} photos match`} a photo from an earlier appeal.`
    : null;

  const id = crypto.randomUUID();
  const photoIds = files.map(() => crypto.randomUUID());
  for (let i = 0; i < files.length; i++) {
    await env.PHOTOS.put(`photos/${id}/${photoIds[i]}.jpg`, await files[i].arrayBuffer(), {
      httpMetadata: { contentType: "image/jpeg", cacheControl: "public, max-age=31536000, immutable" },
    });
  }
  await env.DB.batch([
    env.DB.prepare(
      `INSERT INTO appeals (id, name, species, story, rescuer, clinic_id, items, bill_myr, status, hold_reason, cover_photo,
                            photos_checked, client)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, appeal.name, appeal.species, appeal.story, appeal.rescuer, appeal.clinicId, JSON.stringify(appeal.items),
      appeal.bill, status, holdReason, `photos/${id}/${photoIds[cover]}.jpg`, earlier.length, client),
    ...files.map((_, i) =>
      env.DB.prepare(
        `INSERT INTO photos (id, appeal_id, position, r2_key, vector, coach_score, match_photo, match_similarity)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(photoIds[i], id, i, `photos/${id}/${photoIds[i]}.jpg`, vectors[i].buffer,
        Number.isFinite(scores[i]) ? scores[i] : null, matches[i]?.id ?? null, matches[i]?.sim ?? null)
    ),
  ]);
  return json({ id, status, holdReason, checked: earlier.length }, 201);
}

async function getAppeal(env: Env, id: string): Promise<Response> {
  const a = await env.DB.prepare(
    `SELECT a.*, c.name AS clinic, c.city, c.registration FROM appeals a JOIN clinics c ON c.id = a.clinic_id WHERE a.id = ?`,
  ).bind(id).first<Row>();
  if (!a || a.status === "rejected") throw new HttpError(404, "This appeal doesn't exist or was removed.");
  const [photos, gifts, updates] = await Promise.all([
    env.DB.prepare(`SELECT id, r2_key, coach_score FROM photos WHERE appeal_id = ? ORDER BY position`).bind(id).all(),
    env.DB.prepare(
      `SELECT item, amount_myr, status, created_at FROM gifts WHERE appeal_id = ? ORDER BY created_at DESC LIMIT 200`,
    ).bind(id).all<{ item: number | null; amount_myr: number; status: string; created_at: string }>(),
    env.DB.prepare(`SELECT text, r2_key, created_at FROM updates WHERE appeal_id = ? ORDER BY created_at`).bind(id).all(),
  ]);
  const items = JSON.parse(String(a.items)) as { label: string; myr: number }[];
  const done = gifts.results.filter((g) => g.status === "simulated");
  const funded = items.map((_, i) => done.filter((g) => g.item === i).reduce((s, g) => s + g.amount_myr, 0));
  return json({
    appeal: {
      id: a.id, name: a.name, species: a.species, story: a.story, rescuer: a.rescuer, status: a.status,
      holdReason: a.hold_reason, bill: a.bill_myr, raised: a.raised_myr, cover: a.cover_photo,
      clinic: { name: a.clinic, city: a.city, registration: a.registration }, confirmedAt: a.confirmed_at,
      photosChecked: a.photos_checked, createdAt: a.created_at, donors: done.length,
      items: items.map((it, i) => ({ ...it, funded: Math.min(it.myr, funded[i]) })),
    },
    photos: photos.results,
    gifts: done.slice(0, 20),
    updates: updates.results,
  });
}

// ---------- Gifts ----------

async function createGift(request: Request, env: Env, id: string): Promise<Response> {
  const client = await clientId(request, env);
  await limit(env.GIFT_LIMIT, client, "Too many gifts from this connection. Try again in a minute.");
  const body = await readJson(request);
  await human(body.turnstileToken, request, env);
  const checked = checkGift(body);
  if (!checked.ok) throw new HttpError(400, checked.error);
  const gift = checked.gift;

  const a = await env.DB.prepare(`SELECT status, bill_myr, raised_myr, items, created_at FROM appeals WHERE id = ?`)
    .bind(id).first<{ status: string; bill_myr: number; raised_myr: number; items: string; created_at: string }>();
  if (!a) throw new HttpError(404, "This appeal doesn't exist.");
  if (a.status !== "live") throw new HttpError(409, "This appeal isn't taking gifts right now.");
  const remaining = a.bill_myr - a.raised_myr;
  if (gift.amount > remaining) throw new HttpError(409, `Only RM${remaining} of the bill is left. Give that or less.`);
  if (gift.item !== null && gift.item >= (JSON.parse(a.items) as unknown[]).length) {
    throw new HttpError(400, "That item is not on the bill.");
  }

  const recent = await env.DB.prepare(
    `SELECT COUNT(*) AS gifts, COUNT(DISTINCT appeal_id) AS appeals FROM gifts
      WHERE client = ? AND created_at > strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 hour')`,
  ).bind(client).first<{ gifts: number; appeals: number }>();
  const ageHours = (Date.now() - Date.parse(a.created_at)) / 3.6e6;
  const risk = abuseScore({
    gifts_1h: recent?.gifts ?? 0, appeals_1h: recent?.appeals ?? 0, amount: gift.amount, age_hours: ageHours,
  });
  const held = risk >= abuseModel.threshold;
  const status = held ? "held" : "simulated";
  const reason = held ? "This gift looks unusual, so it is held for review before anything is charged." : null;

  // The bill is claimed first, and only if this gift still fits, so two gifts at once can never overshoot it.
  if (!held) {
    const claimed = await env.DB.prepare(
      `UPDATE appeals SET status = CASE WHEN raised_myr + ? >= bill_myr THEN 'funded' ELSE status END,
                          raised_myr = raised_myr + ?
        WHERE id = ? AND status = 'live' AND raised_myr + ? <= bill_myr`,
    ).bind(gift.amount, gift.amount, id, gift.amount).run();
    if (!claimed.meta.changes) throw new HttpError(409, "Someone just gave towards this bill. Reload to see what's left.");
  }
  const giftId = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO gifts (id, appeal_id, item, amount_myr, tip_myr, status, reason, risk, via, client)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(giftId, id, gift.item, gift.amount, gift.tip, status, reason, risk, gift.via, client).run();
  return json({ id: giftId, status, reason, amount: gift.amount, tip: gift.tip }, 201);
}

// The abuse model exported by the notebook: logistic regression on standardised features of a gift.
export function abuseScore(x: { gifts_1h: number; appeals_1h: number; amount: number; age_hours: number }): number {
  const age = Math.max(0, x.age_hours);
  const la = Math.log1p(x.amount), lg = Math.log1p(x.gifts_1h);
  const f: Record<string, number> = {
    log_gifts_1h: lg,
    log_appeals_1h: Math.log1p(x.appeals_1h),
    log_amount: la,
    log_age_hours: Math.log1p(age),
    log_amount_fresh: la / (1 + age),
    gifts_per_log_amount: lg / la,
  };
  let z = abuseModel.intercept;
  abuseModel.features.forEach((name: string, i: number) => {
    z += abuseModel.coef[i] * (f[name] - abuseModel.mean[i]) / abuseModel.scale[i];
  });
  return 1 / (1 + Math.exp(-z));
}

async function shareStats(env: Env, via: string): Promise<Response> {
  if (!/^[a-z0-9]{8}$/.test(via)) return json({ gifts: 0, raised: 0 });
  const r = await env.DB.prepare(
    `SELECT COUNT(*) AS gifts, COALESCE(SUM(amount_myr), 0) AS raised FROM gifts WHERE via = ? AND status = 'simulated'`,
  ).bind(via).first();
  return json(r);
}

// ---------- Clinic and review consoles (demo) ----------

async function clinicQueue(env: Env, clinicId: string): Promise<Response> {
  const clinic = await env.DB.prepare(`SELECT id, name, city FROM clinics WHERE id = ?`).bind(clinicId).first();
  if (!clinic) throw new HttpError(404, "No such clinic.");
  const { results } = await env.DB.prepare(
    `SELECT id, name, species, rescuer, items, bill_myr, raised_myr, status, cover_photo, created_at
       FROM appeals WHERE clinic_id = ? AND status IN ('awaiting_clinic', 'live', 'funded', 'recovered')
      ORDER BY CASE status WHEN 'awaiting_clinic' THEN 0 WHEN 'funded' THEN 1 WHEN 'live' THEN 2 ELSE 3 END, created_at DESC`,
  ).bind(clinicId).all();
  return json({ clinic, appeals: results.map((r) => ({ ...r, items: JSON.parse(String(r.items)) })) });
}

async function clinicDecision(request: Request, env: Env, id: string, decision: "confirm" | "decline"): Promise<Response> {
  const client = await clientId(request, env);
  await limit(env.ACTION_LIMIT, client, "Too many actions. Try again in a minute.");
  await human((await readJson(request)).turnstileToken, request, env);
  const r = await env.DB.prepare(
    decision === "confirm"
      ? `UPDATE appeals SET status = 'live', confirmed_at = strftime('%Y-%m-%dT%H:%M:%SZ', 'now') WHERE id = ? AND status = 'awaiting_clinic'`
      : `UPDATE appeals SET status = 'declined' WHERE id = ? AND status = 'awaiting_clinic'`,
  ).bind(id).run();
  if (!r.meta.changes) throw new HttpError(409, "This bill isn't waiting for the clinic.");
  return json({ ok: true });
}

async function postUpdate(request: Request, env: Env, id: string): Promise<Response> {
  const client = await clientId(request, env);
  await limit(env.ACTION_LIMIT, client, "Too many actions. Try again in a minute.");
  const form = await request.formData().catch(() => null);
  if (!form) throw new HttpError(400, "Send the update as a form.");
  await human(form.get("turnstileToken"), request, env);
  const text = String(form.get("text") ?? "").trim().replace(/\s+/g, " ");
  if (text.length < 10 || text.length > LIMITS.update) {
    throw new HttpError(400, `Write between 10 and ${LIMITS.update} characters.`);
  }
  const a = await env.DB.prepare(`SELECT status FROM appeals WHERE id = ?`).bind(id).first<{ status: string }>();
  if (!a || !["live", "funded", "recovered"].includes(a.status)) throw new HttpError(409, "Updates are for confirmed appeals.");
  const file = form.get("photo");
  let key: string | null = null;
  if (file instanceof File && file.size > 0) {
    if (file.type !== "image/jpeg" || file.size > LIMITS.photoBytes) throw new HttpError(400, "The photo must be a JPEG under 1.5 MB.");
    key = `updates/${id}/${crypto.randomUUID()}.jpg`;
    await env.PHOTOS.put(key, await file.arrayBuffer(), {
      httpMetadata: { contentType: "image/jpeg", cacheControl: "public, max-age=31536000, immutable" },
    });
  }
  const recovered = form.get("recovered") === "1";
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO updates (id, appeal_id, text, r2_key) VALUES (?, ?, ?, ?)`).bind(crypto.randomUUID(), id, text, key),
    ...(recovered ? [env.DB.prepare(`UPDATE appeals SET status = 'recovered' WHERE id = ?`).bind(id)] : []),
  ]);
  return json({ ok: true }, 201);
}

async function reviewQueue(env: Env): Promise<Response> {
  const { results } = await env.DB.prepare(
    `SELECT a.id, a.name, a.rescuer, a.hold_reason, a.created_at, p.r2_key AS photo, p.match_similarity AS similarity,
            m.r2_key AS match_photo, ma.name AS match_name, ma.created_at AS match_created
       FROM appeals a
       JOIN photos p ON p.appeal_id = a.id AND p.match_photo IS NOT NULL
       JOIN photos m ON m.id = p.match_photo
       JOIN appeals ma ON ma.id = m.appeal_id
      WHERE a.status = 'held'
      ORDER BY a.created_at DESC LIMIT 50`,
  ).all();
  return json({ held: results });
}

async function reviewDecision(request: Request, env: Env, id: string, decision: "approve" | "reject"): Promise<Response> {
  const client = await clientId(request, env);
  await limit(env.ACTION_LIMIT, client, "Too many actions. Try again in a minute.");
  await human((await readJson(request)).turnstileToken, request, env);
  const r = await env.DB.prepare(`UPDATE appeals SET status = ? WHERE id = ? AND status = 'held'`)
    .bind(decision === "approve" ? "awaiting_clinic" : "rejected", id).run();
  if (!r.meta.changes) throw new HttpError(409, "This appeal isn't held.");
  return json({ ok: true });
}

// ---------- Plumbing ----------

async function photo(env: Env, key: string): Promise<Response> {
  if (!/^(photos|updates)\/[a-f0-9-]{36}\/[a-f0-9-]{36}\.jpg$/.test(key)) return new Response("Not found", { status: 404 });
  const object = await env.PHOTOS.get(key);
  if (!object) return new Response("Not found", { status: 404 });
  return new Response(object.body, {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "public, max-age=31536000, immutable" },
  });
}

async function limit(limiter: RateLimit, key: string, message: string): Promise<void> {
  if (!(await limiter.limit({ key })).success) throw new HttpError(429, message);
}

async function human(token: unknown, request: Request, env: Env): Promise<void> {
  if (typeof token !== "string" || token === "" || !env.TURNSTILE_SECRET) {
    throw new HttpError(403, "Complete the human check first.");
  }
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET);
  form.append("response", token);
  const ip = request.headers.get("CF-Connecting-IP");
  if (ip) form.append("remoteip", ip);
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
  const outcome = (await r.json()) as { success?: boolean };
  if (outcome.success !== true) throw new HttpError(403, "The human check failed. Reload the page and try again.");
}

async function clientId(request: Request, env: Env): Promise<string> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "local";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${env.IP_SALT ?? ""}:${ip}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function readJson(request: Request): Promise<Row> {
  if (Number(request.headers.get("Content-Length") ?? 0) > 16_384) throw new HttpError(413, "Too large.");
  try {
    const v = await request.json();
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Row;
  } catch {
    // fall through to the error below
  }
  throw new HttpError(400, "Send JSON.");
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
