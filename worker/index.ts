// Fur's API and the security headers on every response. Static pages come from ./public.
import model from "../public/models/wait-model.json";
import { predict } from "../public/js/wait-model.js";
import { validatePet } from "../public/js/options.js";

interface Env {
  ASSETS: Fetcher;
  DB: D1Database;
  PET_LIMIT: RateLimit;
  GIFT_LIMIT: RateLimit;
  TURNSTILE_SITE_KEY: string;
  TURNSTILE_SECRET: string;
  IP_SALT: string;
}

// validatePet's output: the model's numeric features plus these.
interface PetForm extends Record<string, string | number> {
  Name: string;
  Shelter: string;
  Description: string;
  Type: number;
  DailyCost: number;
}

const CSP = [
  "default-src 'self'",
  "script-src 'self' https://challenges.cloudflare.com",
  "frame-src https://challenges.cloudflare.com",
  "connect-src 'self'",
  "img-src 'self' data:",
  "style-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const MAX_GIFT_DAYS = 30;
const HOLD_OVER_MYR = 500; // a single gift above this is held for review
const HOLD_REPEATS_PER_HOUR = 3; // more gifts than this from one client to one pet in an hour are held

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    let response: Response;
    try {
      response = url.pathname.startsWith("/api/") ? await api(request, env, url) : await env.ASSETS.fetch(request);
    } catch (e) {
      console.error(e);
      response = json({ error: "Something went wrong on our side." }, 500);
    }
    const headers = new Headers(response.headers);
    headers.set("Content-Security-Policy", CSP);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "no-referrer");
    return new Response(response.body, { status: response.status, headers });
  },
} satisfies ExportedHandler<Env>;

async function api(request: Request, env: Env, url: URL): Promise<Response> {
  const path = url.pathname;
  const method = request.method;

  if (method === "GET" && path === "/api/config") {
    return json({ turnstileSiteKey: env.TURNSTILE_SITE_KEY });
  }
  if (method === "GET" && path === "/api/pets") return listPets(env);
  if (method === "POST" && path === "/api/pets") return createPet(request, env);

  const pet = path.match(/^\/api\/pets\/([a-z0-9-]{36})$/);
  if (method === "GET" && pet) return getPet(env, pet[1]);
  const gift = path.match(/^\/api\/pets\/([a-z0-9-]{36})\/gifts$/);
  if (method === "POST" && gift) return createGift(request, env, gift[1]);

  return json({ error: "Not found." }, 404);
}

async function listPets(env: Env): Promise<Response> {
  // Ranked by the days of care still unfunded: the pets expected to wait longest with the least raised come first.
  const { results } = await env.DB.prepare(
    `SELECT id, name, species, shelter, expected_days, daily_cost_myr, goal_myr, raised_myr,
            (goal_myr - raised_myr) * 1.0 / daily_cost_myr AS unfunded_days
       FROM pets ORDER BY unfunded_days DESC, created_at DESC LIMIT 60`,
  ).all();
  return json({ pets: results });
}

async function getPet(env: Env, id: string): Promise<Response> {
  const pet = await env.DB.prepare(
    `SELECT id, name, species, shelter, description, proba, expected_days, daily_cost_myr, goal_myr, raised_myr,
            created_at FROM pets WHERE id = ?`,
  ).bind(id).first<Record<string, unknown>>();
  if (!pet) return json({ error: "No pet with that link." }, 404);
  const { results: gifts } = await env.DB.prepare(
    `SELECT amount_myr, days, status, created_at FROM gifts WHERE pet_id = ? ORDER BY created_at DESC LIMIT 50`,
  ).bind(id).all();
  return json({
    pet: { ...pet, proba: JSON.parse(String(pet.proba)) },
    classLabels: model.class_labels,
    accuracy: model.validation["Wait model (grouped folds)"].accuracy,
    gifts,
  });
}

