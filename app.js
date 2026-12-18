'use strict';
const APP_VERSION = 9;
const DBG = /debug/.test(location.search);
{
const $ = i => document.getElementById(i);
const S = { queue: [], total: 0, done: 0, src: null, sd: null, quad: null, k: 1, pages: [], filter: 'doc', orient: 'auto', busy: false, hint: null };

/* =========================================================
   Detector (OpenCV en un worker, con plan B en JavaScript)
   ========================================================= */
const det = { w: null, ready: false, id: 0, cb: new Map(), readyP: null };
det.readyP = new Promise(res => {
  try {
    det.w = new Worker('detect-worker.js');
    det.w.onmessage = e => {
      const d = e.data;
      if ('ready' in d) { det.ready = d.ready; res(d.ready); return; }
      const f = det.cb.get(d.id); if (f) { det.cb.delete(d.id); f(d.ok ? d.quad : undefined); }
    };
    det.w.onerror = () => { det.ready = false; res(false); };
  } catch (e) { res(false); }
});
function small(source, sw, sh, max) {
  const k = Math.min(1, max / Math.max(sw, sh)), c = document.createElement('canvas');
  c.width = Math.max(8, Math.round(sw * k)); c.height = Math.max(8, Math.round(sh * k));
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(source, 0, 0, c.width, c.height);
  return { img: x.getImageData(0, 0, c.width, c.height), k: c.width / sw };
}
function cvDetect(source, sw, sh, max, timeout = 8000) {
  if (!det.w || !det.ready) return Promise.resolve(undefined);
  const { img, k } = small(source, sw, sh, max);
  return new Promise(r => {
    const id = ++det.id;
    det.cb.set(id, q => r(q === undefined ? undefined : q && q.map(p => [p[0] / k, p[1] / k])));
    det.w.postMessage({ id, img }, [img.data.buffer]);
    setTimeout(() => { if (det.cb.has(id)) { det.cb.delete(id); r(undefined); } }, timeout);
  });
}
async function detectAny(c) {
  if (det.w && !det.ready) await Promise.race([det.readyP, new Promise(r => setTimeout(r, 6000))]);
  const q = await cvDetect(c, c.width, c.height, 1000);
  // null = OpenCV miró y no hay hoja (no inventar una); undefined = OpenCV no está disponible.
  return q === undefined ? detectJS(c) : q;
}

/* ---------- utilidades geométricas ---------- */
function hull(p) {
  p.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (let i = p.length - 1; i >= 0; i--) { const q = p[i]; while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  lo.pop(); up.pop(); return lo.concat(up);
}
function area(q) { let s = 0; for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; s += a[0] * b[1] - b[0] * a[1]; } return Math.abs(s) / 2; }
function order(q) {
  const cx = q.reduce((s, p) => s + p[0], 0) / 4, cy = q.reduce((s, p) => s + p[1], 0) / 4;
  q = q.slice().sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
  let m = 0; for (let i = 1; i < 4; i++) if (q[i][0] + q[i][1] < q[m][0] + q[m][1]) m = i;
  return [0, 1, 2, 3].map(i => q[(i + m) % 4]);
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/* ---------- plan B: hoja clara sobre fondo oscuro ---------- */
function detectJS(c) {
  const k = Math.min(1, 480 / Math.max(c.width, c.height)), w = Math.max(8, Math.round(c.width * k)), h = Math.max(8, Math.round(c.height * k));
  const t = document.createElement('canvas'); t.width = w; t.height = h;
  const x = t.getContext('2d', { willReadFrequently: true }); x.filter = 'blur(2px)'; x.drawImage(c, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, n = w * h, g = new Uint8Array(n), hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) { const v = (d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8; g[i] = v; hist[v]++; }
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sB = 0, wB = 0, best = -1, th = 128;
  for (let i = 0; i < 256; i++) { wB += hist[i]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += i * hist[i]; const v = wB * wF * ((sB / wB) - (sum - sB) / wF) ** 2; if (v > best) { best = v; th = i; } }
  const lab = new Int32Array(n), st = new Int32Array(n); let bl = 0, bs = -1, cur = 0;
  for (let i = 0; i < n; i++) {
    if (g[i] <= th || lab[i]) continue; cur++; let sp = 0, a = 0, e = 0; st[sp++] = i; lab[i] = cur;
    while (sp) {
      const p = st[--sp]; a++; const px = p % w, py = (p - px) / w;
      if (px == 0 || py == 0 || px == w - 1 || py == h - 1) e++;
      if (px > 0 && !lab[p - 1] && g[p - 1] > th) { lab[p - 1] = cur; st[sp++] = p - 1; }
      if (px < w - 1 && !lab[p + 1] && g[p + 1] > th) { lab[p + 1] = cur; st[sp++] = p + 1; }
      if (py > 0 && !lab[p - w] && g[p - w] > th) { lab[p - w] = cur; st[sp++] = p - w; }
      if (py < h - 1 && !lab[p + w] && g[p + w] > th) { lab[p + w] = cur; st[sp++] = p + w; }
    }
    const s = a - e * 4; if (s > bs) { bs = s; bl = cur; }
  }
  if (!bl || bs < n * .08) return null;
  const pts = [];
  for (let y = 0; y < h; y++) { let mn = -1, mx = -1; for (let x2 = 0; x2 < w; x2++) if (lab[y * w + x2] == bl) { if (mn < 0) mn = x2; mx = x2; } if (mn >= 0) { pts.push([mn, y]); pts.push([mx + 1, y]); } }
  const H = hull(pts); if (H.length < 4) return null;
  const f = [p => p[0] + p[1], p => -(p[0] - p[1]), p => -(p[0] + p[1]), p => p[0] - p[1]];
  const idx = f.map(fn => { let m = 0; H.forEach((p, i) => { if (fn(p) < fn(H[m])) m = i; }); return m; });
  for (let it = 0; it < 4; it++) for (let j = 0; j < 4; j++) { let bi = idx[j], ba = -1; for (let m = 0; m < H.length; m++) { idx[j] = m; const a = area(idx.map(i => H[i])); if (a > ba) { ba = a; bi = m; } } idx[j] = bi; }
  const q = idx.map(i => [H[i][0] / k, H[i][1] / k]);
  const A = area(q); if (A < c.width * c.height * .08 || A > c.width * c.height * .97) return null;
  for (const p of q) if (p[0] < c.width * .01 || p[1] < c.height * .01 || p[0] > c.width * .99 || p[1] > c.height * .99) return null;
  return order(q);
}
function fullQuad() { const w = S.src.width, h = S.src.height, m = Math.min(w, h) * .04; return [[m, m], [w - m, m], [w - m, h - m], [m, h - m]]; }

/* =========================================================
   Carga, perspectiva y filtros
   ========================================================= */
async function loadFile(f) {
  let im;
  try { im = await createImageBitmap(f, { imageOrientation: 'from-image' }); }
  catch (e) { im = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = URL.createObjectURL(f); }); }
  const w = im.width, h = im.height, k = Math.min(1, 4096 / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
  return c;
}
function setSrc(c) { S.src = c; S.sd = c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height); }

function warp(q, W, H) {
  const [p0, p1, p2, p3] = q, sw = S.sd.width, sh = S.sd.height, sd = S.sd.data;
  const dx1 = p1[0] - p2[0], dx2 = p3[0] - p2[0], dx3 = p0[0] - p1[0] + p2[0] - p3[0], dy1 = p1[1] - p2[1], dy2 = p3[1] - p2[1], dy3 = p0[1] - p1[1] + p2[1] - p3[1];
  let a, b, c, d, e, f, g = 0, hh = 0;
  if (Math.abs(dx3) < 1e-9 && Math.abs(dy3) < 1e-9) { a = p1[0] - p0[0]; b = p3[0] - p0[0]; c = p0[0]; d = p1[1] - p0[1]; e = p3[1] - p0[1]; f = p0[1]; }
  else {
    const det = dx1 * dy2 - dx2 * dy1; g = (dx3 * dy2 - dx2 * dy3) / det; hh = (dx1 * dy3 - dx3 * dy1) / det;
    a = p1[0] - p0[0] + g * p1[0]; b = p3[0] - p0[0] + hh * p3[0]; c = p0[0]; d = p1[1] - p0[1] + g * p1[1]; e = p3[1] - p0[1] + hh * p3[1]; f = p0[1];
  }
  const out = new ImageData(W, H), od = out.data; let o = 0;
  for (let y = 0; y < H; y++) {
    const v = (y + .5) / H;
    for (let x = 0; x < W; x++, o += 4) {
      const u = (x + .5) / W, den = g * u + hh * v + 1;
      let X = (a * u + b * v + c) / den - .5, Y = (d * u + e * v + f) / den - .5;
      if (X < 0) X = 0; else if (X > sw - 1.001) X = sw - 1.001; if (Y < 0) Y = 0; else if (Y > sh - 1.001) Y = sh - 1.001;
      const x0 = X | 0, y0 = Y | 0, fx = X - x0, fy = Y - y0, i = (y0 * sw + x0) * 4, j = i + sw * 4;
      for (let ch = 0; ch < 3; ch++) { const t = sd[i + ch] + (sd[i + 4 + ch] - sd[i + ch]) * fx, bt = sd[j + ch] + (sd[j + 4 + ch] - sd[j + ch]) * fx; od[o + ch] = t + (bt - t) * fy; }
      od[o + 3] = 255;
    }
  }
  return out;
}

function filt(img, mode) {
  const d = img.data, W = img.width, H = img.height, n = W * H;
  if (mode == 'color') {
    const hs = new Uint32Array(256); for (let i = 0; i < n; i++) hs[(d[i * 4] * 77 + d[i * 4 + 1] * 150 + d[i * 4 + 2] * 29) >> 8]++;
    let lo = 0, hi = 255, acc = 0; for (; lo < 255; lo++) { acc += hs[lo]; if (acc > n * .01) break; } acc = 0; for (; hi > 0; hi--) { acc += hs[hi]; if (acc > n * .02) break; }
    if (hi - lo < 30) return img; const s = 255 / (hi - lo);
    for (let i = 0; i < n * 4; i++) { if ((i & 3) == 3) continue; const v = (d[i] - lo) * s; d[i] = v < 0 ? 0 : v > 255 ? 255 : v; }
    return img;
  }
  const g0 = new Float32Array(n); for (let i = 0; i < n; i++) g0[i] = d[i * 4] * .299 + d[i * 4 + 1] * .587 + d[i * 4 + 2] * .114;
  // Enfoque suave (máscara de desenfoque 3×3): letras más nítidas sin granos.
  const g = new Float32Array(n);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (x == 0 || y == 0 || x == W - 1 || y == H - 1) { g[i] = g0[i]; continue; }
    const bl = (g0[i - W - 1] + 2 * g0[i - W] + g0[i - W + 1] + 2 * g0[i - 1] + 4 * g0[i] + 2 * g0[i + 1] + g0[i + W - 1] + 2 * g0[i + W] + g0[i + W + 1]) / 16;
    const v = g0[i] + (g0[i] - bl) * 0.8; g[i] = v < 0 ? 0 : v > 255 ? 255 : v;
  }
  // Fondo local (media en una ventana grande): quita sombras y deja el papel blanco parejo.
  const W1 = W + 1, I = new Float64Array(W1 * (H + 1));
  for (let y = 0; y < H; y++) { let r = 0; for (let x = 0; x < W; x++) { r += g0[y * W + x]; I[(y + 1) * W1 + x + 1] = I[y * W1 + x + 1] + r; } }
  const R = Math.max(10, Math.round(W / 18));
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(0, y - R), y1 = Math.min(H, y + R + 1);
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(0, x - R), x1 = Math.min(W, x + R + 1);
      const m = (I[y1 * W1 + x1] - I[y0 * W1 + x1] - I[y1 * W1 + x0] + I[y0 * W1 + x0]) / ((y1 - y0) * (x1 - x0));
      let v = g[y * W + x] / Math.max(m * 0.97, 8); // 1 = papel; menos = tinta
      if (mode == 'bn') v = v < 0.8 ? 0 : 255;
      else { v = v >= 0.92 ? 1 : Math.pow(Math.max(0, (v - 0.15) / 0.77), 2.2); v *= 255; } // curva suave: blancos limpios, grises conservados
      const o = (y * W + x) * 4; d[o] = d[o + 1] = d[o + 2] = v;
    }
  }
  return img;
}

