// Detección de la hoja con OpenCV, en segundo plano para no trabar la pantalla.
let cv = null, ready = null;

function load() {
  if (ready) return ready;
  ready = new Promise((resolve, reject) => {
    try {
      importScripts('vendor/opencv.js');
      let c = self.cv;
      const done = m => { cv = m; resolve(); };
      if (c && c.Mat) return done(c);
      if (c instanceof Promise) return c.then(done, reject);
      if (c && typeof c.then === 'function') {
        c.then(m => { const x = m; delete x.then; done(x); });
        return;
      }
      if (c) { c.onRuntimeInitialized = () => done(c); return; }
      reject(new Error('sin opencv'));
    } catch (e) { reject(e); }
  });
  return ready;
}

function area(q) { let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; }
function order(q) {
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  q = q.slice().sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let m = 0; for (let i = 1; i < 4; i++) if (q[i][0] + q[i][1] < q[m][0] + q[m][1]) m = i;
  return [0, 1, 2, 3].map(i => q[(i + m) % 4]);
}
// Cuadrilátero de área máxima dentro de un polígono convexo.
function maxQuad(H) {
  const f = [p => p[0] + p[1], p => -(p[0] - p[1]), p => -(p[0] + p[1]), p => p[0] - p[1]];
  const idx = f.map(fn => { let m = 0; H.forEach((p, i) => { if (fn(p) < fn(H[m])) m = i; }); return m; });
  for (let it = 0; it < 4; it++) for (let j = 0; j < 4; j++) {
    let bi = idx[j], ba = -1;
    for (let m = 0; m < H.length; m++) { idx[j] = m; const a = area(idx.map(i => H[i])); if (a > ba) { ba = a; bi = m; } }
    idx[j] = bi;
  }
  return idx.map(i => H[i]);
}
function angleOk(q) {
  // Ningún ángulo interno demasiado cerrado o abierto (una hoja vista en perspectiva).
  for (let i = 0; i < 4; i++) {
    const p = q[(i + 3) % 4], c = q[i], n = q[(i + 1) % 4];
    const a = [p[0] - c[0], p[1] - c[1]], b = [n[0] - c[0], n[1] - c[1]];
    const cos = (a[0] * b[0] + a[1] * b[1]) / (Math.hypot(...a) * Math.hypot(...b) + 1e-9);
    if (Math.abs(cos) > 0.7) return false; // fuera de ~45°–135°
  }
  return true;
}

