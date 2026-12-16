"""Writes notebook/fur-models.ipynb, the source of truth for its cells. Edit here, then regenerate and run the notebook:

    .venv/bin/python scripts/build_notebook.py notebook/fur-models.ipynb
    (cd notebook && ../.venv/bin/jupyter execute --inplace fur-models.ipynb)
"""
import sys
import nbformat as nbf

md, code = nbf.v4.new_markdown_cell, nbf.v4.new_code_cell
C = []

C += [md("""# Fur: the models behind fur.neutrontech.ai

Fur turns a rescuer's urgent vet bill into a verified appeal, and the money goes to the vet clinic. Three models do
the product's work:

| Model | What it decides in Fur | Data |
|---|---|---|
| 1. Copy check | Holds an appeal whose photo was already used in another appeal, even cropped or edited | Starter photos from both competitions |
| 2. Photo coach | Picks the cover photo and tells the rescuer what to fix | Pawpularity scores and composition flags |
| 3. Abuse score | Holds unusual gifts before anything is charged | A documented synthetic gift log |

Models 1 and 2 share one small image network that runs in the rescuer's browser (ONNX Runtime Web), so a check
costs nothing to serve. Model 3 is a logistic regression the Worker evaluates per gift.

**No competition data leaves this notebook.** It prints numbers only: no photos, no rows. The site ships the trained
model files.

On Kaggle, turn on Internet in the notebook settings: the image network starts from torchvision's ImageNet weights.""")]

C += [md("## Setup"), code("""import hashlib, io, json, math, random, time, warnings
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
import torch, torchvision
from PIL import Image, ImageDraw, ImageEnhance, ImageOps
import imagehash
from sklearn.linear_model import Ridge, LogisticRegression
from sklearn.model_selection import KFold, train_test_split
from sklearn.metrics import roc_auc_score, mean_squared_error, precision_score, recall_score
from sklearn.preprocessing import StandardScaler

warnings.filterwarnings('ignore', category=FutureWarning)
SEED = 42
random.seed(SEED); np.random.seed(SEED); torch.manual_seed(SEED)
KAGGLE = Path('/kaggle/input/petfinder-ai-fur-good')
ROOT = KAGGLE if KAGGLE.exists() else Path('../data')
PAW = ROOT / 'petfinder-pawpularity-score'
ADOPT = ROOT / 'petfinder-adoption-prediction'
OUT = Path('/kaggle/working') if KAGGLE.exists() else Path('../public/models')
OUT.mkdir(parents=True, exist_ok=True)
DEVICE = 'cuda' if torch.cuda.is_available() else 'mps' if torch.backends.mps.is_available() else 'cpu'
print('torch', torch.__version__, 'device', DEVICE, 'data', ROOT)""")]

C += [md("""## The image network

The convolutional part of MobileNetV3-Small with ImageNet weights: under a million parameters, small enough to
download to a phone. Its pooled output (576 numbers) feeds the coach. For the copy check those 576 numbers are
centred and whitened down to 256 and scaled to unit length: whitening removes what all pet photos have in common, so
two different cats no longer look alike while a cropped copy still looks like its original. The browser prepares a
photo the same way: the centre square, resized to 224 pixels, normalised with ImageNet's mean and spread.""")]

C += [code("""SIZE = 224
MEAN = [0.485, 0.456, 0.406]
STD = [0.229, 0.224, 0.225]

weights = torchvision.models.MobileNet_V3_Small_Weights.IMAGENET1K_V1
net = torchvision.models.mobilenet_v3_small(weights=weights).eval()

class Pooled(torch.nn.Module):
    def __init__(self, net):
        super().__init__()
        self.features, self.pool = net.features, net.avgpool
    def forward(self, x):
        return self.pool(self.features(x)).flatten(1)

embedder = Pooled(net).to(DEVICE).eval()

def square(img):
    img = ImageOps.exif_transpose(img).convert('RGB')
    w, h = img.size; s = min(w, h)
    return img.crop(((w - s) // 2, (h - s) // 2, (w - s) // 2 + s, (h - s) // 2 + s))

def to_tensor(img):
    a = np.asarray(square(img).resize((SIZE, SIZE), Image.BILINEAR), dtype=np.float32) / 255.0
    a = (a - MEAN) / STD
    return torch.from_numpy(a.transpose(2, 0, 1).astype(np.float32))

@torch.no_grad()
def embed(images, batch=128):
    out = []
    with ThreadPoolExecutor(8) as pool:
        for i in range(0, len(images), batch):
            chunk = list(pool.map(lambda im: to_tensor(Image.open(im) if isinstance(im, Path) else im), images[i:i + batch]))
            out.append(embedder(torch.stack(chunk).to(DEVICE)).cpu().numpy())
    return np.concatenate(out)

RAW, DIM = 576, 256
print(f'{sum(p.numel() for p in embedder.parameters()) / 1e6:.2f} million parameters')""")]