/* =========================================================
   Texto derecho: inclinación fina + 90° / 180°
   ========================================================= */
function inkPoints(c) {
  const k = Math.min(1, 900 / Math.max(c.width, c.height)), w = Math.round(c.width * k), h = Math.round(c.height * k);
  const t = document.createElement('canvas'); t.width = w; t.height = h;
  const x = t.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, 0, w, h);
  const d = x.getImageData(0, 0, w, h).data, n = w * h, g = new Float32Array(n);
  for (let i = 0; i < n; i++) g[i] = d[i * 4] * .3 + d[i * 4 + 1] * .59 + d[i * 4 + 2] * .11;
  const W1 = w + 1, I = new Float64Array(W1 * (h + 1));
  for (let y = 0; y < h; y++) { let r = 0; for (let x2 = 0; x2 < w; x2++) { r += g[y * w + x2]; I[(y + 1) * W1 + x2 + 1] = I[y * W1 + x2 + 1] + r; } }
  const R = Math.max(6, Math.round(w / 30)), mx = Math.round(w * .04), my = Math.round(h * .04), ink = new Uint8Array(n);
  for (let y = my; y < h - my; y++) {
    const y0 = Math.max(0, y - R), y1 = Math.min(h, y + R + 1);
    for (let x2 = mx; x2 < w - mx; x2++) {
      const x0 = Math.max(0, x2 - R), x1 = Math.min(w, x2 + R + 1);
      const m = (I[y1 * W1 + x1] - I[y0 * W1 + x1] - I[y1 * W1 + x0] + I[y0 * W1 + x0]) / ((y1 - y0) * (x1 - x0));
      if (g[y * w + x2] < m * .72 && m > 40) ink[y * w + x2] = 1;
    }
  }
  // Fuera subrayados, líneas de tablas y bordes: tramos rectos largos de tinta.
  const lh = Math.max(12, Math.round(w * .035)), lv = Math.max(12, Math.round(h * .025)), keep = ink.slice();
  for (let y = 0; y < h; y++) { let st = -1; for (let x2 = 0; x2 <= w; x2++) { const on = x2 < w && ink[y * w + x2]; if (on && st < 0) st = x2; if (!on && st >= 0) { if (x2 - st > lh) for (let q = st; q < x2; q++) { keep[y * w + q] = 0; if (y > 0) keep[(y - 1) * w + q] = 0; if (y < h - 1) keep[(y + 1) * w + q] = 0; } st = -1; } } }
  for (let x2 = 0; x2 < w; x2++) { let st = -1; for (let y = 0; y <= h; y++) { const on = y < h && ink[y * w + x2]; if (on && st < 0) st = y; if (!on && st >= 0) { if (y - st > lv) for (let q = st; q < y; q++) { keep[q * w + x2] = 0; if (x2 > 0) keep[q * w + x2 - 1] = 0; if (x2 < w - 1) keep[q * w + x2 + 1] = 0; } st = -1; } } }
  const pts = []; for (let y = 0; y < h; y++) for (let x2 = 0; x2 < w; x2++) if (keep[y * w + x2]) pts.push(x2, y);
  return { pts: new Float32Array(pts), w, h };
}
// Nitidez del perfil horizontal tras rotar los puntos -θ: alto cuando las líneas de texto quedan horizontales.
function profScore(P, th, len) {
  const c = Math.cos(th), s = Math.sin(th), bins = new Float32Array(len * 2 + 4), off = len;
  for (let i = 0; i < P.length; i += 2) { const v = -P[i] * s + P[i + 1] * c + off; bins[v | 0]++; }
  let sc = 0; for (let i = 1; i < bins.length; i++) { const dd = bins[i] - bins[i - 1]; sc += dd * dd; }
  return sc;
}
function bestAngle(P, len) {
  let best = 0, bs = -1, sum = 0, cnt = 0;
  for (let a = -7; a <= 7.001; a += .5) { const v = profScore(P, a * Math.PI / 180, len); sum += v; cnt++; if (v > bs) { bs = v; best = a; } }
  for (let a = best - .5; a <= best + .501; a += .05) { const v = profScore(P, a * Math.PI / 180, len); if (v > bs) { bs = v; best = a; } }
  return { angle: best, score: bs, contrast: bs / (sum / cnt) };
}
// Latín: hay más trazos que suben (b d f h k l t, tildes, mayúsculas iniciales) que los que bajan (g j p q y).
// Cada renglón vota; solo se da vuelta la hoja si la evidencia es clara (en la duda, se deja como se sacó la foto).
function upsideDown(P, th, len) {
  const c = Math.cos(th), s = Math.sin(th), prof = new Float32Array(len * 2 + 4), off = len;
  for (let i = 0; i < P.length; i += 2) { const v = -P[i] * s + P[i + 1] * c + off; prof[v | 0]++; }
  const sm = new Float32Array(prof.length); for (let i = 1; i < prof.length - 1; i++) sm[i] = (prof[i - 1] + prof[i] + prof[i + 1]) / 3;
  // renglones = tramos con tinta; dentro de cada uno, la "zona media" es donde la densidad supera la mitad del máximo del renglón
  const rows = []; let st = -1, thr = 0; for (const v of sm) if (v > thr) thr = v; thr *= .04;
  for (let i = 0; i < sm.length; i++) { const on = sm[i] > thr; if (on && st < 0) st = i; if (!on && st >= 0) { if (i - st >= 4) rows.push([st, i]); st = -1; } }
  let up = 0, down = 0, used = 0;
  for (const [a, b] of rows) {
    let mx = 0; for (let y = a; y < b; y++) if (sm[y] > mx) mx = sm[y];
    let c0 = -1, c1 = -1; for (let y = a; y < b; y++) if (sm[y] >= mx * .5) { if (c0 < 0) c0 = y; c1 = y; }
    const core = c1 - c0 + 1; if (core < 3) continue;
    let A = 0, B = 0; for (let y = a; y < c0; y++) A += prof[y]; for (let y = c1 + 1; y < b; y++) B += prof[y];
    const tot = A + B; if (tot < 6) continue;
    used++;
    if (A > B * 1.5) up++; else if (B > A * 1.5) down++;
  }
  if (used < 4 || up + down < 4) return null;
  return { up, down };
}
// Devuelve el giro total en grados a aplicar (canvas, sentido horario) o null.
function textRotation(c) {
  const { pts, w, h } = inkPoints(c);
  if (pts.length / 2 < 400) return null;
  const P90 = new Float32Array(pts.length);
  for (let i = 0; i < pts.length; i += 2) { P90[i] = h - pts[i + 1]; P90[i + 1] = pts[i]; }
  const L = Math.max(w, h) * 2;
  const r0 = bestAngle(pts, L), r9 = bestAngle(P90, L);
  const use90 = r9.score > r0.score * 1.35 && r9.contrast > 1.3;
  const r = use90 ? r9 : r0, P = use90 ? P90 : pts;
  if (r.contrast < 1.15 && !use90) return null; // no parece texto
  const ud = upsideDown(P, r.angle * Math.PI / 180, L);
  // Dar vuelta 180° por cuenta propia no es confiable con fotos reales (letra chica o borrosa): la hoja se deja
  // como se sacó la foto. Solo cuando está de costado hay que elegir hacia qué lado girarla, y ahí se usa el voto.
  const flip = use90 && !!ud && ud.down > ud.up;
  if (DBG) console.log('textRotation', JSON.stringify({ r0, r9, use90, ud, flip }));
  return { deg: (use90 ? 90 : 0) + (flip ? 180 : 0) - r.angle, base: (use90 ? 90 : 0) + (flip ? 180 : 0), fine: -r.angle };
}
function rotateCanvas(c, base, fine) {
  const swap = base % 180 !== 0, W = swap ? c.height : c.width, H = swap ? c.width : c.height;
  const o = document.createElement('canvas'); o.width = W; o.height = H;
  const x = o.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  const f = fine * Math.PI / 180, ar = Math.max(W / H, H / W);
  const sc = Math.abs(fine) > 0.01 ? Math.cos(Math.abs(f)) + Math.sin(Math.abs(f)) * ar : 1;
  x.translate(W / 2, H / 2); x.rotate(base * Math.PI / 180 + f); x.scale(sc, sc);
  x.imageSmoothingQuality = 'high'; x.drawImage(c, -c.width / 2, -c.height / 2);
  return o;
}

