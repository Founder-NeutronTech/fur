// Demo review queue: appeals held because a photo matched an earlier appeal, shown side by side.
import { h, api, photoUrl, icon, ago, day, humanCheck, setTitle } from "./common.js";

setTitle("Review queue");
const root = document.getElementById("review");
let human;

async function render() {
  const { held } = await api("/api/review");
  // One row per matching photo; group them by appeal.
  const byAppeal = new Map();
  for (const r of held) {
    if (!byAppeal.has(r.id)) byAppeal.set(r.id, { ...r, pairs: [] });
    byAppeal.get(r.id).pairs.push(r);
  }
  (await human)?.remove();
  const check = h("div", { class: "turnstile" });
  root.replaceChildren(h("div", {},
    h("div", { class: "console-head" }, h("div", {},
      h("p", { class: "eyebrow" }, "Review queue · demo"),
      h("h1", {}, "Held appeals"),
      h("p", { class: "muted" }, "Each of these has a photo that matches a photo from an earlier appeal. Approve sends it on to the clinic; reject removes it."))),
    check,
    byAppeal.size ? [...byAppeal.values()].map(card) : h("div", { class: "empty" }, icon("shield"), h("h3", {}, "Nothing held"), h("p", { class: "muted" }, "Appeals whose photos match an earlier appeal appear here.")),
  ));
  human = humanCheck(check).catch((e) => { root.prepend(h("p", { class: "error" }, e.message)); return null; });
}

function card(a) {
  const error = h("p", { class: "error", "aria-live": "assertive" });
  const decide = (decision) => async (e) => {
    const button = e.currentTarget;
    error.textContent = "";
    const hc = await human;
    if (!hc) return;
    button.disabled = true;
    try {
      await api(`/api/review/${a.id}/${decision}`, { json: { turnstileToken: await hc.ready() } });
      await render();
    } catch (err) {
      error.textContent = err.message;
      hc.reset();
      button.disabled = false;
    }
  };
  return h("article", { class: "card pad review-card" },
    h("h3", {}, `${a.name} `, h("span", { class: "muted small" }, `from ${a.rescuer} · ${ago(a.created_at)}`)),
    a.pairs.map((p) => h("div", { class: "pair" },
      h("figure", {}, h("img", { src: photoUrl(p.photo), alt: "The new photo" }), h("figcaption", {}, "New appeal")),
      h("div", { class: "sim" }, h("b", { class: "num" }, `${Math.round(p.similarity * 100)}%`), h("span", { class: "muted tiny" }, "alike")),
      h("figure", {}, h("img", { src: photoUrl(p.match_photo), alt: "The earlier photo" }), h("figcaption", {}, `${p.match_name}, ${day(p.match_created)}`)))),
    error,
    h("div", { class: "actions" },
      h("button", { class: "btn trust", type: "button", onclick: decide("approve") }, icon("check"), "Different animal: send to clinic"),
      h("button", { class: "btn ghost", type: "button", onclick: decide("reject") }, "Reused photo: reject")));
}

render().catch((e) => root.replaceChildren(h("p", { class: "error" }, e.message)));
