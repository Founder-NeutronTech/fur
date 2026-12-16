// Helpers shared by every page. Text from visitors is only ever set with textContent, never as HTML.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of children.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

// Inline icons. Paths are fixed strings written here, never visitor input.
const ICONS = {
  check: "M5 12.5l4.2 4.2L19 7",
  paw: "M12 13.5c-2.6 0-5 2.3-5 4.6 0 1.5 1.2 2.4 2.7 2.4.9 0 1.5-.4 2.3-.4s1.4.4 2.3.4c1.5 0 2.7-.9 2.7-2.4 0-2.3-2.4-4.6-5-4.6zM6.2 12.4c1.2-.3 1.7-1.9 1.2-3.4s-1.9-2.5-3-2.2-1.7 1.9-1.2 3.4 1.9 2.5 3 2.2zm11.6 0c1.1.3 2.5-.7 3-2.2s0-3.1-1.2-3.4-2.5.7-3 2.2 0 3.1 1.2 3.4zM9.6 8.6c1.3 0 2.2-1.5 2.1-3.2S10.6 2.5 9.3 2.6 7.1 4.1 7.2 5.8s1.1 2.9 2.4 2.8zm4.8 0c1.3.1 2.3-1.2 2.4-2.8s-.8-3.2-2.1-3.2-2.3 1.2-2.4 2.8.8 3.1 2.1 3.2z",
  shield: "M12 3l7 3v5.5c0 4.3-2.9 8.2-7 9.5-4.1-1.3-7-5.2-7-9.5V6l7-3z",
  clinic: "M4 21V8l8-5 8 5v13M9 21v-6h6v6M12 7v5M9.5 9.5h5",
  camera: "M4 8h3l2-3h6l2 3h3v11H4zM12 17a4 4 0 100-8 4 4 0 000 8z",
  share: "M12 3v12M7 8l5-5 5 5M5 14v6h14v-6",
  download: "M12 3v12M7 10l5 5 5-5M5 21h14",
  x: "M6 6l12 12M18 6L6 18",
  clock: "M12 7v5l3 2M12 21a9 9 0 100-18 9 9 0 000 18z",
  alert: "M12 8v5M12 16.5v.5M10.3 3.9L2.6 17.5A2 2 0 004.3 20.5h15.4a2 2 0 001.7-3L13.7 3.9a2 2 0 00-3.4 0z",
  heart: "M12 20s-7-4.4-9.3-9C1.2 7.9 3.1 4.5 6.5 4.5c2 0 3.6 1.1 4.5 2.6.9-1.5 2.5-2.6 4.5-2.6 3.4 0 5.3 3.4 3.8 6.5C19 15.6 12 20 12 20z",
};

export function icon(name, { fill = false } = {}) {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(ns, "path");
  path.setAttribute("d", ICONS[name]);
  if (fill) path.setAttribute("fill", "currentColor");
  else {
    path.setAttribute("fill", "none");
    path.setAttribute("stroke", "currentColor");
    path.setAttribute("stroke-width", "2");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
  }
  svg.append(path);
  return svg;
}

export async function api(path, options = {}) {
  const init = { ...options };
  if (options.json) {
    init.method = init.method ?? "POST";
    init.body = JSON.stringify(options.json);
    init.headers = { "Content-Type": "application/json" };
    delete init.json;
  }
  const r = await fetch(path, init);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `Something went wrong (${r.status}). Try again.`);
  return body;
}

export const rm = (n) => `RM${Math.round(n).toLocaleString("en-MY")}`;
export const photoUrl = (key) => `/${key}`;

export function ago(iso) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86400);
  return d === 1 ? "yesterday" : `${d} days ago`;
}

export function day(iso) {
  return new Date(iso).toLocaleDateString("en-MY", { day: "numeric", month: "short", year: "numeric" });
}

export function bar(value, total, { done = false } = {}) {
  const fill = h("i");
  const share = total > 0 ? Math.min(1, value / total) : 0;
  requestAnimationFrame(() => fill.style.setProperty("width", `${(share * 100).toFixed(1)}%`));
  return h("div", { class: done || share >= 1 ? "bar done" : "bar", role: "img", "aria-label": `${Math.round(share * 100)}% funded` }, fill);
}

// One Turnstile widget. Resolves to { token(), reset() }; token() is "" until the check passes.
export async function humanCheck(el) {
  const { turnstileSiteKey } = await config();
  for (let i = 0; !window.turnstile && i < 150; i++) await new Promise((r) => setTimeout(r, 100));
  if (!window.turnstile) throw new Error("The human check didn't load. Check your connection and reload.");
  let token = "";
  const waiters = [];
  const id = window.turnstile.render(el, {
    sitekey: turnstileSiteKey,
    theme: "light",
    callback: (t) => { token = t; waiters.splice(0).forEach((w) => w(t)); },
    "expired-callback": () => { token = ""; },
  });
  return {
    token: () => token,
    // Waits up to 8 seconds for a token, for people who press the button while the check is still running.
    ready: () => token ? Promise.resolve(token) : new Promise((res, rej) => {
      waiters.push(res);
      setTimeout(() => rej(new Error("Complete the human check above, then try again.")), 8000);
    }),
    reset: () => { token = ""; window.turnstile.reset(id); },
    // Call before the widget's element leaves the page.
    remove: () => window.turnstile.remove(id),
  };
}

let configPromise;
export function config() {
  configPromise ??= api("/api/config");
  return configPromise;
}

// A share code per browser, so a donor can see what their shares raised. Gifts, not clicks, are counted,
// and every gift passes Turnstile, so bots clicking a link add nothing.
export function shareCode() {
  let c = localStorage.getItem("fur.via");
  if (!c || !/^[a-z0-9]{8}$/.test(c)) {
    const a = new Uint8Array(8);
    crypto.getRandomValues(a);
    c = [...a].map((b) => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
    localStorage.setItem("fur.via", c);
  }
  return c;
}

export async function share(url, title) {
  if (navigator.share) {
    try {
      await navigator.share({ url, title });
      return "shared";
    } catch (e) {
      if (e.name === "AbortError") return "cancelled";
    }
  }
  await navigator.clipboard.writeText(url);
  return "copied";
}

export function setTitle(t) {
  document.title = t ? `${t} · Fur` : "Fur · Pay the vet, save the animal";
}