/* =========================================================
   Editor de esquinas
   ========================================================= */
function layout() {
  if (!S.src) return;
  const st = $('stage'), avail = Math.min(document.querySelector('main').clientWidth - 32, 980), maxH = Math.max(280, innerHeight * .62);
  const k = Math.min(avail / S.src.width, maxH / S.src.height); S.k = k;
  const w = Math.round(S.src.width * k), h = Math.round(S.src.height * k), dpr = Math.min(2, devicePixelRatio || 1);
  st.style.width = w + 'px'; st.style.height = h + 'px';
  const v = $('view'); v.width = w * dpr; v.height = h * dpr; v.style.width = w + 'px'; v.style.height = h + 'px';
  v.getContext('2d').drawImage(S.src, 0, 0, v.width, v.height);
  $('ov').setAttribute('viewBox', `0 0 ${w} ${h}`); drawOv();
}
function drawOv() {
  const k = S.k, q = S.quad.map(p => [p[0] * k, p[1] * k]), w = S.src.width * k, h = S.src.height * k;
  const mids = [0, 1, 2, 3].map(i => { const a = q[i], b = q[(i + 1) % 4]; return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; });
  $('ov').innerHTML = `<path d="M0 0H${w}V${h}H0Z M${q.map(p => p.join(' ')).join(' L')}Z" fill="#000" fill-opacity=".45" fill-rule="evenodd"/>
<polygon points="${q.map(p => p.join(',')).join(' ')}" fill="none" stroke="#b8f5d0" stroke-width="2.5"/>` +
    mids.map((p, i) => `<g class="h" data-i="${i + 4}"><circle cx="${p[0]}" cy="${p[1]}" r="22" fill="transparent"/><rect x="${p[0] - 9}" y="${p[1] - 9}" width="18" height="18" rx="5" fill="#b8f5d0" fill-opacity=".5" stroke="#b8f5d0" stroke-width="2"/></g>`).join('') +
    q.map((p, i) => `<g class="h" data-i="${i}"><circle cx="${p[0]}" cy="${p[1]}" r="30" fill="transparent"/><circle cx="${p[0]}" cy="${p[1]}" r="12" fill="#b8f5d0" fill-opacity=".35" stroke="#b8f5d0" stroke-width="3"/></g>`).join('');
}
function loupe(x, y, sx) {
  const L = $('loupe'), c = L.getContext('2d'), r = 120 / (S.k * 3), left = sx > $('stage').clientWidth / 2;
  L.style.display = 'block'; L.style.left = left ? '10px' : 'auto'; L.style.right = left ? 'auto' : '10px';
  c.fillStyle = '#000'; c.fillRect(0, 0, 240, 240);
  const sx0 = x - r / 2, sy0 = y - r / 2, cx0 = Math.max(0, sx0), cy0 = Math.max(0, sy0), cx1 = Math.min(S.src.width, sx0 + r), cy1 = Math.min(S.src.height, sy0 + r);
  if (cx1 > cx0 && cy1 > cy0) c.drawImage(S.src, cx0, cy0, cx1 - cx0, cy1 - cy0, (cx0 - sx0) * 240 / r, (cy0 - sy0) * 240 / r, (cx1 - cx0) * 240 / r, (cy1 - cy0) * 240 / r);
  c.strokeStyle = '#b8f5d0'; c.lineWidth = 2; c.beginPath(); c.moveTo(120, 95); c.lineTo(120, 145); c.moveTo(95, 120); c.lineTo(145, 120); c.stroke();
}
const ov = $('ov'); let drag = -1, grab = null;
ov.addEventListener('pointerdown', e => {
  const t = e.target.closest('[data-i]'); if (!t) return;
  drag = +t.dataset.i; ov.setPointerCapture(e.pointerId); e.preventDefault();
  const r = ov.getBoundingClientRect(), px = (e.clientX - r.left) / S.k, py = (e.clientY - r.top) / S.k;
  grab = { px, py, q: S.quad.map(p => p.slice()) };
});
ov.addEventListener('pointermove', e => {
  if (drag < 0) return;
  const r = ov.getBoundingClientRect(), px = (e.clientX - r.left) / S.k, py = (e.clientY - r.top) / S.k;
  const dx = px - grab.px, dy = py - grab.py, W = S.src.width, H = S.src.height, cl = (v, m) => Math.max(0, Math.min(m, v));
  if (drag < 4) {
    const p = [cl(grab.q[drag][0] + dx, W), cl(grab.q[drag][1] + dy, H)]; S.quad[drag] = p;
    drawOv(); loupe(p[0], p[1], p[0] * S.k);
  } else {
    const a = drag - 4, b = (a + 1) % 4;
    for (const i of [a, b]) S.quad[i] = [cl(grab.q[i][0] + dx, W), cl(grab.q[i][1] + dy, H)];
    drawOv();
  }
});
const end = () => { if (drag >= 0) { drag = -1; S.quad = order(S.quad); drawOv(); } $('loupe').style.display = 'none'; };
ov.addEventListener('pointerup', end); ov.addEventListener('pointercancel', end);
addEventListener('resize', () => layout());

