import { h, api, rm, icon, humanCheck, setTitle } from "./common.js";
import { LIMITS, ITEM_PRESETS, SPECIES, checkAppeal, encodeVector } from "./rules.js";
import { loadPhotoModel, toTensor, runModel, advice } from "./photo-model.js";

setTitle("Post an appeal");
const root = document.getElementById("step");
const state = {
  photos: [],          // { id, blob, url, result, tips, error }
  cover: null,         // id of the cover photo, or null to use the coach's pick
  name: "", species: "cat", story: "", rescuer: "", clinicId: "",
  items: [{ label: "Consultation", myr: "" }],
};
let clinics = [];
let modelStatus = "";

const modelReady = loadPhotoModel((s) => { modelStatus = s; }).catch((e) => {
  modelStatus = `The photo check couldn't load (${e.message}). Reload to try again.`;
  throw e;
});
api("/api/clinics").then((r) => { clinics = r.clinics; }).catch(() => {});

function stepper(n) {
  for (let i = 1; i <= 3; i++) {
    const li = document.getElementById(`st-${i}`);
    li.classList.toggle("done", i < n);
    if (i === n) li.setAttribute("aria-current", "step");
    else li.removeAttribute("aria-current");
  }
  window.scrollTo({ top: 0, behavior: "smooth" });
}

// ---------- Step 1: photos ----------

function coverId() {
  const ok = state.photos.filter((p) => p.result);
  if (state.cover && ok.some((p) => p.id === state.cover)) return state.cover;
  return ok.reduce((best, p) => (!best || p.result.score > best.result.score ? p : best), null)?.id ?? null;
}

async function prepare(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * scale), Math.round(bitmap.height * scale));
  canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  let blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.85 });
  if (blob.size > LIMITS.photoBytes) blob = await canvas.convertToBlob({ type: "image/jpeg", quality: 0.7 });
  // The model sees the uploaded JPEG, so the vector stored is the vector of the photo donors will see.
  const uploaded = await createImageBitmap(blob);
  return { blob, uploaded };
}

async function addFiles(files) {
  const room = LIMITS.photos[1] - state.photos.length;
  for (const file of [...files].slice(0, room)) {
    if (!file.type.startsWith("image/")) continue;
    const p = { id: crypto.randomUUID(), blob: null, url: URL.createObjectURL(file), result: null, tips: [], error: null };
    state.photos.push(p);
    renderPhotos();
    try {
      const { blob, uploaded } = await prepare(file);
      p.blob = blob;
      const model = await modelReady;
      p.result = await runModel(model, toTensor(uploaded, model.meta));
      p.tips = advice(p.result, model.meta);
    } catch (e) {
      p.error = "This photo couldn't be read. Try another.";
      console.error(e);
    }
    renderPhotos();
  }
}

let photoGrid, nextButton, statusLine;
function stepPhotos() {
  stepper(1);
  const input = h("input", { type: "file", accept: "image/*", multiple: true, onchange: (e) => { addFiles(e.target.files); e.target.value = ""; } });
  const drop = h("label", { class: "drop" },
    icon("camera"),
    h("div", {}, h("b", {}, "Add photos of the animal"), h("div", { class: "muted small" }, `Up to ${LIMITS.photos[1]}. The clearest one becomes the cover.`)),
    input);
  drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  drop.addEventListener("dragleave", () => drop.classList.remove("over"));
  drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); addFiles(e.dataTransfer.files); });
  photoGrid = h("div", { class: "shots" });
  statusLine = h("p", { class: "muted small", "aria-live": "polite" });
  nextButton = h("button", { class: "btn accent", type: "button", onclick: () => stepDetails() }, "Next: the story");
  root.replaceChildren(
    drop, statusLine, photoGrid,
    h("div", { class: "notice info small" }, icon("shield"),
      h("span", {}, "Your photos are checked on this phone against every earlier appeal. A photo used before, even cropped or edited, sends the appeal to a person for review.")),
    h("div", { class: "nav-row" }, h("span"), nextButton));
  renderPhotos();
}

function renderPhotos() {
  if (!photoGrid) return;
  const cover = coverId();
  photoGrid.replaceChildren(...state.photos.map((p) => {
    const isCover = p.id === cover;
    return h("div", { class: p.result || p.error ? "shot fade-in" : "shot checking" },
      h("div", { class: "img" },
        h("img", { src: p.url, alt: "" }),
        isCover ? h("span", { class: "chip accent" }, "Cover") : null,
        h("button", { class: "x", type: "button", "aria-label": "Remove this photo", onclick: () => {
          state.photos = state.photos.filter((q) => q !== p);
          URL.revokeObjectURL(p.url);
          renderPhotos();
        } }, icon("x"))),
      h("div", { class: "info" },
        p.error ? h("span", { class: "error" }, p.error)
          : !p.result ? h("span", { class: "muted" }, "Checking…")
          : [
            h("div", { class: "score" },
              p.tips.length ? h("span", { class: "chip warn" }, "Could be better") : h("span", { class: "chip trust" }, "Good photo"),
              isCover ? null : h("button", { class: "cover", type: "button", onclick: () => { state.cover = p.id; renderPhotos(); } }, "Make cover")),
            p.tips.length ? h("div", { class: "tips" }, p.tips.map((t) => h("span", { class: "chip" }, t))) : null,
          ]),
    );
  }));
  const ready = state.photos.filter((p) => p.result).length;
  const busy = state.photos.some((p) => !p.result && !p.error);
  nextButton.disabled = ready < LIMITS.photos[0] || busy;
  statusLine.textContent = modelStatus || (busy ? "Checking photos on this phone…" : ready ? `${ready} photo${ready === 1 ? "" : "s"} ready.` : "");
}

