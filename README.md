# Fur

Verified rescue appeals, paid straight to the vet. A rescuer posts photos of an injured animal and the clinic's bill.
A model on the phone checks every photo against every earlier appeal (reused, cropped or screenshotted photos are held
for a person to review) and picks the clearest photo for the cover. The clinic confirms the bill, and only then can
anyone give. Donors pay for a specific item, like a vaccination; the money settles the clinic's bill, so the rescuer
never handles it. Built for the [PetFinder.my AI Fur Good](https://www.kaggle.com/competitions/petfinder-ai-fur-good)
hackathon. Live at https://fur.neutrontech.ai.

Every payment is simulated: no card is charged and no money moves. The clinics are fictional demo clinics.

## How it fits together

| Path | What it is |
| --- | --- |
| `notebook/fur-models.ipynb` | Builds and validates the photo model (copy check and photo coach) and the gift-abuse model, and exports them to `public/models/`. The same notebook is attached to the Kaggle writeup. |
| `public/` | The pages, served as static files. `js/photo-model.js` runs the photo model in the browser with onnxruntime-web. `js/rules.js` holds the limits and checks shared with the Worker. |
| `worker/index.ts` | The API on Cloudflare Workers: Turnstile, rate limits, the copy check against D1, the clinic and review steps, gifts, photos in R2. |
| `migrations/` | The D1 schema and the three demo clinics. |
| `scripts/` | `vendor.mjs` copies onnxruntime-web and the fonts into `public/vendor/`; the `*.test.mjs` files are what `npm test` runs. |

## Pages

| Page | For |
| --- | --- |
| `/` | Donors: open appeals and how Fur works. |
| `/post` | Rescuers: photos (checked on the phone), the story and the bill, then post. |
| `/appeal?id=` | Donors: the appeal, what Fur checked, and giving by item. |
| `/clinic` | Demo clinic console: confirm or decline bills, post recovery updates. |
| `/review` | Demo review queue: held appeals beside the earlier photo they match. |

## Run it

Node 22 or newer.

```sh
npm install
npm run db:migrate:local
npm run dev            # http://127.0.0.1:8787
npm test               # shared rules, photo model parity with the notebook, abuse score parity
npm run typecheck
```

`.dev.vars` holds the local secrets; copy `.dev.vars.example`, which uses Cloudflare's always-pass Turnstile test
secret.

## Retrain the models

The competition data is not in this repository and must not be (competition rule B4b). Accept the competition's rules
on Kaggle, download its data into `data/` and unzip it, then:

```sh
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python pandas numpy scikit-learn torch torchvision onnx onnxruntime onnxscript \
  pillow imagehash matplotlib nbformat nbclient ipykernel
```

The notebook's cells are written by `scripts/build_notebook.py`: change them there, never in the notebook. Then
regenerate and run it from the `notebook/` folder:

```sh
.venv/bin/python scripts/build_notebook.py notebook/fur-models.ipynb
(cd notebook && ../.venv/bin/jupyter execute --inplace fur-models.ipynb)
```

The run takes about 6 minutes on an M-series Mac. It writes `public/models/` and the parity files in
`scripts/`; run `npm test` afterwards. On Kaggle the notebook finds the data under `/kaggle/input` and writes to
`/kaggle/working`.

## Deploy

The D1 database, the R2 bucket and the Turnstile widget exist; their ids are in `wrangler.jsonc`. Secrets are set
with `wrangler secret put TURNSTILE_SECRET` and `wrangler secret put IP_SALT`. Then:

```sh
npm run db:migrate:remote
npm run deploy
```

MIT licence: see [LICENSE](LICENSE). onnxruntime-web (MIT) and the Fraunces and Inter fonts (SIL OFL) are copied into
`public/vendor/` by `npm run vendor`, with their licences.
