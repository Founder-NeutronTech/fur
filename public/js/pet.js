import { h, api, ringgit, days, progress, humanCheck } from "./common.js";

const root = document.getElementById("pet");
const id = new URLSearchParams(location.search).get("id") ?? "";

async function render() {
  const { pet, classLabels, accuracy, gifts } = await api(`/api/pets/${encodeURIComponent(id)}`);
  document.title = `${pet.name} · Fur`;
  const unfunded = Math.max(0, (pet.goal_myr - pet.raised_myr) / pet.daily_cost_myr);
  const status = h("p", { "aria-live": "polite" });
  const check = h("div");
  const giveButtons = [1, 3, 7, 30].map((d) => h("button", {
    type: "button",
    onclick: () => give(d),
  }, `Fund ${days(d)} · ${ringgit(d * pet.daily_cost_myr)}`));

  root.replaceChildren(
    h("h1", {}, pet.name),
    h("p", { class: "lead" }, `${pet.species === "dog" ? "Dog" : "Cat"} at ${pet.shelter}`),
    h("div", { class: "layout" },
      h("section", {},
        pet.description ? h("p", {}, pet.description) : null,
        h("h2", {}, "How long the model expects the stay to be"),
        h("div", { class: "classes" }, pet.proba.map((p, i) => h("div", {},
          h("span", {}, classLabels[i]), progress(p, 1), h("span", {}, `${Math.round(p * 100)}%`)))),
        h("p", { class: "note" }, `Expected stay ${days(pet.expected_days)}, from these chances. "Over 100 days" counts as 120. The model is right about the exact range ${Math.round(accuracy * 100)}% of the time on shelters it never saw, so the goal is a planning figure, not a promise.`),
        h("h2", {}, "Gifts"),
        gifts.length === 0 ? h("p", { class: "note" }, "No gifts yet.") : h("table", {},
          h("tr", {}, h("th", {}, "When"), h("th", {}, "Days"), h("th", {}, "Amount"), h("th", {}, "Status")),
          gifts.map((g) => h("tr", {}, h("td", {}, g.created_at.slice(0, 16).replace("T", " ")), h("td", {}, g.days),
            h("td", {}, ringgit(g.amount_myr)),
            h("td", { class: g.status === "held" ? "held" : "" }, g.status === "held" ? "Held for review" : "Simulated")))),
      ),
      h("aside", { class: "card" },
        h("div", { class: "big" }, days(unfunded)),
        h("div", { class: "meta" }, "of care still unfunded"),
        progress(pet.raised_myr, pet.goal_myr),
        h("div", { class: "meta" }, `${ringgit(pet.raised_myr)} raised of ${ringgit(pet.goal_myr)} · ${ringgit(pet.daily_cost_myr)} a day`),
        h("div", { class: "gifts" }, giveButtons),
        check, status,
        h("p", { class: "note" }, "Payments are simulated: no card is charged."),
      ),
    ),
  );

  const human = await humanCheck(check).catch((e) => { status.textContent = e.message; return null; });

  async function give(d) {
    if (!human || !human.token()) { status.textContent = "Complete the human check first."; return; }
    giveButtons.forEach((b) => { b.disabled = true; });
    try {
      const r = await api(`/api/pets/${pet.id}/gifts`, {
        method: "POST", body: JSON.stringify({ days: d, turnstileToken: human.token() }),
      });
      status.textContent = r.status === "held" ? `Your ${ringgit(r.amount_myr)} gift is held for review (${r.reason}).` : `Thank you: ${ringgit(r.amount_myr)} simulated.`;
      setTimeout(() => render().catch(show), 1200);
    } catch (e) {
      status.textContent = e.message;
      human.reset();
      giveButtons.forEach((b) => { b.disabled = false; });
    }
  }
}

function show(e) { root.replaceChildren(h("p", { class: "error" }, e.message)); }
render().catch(show);