C += [md("""## Data

- **Pawpularity**: 9,912 photos, each with a 1–100 score from page views and 12 yes/no composition flags.
- **Adoption Prediction**: 58,311 photos, split by pet so no pet lands in two groups. 20,000 photos of 6,000 pets join
  the gallery as other appeals' photos; 10,000 photos of 3,000 other pets fit the whitening; 1,000 photos of the
  remaining pets are new photos that should match nothing.""")]

C += [code("""paw = pd.read_csv(PAW / 'train.csv')
FLAGS = [c for c in paw.columns if c not in ('Id', 'Pawpularity')]
paw_paths = [PAW / 'train' / f'{i}.jpg' for i in paw.Id]

adopt_paths = sorted((ADOPT / 'train_images').glob('*.jpg'))
pet_of = np.array([p.stem.rsplit('-', 1)[0] for p in adopt_paths])
pets = np.unique(pet_of)
rng = np.random.default_rng(SEED)
rng.shuffle(pets)
# Gallery pets and held-out pets never share a pet, so a held-out photo has no true match among them.
gallery_pets, fit_pets, new_pets = set(pets[:6000]), set(pets[6000:9000]), set(pets[9000:])
def sample(group, n):
    pool = [p for p, q in zip(adopt_paths, pet_of) if q in group]
    return [pool[i] for i in rng.choice(len(pool), n, replace=False)]
gallery_adopt, fit_photos, new_photos = sample(gallery_pets, 20000), sample(fit_pets, 10000), sample(new_pets, 1000)
print(len(paw_paths), 'Pawpularity,', len(gallery_adopt), 'Adoption in the gallery,', len(fit_photos), 'to fit the whitening,',
      len(new_photos), 'new photos')
print('flags:', FLAGS)""")]

C += [code("""t0 = time.time()
R_paw, R_adopt, R_fit, R_new = embed(paw_paths), embed(gallery_adopt), embed(fit_photos), embed(new_photos)

# Whitening, fitted only on the fit pets.
MU = R_fit.mean(0)
evals, evecs = np.linalg.eigh(np.cov((R_fit - MU).T))
top = np.argsort(evals)[::-1][:DIM]
W = (evecs[:, top] / np.sqrt(evals[top] + 1e-6)).astype(np.float32)
def vec(R):
    v = (R - MU) @ W
    return v / np.linalg.norm(v, axis=1, keepdims=True)

E_paw, E_adopt, E_new = vec(R_paw), vec(R_adopt), vec(R_new)
gallery = np.concatenate([E_paw, E_adopt])
gallery_paths = paw_paths + gallery_adopt
print(f'{len(gallery)} gallery vectors in {time.time() - t0:.0f}s')""")]

C += [md("""## 1. Copy check

**The test.** A scammer reuses another appeal's photo, usually edited. So: take 500 Pawpularity photos that are in
the gallery, edit each one six ways, and ask whether the nearest gallery photo is the original. Then take the 1,000
new photos and ask how often one of them comes close enough to *any* gallery photo to be held by mistake.

**Baselines.** An exact file hash, which any edit defeats; and a perceptual hash (pHash), the standard cheap
near-duplicate check, at a Hamming distance of 10 or less.""")]

