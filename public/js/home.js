import { h, api, rm, bar, photoUrl, icon } from "./common.js";

const grid = document.getElementById("grid");

const STATUS = {
  funded: h("span", { class: "chip trust" }, "Bill paid"),
  recovered: h("span", { class: "chip trust" }, "Recovered"),
};

function card(a) {
  const chip = a.status === "live"
    ? h("span", { class: "chip dark" }, icon("shield"), "Verified")
    : STATUS[a.status]?.cloneNode(true);
  return h("a", { class: "appeal-card fade-in", href: `/appeal?id=${a.id}` },
    h("div", { class: "img" },
      a.cover_photo ? h("img", { src: photoUrl(a.cover_photo), alt: `${a.name}, a ${a.species}`, loading: "lazy" }) : null,
      chip,
      h("div", { class: "over" }, h("h3", {}, a.name), h("p", {}, a.story))),
    h("div", { class: "body" },
      bar(a.raised_myr, a.bill_myr, { done: a.status !== "live" }),
      h("div", { class: "money" },
        h("span", {}, h("b", { class: "num" }, rm(a.raised_myr)), ` of ${rm(a.bill_myr)}`),
        h("span", {}, a.clinic.replace(/ \(demo\)$/, ""))),
    ));
}

try {
  const { appeals, totals } = await api("/api/appeals");
  document.getElementById("s-raised").textContent = rm(totals.raised);
  document.getElementById("s-appeals").textContent = String(totals.appeals);
  document.getElementById("s-recovered").textContent = String(totals.recovered);
  if (appeals.length === 0) {
    grid.replaceWith(h("div", { class: "empty" },
      h("h3", {}, "No open appeals yet"),
      h("p", { class: "muted" }, "Appeals appear here once a clinic confirms the bill."),
      h("a", { class: "btn accent", href: "/post" }, "Post the first appeal")));
  } else {
    grid.append(...appeals.map(card));
  }
} catch (e) {
  grid.replaceWith(h("p", { class: "error" }, e.message));
}