function setStatus(t) { $('status').textContent = t; }
async function next() {
  if (!S.queue.length) { S.src = null; S.sd = null; $('editor').hidden = true; $('start').hidden = false; S.total = S.done = 0; return; }
  const item = S.queue.shift(); S.done++;
  $('start').hidden = true; $('editor').hidden = false; setStatus('Buscando la hoja…');
  try { setSrc(await loadFile(item.f)); } catch (e) { setStatus('No pude abrir esa imagen'); setTimeout(next, 1200); return; }
  let q = await detectAny(S.src);
  if (!q && item.hint) { // lo que se vio en vivo con la cámara
    const h = item.hint, sx = S.src.width / h.w, sy = S.src.height / h.h;
    if (Math.abs(sx - sy) / sx < .03) q = order(h.quad.map(p => [p[0] * sx, p[1] * sy]));
  }
  S.quad = q || fullQuad();
  setStatus((S.total > 1 ? `Foto ${S.done} de ${S.total} · ` : '') + (q ? 'Hoja detectada: revisá las esquinas' : 'No encontré una hoja: si hay una, ajustá las esquinas a mano'));
  layout(); $('editor').scrollIntoView({ block: 'start', behavior: 'smooth' });
}
function addFiles(list, hint) {
  const fs = [...list].filter(f => !f.type || f.type.startsWith('image/')); if (!fs.length) return;
  S.queue.push(...fs.map(f => ({ f, hint }))); S.total += fs.length; if (!S.src) next();
}
for (const id of ['cam', 'gal']) $(id).addEventListener('change', e => { if (stream) closeCam(); addFiles(e.target.files); e.target.value = ''; });

