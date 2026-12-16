import { h, api, rm, bar, photoUrl, icon, ago, day, humanCheck, shareCode, share, setTitle } from "./common.js";
import { shareCard } from "./sharecard.js";

const root = document.getElementById("appeal");
const params = new URLSearchParams(location.search);
const id = params.get("id") ?? "";
const via = params.get("via");

function trustItem(ok, title, detail) {
  return h("li", {}, h("span", { class: ok ? "check" : "check pending" }, icon(ok ? "check" : "clock")), h("div", {}, h("b", {}, title), h("span", {}, detail)));
}

async function render(thanks) {
  const { appeal: a, photos, gifts, updates } = await api(`/api/appeals/${encodeURIComponent(id)}`);
  setTitle(`Help ${a.name}`);
  const clinic = a.clinic.name;
  const live = a.status === "live";
  const remaining = Math.max(0, a.bill - a.raised);

  // ----- Gallery -----
  const main = h("img", { src: photoUrl(a.cover), alt: `${a.name}, a ${a.species}` });
  const thumbs = photos.length > 1 ? h("div", { class: "thumbs" }, photos.map((p) => h("button", {
    type: "button", "aria-label": "Show this photo", "aria-current": String(p.r2_key === a.cover),
    onclick: (e) => {
      main.src = photoUrl(p.r2_key);
      e.currentTarget.parentElement.querySelectorAll("button").forEach((b) => b.setAttribute("aria-current", String(b === e.currentTarget)));
    },
  }, h("img", { src: photoUrl(p.r2_key), alt: "", loading: "lazy" })))) : null;

  // ----- Status notices -----
  const notice = {
    held: h("div", { class: "notice warn" }, icon("alert"), h("span", {}, `${a.holdReason ?? "A photo matches an earlier appeal."} This appeal is held until a person reviews it, and can't take gifts yet.`)),
    awaiting_clinic: h("div", { class: "notice info" }, icon("clock"), h("span", {}, `Waiting for ${clinic} to confirm the bill. Gifts open as soon as it does.`)),
    declined: h("div", { class: "notice warn" }, icon("alert"), h("span", {}, `${clinic} did not confirm this bill, so it can't take gifts.`)),
    funded: h("div", { class: "notice trust" }, icon("check"), h("span", {}, `The whole bill is paid. Thank you. Updates from ${clinic} appear below.`)),
    recovered: h("div", { class: "notice trust" }, icon("heart"), h("span", {}, `${a.name} has recovered. See the update below.`)),
  }[a.status];

  // ----- Give panel -----
  let selected = { item: null, amount: null };
  const items = h("div", { class: "items" }, a.items.map((it, i) => {
    const left = it.myr - it.funded;
    const full = left <= 0;
    return h("button", {
      class: "item", type: "button", "aria-pressed": "false", disabled: full || !live,
      onclick: (e) => choose({ item: i, amount: Math.min(left, remaining) }, e.currentTarget),
    },
      h("span", { class: "label" }, it.label),
      h("span", { class: "amt" }, full ? "Funded" : rm(left)),
      it.funded > 0 && !full ? h("span", { class: "sub" }, `${rm(it.funded)} of ${rm(it.myr)} given`) : null,
      bar(it.funded, it.myr));
  }));
  const presets = [20, 50, 100].filter((v) => v <= remaining);
  const amounts = h("div", { class: "amounts" }, presets.map((v) => h("button", {
    type: "button", "aria-pressed": "false", disabled: !live,
    onclick: (e) => choose({ item: null, amount: v }, e.currentTarget),
  }, rm(v))));
  const tip = h("input", { type: "checkbox" });
  const check = h("div", { class: "turnstile" });
  const error = h("p", { class: "error", "aria-live": "assertive" });
  const pay = h("button", { class: "btn accent block", type: "button", disabled: true }, "Choose what to pay for");

  function choose(sel, el) {
    selected = sel;
    root.querySelectorAll(".item, .amounts button").forEach((b) => b.setAttribute("aria-pressed", String(b === el)));
    updatePay();
  }
  function updatePay() {
    if (!selected.amount) return;
    const total = selected.amount + (tip.checked ? 2 : 0);
    pay.disabled = false;
    pay.textContent = `Pay ${rm(total)} to the clinic`;
  }
  tip.addEventListener("change", updatePay);

  const give = h("aside", { class: "give", id: "give" }, h("div", { class: "card pad" },
    h("div", { class: "raised" }, h("b", { class: "num" }, rm(a.raised)), h("span", { class: "muted" }, `raised of ${rm(a.bill)}`)),
    bar(a.raised, a.bill),
    h("div", { class: "muted small" }, a.donors ? `${a.donors} gift${a.donors === 1 ? "" : "s"} so far` : live ? "Be the first to give" : ""),
    live ? [
      h("h3", {}, "Pay for something specific"),
      items,
      presets.length ? [h("h3", {}, "Or give any amount"), amounts] : null,
      h("label", { class: "tip" }, tip, h("span", {}, "Add RM2 to keep Fur running. Your gift still goes to the clinic in full.")),
      check, error, pay,
      h("p", { class: "muted tiny paynote" }, `Paid to ${clinic}. Test mode: no card is charged.`),
    ] : h("div", { class: "items" }, a.items.map((it) => h("div", { class: "item", "aria-disabled": "true" },
      h("span", { class: "label" }, it.label), h("span", { class: "amt" }, rm(it.myr))))),
    h("div", { class: "share-row", style: null }, shareButtons(a)),
  ));

  if (thanks) {
    give.firstChild.replaceChildren(h("div", { class: "thanks fade-in" },
      h("div", { class: "big-check" }, icon("check")),
      h("h2", {}, thanks.status === "held" ? "Held for a quick review" : "Thank you"),
      h("p", { class: "muted" }, thanks.status === "held" ? thanks.reason
        : `${rm(thanks.amount)} goes to ${clinic} for ${a.name}'s care. You'll see the recovery update here.`),
      h("p", { class: "small" }, "Sharing raises more than giving twice. Your link tracks what it raises."),
      h("div", { class: "share-row" }, shareButtons(a))));
  }

  // ----- Trust -----
  const trust = h("section", { class: "trust-panel card pad" },
    h("h2", {}, "Why you can trust this appeal"),
    h("ul", {},
      a.status === "held"
        ? trustItem(false, "Photos under review", "A photo matched an earlier appeal and a person is checking it.")
        : trustItem(true, "Original photos", a.photosChecked
          ? `Checked against ${a.photosChecked.toLocaleString("en-MY")} photo${a.photosChecked === 1 ? "" : "s"} from earlier appeals. No copies found.`
          : "The first appeal on Fur: every later appeal's photos are checked against these."),
      a.confirmedAt
        ? trustItem(true, `Bill confirmed by ${clinic}`, `${a.clinic.city} · registration ${a.clinic.registration} · confirmed ${day(a.confirmedAt)}`)
        : trustItem(false, `Waiting for ${clinic}`, "The clinic must confirm the treatment and the amount before anyone can give."),
      trustItem(true, "Paid straight to the clinic", `${a.rescuer} never receives the money. Each gift settles the bill.`)));

  const timeline = updates.length ? h("section", { class: "section" },
    h("h2", {}, "Updates"),
    h("ol", { class: "timeline" }, updates.map((u) => h("li", {}, h("span", { class: "dot" }), h("div", {},
      h("time", {}, day(u.created_at)), h("p", {}, u.text), u.r2_key ? h("img", { src: photoUrl(u.r2_key), alt: "", loading: "lazy" }) : null))))) : null;

  const recent = gifts.length ? h("section", { class: "section" },
    h("h2", {}, "Recent gifts"),
    h("ul", { class: "donors" }, gifts.slice(0, 8).map((g) => h("li", {},
      h("span", {}, g.item != null ? `${a.items[g.item]?.label ?? "Care"}` : "Wherever it's needed"),
      h("span", { class: "muted" }, `${rm(g.amount_myr)} · ${ago(g.created_at)}`))))) : null;

  root.replaceChildren(h("div", { class: "appeal" },
    h("div", {},
      h("div", { class: "gallery" }, h("div", { class: "main" }, main), thumbs),
      h("div", { class: "appeal-head" },
        notice ?? null,
        h("h1", {}, a.name),
        h("div", { class: "meta" },
          live ? h("span", { class: "chip trust" }, icon("shield"), "Verified") : null,
          h("span", {}, `${a.species[0].toUpperCase()}${a.species.slice(1)} · posted by ${a.rescuer} · ${ago(a.createdAt)}`))),
      h("p", { class: "story" }, a.story),
      trust, timeline, recent),
    give));

  document.body.classList.toggle("has-mobile-give", live && !thanks);
  document.querySelector(".mobile-give")?.remove();
  if (live && !thanks) {
    document.body.append(h("a", { class: "btn accent block mobile-give", href: "#give" }, `Help ${a.name}: ${rm(remaining)} to go`));
  }

  if (live && !thanks) {
    const human = humanCheck(check).catch((e) => { error.textContent = e.message; return null; });
    pay.addEventListener("click", async () => {
      error.textContent = "";
      const hc = await human;
      if (!hc || !selected.amount) return;
      pay.disabled = true;
      pay.textContent = "Paying…";
      try {
        const token = await hc.ready();
        const r = await api(`/api/appeals/${a.id}/gifts`, { json: {
          amount: selected.amount, item: selected.item, tip: tip.checked ? 2 : 0, via, turnstileToken: token,
        } });
        hc.remove();
        await render(r);
        root.querySelector(".give")?.scrollIntoView({ behavior: "smooth", block: "start" });
      } catch (e) {
        error.textContent = e.message;
        hc.reset();
        updatePay();
      }
    });
  }
}

