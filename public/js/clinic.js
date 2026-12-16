// Demo clinic console. In production each clinic signs in; here anyone can act for the three demo clinics.
import { h, api, rm, bar, photoUrl, icon, ago, humanCheck, setTitle } from "./common.js";
import { LIMITS } from "./rules.js";

setTitle("Clinic console");
const root = document.getElementById("clinic");
const params = new URLSearchParams(location.search);
let human;

async function render(clinicId) {
  const { clinics } = await api("/api/clinics");
  clinicId = clinicId || clinics[0]?.id;
  const picker = h("select", { "aria-label": "Clinic", onchange: (e) => {
    history.replaceState(null, "", `/clinic?id=${e.target.value}`);
    render(e.target.value);
  } }, clinics.map((c) => h("option", { value: c.id }, c.name)));
  picker.value = clinicId;

  const { clinic, appeals } = await api(`/api/clinic/${encodeURIComponent(clinicId)}`);
  const waiting = appeals.filter((a) => a.status === "awaiting_clinic");
  const rest = appeals.filter((a) => a.status !== "awaiting_clinic");
  (await human)?.remove();
  const check = h("div", { class: "turnstile" });

  root.replaceChildren(h("div", {},
    h("div", { class: "console-head" },
      h("div", {}, h("p", { class: "eyebrow" }, "Clinic console · demo"), h("h1", {}, clinic.name), h("p", { class: "muted" }, clinic.city)),
      picker),
    h("div", { class: "notice info small" }, icon("clinic"), h("span", {}, "In production a clinic signs in to see only its own patients. This demo lets anyone act for the fictional demo clinics.")),
    check,
    h("section", { class: "section" },
      h("h2", {}, `Bills to confirm (${waiting.length})`),
      waiting.length ? waiting.map(confirmCard) : h("p", { class: "muted" }, "Nothing waiting. New appeals naming this clinic appear here.")),
    rest.length ? h("section", { class: "section" }, h("h2", {}, "Your patients"), rest.map(patientCard)) : null,
  ));
  human = humanCheck(check).catch((e) => { root.prepend(h("p", { class: "error" }, e.message)); return null; });
}

async function act(button, fn) {
  const card = button.closest(".row-card");
  const error = card.querySelector(".error");
  error.textContent = "";
  const hc = await human;
  if (!hc) return;
  button.disabled = true;
  try {
    const token = await hc.ready();
    await fn(token);
    await render(new URLSearchParams(location.search).get("id"));
  } catch (e) {
    error.textContent = e.message;
    hc.reset();
    button.disabled = false;
  }
}

function confirmCard(a) {
  return h("article", { class: "row-card" },
    h("img", { src: photoUrl(a.cover_photo), alt: "" }),
    h("div", { class: "grow" },
      h("h3", {}, `${a.name} `, h("span", { class: "muted small" }, `· ${a.species} · from ${a.rescuer} · ${ago(a.created_at)}`)),
      h("table", { class: "bill-table" },
        h("tbody", {}, a.items.map((it) => h("tr", {}, h("td", {}, it.label), h("td", { class: "num" }, rm(it.myr)))),
          h("tr", { class: "total" }, h("td", {}, "Total"), h("td", { class: "num" }, rm(a.bill_myr))))),
      h("p", { class: "muted small" }, "Confirm only if this animal is your patient and the bill is right. Gifts are paid to your clinic."),
      h("p", { class: "error", "aria-live": "assertive" }),
      h("div", { class: "actions" },
        h("button", { class: "btn trust", type: "button", onclick: (e) => act(e.currentTarget, (t) => api(`/api/clinic/appeals/${a.id}/confirm`, { json: { turnstileToken: t } })) }, icon("check"), "Confirm the bill"),
        h("button", { class: "btn ghost", type: "button", onclick: (e) => act(e.currentTarget, (t) => api(`/api/clinic/appeals/${a.id}/decline`, { json: { turnstileToken: t } })) }, "Not our patient"))));
}

function patientCard(a) {
  const text = h("textarea", { maxlength: LIMITS.update, placeholder: "Surgery went well. Eating on her own and walking by Friday." });
  const file = h("input", { type: "file", accept: "image/*" });
  const recovered = h("input", { type: "checkbox" });
  const label = { live: "Raising", funded: "Bill paid", recovered: "Recovered" }[a.status];
  return h("article", { class: "row-card" },
    h("img", { src: photoUrl(a.cover_photo), alt: "" }),
    h("div", { class: "grow" },
      h("h3", {}, `${a.name} `, h("span", { class: a.status === "live" ? "chip" : "chip trust" }, label)),
      bar(a.raised_myr, a.bill_myr),
      h("p", { class: "muted small" }, `${rm(a.raised_myr)} of ${rm(a.bill_myr)} paid to the clinic`),
      a.status === "recovered" ? null : h("details", {},
        h("summary", {}, "Post an update for donors"),
        h("div", { class: "form" }, text,
          h("label", { class: "small" }, "Photo (optional) ", file),
          h("label", { class: "tip" }, recovered, h("span", {}, `${a.name} has recovered`)),
          h("button", { class: "btn accent small", type: "button", onclick: (e) => act(e.currentTarget, async (t) => {
            const form = new FormData();
            form.append("text", text.value);
            form.append("turnstileToken", t);
            if (recovered.checked) form.append("recovered", "1");
            if (file.files[0]) form.append("photo", await jpeg(file.files[0]));
            await api(`/api/clinic/appeals/${a.id}/update`, { method: "POST", body: form });
          }) }, "Post update"))),
      h("p", { class: "error", "aria-live": "assertive" })));
}

async function jpeg(f) {
  const bmp = await createImageBitmap(f, { imageOrientation: "from-image" });
  const s = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
  const c = new OffscreenCanvas(Math.round(bmp.width * s), Math.round(bmp.height * s));
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return new File([await c.convertToBlob({ type: "image/jpeg", quality: 0.82 })], "update.jpg", { type: "image/jpeg" });
}

render(params.get("id")).catch((e) => root.replaceChildren(h("p", { class: "error" }, e.message)));