C += [code("""def crop(img, r):
    w, h = img.size; k = r.uniform(0.65, 0.85)
    cw, ch = int(w * k), int(h * k); x, y = r.randint(0, w - cw), r.randint(0, h - ch)
    return img.crop((x, y, x + cw, y + ch))

def recolour(img, r):
    img = ImageEnhance.Brightness(img).enhance(r.uniform(0.7, 1.3))
    img = ImageEnhance.Contrast(img).enhance(r.uniform(0.7, 1.3))
    return ImageEnhance.Color(img).enhance(r.uniform(0.5, 1.5))

def recompress(img, r):
    b = io.BytesIO(); img.save(b, 'JPEG', quality=r.randint(15, 35)); b.seek(0)
    return Image.open(b).convert('RGB')

def screenshot(img, r):
    # The photo inside a social post: a white frame, a header bar and a caption.
    w, h = img.size; pad = int(w * 0.08)
    canvas = Image.new('RGB', (w + 2 * pad, h + 4 * pad), (255, 255, 255))
    canvas.paste(img, (pad, 2 * pad))
    d = ImageDraw.Draw(canvas)
    d.rectangle((0, 0, canvas.width, pad), fill=(59, 89, 152))
    d.text((pad, h + 2.5 * pad), 'URGENT pls help share!! vet bill', fill=(0, 0, 0))
    return canvas

EDITS = {
    'crop': crop,
    'mirror': lambda img, r: ImageOps.mirror(img),
    'recolour': recolour,
    'recompress': recompress,
    'screenshot': screenshot,
    'crop + recolour + recompress': lambda img, r: recompress(recolour(crop(img, r), r), r),
}

r = random.Random(SEED)
query_idx = sorted(r.sample(range(len(paw_paths)), 500))
originals = [Image.open(paw_paths[i]).convert('RGB') for i in query_idx]
edited = {name: [fn(img, random.Random(SEED + k)) for k, img in enumerate(originals)] for name, fn in EDITS.items()}
E_edit = {name: vec(embed(imgs)) for name, imgs in edited.items()}
print({k: v.shape for k, v in E_edit.items()})""")]

C += [code("""def nearest(Q):
    S = Q @ gallery.T
    return S.argmax(1), S.max(1)

S_new = E_new @ gallery.T
new_best, new_top = S_new.max(1), S_new.argmax(1)

# Some "new" photos are not new: the two competitions share photos. A new photo whose nearest gallery photo is
# near-identical by perceptual hash is a true repeat, not a false match, and is left out when setting the threshold.
ph = lambda p: imagehash.phash(Image.open(p).convert('RGB'))
true_repeat = np.array([ph(new_photos[i]) - ph(gallery_paths[new_top[i]]) <= 8 for i in range(len(new_photos))])
print(f'{true_repeat.sum()} of {len(new_photos)} new photos are true repeats of a gallery photo')

rows = []
for name, Q in E_edit.items():
    idx, sim = nearest(Q)
    rows.append({'edit': name, 'found the original': np.mean(idx == np.array(query_idx)),
                 'similarity to original, median': float(np.median(np.sum(Q * E_paw[query_idx], 1)))})
found = pd.DataFrame(rows).set_index('edit')
clean = new_best[~true_repeat]
print('Similarity of genuinely new photos to their nearest gallery photo: median %.3f, 99th percentile %.3f'
      % (np.median(clean), np.quantile(clean, 0.99)))
found.round(3)""")]

C += [md("""**Choosing the threshold.** A photo is a copy when its similarity to a gallery photo reaches the threshold.
Too low and genuine rescuers are held; too high and edited copies slip through. The threshold is the lowest value at
which at most 1 in 200 new photos would be held by mistake. The table then shows, per edit, how many copies it holds.""")]

