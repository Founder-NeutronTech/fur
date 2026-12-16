// Draws a 1080 x 1920 story card for Instagram and WhatsApp status: the photo, the name, what is still needed.

export async function shareCard({ photo, name, need, clinic, url }) {
  await Promise.all([document.fonts.load("600 96px Fraunces"), document.fonts.load("500 40px Inter")]);
  const img = await loadImage(photo);
  const W = 1080, H = 1920;
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  const g = c.getContext("2d");

  g.fillStyle = "#faf6f0";
  g.fillRect(0, 0, W, H);

  // Photo, cover-fitted into the top 1250 pixels.
  const ph = 1250, s = Math.max(W / img.width, ph / img.height);
  g.drawImage(img, (W - img.width * s) / 2, (ph - img.height * s) / 2, img.width * s, img.height * s);
  const fade = g.createLinearGradient(0, ph - 420, 0, ph);
  fade.addColorStop(0, "rgba(20,16,14,0)");
  fade.addColorStop(1, "rgba(20,16,14,0.72)");
  g.fillStyle = fade;
  g.fillRect(0, ph - 420, W, 420);

  g.fillStyle = "#ffffff";
  g.font = "600 128px Fraunces";
  g.fillText(fit(g, name, W - 140), 70, ph - 70);

  pill(g, 70, 90, "Verified by Fur", "#17694c");

  g.fillStyle = "#1c1917";
  g.font = "600 64px Fraunces";
  wrap(g, need, 70, ph + 130, W - 140, 78, 3);
  g.fillStyle = "#78716c";
  g.font = "500 38px Inter";
  g.fillText(fit(g, `Paid straight to ${clinic}`, W - 140), 70, H - 300);

  g.fillStyle = "#e4572e";
  roundRect(g, 70, H - 230, W - 140, 130, 65);
  g.fill();
  g.fillStyle = "#ffffff";
  g.font = "600 44px Inter";
  const label = fit(g, url.replace(/^https?:\/\//, ""), W - 220);
  g.fillText(label, (W - g.measureText(label).width) / 2, H - 150);

  return new Promise((res) => c.toBlob(res, "image/png"));
}

function loadImage(src) {
  return new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = rej;
    i.src = src;
  });
}

function fit(g, text, max) {
  if (g.measureText(text).width <= max) return text;
  let t = text;
  while (t.length > 1 && g.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}

function wrap(g, text, x, y, max, lh, lines) {
  const words = text.split(" ");
  let line = "", n = 0;
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (g.measureText(next).width > max && line) {
      g.fillText(line, x, y + n * lh);
      line = w;
      if (++n === lines - 1) break;
    } else line = next;
  }
  g.fillText(fit(g, line, max), x, y + n * lh);
}

function pill(g, x, y, text, color) {
  g.font = "600 36px Inter";
  const w = g.measureText(text).width + 64;
  g.fillStyle = color;
  roundRect(g, x, y, w, 72, 36);
  g.fill();
  g.fillStyle = "#ffffff";
  g.fillText(text, x + 32, y + 49);
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}