// ---------- Step 2: story and bill ----------

let detailsError;
function stepDetails() {
  stepper(2);
  const field = (label, control, hint) => h("label", { class: "field" }, h("span", {}, label), control, hint ? h("small", {}, hint) : null);
  const bind = (key) => (e) => { state[key] = e.target.value; };
  const counter = h("div", { class: "counter" }, `${state.story.length} / ${LIMITS.story}`);
  const story = h("textarea", { maxlength: LIMITS.story, placeholder: "Found by the roadside in Kepong with a broken leg. Needs surgery and a week on the ward.", oninput: (e) => { state.story = e.target.value; counter.textContent = `${e.target.value.length} / ${LIMITS.story}`; } });
  story.value = state.story;

  const speciesSeg = h("div", { class: "seg", role: "group", "aria-label": "Species" },
    SPECIES.map((s) => h("button", { type: "button", "aria-pressed": String(state.species === s), onclick: (e) => {
      state.species = s;
      speciesSeg.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b === e.currentTarget)));
    } }, s[0].toUpperCase() + s.slice(1))));

  const clinic = h("select", { onchange: bind("clinicId") },
    h("option", { value: "" }, clinics.length ? "Choose the clinic" : "Loading clinics…"),
    clinics.map((c) => h("option", { value: c.id }, `${c.name}`)));
  clinic.value = state.clinicId;

  const billBox = h("div", { class: "bill" });
  const total = h("span", { class: "num" });
  const datalist = h("datalist", { id: "presets" }, ITEM_PRESETS.map((p) => h("option", { value: p })));
  function renderBill() {
    billBox.replaceChildren(...state.items.map((it, i) => {
      const label = h("input", { type: "text", list: "presets", maxlength: LIMITS.itemLabel, placeholder: "Surgery", "aria-label": `Item ${i + 1}`, oninput: (e) => { it.label = e.target.value; } });
      label.value = it.label;
      const amount = h("input", { type: "number", inputmode: "numeric", min: LIMITS.itemMyr[0], max: LIMITS.itemMyr[1], step: 1, placeholder: "0", "aria-label": `Item ${i + 1} amount in ringgit`, oninput: (e) => { it.myr = e.target.value; sum(); } });
      amount.value = it.myr;
      return h("div", { class: "bill-row" }, label, h("div", { class: "rm" }, amount),
        h("button", { type: "button", "aria-label": `Remove item ${i + 1}`, disabled: state.items.length === 1, onclick: () => { state.items.splice(i, 1); renderBill(); } }, "×"));
    }));
    sum();
  }
  function sum() {
    total.textContent = rm(state.items.reduce((s, it) => s + (Number(it.myr) || 0), 0));
  }
  renderBill();

  detailsError = h("p", { class: "error", "aria-live": "assertive" });
  const name = h("input", { type: "text", maxlength: LIMITS.name, placeholder: "Milo", oninput: bind("name") });
  name.value = state.name;
  const rescuer = h("input", { type: "text", maxlength: LIMITS.rescuer, placeholder: "Aisyah, Paws of Kepong", oninput: bind("rescuer") });
  rescuer.value = state.rescuer;

  root.replaceChildren(h("div", { class: "form fade-in" },
    h("div", { class: "two" }, field("The animal's name", name, "A temporary name is fine."), field("Species", speciesSeg)),
    h("div", { class: "field" }, h("span", {}, "What happened"), story, counter),
    h("div", { class: "two" }, field("Your name or group", rescuer), field("Clinic treating the animal", clinic, "The clinic confirms the bill before anyone can give.")),
    h("div", { class: "field" }, h("span", {}, "The bill"), h("small", {}, "List what the clinic will charge for. Donors can pay for one item."), billBox, datalist,
      h("div", {}, h("button", { class: "btn ghost small", type: "button", disabled: false, onclick: () => {
        if (state.items.length < LIMITS.items[1]) { state.items.push({ label: "", myr: "" }); renderBill(); }
      } }, "+ Add an item")),
      h("div", { class: "bill-total" }, h("span", {}, "Total"), total)),
    detailsError,
    h("div", { class: "nav-row" },
      h("button", { class: "btn ghost", type: "button", onclick: () => stepPhotos() }, "Back"),
      h("button", { class: "btn accent", type: "button", onclick: () => {
        const r = checkAppeal(meta());
        if (!r.ok) { detailsError.textContent = r.error; return; }
        stepReview();
      } }, "Next: check and post")),
  ));
}