C += [code("""THRESHOLD = float(np.quantile(clean, 0.995))
held_new = float(np.mean(clean >= THRESHOLD))

def phash_bits(img):
    return np.packbits(imagehash.phash(img).hash.flatten()).view('>u8')[0]

def hamming(a, b):
    x = np.bitwise_xor(a[:, None], b[None, :])
    return np.unpackbits(x.view(np.uint8).reshape(len(a), len(b), 8), axis=2).sum(2)

with ThreadPoolExecutor(8) as pool:
    ph_paw = np.array(list(pool.map(lambda p: phash_bits(Image.open(p).convert('RGB')), paw_paths)), dtype=np.uint64)
    ph_new = np.array(list(pool.map(lambda p: phash_bits(Image.open(p).convert('RGB')), new_photos)), dtype=np.uint64)
ph_query = ph_paw[query_idx]

rows = []
for name, Q in E_edit.items():
    sims = np.sum(Q * E_paw[query_idx], 1)
    ph_edit = np.array([phash_bits(img) for img in edited[name]], dtype=np.uint64)
    ph_d = np.unpackbits(np.bitwise_xor(ph_edit, ph_query).view(np.uint8).reshape(-1, 8), axis=1).sum(1)
    md5 = [hashlib.md5(img.tobytes()).digest() == hashlib.md5(o.tobytes()).digest() for img, o in zip(edited[name], originals)]
    idx = (Q @ gallery.T).argmax(1)
    rows.append({'edit': name, 'exact hash': np.mean(md5), 'pHash (distance <= 10)': np.mean(ph_d <= 10),
                 'Fur vectors (at threshold)': np.mean((sims >= THRESHOLD) & (idx == np.array(query_idx)))})
copy_table = pd.DataFrame(rows).set_index('edit')
ph_min = np.concatenate([hamming(ph_new[i:i + 100], ph_paw).min(1) for i in range(0, len(ph_new), 100)])
ph_false = float(np.mean(ph_min[~true_repeat] <= 10))
print(f'Fur vectors, threshold {THRESHOLD:.3f}: {held_new:.1%} of genuinely new photos held by mistake (against 29,912 gallery photos)')
print(f'pHash, distance <= 10: {ph_false:.1%} of genuinely new photos held by mistake (against only the 9,912 Pawpularity photos)')
print('Share of edited copies held, by edit:')
copy_table.round(3)""")]

C += [md("""**The trade-off.** Moving the threshold trades copies caught against genuine rescuers held. Fur holds at the
strictest row, because a held genuine appeal waits for a person to review it. Searching still finds the original for
almost every copy (the first table), so a reviewer always sees the likeliest match.""")]

C += [code("""curve = []
for fmr in (0.005, 0.01, 0.02, 0.05):
    th = float(np.quantile(clean, 1 - fmr))
    row = {'new photos held by mistake': f'{fmr:.1%}', 'threshold': round(th, 3)}
    for name, Q in E_edit.items():
        sims = np.sum(Q * E_paw[query_idx], 1)
        idx = (Q @ gallery.T).argmax(1)
        row[name] = round(float(np.mean((sims >= th) & (idx == np.array(query_idx)))), 3)
    curve.append(row)
pd.DataFrame(curve).set_index('new photos held by mistake')""")]

C += [md("""**Real repeats in the starter data.** The same photo appears more than once in real listings: a pet listed
twice, or a photo reused across the two competitions. Counting gallery pairs at or above the threshold shows the
check finds them without any edits from us.""")]

C += [code("""S_pp = E_paw @ E_paw.T
np.fill_diagonal(S_pp, -1)
pairs_paw = int((np.triu(S_pp) >= THRESHOLD).sum())
S_pa = E_paw @ E_adopt.T
paw_in_adopt = int((S_pa.max(1) >= THRESHOLD).sum())
print(f'Pawpularity photo pairs at or above the threshold: {pairs_paw}')
print(f'Pawpularity photos with a match among the 20,000 Adoption gallery photos: {paw_in_adopt}')
print(f'New Adoption photos that repeat a gallery photo (found above, by vector then confirmed by pHash): {int(true_repeat.sum())}')
del S_pp, S_pa""")]

C += [md("""## 2. Photo coach

The coach needs two things from a photo: a score to choose the cover, and named problems to fix. Both are small
heads on the same vector, fitted with 5-fold cross-validation on Pawpularity.

- **Score**: ridge regression to Pawpularity, against predicting the mean. Pawpularity is noisy (it comes from page
  views), and the original competition's winners improved on the mean by only a few points, so the score is used
  only to *order* a rescuer's own photos. The order is checked directly: for pairs of photos whose scores differ by
  20 or more, how often does the model rank them the right way round?
- **Flags**: one logistic regression per flag, scored by AUC (0.5 = chance). The coach names a problem only for flags
  whose AUC clears 0.75.""")]

