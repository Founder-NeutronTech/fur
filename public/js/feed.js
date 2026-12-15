import { h, api, ringgit, days, progress } from "./common.js";

const root = document.getElementById("pets");
try {
  const { pets } = await api("/api/pets");
  if (pets.length === 0) {
    root.replaceWith(h("p", { class: "empty" }, "No pets yet. ", h("a", { href: "/add" }, "Add the first one.")));
  }
  for (const p of pets) {
    root.append(h("article", { class: "card" }, h("a", { href: `/pet?id=${p.id}` },
      h("h2", {}, p.name),
      h("div", { class: "meta" }, `${p.species === "dog" ? "Dog" : "Cat"} · ${p.shelter}`),
      progress(p.raised_myr, p.goal_myr),
      h("div", {}, h("strong", {}, days(Math.max(0, p.unfunded_days))), " of care still unfunded"),
      h("div", { class: "meta" }, `${ringgit(p.raised_myr)} of ${ringgit(p.goal_myr)} · expected stay ${days(p.expected_days)}`),
    )));
  }
} catch (e) {
  root.replaceWith(h("p", { class: "error" }, e.message));
}