function meta() {
  const ok = state.photos.filter((p) => p.result && p.blob);
  return {
    name: state.name, species: state.species, story: state.story, rescuer: state.rescuer, clinicId: state.clinicId,
    items: state.items.map((it) => ({ label: it.label, myr: Number(it.myr) })),
    cover: Math.max(0, ok.findIndex((p) => p.id === coverId())),
  };
}

// ---------- Step 3: review and post ----------

function stepReview() {
  stepper(3);
  const m = checkAppeal(meta()).appeal;
  const ok = state.photos.filter((p) => p.result && p.blob);
  const cover = ok[m.cover];
  const clinic = clinics.find((c) => c.id === m.clinicId);
  const check = h("div", { class: "turnstile" });
  const error = h("p", { class: "error", "aria-live": "assertive" });
  const post = h("button", { class: "btn accent block", type: "button" }, "Post the appeal");

  root.replaceChildren(h("div", { class: "fade-in" },
    h("div", { class: "preview" },
      h("div", { class: "appeal-card" },
        h("div", { class: "img" }, h("img", { src: cover.url, alt: "" }), h("span", { class: "chip dark" }, "Preview"),
          h("div", { class: "over" }, h("h3", {}, m.name), h("p", {}, m.story)))),
      h("div", { class: "card pad" },
        h("h3", {}, "Before it goes live"),
        h("ul", { class: "timeline" },
          h("li", {}, h("span", { class: "dot" }), h("div", {}, h("b", {}, `Fur checks ${ok.length} photo${ok.length === 1 ? "" : "s"}`), h("div", { class: "muted small" }, "Against every photo from every earlier appeal."))),
          h("li", {}, h("span", { class: "dot" }), h("div", {}, h("b", {}, `${clinic?.name ?? "The clinic"} confirms the bill`), h("div", { class: "muted small" }, `${m.items.length} item${m.items.length === 1 ? "" : "s"}, ${rm(m.bill)} in total.`))),
          h("li", {}, h("span", { class: "dot" }), h("div", {}, h("b", {}, "The appeal goes live"), h("div", { class: "muted small" }, "Every ringgit given pays the clinic directly."))),
        ),
        check, error, post,
        h("p", { class: "muted tiny paynote" }, "Demo: the clinic's confirmation happens in the clinic console."),
      )),
    h("div", { class: "nav-row" }, h("button", { class: "btn ghost", type: "button", onclick: async () => { (await human)?.remove(); stepDetails(); } }, "Back"), h("span")),
  ));

  const human = humanCheck(check).catch((e) => { error.textContent = e.message; return null; });
  post.addEventListener("click", async () => {
    error.textContent = "";
    const hc = await human;
    if (!hc) return;
    post.disabled = true;
    post.textContent = "Posting…";
    try {
      const token = await hc.ready();
      const form = new FormData();
      form.append("meta", JSON.stringify(meta()));
      form.append("turnstileToken", token);
      for (const p of ok) {
        form.append("photos", new File([p.blob], "photo.jpg", { type: "image/jpeg" }));
        form.append("vectors", encodeVector(p.result.vector));
        form.append("scores", String(p.result.score));
      }
      const r = await api("/api/appeals", { method: "POST", body: form });
      hc.remove();
      done(r, m, clinic);
    } catch (e) {
      error.textContent = e.message;
      hc.reset();
      post.disabled = false;
      post.textContent = "Post the appeal";
    }
  });
}

function done(r, m, clinic) {
  document.querySelector(".stepper").remove();
  const held = r.status === "held";
  root.replaceChildren(h("div", { class: "card result fade-in" },
    h("div", { class: "icon", style: null }, held ? icon("alert") : icon("check")),
    h("h2", {}, held ? "Held for review" : `Sent to ${clinic?.name ?? "the clinic"}`),
    h("p", { class: "lede" }, held
      ? `${r.holdReason} A person will compare them before ${m.name}'s appeal goes to the clinic. If the photos are yours, nothing else is needed.`
      : `Fur checked your photos against ${r.checked.toLocaleString("en-MY")} photos from earlier appeals and found no copies. ${m.name}'s appeal goes live as soon as the clinic confirms the bill.`),
    h("div", { class: "share-row" },
      h("a", { class: "btn accent", href: `/appeal?id=${r.id}` }, "See the appeal"),
      h("a", { class: "btn ghost", href: held ? "/review" : `/clinic?id=${encodeURIComponent(m.clinicId)}` }, held ? "Open the review queue (demo)" : "Open the clinic console (demo)")),
  ));
  const iconBox = root.querySelector(".icon");
  iconBox.classList.add(held ? "warn-icon" : "trust-icon");
}

stepPhotos();
