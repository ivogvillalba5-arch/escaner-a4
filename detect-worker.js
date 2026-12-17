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

// ¿Qué parte de cada lado separa dos zonas distintas (adentro y afuera de la hoja)?
// Una hoja real tiene contraste a lo largo de sus 4 lados; una zona clara de la mesa o el borde de la foto, no.
function support(quad, g, W, H, polar) {
  const d = g.data, res = [], off = Math.max(3, Math.round(Math.hypot(W, H) * 0.006));
  const cx = quad.reduce((s, p) => s + p[0], 0) / 4, cy = quad.reduce((s, p) => s + p[1], 0) / 4;
  const at = (x, y) => d[Math.round(y) * W + Math.round(x)];
  for (let i = 0; i < 4; i++) {
    const a = quad[i], b = quad[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L;
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    if ((cx - mx) * nx + (cy - my) * ny < 0) { nx = -nx; ny = -ny; } // n apunta hacia adentro
    const n = Math.max(16, Math.round(L / 4)); let pos = 0, neg = 0, tot = 0;
    for (let k = 1; k < n; k++) {
      const t = k / n, x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
      tot++;
      const xi = x + nx * off, yi = y + ny * off, xo = x - nx * off, yo = y - ny * off;
      if (xo < 1 || yo < 1 || xo > W - 2 || yo > H - 2 || xi < 1 || yi < 1 || xi > W - 2 || yi > H - 2) continue;
      const df = at(xi, yi) - at(xo, yo);
      if (df >= 10) pos++; else if (df <= -10) neg++;
    }
    res.push(polar === 1 ? pos / tot : polar === -1 ? neg / tot : Math.max(pos, neg) / tot);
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
    if (a0 < tot * 0.08) { c.delete(); continue; }
    const hull = new cv.Mat(); cv.convexHull(c, hull, false, true);
    const hullA = cv.contourArea(hull), peri = cv.arcLength(hull, true), quads = [];
    for (const eps of [0.015, 0.02, 0.03, 0.045, 0.06]) {
      const ap = new cv.Mat(); cv.approxPolyDP(hull, ap, eps * peri, true);
      let q = null; if (ap.rows === 4) { q = []; for (let k = 0; k < 4; k++) q.push([ap.data32S[k * 2], ap.data32S[k * 2 + 1]]); }
      ap.delete(); if (q) { quads.push(q); break; }
    }
    // Además, el cuadrilátero más grande que entra en el contorno (más fiel cuando una esquina queda en sombra).
    const H2 = []; for (let k = 0; k < hull.rows; k++) H2.push([hull.data32S[k * 2], hull.data32S[k * 2 + 1]]);
    if (H2.length >= 4) quads.push(maxQuad(H2));
    hull.delete(); c.delete();
    for (let quad of quads) {
      quad = order(quad);
      const a = area(quad), fit = a / (hullA + 1e-9);
      if (a > tot * 0.985 || fit < 0.85 || !angleOk(quad)) continue;
      let edge = 0; for (const p of quad) if (p[0] < 4 || p[1] < 4 || p[0] > W - 5 || p[1] > H - 5) edge++;
      if (edge) continue; // la hoja tiene que verse entera
      out.push({ quad, score: a * Math.min(1, fit) });
    }
  }
  contours.delete(); hier.delete();
}

// Afinado: cada lado se reemplaza por la recta del borde real más cercano (Hough) y las esquinas
// salen de cruzar esas rectas. Corrige esquinas tapadas por sombras o con el contorno cortado.
function lineOf(x1, y1, x2, y2) { const a = y2 - y1, b = x1 - x2, n = Math.hypot(a, b) || 1; return [a / n, b / n, -(a * x1 + b * y1) / n]; }
function cross(l1, l2) { const d = l1[0] * l2[1] - l2[0] * l1[1]; if (Math.abs(d) < 1e-6) return null; return [(l1[1] * l2[2] - l2[1] * l1[2]) / d, (l2[0] * l1[2] - l1[0] * l2[2]) / d]; }
function refine(quad, segs, W, H) {
  const diag = Math.hypot(W, H), lines = [];
  for (let i = 0; i < 4; i++) {
    const a = quad[i], b = quad[(i + 1) % 4], L = lineOf(a[0], a[1], b[0], b[1]);
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let best = null, bs = 0;
    for (const s of segs) {
      let da = Math.abs(s.ang - ang) % Math.PI; if (da > Math.PI / 2) da = Math.PI - da;
      if (da > 12 * Math.PI / 180) continue;
      const dist = Math.abs(L[0] * s.mx + L[1] * s.my + L[2]);
      if (dist > diag * 0.06) continue;
      // el segmento tiene que caer a lo largo del lado (no en la prolongación lejana)
      const t = ((s.mx - a[0]) * (b[0] - a[0]) + (s.my - a[1]) * (b[1] - a[1])) / (len * len);
      if (t < -0.25 || t > 1.25) continue;
      const sc = s.len * (1 - dist / (diag * 0.06)) * Math.cos(da);
      if (sc > bs) { bs = sc; best = s; }
    }
    lines.push(best && best.len > len * 0.25 ? lineOf(best.x1, best.y1, best.x2, best.y2) : L);
  }
  const q = [];
  for (let i = 0; i < 4; i++) {
    const p = cross(lines[(i + 3) % 4], lines[i]); if (!p) return null;
    if (p[0] < -W * .02 || p[1] < -H * .02 || p[0] > W * 1.02 || p[1] > H * 1.02) return null;
    q.push([Math.max(0, Math.min(W - 1, p[0])), Math.max(0, Math.min(H - 1, p[1]))]);
  }
  return q;
}

function detect(img) {
  const DBG = typeof DEBUG !== 'undefined';
  const W = img.width, H = img.height;
  const src = cv.matFromImageData(img), gray = new cv.Mat(), m = new cv.Mat(), blur = new cv.Mat(), e = new cv.Mat(), tmp = new cv.Mat();
  const k3 = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(3, 3));
  const k9 = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(9, 9));
  const k15 = cv.getStructuringElement(cv.MORPH_RECT, new cv.Size(15, 15));
  cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
  // Cierre morfológico: borra el texto de la hoja y deja el contorno.
  cv.morphologyEx(gray, m, cv.MORPH_CLOSE, k9);
  cv.GaussianBlur(m, blur, new cv.Size(5, 5), 0);
  const out = [], tag = n => { const before = out.length; return () => { if (DBG) console.log(n, out.length - before); }; };
  // 1) Bordes (Canny) con varios umbrales, de suaves a fuertes.
  for (const [lo, hi] of [[10, 30], [20, 60], [40, 120], [75, 200]]) {
    const t = tag('canny' + lo); cv.Canny(blur, e, lo, hi); cv.dilate(e, e, k3); candidates(e, W, H, out); t();
  }
  // 2) Brillo: la hoja suele ser lo más claro. Se prueba con varios cortes.
  const hist = new Uint32Array(256); for (let i = 0; i < blur.data.length; i++) hist[blur.data[i]]++;
  const pct = p => { let acc = 0, i = 0; for (; i < 255; i++) { acc += hist[i]; if (acc >= blur.data.length * p) break; } return i; };
  for (const p of [0.35, 0.5, 0.65, 0.8]) {
    const t = tag('bright' + p); cv.threshold(blur, e, pct(p), 255, cv.THRESH_BINARY);
    cv.morphologyEx(e, e, cv.MORPH_OPEN, k15); candidates(e, W, H, out); t();
  }
  { const t = tag('otsu'); cv.threshold(blur, e, 0, 255, cv.THRESH_BINARY + cv.THRESH_OTSU); cv.morphologyEx(e, e, cv.MORPH_OPEN, k15); candidates(e, W, H, out); t(); }
  // 3) Color: la hoja es blanca (poco saturada) y la mesa de madera o de color, no.
  const rgb = new cv.Mat(), hsv = new cv.Mat(), ch = new cv.MatVector();
  cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB); cv.cvtColor(rgb, hsv, cv.COLOR_RGB2HSV); cv.split(hsv, ch);
  const sat = ch.get(1); cv.morphologyEx(sat, sat, cv.MORPH_CLOSE, k9); cv.GaussianBlur(sat, sat, new cv.Size(7, 7), 0);
  { const t = tag('sat'); cv.threshold(sat, e, 0, 255, cv.THRESH_BINARY_INV + cv.THRESH_OTSU); cv.morphologyEx(e, e, cv.MORPH_OPEN, k15); candidates(e, W, H, out); t(); }
  { const t = tag('satcanny'); cv.Canny(sat, e, 10, 35); cv.dilate(e, e, k3); candidates(e, W, H, out); t(); }
  // Segmentos rectos largos (bordes del papel) para afinar las esquinas.
  const segs = [];
  { const ls = new cv.Mat(); cv.Canny(blur, e, 15, 45);
    cv.HoughLinesP(e, ls, 1, Math.PI / 180, 30, Math.min(W, H) * 0.1, 12);
    for (let i = 0; i < ls.rows; i++) {
      const [x1, y1, x2, y2] = ls.data32S.slice(i * 4, i * 4 + 4);
      segs.push({ x1, y1, x2, y2, mx: (x1 + x2) / 2, my: (y1 + y2) / 2, len: Math.hypot(x2 - x1, y2 - y1), ang: Math.atan2(y2 - y1, x2 - x1) });
    }
    ls.delete(); if (DBG) console.log('segs', segs.length); }
  // Rectas: se agrupan los segmentos que están sobre la misma recta.
  const lines = [];
  const addLine = (x1, y1, x2, y2, len) => {
    let th = Math.atan2(y2 - y1, x2 - x1); if (th < 0) th += Math.PI; if (th >= Math.PI) th -= Math.PI;
    const nx = -Math.sin(th), ny = Math.cos(th), rho = nx * x1 + ny * y1;
    for (const l of lines) {
      let dt = Math.abs(l.th - th); if (dt > Math.PI / 2) dt = Math.PI - dt;
      const rho2 = l.nx * (x1 + x2) / 2 + l.ny * (y1 + y2) / 2;
      if (dt < 3 * Math.PI / 180 && Math.abs(rho2 - l.rho) < 6) { l.len += len; return; }
    }
    lines.push({ th, nx, ny, rho, x1, y1, x2, y2, len });
  };
  segs.sort((a, b) => b.len - a.len).forEach(g => addLine(g.x1, g.y1, g.x2, g.y2, g.len));
  for (const c of out) for (let i = 0; i < 4; i++) { const a = c.quad[i], b = c.quad[(i + 1) % 4]; addLine(a[0], a[1], b[0], b[1], 0.5 * Math.hypot(b[0] - a[0], b[1] - a[1])); }
  const isH = l => Math.abs(Math.sin(l.th)) < Math.SQRT1_2;
  const hs = lines.filter(isH).sort((a, b) => b.len - a.len).slice(0, 12), vs = lines.filter(l => !isH(l)).sort((a, b) => b.len - a.len).slice(0, 12);
  if (DBG) console.log('lines h', hs.length, 'v', vs.length);
  const L = l => lineOf(l.x1, l.y1, l.x2, l.y2), tot = W * H;
  for (let i = 0; i < hs.length; i++) for (let j = i + 1; j < hs.length; j++) for (let k = 0; k < vs.length; k++) for (let m = k + 1; m < vs.length; m++) {
    const h1 = L(hs[i]), h2 = L(hs[j]), v1 = L(vs[k]), v2 = L(vs[m]);
    const ps = [cross(h1, v1), cross(h1, v2), cross(h2, v2), cross(h2, v1)];
    if (ps.some(p => !p || p[0] < 3 || p[1] < 3 || p[0] > W - 4 || p[1] > H - 4)) continue;
    const q = order(ps), a = area(q);
    if (a < tot * 0.08 || a > tot * 0.97 || !angleOk(q)) continue;
    out.push({ quad: q, score: a, lines: true });
  }
  // Verificación sobre la imagen suavizada (sin el texto).
  let best = null;
  for (const c of out) {
    // La hoja casi siempre es más clara que lo que la rodea; si no, se acepta igual con contraste fuerte.
    const sb = support(c.quad, blur, W, H, 1), sa = support(c.quad, blur, W, H, 0);
    const mb = Math.min(...sb), eb = sb.reduce((x, y) => x + y, 0) / 4;
    const ma = Math.min(...sa), ea = sa.reduce((x, y) => x + y, 0) / 4;
    let q = 0;
    // Proporción de hoja (A4 es 1,41; se deja margen para la perspectiva y para tickets largos).
    const d = i => Math.hypot(c.quad[(i + 1) % 4][0] - c.quad[i][0], c.quad[(i + 1) % 4][1] - c.quad[i][1]);
    const w2 = (d(0) + d(2)) / 2, h2 = (d(1) + d(3)) / 2, ratio = Math.max(w2, h2) / Math.min(w2, h2);
    if (ratio <= 2.6 && mb >= 0.5 && eb >= 0.7) q = eb;
    if (DBG && q) console.log('ok', JSON.stringify(c.quad.map(p => p.map(Math.round))), sb.map(v => v.toFixed(2)).join(' '));
    if (!q) continue;
    const sc = c.score * q * q * q;
    if (!best || sc > best.sc) best = { q: c.quad, sc };
  }
  sat.delete(); ch.delete(); hsv.delete(); rgb.delete();
  [src, gray, m, blur, e, tmp, k3, k9, k15].forEach(x => x.delete());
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
