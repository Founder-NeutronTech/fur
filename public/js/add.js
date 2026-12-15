import { h, api, ringgit, days, progress, humanCheck } from "./common.js";
import { BREEDS, COLORS, STATES, CHOICES, RANGES, LIMITS } from "./options.js";
import { predict } from "./wait-model.js";

const form = document.getElementById("pet");
const panel = document.getElementById("prediction");

const select = (name, label, options, { none } = {}) => h("label", {}, label,
  h("select", { name }, none ? h("option", { value: "0" }, none) : null,
    options.map(([v, t]) => h("option", { value: String(v) }, t))));
const number = (name, label, value) => h("label", {}, label,
  h("input", { name, type: "number", inputmode: "numeric", min: RANGES[name][0], max: RANGES[name][1], step: 1, value }));

const breedSelects = () => [
  select("Breed1", "Breed", BREEDS[Number(form.elements.Type?.value ?? 1)]),
  select("Breed2", "Second breed", BREEDS[Number(form.elements.Type?.value ?? 1)], { none: "None" }),
];

form.append(
  h("label", {}, "Pet's name", h("input", { name: "Name", maxlength: LIMITS.Name, required: true, placeholder: "Milo" })),
  h("label", {}, "Shelter or rescuer", h("input", { name: "Shelter", maxlength: LIMITS.Shelter, required: true, placeholder: "Happy Paws Rescue" })),
  select("Type", "Species", CHOICES.Type),
  number("Age", "Age in months", 6),
  ...breedSelects(),
  select("Gender", "Sex", CHOICES.Gender),
  select("Color1", "Main colour", COLORS),
  select("Color2", "Second colour", COLORS, { none: "None" }),
  select("Color3", "Third colour", COLORS, { none: "None" }),
  select("MaturitySize", "Size when grown", CHOICES.MaturitySize),
  select("FurLength", "Fur", CHOICES.FurLength),
  select("Vaccinated", "Vaccinated", CHOICES.Vaccinated),
  select("Dewormed", "Dewormed", CHOICES.Dewormed),
  select("Sterilized", "Sterilised", CHOICES.Sterilized),
  select("Health", "Health", CHOICES.Health),
  number("Quantity", "Pets in this listing", 1),
  number("Fee", "Adoption fee (RM)", 0),
  select("State", "State", STATES),
  number("PhotoAmt", "Photos you will post", 3),
  number("VideoAmt", "Videos you will post", 0),
  number("DailyCost", "Daily cost of care (RM)", 10),
  h("label", { class: "wide" }, "Description", h("textarea", { name: "Description", maxlength: LIMITS.Description, placeholder: "Temperament, habits, what home suits them" })),
);

const status = h("p", { "aria-live": "polite" });
const check = h("div");
const publish = h("button", { type: "button" }, "Publish this pet");
const result = h("div");
let model = null;

function values() {
  const v = Object.fromEntries(new FormData(form).entries());
  return v;
}

function update() {
  if (!model) return;
  let p;
  try { p = predict(model, values()); } catch { result.replaceChildren(h("p", { class: "note" }, "Fill in every number to see the prediction.")); return; }
  const daily = Number(form.elements.DailyCost.value);
  const goal = Math.ceil(p.expectedDays * daily);
  // Only the result is rebuilt: moving the Turnstile iframe would reload it and lose its token.
  result.replaceChildren(
    h("div", { class: "meta" }, "Most likely stay"),
    h("div", { class: "big" }, p.label),
    h("div", { class: "classes" }, p.proba.map((x, i) => h("div", {},
      h("span", {}, model.class_labels[i]), progress(x, 1), h("span", {}, `${Math.round(x * 100)}%`)))),
    h("p", {}, "Expected stay ", h("strong", {}, days(p.expectedDays)), Number.isFinite(daily) && daily > 0 ? [" · goal ", h("strong", {}, ringgit(goal))] : null),
    h("p", { class: "note" }, `Computed in your browser. The model is right about the exact range ${Math.round(model.validation["Wait model (grouped folds)"].accuracy * 100)}% of the time on shelters it never saw, so treat the goal as a planning figure.`),
  );
}

form.addEventListener("input", update);
form.addEventListener("change", (e) => {
  if (e.target.name === "Type") {
    const [b1, b2] = breedSelects();
    form.elements.Breed1.closest("label").replaceWith(b1);
    form.elements.Breed2.closest("label").replaceWith(b2);
    update();
  }
});

let human = null;
publish.addEventListener("click", async () => {
  if (!human || !human.token()) { status.textContent = "Complete the human check first."; return; }
  publish.disabled = true;
  status.textContent = "Publishing…";
  try {
    const r = await api("/api/pets", { method: "POST", body: JSON.stringify({ ...values(), turnstileToken: human.token() }) });
    location.href = `/pet?id=${r.id}`;
  } catch (e) {
    status.textContent = e.message;
    human.reset();
    publish.disabled = false;
  }
});

panel.replaceChildren(result, check, publish, status);
result.replaceChildren(h("p", { class: "note" }, "Loading the model…"));
try {
  model = await (await fetch("/models/wait-model.json")).json();
  update();
  human = await humanCheck(check);
} catch (e) {
  status.textContent = e.message;
}
