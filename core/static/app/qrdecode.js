/* A small QR code reader that works in every browser. Chrome on Android has a built-in scanner (BarcodeDetector);
   desktop Chrome, Edge, Firefox and iPhone Safari do not, so the in-app scanner uses this instead.
   FX.qrDecode(imageData) -> the text in the QR code, or null. Handles rotation, tilt and small damage. */
(function (root) {
  'use strict';
  const ECC = [
    [-1, 7, 10, 15, 20, 26, 18, 20, 24, 30, 18, 20, 24, 26, 30, 22, 24, 28, 30, 28, 28, 28, 28, 30, 30, 26, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28],
    [-1, 13, 22, 18, 26, 18, 24, 18, 22, 20, 24, 28, 26, 24, 20, 30, 24, 28, 28, 26, 30, 28, 30, 30, 30, 30, 28, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30],
    [-1, 17, 28, 22, 16, 22, 28, 26, 26, 24, 28, 24, 28, 22, 24, 24, 30, 28, 28, 26, 28, 30, 24, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30, 30]];
  const BLOCKS = [
    [-1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4, 4, 6, 6, 6, 6, 7, 8, 8, 9, 9, 10, 12, 12, 12, 13, 14, 15, 16, 17, 18, 19, 19, 20, 21, 22, 24, 25],
    [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49],
    [-1, 1, 1, 2, 2, 4, 4, 6, 6, 8, 8, 8, 10, 12, 16, 12, 17, 16, 18, 21, 20, 23, 23, 25, 27, 29, 34, 34, 35, 38, 40, 43, 45, 48, 51, 53, 56, 59, 62, 65, 68],
    [-1, 1, 1, 2, 4, 4, 4, 5, 6, 8, 8, 11, 11, 16, 16, 18, 16, 19, 21, 25, 25, 25, 34, 30, 32, 35, 37, 40, 42, 45, 48, 51, 54, 57, 60, 63, 66, 70, 74, 77, 81]];
  const LEVEL_OF_BITS = [1, 0, 3, 2];   /* format bits 00,01,10,11 -> index into ECC/BLOCKS (L=0 M=1 Q=2 H=3): M, L, H, Q */
  const FORMAT_LEVEL = { 1: 0, 0: 1, 3: 2, 2: 3 };

  /* ---------- Reed-Solomon over GF(256) ---------- */
  const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  (function () { let x = 1; for (let i = 0; i < 255; i++) { EXP[i] = x; LOG[x] = i; x <<= 1; if (x & 256) x ^= 0x11d; } for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255]; })();
  const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
  const div = (a, b) => (a ? EXP[LOG[a] + 255 - LOG[b]] : 0);
  function rsCorrect(msg, ecc) {
    const n = msg.length, S = new Array(ecc).fill(0); let bad = false;
    for (let j = 0; j < ecc; j++) { let s = 0; for (let i = 0; i < n; i++) s = mul(s, EXP[j]) ^ msg[i]; S[j] = s; if (s) bad = true; }
    if (!bad) return true;
    let C = [1], B = [1], L = 0, m = 1, b = 1;
    for (let k = 0; k < ecc; k++) {
      let d = S[k]; for (let i = 1; i <= L; i++) d ^= mul(C[i] || 0, S[k - i]);
      if (!d) { m++; continue; }
      const T = C.slice(), coef = div(d, b);
      while (C.length < B.length + m) C.push(0);
      for (let i = 0; i < B.length; i++) C[i + m] ^= mul(coef, B[i]);
      if (2 * L <= k) { L = k + 1 - L; B = T; b = d; m = 1; } else m++;
    }
    while (C.length && C[C.length - 1] === 0) C.pop();
    if (C.length - 1 !== L || L * 2 > ecc) return false;
    const pos = [];
    for (let p = 0; p < n; p++) {   /* error at array index p has locator X = alpha^(n-1-p) */
      const xi = EXP[(255 - (n - 1 - p)) % 255]; let v = 0, pw = 1;
      for (let i = 0; i < C.length; i++) { v ^= mul(C[i], pw); pw = mul(pw, xi); }
      if (v === 0) pos.push(p);
    }
    if (pos.length !== L) return false;
    const omega = new Array(ecc).fill(0);
    for (let i = 0; i < ecc; i++) for (let j = 0; j < C.length && j <= i; j++) omega[i] ^= mul(C[j], S[i - j]);
    for (const p of pos) {
      const x = EXP[n - 1 - p], xi = EXP[(255 - (n - 1 - p)) % 255];
      let om = 0, pw = 1; for (let i = 0; i < ecc; i++) { om ^= mul(omega[i], pw); pw = mul(pw, xi); }
      let dv = 0; pw = 1; for (let i = 1; i < C.length; i += 2) { dv ^= mul(C[i], pw); pw = mul(pw, mul(xi, xi)); }
      if (!dv) return false;
      msg[p] ^= mul(x, div(om, dv));
    }
    for (let j = 0; j < ecc; j++) { let s = 0; for (let i = 0; i < n; i++) s = mul(s, EXP[j]) ^ msg[i]; if (s) return false; }
    return true;
  }

  /* ---------- QR layout ---------- */
  const alignPos = ver => { if (ver === 1) return []; const n = Math.floor(ver / 7) + 2, size = ver * 4 + 17, step = ver === 32 ? 26 : Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2, r = [6]; for (let p = size - 7; r.length < n; p -= step) r.splice(1, 0, p); return r; };
  const rawModules = ver => { let r = (16 * ver + 128) * ver + 64; if (ver >= 2) { const na = Math.floor(ver / 7) + 2; r -= (25 * na - 10) * na - 55; if (ver >= 7) r -= 36; } return r; };
  const funcCache = {};
  function funcMap(ver) {
    if (funcCache[ver]) return funcCache[ver];
    const size = ver * 4 + 17, f = new Uint8Array(size * size), set = (x, y) => { f[y * size + x] = 1; };
    for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) set(x, y);
    for (let y = 0; y < 9; y++) for (let x = size - 8; x < size; x++) set(x, y);
    for (let y = size - 8; y < size; y++) for (let x = 0; x < 9; x++) set(x, y);
    for (let i = 0; i < size; i++) { set(i, 6); set(6, i); }
    const ap = alignPos(ver), last = ap.length - 1;
    ap.forEach((cy, i) => ap.forEach((cx, j) => { if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy); }));
    if (ver >= 7) for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { set(size - 11 + j, i); set(i, size - 11 + j); }
    return (funcCache[ver] = f);
  }
  const formatCodes = (() => { const out = []; for (let data = 0; data < 32; data++) { let rem = data; for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537); out.push([data, ((data << 10) | rem) ^ 0x5412]); } return out; })();
  const pop = v => { let c = 0; while (v) { c += v & 1; v >>>= 1; } return c; };

  function readFormat(get, size) {
    let a = 0, b = 0;
    for (let i = 0; i <= 5; i++) a |= get(8, i) << i;
    a |= get(8, 7) << 6; a |= get(8, 8) << 7; a |= get(7, 8) << 8;
    for (let i = 9; i < 15; i++) a |= get(14 - i, 8) << i;
    for (let i = 0; i < 8; i++) b |= get(size - 1 - i, 8) << i;
    for (let i = 8; i < 15; i++) b |= get(8, size - 15 + i) << i;
    let best = null, dist = 4;
    for (const [data, code] of formatCodes) for (const v of [a, b]) { const d = pop(v ^ code); if (d < dist) { dist = d; best = data; } }
    return best;
  }
  const MASKS = [(x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x, y) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
    (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => (x * y) % 2 + (x * y) % 3 === 0, (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0, (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0];

  /* modules: Uint8Array(size*size) of 1 = dark. Returns text or null. */
  function decodeMatrix(mod, ver) {
    const size = ver * 4 + 17, get = (x, y) => mod[y * size + x];
    const fmt = readFormat(get, size); if (fmt === null) return null;
    const lvl = FORMAT_LEVEL[fmt >> 3], mask = MASKS[fmt & 7], func = funcMap(ver);
    const raw = rawModules(ver), total = Math.floor(raw / 8), bits = [];
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) for (let j = 0; j < 2; j++) {
        const x = right - j, upward = ((right + 1) & 2) === 0, y = upward ? size - 1 - vert : vert;
        if (!func[y * size + x] && bits.length < total * 8) bits.push(get(x, y) ^ (mask(x, y) ? 1 : 0));
      }
    }
    const cw = new Uint8Array(total); for (let i = 0; i < total; i++) { let v = 0; for (let k = 0; k < 8; k++) v = (v << 1) | bits[i * 8 + k]; cw[i] = v; }
    const nb = BLOCKS[lvl][ver], ecc = ECC[lvl][ver], nShort = nb - (total % nb), shortLen = Math.floor(total / nb);
    const blocks = []; for (let b = 0; b < nb; b++) blocks.push({ len: shortLen - ecc + (b < nShort ? 0 : 1), arr: null });
    const maxData = shortLen - ecc + 1; blocks.forEach(bk => { bk.arr = new Uint8Array(bk.len + ecc); });
    let idx = 0;
    for (let i = 0; i < maxData; i++) for (let b = 0; b < nb; b++) if (i < blocks[b].len) blocks[b].arr[i] = cw[idx++];
    for (let i = 0; i < ecc; i++) for (let b = 0; b < nb; b++) blocks[b].arr[blocks[b].len + i] = cw[idx++];
    const data = [];
    for (const bk of blocks) { if (!rsCorrect(bk.arr, ecc)) return null; for (let i = 0; i < bk.len; i++) data.push(bk.arr[i]); }
    return parseData(data, ver);
  }
  function parseData(data, ver) {
    let pos = 0; const total = data.length * 8;
    const read = n => { let v = 0; for (let i = 0; i < n; i++) { const p = pos++; v = (v << 1) | ((data[p >> 3] >> (7 - (p & 7))) & 1); } return v; };
    const ALNUM = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:'; let out = '';
    const cnt = (a, b, c) => (ver < 10 ? a : ver < 27 ? b : c);
    while (pos + 4 <= total) {
      const mode = read(4); if (mode === 0) break;
      if (mode === 1) { let n = read(cnt(10, 12, 14)); while (n >= 3) { out += String(read(10)).padStart(3, '0'); n -= 3; } if (n === 2) out += String(read(7)).padStart(2, '0'); else if (n === 1) out += String(read(4)); }
      else if (mode === 2) { let n = read(cnt(9, 11, 13)); while (n >= 2) { const v = read(11); out += ALNUM[Math.floor(v / 45)] + ALNUM[v % 45]; n -= 2; } if (n === 1) out += ALNUM[read(6)]; }
      else if (mode === 4) { const n = read(cnt(8, 16, 16)), bytes = new Uint8Array(n); for (let i = 0; i < n; i++) bytes[i] = read(8); try { out += new TextDecoder('utf-8').decode(bytes); } catch (e) { out += String.fromCharCode.apply(null, bytes); } }
      else if (mode === 7) { read(8); }
      else return out || null;
      if (pos > total) return null;
    }
    return out || null;
  }

  /* ---------- image to black and white ---------- */
  function binarize(gray, w, h) {
    const win = Math.max(15, (Math.round(Math.max(w, h) / 6)) | 1), half = win >> 1;
    const integral = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) { let row = 0; for (let x = 0; x < w; x++) { row += gray[y * w + x]; integral[(y + 1) * (w + 1) + x + 1] = integral[y * (w + 1) + x + 1] + row; } }
    const hist = new Uint32Array(256); for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
    let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
    let wB = 0, sB = 0, best = 0, otsu = 128; const N = gray.length;
    for (let t = 0; t < 256; t++) { wB += hist[t]; if (!wB) continue; const wF = N - wB; if (!wF) break; sB += t * hist[t]; const mB = sB / wB, mF = (sum - sB) / wF, v = wB * wF * (mB - mF) * (mB - mF); if (v > best) { best = v; otsu = t; } }
    const bin = new Uint8Array(w * h), low = otsu * 0.55;
    for (let y = 0; y < h; y++) {
      const y0 = Math.max(0, y - half), y1 = Math.min(h, y + half + 1);
      for (let x = 0; x < w; x++) {
        const x0 = Math.max(0, x - half), x1 = Math.min(w, x + half + 1), area = (x1 - x0) * (y1 - y0);
        const s = integral[y1 * (w + 1) + x1] - integral[y0 * (w + 1) + x1] - integral[y1 * (w + 1) + x0] + integral[y0 * (w + 1) + x0], g = gray[y * w + x];
        bin[y * w + x] = (g < (s / area) * 0.9 - 2 || g < low) ? 1 : 0;
      }
    }
    return bin;
  }

  /* ---------- finder patterns ---------- */
  function runsAt(line) { const runs = []; let start = 0, cur = line[0]; for (let i = 1; i < line.length; i++) if (line[i] !== cur) { runs.push([cur, start, i - start]); cur = line[i]; start = i; } runs.push([cur, start, line.length - start]); return runs; }
  const okRatio = r => { const total = r[0] + r[1] + r[2] + r[3] + r[4]; if (total < 7) return 0; const m = total / 7, v = m * 0.62; return Math.abs(r[0] - m) < v && Math.abs(r[1] - m) < v && Math.abs(r[2] - 3 * m) < 3 * v && Math.abs(r[3] - m) < v && Math.abs(r[4] - m) < v ? m : 0; };
  function crossCheck(bin, w, h, cx, cy, vertical, expect) {
    const len = vertical ? h : w, at = i => (vertical ? bin[i * w + cx] : bin[cy * w + i]), c = vertical ? cy : cx;
    if (!at(c)) return null;
    const r = [0, 0, 0, 0, 0]; let i = c;
    while (i >= 0 && at(i)) { r[2]++; i--; } if (i < 0) return null; const top = i;
    while (i >= 0 && !at(i)) { r[1]++; i--; } if (i < 0) return null;
    while (i >= 0 && at(i)) { r[0]++; i--; }
    i = c + 1; while (i < len && at(i)) { r[2]++; i++; } if (i >= len) return null;
    while (i < len && !at(i)) { r[3]++; i++; } if (i >= len) return null;
    while (i < len && at(i)) { r[4]++; i++; }
    const m = okRatio(r); if (!m || Math.abs(m - expect) > expect * 0.5) return null;
    return { m, center: top + 1 + (r[2] - 1) / 2 - 0 + 0.5 - 0.5 + 0 };
  }
  function findFinders(bin, w, h) {
    const found = [], step = Math.max(1, Math.floor(h / 240));
    for (let y = 0; y < h; y += step) {
      const runs = runsAt(bin.subarray(y * w, (y + 1) * w));
      for (let i = 0; i + 4 < runs.length; i++) {
        if (!runs[i][0]) continue;
        const r = [runs[i][2], runs[i + 1][2], runs[i + 2][2], runs[i + 3][2], runs[i + 4][2]], m = okRatio(r); if (!m) continue;
        const cx = Math.floor(runs[i + 2][1] + runs[i + 2][2] / 2), v = crossCheck(bin, w, h, cx, y, true, m); if (!v) continue;
        const cy = Math.floor(v.center), v2 = crossCheck(bin, w, h, cx, cy, false, m); if (!v2) continue;
        const px = v2.center, py = v.center, ms = (m + v.m + v2.m) / 3;
        let hit = null; for (const f of found) if (Math.abs(f.x - px) < ms * 2 && Math.abs(f.y - py) < ms * 2 && Math.abs(f.m - ms) < ms * 0.6) { hit = f; break; }
        if (hit) { const n = hit.n + 1; hit.x = (hit.x * hit.n + px) / n; hit.y = (hit.y * hit.n + py) / n; hit.m = (hit.m * hit.n + ms) / n; hit.n = n; } else found.push({ x: px, y: py, m: ms, n: 1 });
      }
    }
    return found.filter(f => f.n >= 2).sort((a, b) => b.n - a.n).slice(0, 10);
  }
  function triples(f) {
    const out = [];
    for (let a = 0; a < f.length; a++) for (let b = a + 1; b < f.length; b++) for (let c = b + 1; c < f.length; c++) {
      const p = [f[a], f[b], f[c]], mm = Math.max(p[0].m, p[1].m, p[2].m), mn = Math.min(p[0].m, p[1].m, p[2].m); if (mm / mn > 1.6) continue;
      const d = (i, j) => Math.hypot(p[i].x - p[j].x, p[i].y - p[j].y), d01 = d(0, 1), d02 = d(0, 2), d12 = d(1, 2);
      let o, e1, e2, hyp; if (d12 >= d01 && d12 >= d02) { o = 0; e1 = d01; e2 = d02; hyp = d12; } else if (d02 >= d01) { o = 1; e1 = d01; e2 = d12; hyp = d02; } else { o = 2; e1 = d02; e2 = d12; hyp = d01; }
      const side = (e1 + e2) / 2, skew = Math.abs(e1 - e2) / side, diag = Math.abs(hyp / side - 1.414);
      if (skew > 0.3 || diag > 0.3) continue;
      const tl = p[o], rest = p.filter((_, i) => i !== o), cross = (rest[0].x - tl.x) * (rest[1].y - tl.y) - (rest[0].y - tl.y) * (rest[1].x - tl.x);
      out.push({ score: skew + diag + (mm / mn - 1) * 0.3 - 0.02 * (p[0].n + p[1].n + p[2].n) / 3, tl, tr: cross > 0 ? rest[0] : rest[1], bl: cross > 0 ? rest[1] : rest[0] });
    }
    return out.sort((a, b) => a.score - b.score).slice(0, 5);
  }

  /* ---------- sampling ---------- */
  function homography(src, dst) {   /* 4 points src -> dst, returns the 8 coefficients */
    const A = [], B = [];
    for (let i = 0; i < 4; i++) { const [x, y] = src[i], [u, v] = dst[i]; A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.push(u); A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); B.push(v); }
    for (let c = 0; c < 8; c++) {
      let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      [A[c], A[p]] = [A[p], A[c]]; [B[c], B[p]] = [B[p], B[c]]; if (Math.abs(A[c][c]) < 1e-12) return null;
      for (let r = 0; r < 8; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k < 8; k++) A[r][k] -= f * A[c][k]; B[r] -= f * B[c]; }
    }
    return B.map((v, i) => v / A[i][i]);
  }
  const apply = (H, x, y) => { const d = H[6] * x + H[7] * y + 1; return [(H[0] * x + H[1] * y + H[2]) / d, (H[3] * x + H[4] * y + H[5]) / d]; };
  /* which version is it? Along the top and left edges the timing pattern alternates dark/light every module, so only the
     right size lines up. This does not depend on how big the finder squares look (they look bigger when the code is rotated). */
  function versionScores(bin, w, h, T) {
    const px = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : bin[Math.round(y) * w + Math.round(x)]), out = [];
    for (let ver = 1; ver <= 40; ver++) {
      const size = ver * 4 + 17, k = size - 7, ux = [(T.tr.x - T.tl.x) / k, (T.tr.y - T.tl.y) / k], uy = [(T.bl.x - T.tl.x) / k, (T.bl.y - T.tl.y) / k];
      let good = 0, n = 0;
      for (let i = 8; i <= size - 9; i++) {
        const want = i % 2 === 0 ? 1 : 0, mx = i + 0.5 - 3.5, my = 6.5 - 3.5;
        if (px(T.tl.x + ux[0] * mx + uy[0] * my, T.tl.y + ux[1] * mx + uy[1] * my) === want) good++;
        if (px(T.tl.x + uy[0] * mx + ux[0] * my, T.tl.y + uy[1] * mx + ux[1] * my) === want) good++;
        n += 2;
      }
      if (n) out.push([ver, good / n]);
    }
    return out.filter(v => v[1] > 0.6).sort((a, b) => b[1] - a[1]).slice(0, 5).map(v => v[0]);
  }
  let deadline = Infinity;
  /* module size measured along the code's own axes from the finder squares (rotation does not fool this) */
  function axisModule(bin, w, h, p, dir) {
    const px = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? -1 : bin[Math.round(y) * w + Math.round(x)]), len = Math.hypot(dir[0], dir[1]), d = [dir[0] / len, dir[1] / len], ext = [];
    for (const sgn of [1, -1]) {
      let state = 1, edges = 0, t = 0; const maxT = p.m * 6;
      for (; t < maxT; t += 0.25) {
        const v = px(p.x + d[0] * t * sgn, p.y + d[1] * t * sgn); if (v < 0) break;
        if (v !== state) { edges++; state = v; if (edges === 3) break; }
      }
      if (edges === 3) ext.push(t / 3.5);
    }
    return ext;
  }
  function estimateVersions(bin, w, h, T) {
    const dTR = [T.tr.x - T.tl.x, T.tr.y - T.tl.y], dBL = [T.bl.x - T.tl.x, T.bl.y - T.tl.y], vals = [];
    for (const [P, d] of [[T.tl, dTR], [T.tl, dBL], [T.tr, dTR], [T.bl, dBL], [T.tr, dBL], [T.bl, dTR]]) vals.push(...axisModule(bin, w, h, P, d));
    if (vals.length < 3) return [];
    vals.sort((a, b) => a - b); const ms = vals[vals.length >> 1], k = (Math.hypot(dTR[0], dTR[1]) + Math.hypot(dBL[0], dBL[1])) / 2, v0 = Math.round((k / ms - 10) / 4);
    return [v0, v0 + 1, v0 - 1, v0 + 2, v0 - 2].filter(v => v >= 1 && v <= 40);
  }
  const OFFSETS = (() => { const o = []; for (let dy = -3; dy <= 3; dy += 0.75) for (let dx = -3; dx <= 3; dx += 0.75) o.push([dx, dy]); return o.sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1])); })();
  function tryVersion(bin, w, h, T, ver) {
    const size = ver * 4 + 17, k = size - 7;
    const ux = [(T.tr.x - T.tl.x) / k, (T.tr.y - T.tl.y) / k], uy = [(T.bl.x - T.tl.x) / k, (T.bl.y - T.tl.y) / k];
    const at = (mx, my) => [T.tl.x + ux[0] * (mx - 3.5) + uy[0] * (my - 3.5), T.tl.y + ux[1] * (mx - 3.5) + uy[1] * (my - 3.5)];
    const px = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : bin[Math.round(y) * w + Math.round(x)]);
    let br, brm, tight = false;
    if (ver >= 2) {
      const c = size - 6.5, p0 = at(c, c); let best = -1, bp = null; brm = [c, c];
      for (let dy = -4; dy <= 4; dy += 0.5) for (let dx = -4; dx <= 4; dx += 0.5) {
        const cx = p0[0] + (ux[0] * dx + uy[0] * dy), cy = p0[1] + (ux[1] * dx + uy[1] * dy); let sc = 0;
        for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) { const want = Math.max(Math.abs(i), Math.abs(j)) !== 1 ? 1 : 0; if (px(cx + ux[0] * i + uy[0] * j, cy + ux[1] * i + uy[1] * j) === want) sc++; }
        if (sc > best) { best = sc; bp = [cx, cy]; }
      }
      if (best >= 21) { br = bp; tight = true; } else br = p0;
    } else { br = at(size - 3.5, size - 3.5); brm = [size - 3.5, size - 3.5]; }
    const offsets = tight ? OFFSETS.filter(o => Math.abs(o[0]) <= 1.5 && Math.abs(o[1]) <= 1.5).concat(OFFSETS) : OFFSETS;
    for (const [ox, oy] of offsets) {
      if (Date.now() > deadline) return null;
      const bpt = [br[0] + ux[0] * ox + uy[0] * oy, br[1] + ux[1] * ox + uy[1] * oy];
      const H = homography([[3.5, 3.5], [size - 3.5, 3.5], [3.5, size - 3.5], brm], [[T.tl.x, T.tl.y], [T.tr.x, T.tr.y], [T.bl.x, T.bl.y], bpt]);
      if (!H) continue;
      const mod = new Uint8Array(size * size), o = 0.22;
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
        let votes = 0; for (const [dx, dy] of [[0, 0], [-o, -o], [o, -o], [-o, o], [o, o]]) { const p = apply(H, x + 0.5 + dx, y + 0.5 + dy); votes += px(p[0], p[1]); }
        mod[y * size + x] = votes >= 3 ? 1 : 0;
      }
      let text = decodeMatrix(mod, ver);
      if (text === null) { const t2 = new Uint8Array(size * size); for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) t2[y * size + x] = mod[x * size + y]; text = decodeMatrix(t2, ver); }
      if (text !== null) return text;
    }
    return null;
  }
  function decodeBinary(bin, w, h) {
    const f = findFinders(bin, w, h); if (f.length < 3) return null;
    for (const T of triples(f)) for (const ver of [...new Set([...versionScores(bin, w, h, T).slice(0, 2), ...estimateVersions(bin, w, h, T).slice(0, 3), ...versionScores(bin, w, h, T)])].slice(0, 5)) { const text = tryVersion(bin, w, h, T, ver); if (text) return text; }
    return null;
  }

  /* imageData: {data: RGBA, width, height}. Tries the full size, then half size (large codes fill the frame). */
  function qrDecode(img) {
    deadline = Date.now() + 500;
    const w0 = img.width, h0 = img.height, d = img.data;
    const gray0 = new Uint8Array(w0 * h0); for (let i = 0, j = 0; i < gray0.length; i++, j += 4) gray0[i] = (d[j] * 77 + d[j + 1] * 150 + d[j + 2] * 29) >> 8;
    const tries = [[gray0, w0, h0]];
    if (Math.min(w0, h0) >= 240) { const w1 = w0 >> 1, h1 = h0 >> 1, g = new Uint8Array(w1 * h1); for (let y = 0; y < h1; y++) for (let x = 0; x < w1; x++) g[y * w1 + x] = (gray0[2 * y * w0 + 2 * x] + gray0[2 * y * w0 + 2 * x + 1] + gray0[(2 * y + 1) * w0 + 2 * x] + gray0[(2 * y + 1) * w0 + 2 * x + 1]) >> 2; tries.push([g, w1, h1]); }
    for (const [g, w, h] of tries) { const text = decodeBinary(binarize(g, w, h), w, h); if (text) return text; }
    return null;
  }
  const api = { qrDecode, _rs: rsCorrect, _dbg: { estimateVersions, versionScores, binarize, findFinders, triples, tryVersion, decodeBinary } };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else { root.FX = root.FX || {}; root.FX.qrDecode = qrDecode; }
})(typeof window !== 'undefined' ? window : globalThis);
