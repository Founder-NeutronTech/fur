# Fur

Fur funds the pets that will wait longest. A shelter adds a pet; a model in the browser predicts how long it will stay
in care, and that prediction sets its funding goal: expected days × the daily cost of care. Donors see pets ranked by
the days of care still unfunded. Built for the [PetFinder.my AI Fur Good](https://www.kaggle.com/competitions/petfinder-ai-fur-good)
hackathon; it runs at fur.neutrontech.ai.

Every payment is simulated: no money moves.

## How it fits together

| Path | What it is |
| --- | --- |
| `notebook/fur-models.ipynb` | Trains and validates the models, and exports `public/models/wait-model.json`. The same notebook is attached to the Kaggle writeup. |
| `public/` | The pages, served as static files. `js/wait-model.js` evaluates the model in the browser. |
| `worker/index.ts` | The API on Cloudflare Workers: Turnstile, rate limits, validation, gifts. It recomputes every prediction and never trusts a goal sent by the browser. |
| `migrations/` | The D1 schema. |
| `scripts/` | The checks `npm test` runs. |

## Run it

Node 20 or newer.

```sh
npm install
npm run db:migrate:local
npm run dev            # http://127.0.0.1:8787
npm test               # model parity with the notebook, form validation
npm run typecheck
```

`.dev.vars` holds the local secrets; copy `.dev.vars.example` and use Cloudflare's always-pass Turnstile test secret.

## Retrain the model

The competition data is not in this repository and must not be (competition rule B4b). Accept the competition's rules
on Kaggle, then:

```sh
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python pandas numpy scikit-learn lightgbm kaggle nbformat nbclient ipykernel
.venv/bin/kaggle competitions download -c petfinder-ai-fur-good -f petfinder-adoption-prediction/train/train.csv -p data
```

Run `notebook/fur-models.ipynb` from the `notebook/` folder. On a Mac, LightGBM needs `brew install libomp`. On Kaggle
the notebook finds the data under `/kaggle/input` and writes the model to `/kaggle/working`.

## Deploy

```sh
npx wrangler secret put TURNSTILE_SECRET
npx wrangler secret put IP_SALT
npm run db:migrate:remote
npm run deploy
```

Before the first public deploy, replace `TURNSTILE_SITE_KEY` in `wrangler.jsonc` with a real widget's site key.

MIT licence: see [LICENSE](LICENSE).
