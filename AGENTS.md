# Fur: the rules

Start with HANDOFF.md: current state and the order of work (UAT, then the GeM switch, then the rest of the submission).

- **Competition data never enters this repository or the live site.** Not rows, not photos, not derived tables of
  them. The site ships trained model files only. `data/` is ignored for this reason. Demo photos on the live site
  must be the owner's own or openly licensed, never competition photos.
- **No request ever goes to petfinder.my** (competition rule B6a): no scraping, no API calls, no links that fetch.
- **MIT, written here.** No code is copied from NeutronTech's proprietary repositories.
- **The model's numbers come from the notebook.** Any figure shown on the site or in the writeup (copy-check recall,
  false holds, coach error, flag AUC) is read from the `validation` block of `public/models/*.json` or the notebook's
  output, never typed by hand.
- **One copy of the rules.** `public/js/rules.js` is imported by both the browser and the Worker. The Worker
  re-checks everything the browser sends and decides an appeal's status itself.
- **Money only moves to the clinic.** A gift is accepted only for a live appeal whose bill the clinic has confirmed,
  and never beyond what is left of the bill. Payments stay simulated until the owner decides otherwise.
- **The consoles are demos.** `/clinic` and `/review` have no sign-in and act only on the fictional demo clinics.
  Real clinics need sign-in before any real money is involved.
- **`npm test` must pass before a commit**, and must keep failing on a model that differs from the notebook.
- **Never deploy, create Cloudflare resources, or push without the owner's go-ahead.**
