// Evaluates the wait model exported by notebook/fur-models.ipynb, in the browser or in Node.
// The format is described in the notebook's "Export for the browser" section.

export function featurize(form, features) {
  // Must match featurize() in the notebook.
  const name = String(form.Name ?? "").trim();
  const description = String(form.Description ?? "").trim();
  const derived = {
    HasName: name === "" ? 0 : 1,
    DescWords: description === "" ? 0 : description.split(/\s+/).length,
  };
  return features.map((f) => {
    const value = f in derived ? derived[f] : Number(form[f]);
    if (!Number.isFinite(value)) throw new Error(`Missing or invalid value for ${f}`);
    return value;
  });
}

function treeScore(tree, row) {
  if (tree.nodes.length === 0) return tree.leaves[0];
  let i = 0;
  for (;;) {
    const [feature, threshold, left, right] = tree.nodes[i];
    const next = row[feature] <= threshold ? left : right;
    if (next < 0) return tree.leaves[-next - 1];
    i = next;
  }
}

export function predictProba(model, row) {
  const k = model.num_class;
  const raw = new Array(k).fill(0);
  model.trees.forEach((tree, t) => {
    raw[t % k] += treeScore(tree, row);
  });
  const max = Math.max(...raw);
  const exp = raw.map((v) => Math.exp(v - max));
  const sum = exp.reduce((a, b) => a + b, 0);
  return exp.map((v) => v / sum);
}

export function predict(model, form) {
  const proba = predictProba(model, featurize(form, model.features));
  const expectedDays = proba.reduce((s, p, i) => s + p * model.class_days[i], 0);
  const likeliest = proba.indexOf(Math.max(...proba));
  return { proba, expectedDays, likeliest, label: model.class_labels[likeliest] };
}