$('redetect').onclick = async () => { setStatus('Buscando la hoja…'); const q = await detectAny(S.src); S.quad = q || fullQuad(); setStatus(q ? 'Hoja detectada: revisá las esquinas' : 'No encontré una hoja: ajustá las esquinas a mano'); drawOv(); };
$('full').onclick = () => { S.quad = fullQuad(); drawOv(); };
$('rot').onclick = async () => {
  const s = S.src, c = document.createElement('canvas'); c.width = s.height; c.height = s.width;
  const x = c.getContext('2d'); x.translate(c.width, 0); x.rotate(Math.PI / 2); x.drawImage(s, 0, 0); setSrc(c);
  S.quad = (await detectAny(c)) || fullQuad(); layout();
};
$('discard').onclick = () => next();

function seg(id, key) {
  const el = $(id); const upd = () => el.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.v == S[key]));
  el.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S[key] = b.dataset.v; upd(); save(); }); return upd;
}
const updF = seg('fseg', 'filter'), updO = seg('oseg', 'orient');
$('autotext').addEventListener('change', save);

$('add').onclick = async () => {
  if (S.busy) return; S.busy = true; $('add').disabled = true; setStatus('Enderezando…');
  await new Promise(r => setTimeout(r, 40));
  let note = '';
  try {
    const q = order(S.quad), qw = (dist(q[0], q[1]) + dist(q[3], q[2])) / 2, qh = (dist(q[0], q[3]) + dist(q[1], q[2])) / 2;
    const land = S.orient == 'l' || (S.orient == 'auto' && qw > qh * 1.05);
    // Resolución según la foto: hasta 300 ppp (2480×3508), nunca menos de 200 ppp.
    const longPx = Math.max((dist(q[0], q[3]) + dist(q[1], q[2])) / 2, (dist(q[0], q[1]) + dist(q[3], q[2])) / 2);
    const LONG = Math.round(Math.max(2339, Math.min(3508, longPx * 1.1))), SHORT = Math.round(LONG / Math.SQRT2);
    let W = land ? LONG : SHORT, H = land ? SHORT : LONG;
    let c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').putImageData(warp(q, W, H), 0, 0);
    if ($('autotext').checked) {
      const r = textRotation(c);
      if (r && (r.base || Math.abs(r.fine) >= .15)) {
        c = rotateCanvas(c, r.base, Math.abs(r.fine) >= .15 ? r.fine : 0);
        const parts = [];
        if (r.base == 180) parts.push('estaba al revés');
        else if (r.base) parts.push('estaba de costado');
        if (Math.abs(r.fine) >= .15) parts.push(`texto enderezado ${Math.abs(r.fine).toFixed(1).replace('.', ',')}°`);
        note = ' · ' + parts.join(', ');
      }
    }
    W = c.width; H = c.height;
    const x = c.getContext('2d', { willReadFrequently: true });
    const img = filt(x.getImageData(0, 0, W, H), S.filter); x.putImageData(img, 0, 0);
    S.pages.push({ url: c.toDataURL('image/jpeg', S.filter == 'bn' ? .85 : .92), w: W, h: H });
    render(); toast('Página agregada' + note);
  } catch (e) { setStatus('Algo falló al procesar. Probá de nuevo.'); S.busy = false; $('add').disabled = false; return; }
  S.busy = false; $('add').disabled = false; next();
};
function toast(t) { $('msg').textContent = t; }