async function createPet(request: Request, env: Env): Promise<Response> {
  const client = await clientId(request, env);
  if (!(await env.PET_LIMIT.limit({ key: client })).success) {
    return json({ error: "Too many new pets from this connection. Try again in a minute." }, 429);
  }
  const body = await readJson(request);
  if (!body) return json({ error: "Send the form as JSON." }, 400);
  if (!(await turnstileOk(body.turnstileToken, request, env))) {
    return json({ error: "The human check failed. Reload the page and try again." }, 403);
  }
  const checked = validatePet(body);
  if (!checked.ok || !checked.form) return json({ error: checked.error }, 400);
  const form = checked.form as PetForm;

  // The Worker recomputes the prediction; it never trusts a goal sent by the browser.
  const prediction = predict(model, form);
  const goal = Math.ceil(prediction.expectedDays * form.DailyCost);
  const id = crypto.randomUUID();
  await env.DB.prepare(
    `INSERT INTO pets (id, shelter, name, species, description, form, proba, expected_days, daily_cost_myr, goal_myr)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).bind(
    id, form.Shelter, form.Name, form.Type === 1 ? "dog" : "cat", form.Description, JSON.stringify(form),
    JSON.stringify(prediction.proba), prediction.expectedDays, form.DailyCost, goal,
  ).run();
  return json({ id, goal_myr: goal, expected_days: prediction.expectedDays }, 201);
}

async function createGift(request: Request, env: Env, petId: string): Promise<Response> {
  const client = await clientId(request, env);
  if (!(await env.GIFT_LIMIT.limit({ key: client })).success) {
    return json({ error: "Too many gifts from this connection. Try again in a minute." }, 429);
  }
  const body = await readJson(request);
  if (!body) return json({ error: "Send the gift as JSON." }, 400);
  if (!(await turnstileOk(body.turnstileToken, request, env))) {
    return json({ error: "The human check failed. Reload the page and try again." }, 403);
  }
  const days = Number(body.days);
  if (!Number.isInteger(days) || days < 1 || days > MAX_GIFT_DAYS) {
    return json({ error: `Choose between 1 and ${MAX_GIFT_DAYS} days.` }, 400);
  }
  const pet = await env.DB.prepare(`SELECT daily_cost_myr FROM pets WHERE id = ?`)
    .bind(petId).first<{ daily_cost_myr: number }>();
  if (!pet) return json({ error: "No pet with that link." }, 404);
  const amount = days * pet.daily_cost_myr;

  // Rules for now; the abuse model in the notebook will replace them.
  const recent = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM gifts WHERE client = ? AND pet_id = ? AND created_at > strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 hour')`,
  ).bind(client, petId).first<{ n: number }>();
  let reason: string | null = null;
  if (amount > HOLD_OVER_MYR) reason = `over RM${HOLD_OVER_MYR}`;
  else if ((recent?.n ?? 0) >= HOLD_REPEATS_PER_HOUR) reason = "many gifts to one pet from one connection";
  const status = reason ? "held" : "simulated";

  const id = crypto.randomUUID();
  const statements = [
    env.DB.prepare(
      `INSERT INTO gifts (id, pet_id, amount_myr, days, status, reason, client) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).bind(id, petId, amount, days, status, reason, client),
  ];
  if (status === "simulated") {
    statements.push(env.DB.prepare(`UPDATE pets SET raised_myr = raised_myr + ? WHERE id = ?`).bind(amount, petId));
  }
  await env.DB.batch(statements);
  return json({ id, status, amount_myr: amount, reason }, 201);
}

async function turnstileOk(token: unknown, request: Request, env: Env): Promise<boolean> {
  if (typeof token !== "string" || token === "" || !env.TURNSTILE_SECRET) return false;
  const form = new FormData();
  form.append("secret", env.TURNSTILE_SECRET);
  form.append("response", token);
  const ip = request.headers.get("CF-Connecting-IP");
  if (ip) form.append("remoteip", ip);
  const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body: form });
  const outcome = (await r.json()) as { success?: boolean };
  return outcome.success === true;
}

async function clientId(request: Request, env: Env): Promise<string> {
  const ip = request.headers.get("CF-Connecting-IP") ?? "local";
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${env.IP_SALT ?? ""}:${ip}`));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  if (Number(request.headers.get("Content-Length") ?? 0) > 16_384) return null;
  try {
    const value = await request.json();
    return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function json(value: unknown, status = 200): Response {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}