C += [code("""y = paw.Pawpularity.to_numpy().astype(float)
F = paw[FLAGS].to_numpy()
coach_scaler = StandardScaler().fit(R_paw)
Z_paw = coach_scaler.transform(R_paw)
kf = KFold(5, shuffle=True, random_state=SEED)
pred = np.zeros_like(y); flag_pred = np.zeros(F.shape, dtype=float)
for tr, va in kf.split(Z_paw):
    pred[va] = Ridge(alpha=300.0).fit(Z_paw[tr], y[tr]).predict(Z_paw[va])
    for j in range(len(FLAGS)):
        if F[tr, j].min() == F[tr, j].max(): continue
        flag_pred[va, j] = LogisticRegression(C=0.05, max_iter=3000).fit(Z_paw[tr], F[tr, j]).predict_proba(Z_paw[va])[:, 1]

rmse = mean_squared_error(y, pred) ** 0.5
rmse_mean = mean_squared_error(y, np.full_like(y, y.mean())) ** 0.5
rp = np.random.default_rng(SEED)
a, b = rp.integers(0, len(y), 200000), rp.integers(0, len(y), 200000)
keep = np.abs(y[a] - y[b]) >= 20
order_acc = float(np.mean(np.sign(pred[a] - pred[b])[keep] == np.sign(y[a] - y[b])[keep]))
flag_auc = pd.Series({f: roc_auc_score(F[:, j], flag_pred[:, j]) for j, f in enumerate(FLAGS)}, name='AUC').sort_values(ascending=False)
print(f'RMSE {rmse:.2f} against {rmse_mean:.2f} for the mean; pairs ordered correctly {order_acc:.1%} (chance 50%)')
flag_auc.round(3).to_frame().assign(base_rate=paw[FLAGS].mean().round(3))""")]

C += [md("""### Error analysis

Where the score is wrong: by whether the photo shows a clear face, and by group photos. The coach's advice comes from
the flags, so their weak spots matter as much as the score's.""")]

C += [code("""err = pd.DataFrame({'abs error': np.abs(pred - y), 'Face': paw.Face, 'Group': paw.Group, 'Blur': paw.Blur,
                    'true score': pd.cut(y, [0, 20, 40, 60, 80, 100])})
display(err.groupby('true score', observed=True)['abs error'].agg(['count', 'mean']).round(1))
display(err.groupby(['Face'])['abs error'].agg(['count', 'mean']).round(1))
print('The score is pulled toward the middle: it underrates the best photos and overrates the worst,')
print('which is why the product uses it only to rank a rescuer\\'s own photos, never to show a number.')""")]

C += [md("""## 3. Abuse score (synthetic)

There is no real data on fraudulent gifts to rescue appeals, so this model is trained and tested on a synthetic log,
written here in full. Normal donors give once or twice, in round amounts, to appeals of any age. Two attacks are
mixed in: **card testing** (many tiny gifts from one connection in an hour) and **laundering through a fake appeal**
(large gifts to an appeal minutes old). Normal donors sometimes give twice, and many gifts arrive in a new appeal's first hours.

What this shows: the model catches these two patterns better than fixed rules. What it cannot show: how it does on
attacks we did not imagine. In production it is retrained on real held gifts.""")]