/* =========================================================
   Páginas y PDF
   ========================================================= */
/* ---------- guardado en el celular (sobrevive a cerrar la app) ---------- */
const dbp = new Promise(res => {
  try { const r = indexedDB.open('escaner-a4', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => res(null); }
  catch (e) { res(null); }
});
let restored = false;
async function persist() {
  if (!restored) return; // no pisar lo guardado antes de recuperarlo
  const db = await dbp; if (!db) return;
  try { const tx = db.transaction('kv', 'readwrite'), st = tx.objectStore('kv'); st.put(S.pages.map(p => ({ url: p.url, w: p.w, h: p.h })), 'pages'); st.put($('name').value, 'name'); } catch (e) { }
}
async function restore() {
  const db = await dbp;
  if (db) {
    const get = k => new Promise(r => { try { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => r(q.result); q.onerror = () => r(undefined); } catch (e) { r(undefined); } });
    const [pages, name] = await Promise.all([get('pages'), get('name')]);
    if (Array.isArray(pages) && pages.length) { S.pages = pages.concat(S.pages); toast(`Recuperé ${pages.length} ${pages.length == 1 ? 'página' : 'páginas'} del escaneo anterior.`); }
    if (name) $('name').value = name;
  }
  restored = true; render();
}

function render() {
  const n = S.pages.length;
  $('ph').textContent = n ? `Páginas (${n})` : 'Páginas'; $('empty').hidden = !!n; $('more').hidden = !n;
  $('grid').innerHTML = S.pages.map((p, i) => `<div class="pg"><img src="${p.url}" alt="Página ${i + 1}"><span class="n" aria-label="Página ${i + 1}">${i + 1}</span>
<div class="bar"><button data-a="l" data-i="${i}" aria-label="Mover antes" ${i ? '' : 'disabled'}><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg></button><button data-a="r" data-i="${i}" aria-label="Mover después" ${i < n - 1 ? '' : 'disabled'}><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg></button><button data-a="t" data-i="${i}" aria-label="Girar"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/></svg></button><button data-a="x" data-i="${i}" aria-label="Quitar"><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/></svg></button></div></div>`).join('');
  $('clear').hidden = !n;
  updExport(); persist();
}
$('grid').addEventListener('click', async e => {
  const b = e.target.closest('button[data-a]'); if (!b) return; const i = +b.dataset.i, P = S.pages;
  if (b.dataset.a == 'l') [P[i - 1], P[i]] = [P[i], P[i - 1]];
  else if (b.dataset.a == 'r') [P[i + 1], P[i]] = [P[i], P[i + 1]];
  else if (b.dataset.a == 'x') P.splice(i, 1);
  else {
    const im = new Image(); im.src = P[i].url; await im.decode();
    const c = document.createElement('canvas'); c.width = im.height; c.height = im.width;
    const x = c.getContext('2d'); x.translate(c.width, 0); x.rotate(Math.PI / 2); x.drawImage(im, 0, 0);
    P[i] = { url: c.toDataURL('image/jpeg', .92), w: c.width, h: c.height };
  }
  render();
});

function today() { const d = new Date(), z = v => String(v).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; }
let canShare = false; try { canShare = !!(navigator.canShare && navigator.canShare({ files: [new File([new Blob(['x'])], 'a.pdf', { type: 'application/pdf' })] })); } catch (e) { }
function updExport() {
  const n = S.pages.length, t = n ? ` (${n} ${n == 1 ? 'página' : 'páginas'})` : '';
  $('pdf').textContent = 'Descargar PDF' + t; $('pdf').disabled = !n;
  $('share').hidden = !canShare; $('share').textContent = 'Compartir PDF' + t; $('share').disabled = !n;
}
function buildPdf() {
  const { jsPDF } = window.jspdf; let doc;
  S.pages.forEach((p, i) => {
    const o = p.w > p.h ? 'l' : 'p', pw = o == 'l' ? 297 : 210, ph = o == 'l' ? 210 : 297;
    if (!i) doc = new jsPDF({ orientation: o, unit: 'mm', format: 'a4', compress: true }); else doc.addPage('a4', o);
    doc.addImage(p.url, 'JPEG', 0, 0, pw, ph, undefined, 'FAST');
  });
  let nm = ($('name').value.trim() || ('Escaneo ' + today())).replace(/[^\p{L}\p{N} ._-]/gu, '').trim() || 'Escaneo';
  if (!/\.pdf$/i.test(nm)) nm += '.pdf';
  return { blob: doc.output('blob'), nm };
}
$('pdf').onclick = () => {
  if (!S.pages.length) return; if (!window.jspdf) { toast('Cargando… probá en unos segundos.'); return; }
  try {
    const { blob, nm } = buildPdf(), u = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = u; a.download = nm; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
    toast(`Descargado: ${nm} (${(blob.size / 1048576).toFixed(1)} MB). Lo encontrás en Descargas.`);
  } catch (e) { toast('No se pudo armar el PDF. Probá de nuevo.'); }
};
$('share').onclick = async () => {
  if (!S.pages.length) return; if (!window.jspdf) { toast('Cargando… probá en unos segundos.'); return; }
  try { const { blob, nm } = buildPdf(); await navigator.share({ files: [new File([blob], nm, { type: 'application/pdf' })], title: nm }); toast('Compartido: ' + nm); }
  catch (e) { if (e.name != 'AbortError') toast('No se pudo compartir. Usá "Descargar PDF".'); }
};

/* =========================================================
   Cámara: hoja en vivo, nivel, estabilidad y disparo automático
   ========================================================= */
let stream = null, loop = 0, auto = true;
const M = { has: false, gx: 0, gy: 0, gz: 9.8, shake: 0, rot: 0 }; // sensores
const L = { quad: null, miss: 0, moveQ: 1, frameDiff: 0, prevSmall: null, busy: false, goodSince: 0, shooting: false };

function onMotion(e) {
  const g = e.accelerationIncludingGravity; if (!g || g.x == null) return;
  M.has = true; const a = .15;
  M.gx += (g.x - M.gx) * a; M.gy += (g.y - M.gy) * a; M.gz += (g.z - M.gz) * a;
  const hx = g.x - M.gx, hy = g.y - M.gy, hz = g.z - M.gz;
  const acc = e.acceleration && e.acceleration.x != null ? Math.hypot(e.acceleration.x, e.acceleration.y, e.acceleration.z) : Math.hypot(hx, hy, hz);
  const rr = e.rotationRate ? Math.hypot(e.rotationRate.alpha || 0, e.rotationRate.beta || 0, e.rotationRate.gamma || 0) : 0;
  M.shake += (acc - M.shake) * .25; M.rot += (rr - M.rot) * .25;
}
async function askSensors() {
  try { if (typeof DeviceMotionEvent !== 'undefined' && typeof DeviceMotionEvent.requestPermission === 'function') await DeviceMotionEvent.requestPermission(); } catch (e) { }
  addEventListener('devicemotion', onMotion);
}

async function openCam() {
  if (!navigator.mediaDevices?.getUserMedia) { $('cam').click(); return; }
  const perm = askSensors(); // en iPhone tiene que pedirse dentro del toque
  $('camv').hidden = false; $('camMsg').textContent = 'Abriendo cámara…'; $('camMsg').className = '';
  try {
    // 4:3 = el sensor completo (16:9 recorta la imagen). Se pide lo máximo y el celular da lo que puede.
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 4032 }, height: { ideal: 3024 }, aspectRatio: { ideal: 4 / 3 } } });
    try {
      const tr = stream.getVideoTracks()[0], cap = tr.getCapabilities ? tr.getCapabilities() : {}, adv = {};
      if (cap.zoom) adv.zoom = cap.zoom.min;                                   // sin zoom: se ve toda la escena
      if (cap.focusMode && cap.focusMode.includes('continuous')) adv.focusMode = 'continuous';
      if (Object.keys(adv).length) await tr.applyConstraints({ advanced: [adv] });
    } catch (e) { }
    $('vid').srcObject = stream; await $('vid').play().catch(() => { });
    await perm;
    Object.assign(L, { quad: null, miss: 0, moveQ: 1, frameDiff: 0, prevSmall: null, busy: false, goodSince: 0, shooting: false });
    clearInterval(loop); loop = setInterval(tick, 140);
  } catch (e) { closeCam(); $('cam').click(); }
}
function closeCam() {
  clearInterval(loop); loop = 0; removeEventListener('devicemotion', onMotion);
  if (stream) stream.getTracks().forEach(t => t.stop()); stream = null; $('vid').srcObject = null; $('camv').hidden = true;
}
document.addEventListener('click', e => { if (e.target.closest('.camOpen')) openCam(); });
$('camClose').onclick = closeCam;
$('nativeCam').onclick = () => { closeCam(); $('cam').click(); };
$('autoBtn').onclick = () => { auto = !auto; $('autoBtn').setAttribute('aria-pressed', auto); L.goodSince = 0; save(); };

