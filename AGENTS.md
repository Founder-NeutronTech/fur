# Fur: the rules

- **Competition data never enters this repository or the live site.** Not rows, not photos, not derived tables of
  them. The site ships trained model files only. `data/` is ignored for this reason.
- **No request ever goes to petfinder.my** (competition rule B6a): no scraping, no API calls, no links that fetch.
- **MIT, written here.** No code is copied from NeutronTech's proprietary repositories.
- **The model's numbers come from the notebook.** Any figure shown on the site or in the writeup (accuracy, kappa,
  error) is read from the export's `validation` block or the notebook's output, never typed by hand.
- **The Worker recomputes predictions.** It never stores a goal the browser computed.
- **Payments stay simulated** until the owner decides otherwise.
- **`npm test` must pass before a commit**, and must keep failing on a model that differs from the notebook.
