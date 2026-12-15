// Small helpers shared by the pages. Text from visitors is only ever set with textContent.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === false || v == null) continue;
    if (k === "class") el.className = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c != null) el.append(c instanceof Node ? c : String(c));
  return el;
}

export async function api(path, options = {}) {
  const r = await fetch(path, {
    ...options,
    headers: options.body ? { "Content-Type": "application/json" } : {},
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `Request failed (${r.status})`);
  return body;
}

export const ringgit = (n) => `RM${Math.round(n).toLocaleString("en-MY")}`;
export const days = (n) => `${Math.round(n)} day${Math.round(n) === 1 ? "" : "s"}`;

// Renders a Turnstile widget into el; resolves to a function that returns the current token ("" until solved).
export async function humanCheck(el) {
  const { turnstileSiteKey } = await api("/api/config");
  for (let i = 0; !window.turnstile && i < 100; i++) await new Promise((r) => setTimeout(r, 100));
  if (!window.turnstile) throw new Error("The human check did not load. Reload the page.");
  let token = "";
  const id = window.turnstile.render(el, {
    sitekey: turnstileSiteKey,
    callback: (t) => { token = t; },
    "expired-callback": () => { token = ""; },
  });
  return { token: () => token, reset: () => { token = ""; window.turnstile.reset(id); } };
}

export function progress(raised, goal) {
  const share = goal > 0 ? Math.min(1, raised / goal) : 0;
  return h("div", { class: "bar", role: "img", "aria-label": `${Math.round(share * 100)}% funded` },
    h("span", { style: `width:${(share * 100).toFixed(1)}%` }));
}