C += [code("""g = np.random.default_rng(SEED)
def normal(n):
    # Ordinary donors: most give once; some give again within the hour, usually to the same appeal. A third of gifts
    # arrive in a new appeal's first hours, when it is first shared. Amounts follow the bill items, up to RM1,000.
    gifts = g.poisson(0.5, n)
    appeals = np.where(gifts > 0, np.minimum(gifts, 1 + g.poisson(0.3, n)), 0)
    fresh = g.random(n) < 0.33
    return pd.DataFrame({'gifts_1h': gifts, 'appeals_1h': appeals,
                         'amount': g.choice([10, 20, 30, 50, 60, 100, 150, 200, 300, 500, 1000], n,
                                            p=[.10, .16, .08, .22, .10, .14, .06, .05, .04, .03, .02]),
                         'age_hours': np.where(fresh, g.exponential(2, n), g.exponential(96, n)), 'attack': 0})
def card_testing(n):
    return pd.DataFrame({'gifts_1h': g.integers(4, 40, n), 'appeals_1h': g.integers(1, 12, n),
                         'amount': g.choice([5, 6, 7, 10], n), 'age_hours': g.exponential(72, n), 'attack': 1})
def laundering(n):
    gifts = g.poisson(0.5, n)
    return pd.DataFrame({'gifts_1h': gifts, 'appeals_1h': np.minimum(gifts, 1),
                         'amount': g.choice([1000, 2000, 3000, 5000], n), 'age_hours': g.exponential(0.5, n), 'attack': 1})
log = pd.concat([normal(20000), card_testing(400), laundering(200)], ignore_index=True)

# Two interactions carry the attacks a straight line cannot: a large amount to a young appeal (laundering), and many
# gifts that are each small (card testing). Without them the model holds a donor's second gift to a new appeal.
ABUSE_FEATURES = ['log_gifts_1h', 'log_appeals_1h', 'log_amount', 'log_age_hours', 'log_amount_fresh', 'gifts_per_log_amount']
def abuse_features(d):
    la, lg = np.log1p(d.amount), np.log1p(d.gifts_1h)
    return np.column_stack([lg, np.log1p(d.appeals_1h), la, np.log1p(d.age_hours), la / (1 + d.age_hours), lg / la])

X_a, y_a = abuse_features(log), log.attack.to_numpy()
Xtr, Xte, ytr, yte = train_test_split(X_a, y_a, test_size=0.5, stratify=y_a, random_state=SEED)
scaler = StandardScaler().fit(Xtr)
clf = LogisticRegression(max_iter=2000, class_weight='balanced').fit(scaler.transform(Xtr), ytr)
p_te = clf.predict_proba(scaler.transform(Xte))[:, 1]
ABUSE_THRESHOLD = 0.9
held = p_te >= ABUSE_THRESHOLD
te = log.iloc[train_test_split(np.arange(len(log)), test_size=0.5, stratify=y_a, random_state=SEED)[1]]
rule = ((te.gifts_1h >= 5) | (te.amount >= 2000)).to_numpy()
abuse_table = pd.DataFrame({
    'precision': [precision_score(yte, rule), precision_score(yte, held)],
    'recall': [recall_score(yte, rule), recall_score(yte, held)],
    'normal gifts held': [rule[yte == 0].mean(), held[yte == 0].mean()],
}, index=['Fixed rules (5+ gifts an hour, or RM2,000+)', f'Logistic regression (score >= {ABUSE_THRESHOLD})'])
abuse_table.round(3)""")]

C += [md("""## Export

One ONNX file holds the image network and both coach heads, so the browser makes one call per photo and gets the
vector, the score and the 12 flag probabilities. The heads are refitted on all 9,912 photos. A parity file records
the outputs for three fixed inputs; the repository's test runs the browser runtime on the same inputs and fails if
they differ.""")]

C += [code("""ridge = Ridge(alpha=300.0).fit(Z_paw, y)
heads = [LogisticRegression(C=0.05, max_iter=3000).fit(Z_paw, F[:, j]) for j in range(len(FLAGS))]

# The standardisation is folded into the heads' weights so the exported model takes raw pooled features.
def fold(coef, intercept):
    w = coef / coach_scaler.scale_
    return w, intercept - float(np.sum(w * coach_scaler.mean_))

class PhotoModel(torch.nn.Module):
    def __init__(self, embedder):
        super().__init__()
        self.embedder = embedder.cpu()
        self.register_buffer('mu', torch.tensor(MU, dtype=torch.float32))
        self.register_buffer('w', torch.tensor(W, dtype=torch.float32))
        self.score = torch.nn.Linear(RAW, 1)
        self.flags = torch.nn.Linear(RAW, len(FLAGS))
        sw, sb = fold(ridge.coef_, float(ridge.intercept_))
        fw = [fold(h.coef_[0], float(h.intercept_[0])) for h in heads]
        with torch.no_grad():
            self.score.weight[:] = torch.tensor(sw[None, :], dtype=torch.float32)
            self.score.bias[:] = sb
            self.flags.weight[:] = torch.tensor(np.stack([a for a, _ in fw]), dtype=torch.float32)
            self.flags.bias[:] = torch.tensor([b for _, b in fw], dtype=torch.float32)
    def forward(self, x):
        raw = self.embedder(x)
        v = torch.nn.functional.normalize((raw - self.mu) @ self.w, dim=1)
        return v, self.score(raw).clamp(1, 100), torch.sigmoid(self.flags(raw))

model = PhotoModel(embedder).eval()
onnx_path = OUT / 'photo-model.onnx'
torch.onnx.export(model, torch.zeros(1, 3, SIZE, SIZE), onnx_path, input_names=['image'],
                  output_names=['vector', 'score', 'flags'], opset_version=17, dynamo=False)
print(f'{onnx_path.stat().st_size / 1e6:.1f} MB -> {onnx_path}')""")]