// Rectángulo donde se dibuja el video dentro de la pantalla (object-fit: contain).
function vrect() {
  const v = $('vid'), W = v.clientWidth, H = v.clientHeight, vw = v.videoWidth, vh = v.videoHeight;
  const k = Math.min(W / vw, H / vh); return { k, ox: (W - vw * k) / 2, oy: (H - vh * k) / 2, W, H };
}
function frameMotion(v) {
  const c = frameMotion.c || (frameMotion.c = document.createElement('canvas')); c.width = 64; c.height = 48;
  const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(v, 0, 0, 64, 48);
  const d = x.getImageData(0, 0, 64, 48).data, g = new Uint8Array(64 * 48);
  for (let i = 0; i < g.length; i++) g[i] = (d[i * 4] + d[i * 4 + 1] * 2 + d[i * 4 + 2]) >> 2;
  let diff = 0; if (L.prevSmall) { for (let i = 0; i < g.length; i++) diff += Math.abs(g[i] - L.prevSmall[i]); diff /= g.length; }
  L.prevSmall = g; L.frameDiff += (diff - L.frameDiff) * .5;
}
async function tick() {
  const v = $('vid'); if (!stream || !v.videoWidth || L.shooting) return;
  frameMotion(v);
  if (!L.busy) {
    L.busy = true;
    cvDetect(v, v.videoWidth, v.videoHeight, 420, 2000).then(q => {
      L.busy = false;
      if (q) {
        q = order(q);
        if (L.quad) {
          const diag = Math.hypot(v.videoWidth, v.videoHeight);
          const mv = q.reduce((s, p, i) => s + dist(p, L.quad[i]), 0) / 4 / diag;
          L.moveQ += (mv - L.moveQ) * .5;
          L.quad = mv > .08 ? q : L.quad.map((p, i) => [p[0] + (q[i][0] - p[0]) * .55, p[1] + (q[i][1] - p[1]) * .55]);
        } else { L.quad = q; L.moveQ = 1; }
        L.miss = 0;
      } else if (++L.miss > 3) { L.quad = null; L.moveQ = 1; }
    });
  }
  hud();
}
function hud() {
  const v = $('vid'), r = vrect(), cv = $('camOv'), dpr = Math.min(2, devicePixelRatio || 1);
  if (cv.width !== Math.round(r.W * dpr) || cv.height !== Math.round(r.H * dpr)) { cv.width = Math.round(r.W * dpr); cv.height = Math.round(r.H * dpr); }
  const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, r.W, r.H);

  // Nivel respecto al suelo. Con el celular boca arriba sobre la hoja, la gravedad cae toda sobre el eje z.
  // iPhone informa los ejes con el signo invertido: se normaliza con el signo de z.
  const gm = Math.hypot(M.gx, M.gy, M.gz) || 9.8, sg = M.gz < 0 ? -1 : 1;
  const ux = M.gx * sg / gm, uy = M.gy * sg / gm;               // componentes de "arriba" en los ejes del celular
  const tilt = M.has ? Math.acos(Math.min(1, Math.abs(M.gz) / gm)) * 180 / Math.PI : null;
  const LEVEL_OK = 3;
  const levelOk = tilt !== null && tilt <= LEVEL_OK;
  // La burbuja va hacia el lado más alto, como en un nivel de albañil. 1 unidad = 10°.
  const sc = 57 / Math.sin(10 * Math.PI / 180);
  let bx = ux * sc, by = -uy * sc; const bl = Math.hypot(bx, by); if (bl > 57) { bx *= 57 / bl; by *= 57 / bl; }
  $('level').hidden = !M.has;
  $('bub').style.transform = `translate(${bx}px,${by}px)`;
  $('level').classList.toggle('ok', levelOk); $('deg').classList.toggle('ok', levelOk);
  let lowSide = '';
  if (tilt !== null) {
    $('degv').textContent = tilt.toFixed(1).replace('.', ',') + '°';
    if (levelOk) lowSide = '';
    else if (Math.abs(ux) > Math.abs(uy)) lowSide = ux < 0 ? 'la derecha' : 'la izquierda';
    else lowSide = uy < 0 ? 'adelante (arriba)' : 'atrás (abajo)';
    $('degt').textContent = levelOk ? 'A nivel con el suelo' : 'Inclinado hacia ' + lowSide;
    if (levelOk && !L.wasLevel && navigator.vibrate) try { navigator.vibrate(15); } catch (e) { }
    L.wasLevel = levelOk;
  } else { $('degv').textContent = '–'; $('degt').textContent = 'Nivel no disponible en este equipo'; }
  const flatOk = tilt === null || levelOk;

  // Pulso: que el celular no se esté sacudiendo (no se muestra, solo frena el disparo).
  const shake = M.has ? Math.max(M.shake / .35, M.rot / 12) : 0, fd = L.frameDiff / 3;
  const steady = Math.max(shake, fd) < 1;

  const found = !!L.quad, quadSteady = found && L.moveQ < .006;
  const good = found && steady && flatOk && quadSteady;
  let msg;
  if (!found) msg = det.ready ? 'Buscando la hoja… encuadrala entera' : 'Preparando el detector…';
  else if (!flatOk) msg = `Inclinado ${tilt.toFixed(0)}°: llevá la burbuja al centro`;
  else if (!steady) msg = 'Mantené el celular quieto';
  else if (!quadSteady) msg = 'Quieto…';
  else msg = auto ? 'Perfecto, no te muevas' : 'Perfecto: sacá la foto';
  $('camMsg').textContent = msg; $('camMsg').className = good ? 'ok' : '';

  if (found) {
    const q = L.quad.map(p => [r.ox + p[0] * r.k, r.oy + p[1] * r.k]);
    x.beginPath(); q.forEach((p, i) => i ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.closePath();
    x.fillStyle = good ? 'rgba(184,245,208,.28)' : 'rgba(255,180,0,.18)'; x.fill();
    x.lineWidth = 3; x.strokeStyle = good ? '#b8f5d0' : '#ffb400'; x.stroke();
    x.fillStyle = good ? '#b8f5d0' : '#ffb400'; for (const p of q) { x.beginPath(); x.arc(p[0], p[1], 6, 0, 7); x.fill(); }
  }
  // Disparo automático tras ~0,9 s en buenas condiciones.
  const now = performance.now(), HOLD = 900;
  if (auto && good) { if (!L.goodSince) L.goodSince = now; } else L.goodSince = 0;
  const prog = auto && L.goodSince ? Math.min(1, (now - L.goodSince) / HOLD) : 0;
  $('ring').style.strokeDashoffset = 263.9 * (1 - prog);
  if (prog >= 1) shoot();
}
async function shoot() {
  const v = $('vid'); if (!stream || !v.videoWidth || L.shooting) return;
  L.shooting = true;
  const hint = L.quad ? { quad: L.quad.map(p => p.slice()), w: v.videoWidth, h: v.videoHeight } : null;
  let blob = null;
  try {
    const tr = stream.getVideoTracks()[0];
    if (window.ImageCapture) {
      const ic = new ImageCapture(tr);
      try { const pc = await ic.getPhotoCapabilities(); blob = await ic.takePhoto({ imageWidth: pc.imageWidth.max, imageHeight: pc.imageHeight.max }); }
      catch (e) { blob = await ic.takePhoto(); } // foto a resolución completa del sensor, no un cuadro del video
    }
  } catch (e) { blob = null; }
  if (!blob) {
    const c = document.createElement('canvas'); c.width = v.videoWidth; c.height = v.videoHeight; c.getContext('2d').drawImage(v, 0, 0);
    blob = await new Promise(r => c.toBlob(r, 'image/jpeg', .95));
  }
  $('flash').style.opacity = .8; setTimeout(() => $('flash').style.opacity = 0, 120);
  if (navigator.vibrate) try { navigator.vibrate(40); } catch (e) { }
  closeCam(); addFiles([new File([blob], 'foto.jpg', { type: 'image/jpeg' })], hint);
}
$('shut').onclick = shoot;