// ¿Qué parte de cada lado del cuadrilátero coincide con un borde real de la imagen?
// Una hoja de verdad tiene bordes nítidos en los 4 lados; una zona clara de la mesa o el borde de la foto, no.
function support(quad, edges, W, H) {
  const d = edges.data, res = [];
  for (let i = 0; i < 4; i++) {
    const a = quad[i], b = quad[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(12, Math.round(L / 3)); let hit = 0, tot = 0;
    for (let k = 1; k < n; k++) {
      const t = k / n, x = Math.round(a[0] + (b[0] - a[0]) * t), y = Math.round(a[1] + (b[1] - a[1]) * t);
      tot++;
      if (x < 3 || y < 3 || x > W - 4 || y > H - 4) continue; // pegado al borde de la foto: no cuenta
      if (d[y * W + x]) hit++;
    }
    res.push(hit / tot);
  }
  return res;
}
function candidates(mat, W, H, out) {
  const contours = new cv.MatVector(), hier = new cv.Mat();
  cv.findContours(mat, contours, hier, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
  const tot = W * H;
  for (let i = 0; i < contours.size(); i++) {
    const c = contours.get(i);
    const a0 = cv.contourArea(c);
    if (a0 < tot * 0.12) { c.delete(); continue; }
    const hull = new cv.Mat(); cv.convexHull(c, hull, false, true);
    const peri = cv.arcLength(hull, true);
    let quad = null;
    for (const eps of [0.015, 0.02, 0.03, 0.045, 0.06]) {
      const ap = new cv.Mat(); cv.approxPolyDP(hull, ap, eps * peri, true);
      if (ap.rows === 4) { quad = []; for (let k = 0; k < 4; k++) quad.push([ap.data32S[k * 2], ap.data32S[k * 2 + 1]]); }
      ap.delete(); if (quad) break;
    }
    let fit = 1;
    if (!quad) {
      const H2 = []; for (let k = 0; k < hull.rows; k++) H2.push([hull.data32S[k * 2], hull.data32S[k * 2 + 1]]);
      if (H2.length >= 4) { quad = maxQuad(H2); fit = area(quad) / (cv.contourArea(hull) + 1e-9); }
    }
    hull.delete(); c.delete();
    if (!quad) continue;
    quad = order(quad);
    const a = area(quad);
    if (a > tot * 0.985 || fit < 0.9 || !angleOk(quad)) continue;
    // Penaliza si casi todo el borde coincide con el borde de la imagen.
    let edge = 0; for (const p of quad) if (p[0] < 4 || p[1] < 4 || p[0] > W - 5 || p[1] > H - 5) edge++;
    if (edge) continue; // la hoja tiene que verse entera
    out.push({ quad, score: a * fit });
  }
  contours.delete(); hier.delete();
}

function detect(img) {
  const W = img.width, H = img.height;
  const src = cv.matFromImageData(img), gray = new cv.Mat(), blur = new cv.Mat(), m = new cv.Mat(), e = new cv.Mat();
  cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
  // Cierre morfológico: borra el texto de la hoja y deja el contorno.
  const k9 = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(9, 9)), k3 = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3));
  cv.morphologyEx(gray, m, cv.MORPH_CLOSE, k9);
  cv.GaussianBlur(m, blur, new cv.Size(5, 5), 0);
  const out = [];
  // Umbrales de Canny automáticos según la mediana.
  const hist = new Uint32Array(256); for (let i = 0; i < blur.data.length; i++) hist[blur.data[i]]++;
  let acc = 0, med = 0; for (; med < 255; med++) { acc += hist[med]; if (acc > blur.data.length / 2) break; }
  for (const [lo, hi] of [[Math.max(10, 0.5 * med), Math.min(255, 1.2 * med)], [30, 90], [60, 180]]) {
    cv.Canny(blur, e, lo, hi); cv.dilate(e, e, k3); candidates(e, W, H, out);
  }
  // Umbral de Otsu (hoja clara sobre fondo oscuro, o al revés).
  cv.threshold(blur, e, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU); candidates(e, W, H, out);
  cv.bitwise_not(e, e); candidates(e, W, H, out);
  // Saturación: sirve cuando la mesa tiene color y la hoja es blanca.
  // Mapa de bordes para verificar (sobre la imagen suavizada, ensanchado 2 px).
  const sup = new cv.Mat(), g2 = new cv.Mat(), k5 = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(5, 5));
  cv.GaussianBlur(gray, g2, new cv.Size(5, 5), 0);
  cv.Canny(g2, sup, Math.max(8, 0.33 * med), Math.max(25, 0.9 * med)); cv.dilate(sup, sup, k5);
  g2.delete(); k5.delete();
  const hsv = new cv.Mat(), ch = new cv.MatVector(); cv.cvtColor(src, hsv, cv.COLOR_RGBA2RGB); cv.cvtColor(hsv, hsv, cv.COLOR_RGB2HSV); cv.split(hsv, ch);
  const s = ch.get(1); cv.GaussianBlur(s, s, new cv.Size(7, 7), 0); cv.threshold(s, e, 0, 255, cv.THRESH_BINARY_INV + cv.THRESH_OTSU);
  cv.morphologyEx(e, e, cv.MORPH_OPEN, k9); candidates(e, W, H, out);
  s.delete(); ch.delete(); hsv.delete();
  [src, gray, blur, m, e, k9, k3].forEach(x => x.delete());
  if (!out.length) { sup.delete(); return null; }
  let best = null;
  for (const c of out) {
    const s = support(c.quad, sup, W, H), mn = Math.min(...s), mean = s.reduce((x, y) => x + y, 0) / 4;
    if (mn < 0.5 || mean < 0.7) continue;
    const sc = c.score * mean;
    if (!best || sc > best.sc) best = { q: c.quad, sc };
  }
  sup.delete();
  return best ? best.q : null;
}

self.onmessage = async ev => {
  const { id, img } = ev.data;
  try {
    await load();
    const q = detect(img);
    self.postMessage({ id, quad: q, ok: true });
  } catch (err) {
    self.postMessage({ id, quad: null, ok: false, error: String(err) });
  }
};
load().then(() => self.postMessage({ ready: true })).catch(() => self.postMessage({ ready: false }));