function shareButtons(a) {
  const url = `${location.origin}/appeal?id=${a.id}&via=${shareCode()}`;
  const status = h("span", { class: "muted tiny", "aria-live": "polite" });
  const need = a.items.find((it) => it.funded < it.myr);
  return [
    h("button", { class: "btn ghost small", type: "button", onclick: async () => {
      const r = await share(url, `Help ${a.name}`).catch(() => "failed");
      status.textContent = r === "copied" ? "Link copied" : r === "failed" ? "Couldn't share. Copy the address bar." : "";
    } }, icon("share"), "Share"),
    h("button", { class: "btn ghost small", type: "button", onclick: async (e) => {
      e.currentTarget.disabled = true;
      try {
        const blob = await shareCard({
          photo: photoUrl(a.cover), name: a.name, clinic: a.clinic.name,
          need: need ? `Needs ${rm(need.myr - need.funded)} for ${need.label.toLowerCase()}` : `${a.name}'s bill is paid`,
          url,
        });
        const link = h("a", { href: URL.createObjectURL(blob), download: `help-${a.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png` });
        link.click();
        status.textContent = "Story card saved";
      } finally {
        e.currentTarget.disabled = false;
      }
    } }, icon("download"), "Story card"),
    status,
  ];
}

render().catch((e) => {
  root.replaceChildren(h("div", { class: "narrow result" }, h("h1", {}, "Appeal not found"), h("p", { class: "lede" }, e.message), h("a", { class: "btn accent", href: "/" }, "See open appeals")));
});