C += [code("""import onnxruntime as ort

def fixed_input(k):
    # The same formula is in scripts/photo-model.test.mjs.
    i = np.arange(3 * SIZE * SIZE, dtype=np.float64)
    return np.sin(i * 0.0007 * (k + 1) + k).astype(np.float32).reshape(1, 3, SIZE, SIZE) * 2

sess = ort.InferenceSession(str(onnx_path))
parity = []
for k in range(3):
    x = fixed_input(k)
    v, s, f = sess.run(None, {'image': x})
    with torch.no_grad():
        tv, ts, tf = model(torch.from_numpy(x))
    assert np.abs(v - tv.numpy()).max() < 1e-3 and abs(float(s[0, 0]) - float(ts[0, 0])) < 1e-2, (np.abs(v - tv.numpy()).max(), s, ts)
    parity.append({'vector': v[0].tolist(), 'score': float(s[0, 0]), 'flags': f[0].tolist()})

USABLE = [f for f in FLAGS if flag_auc[f] >= 0.75]
meta = {
    'format': 'fur-photo-model/1', 'input_size': SIZE, 'mean': MEAN, 'std': STD, 'dim': DIM,
    'copy_threshold': round(THRESHOLD, 4), 'flags': FLAGS, 'usable_flags': USABLE,
    'validation': {
        'copy_found_at_threshold': copy_table['Fur vectors (at threshold)'].round(4).to_dict(),
        'new_photos_held_by_mistake': round(held_new, 4), 'pHash_new_photos_held_by_mistake': round(ph_false, 4),
        'pHash_copy_found': copy_table['pHash (distance <= 10)'].round(4).to_dict(),
        'true_repeats_in_new_photos': int(true_repeat.sum()),
        'coach_rmse': round(rmse, 3), 'mean_rmse': round(rmse_mean, 3), 'pairs_ordered': round(order_acc, 4),
        'flag_auc': flag_auc.round(4).to_dict(),
    },
}
(OUT / 'photo-model.json').write_text(json.dumps(meta, indent=1))
Path('../scripts' if not KAGGLE.exists() else '/kaggle/working').joinpath('photo-model.parity.json').write_text(json.dumps(parity))
abuse = {'format': 'fur-abuse-model/1', 'features': ABUSE_FEATURES, 'mean': scaler.mean_.round(6).tolist(),
         'scale': scaler.scale_.round(6).tolist(), 'coef': clf.coef_[0].round(6).tolist(),
         'intercept': round(float(clf.intercept_[0]), 6), 'threshold': ABUSE_THRESHOLD,
         'validation': abuse_table.round(4).to_dict()}
(OUT / 'abuse-model.json').write_text(json.dumps(abuse, indent=1))
# Reference scores from scikit-learn itself, for scripts/abuse.test.mjs to check the Worker's formula against.
cases = pd.DataFrame({'gifts_1h': [0, 1, 1, 2, 12, 0, 1, 0], 'appeals_1h': [0, 1, 1, 1, 6, 0, 1, 0],
                      'amount': [50, 50, 310, 100, 5, 3000, 5000, 1000], 'age_hours': [0.05, 0.05, 0.05, 1.0, 30.0, 0.2, 0.1, 48.0]})
cases['risk'] = clf.predict_proba(scaler.transform(abuse_features(cases)))[:, 1]
Path('../scripts' if not KAGGLE.exists() else '/kaggle/working').joinpath('abuse-model.parity.json').write_text(
    cases.to_json(orient='records'))
print(cases.round(4).to_string())
print('usable flags:', USABLE)
print(json.dumps(meta['validation'], indent=1))""")]

nb = nbf.v4.new_notebook(); nb.cells = C
nb.metadata['kernelspec'] = {'name': 'python3', 'display_name': 'Python 3', 'language': 'python'}
nbf.write(nb, sys.argv[1]); print('wrote', sys.argv[1])