/* =========================================================
   Preferencias e inicio
   ========================================================= */
function save() { try { localStorage.setItem('escaner-pref', JSON.stringify({ filter: S.filter, orient: S.orient, autotext: $('autotext').checked, auto })); } catch (e) { } }
let pref = {}; try { pref = JSON.parse(localStorage.getItem('escaner-pref') || '{}'); } catch (e) { }
if (pref.filter) S.filter = pref.filter; if (pref.orient) S.orient = pref.orient;
if (pref.autotext === false) $('autotext').checked = false;
if (pref.auto === false) { auto = false; $('autoBtn').setAttribute('aria-pressed', 'false'); }
$('name').value = 'Escaneo ' + today(); updF(); updO(); render(); restore();
$('name').addEventListener('change', persist);
$('clear').onclick = () => {
  if (!S.pages.length) return;
  if (!confirm(`¿Borrar las ${S.pages.length} páginas y empezar un escaneo nuevo? Descargá o compartí el PDF antes si lo necesitás.`)) return;
  S.pages = []; $('name').value = 'Escaneo ' + today(); toast(''); render();
};
if ('serviceWorker' in navigator) {
  // Cuando llega una versión nueva, se recarga sola (si no estás en medio de un escaneo).
  let reloaded = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloaded) return;
    if (S.src || stream || S.busy) { toast('Hay una versión nueva: cerrá y abrí la app cuando termines.'); return; }
    reloaded = true; location.reload();
  });
  addEventListener('load', () => navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(() => { }));
}
$('ver').textContent = 'Versión ' + APP_VERSION;
}
