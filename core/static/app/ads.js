/* OFFLet posters and banners: pamphlet, poster, banner and story images that anyone can download.
   Shop owners get ads with their own name, details and shop QR. Everyone gets OFFLet's own ads
   (QR = offlet.in, or the partner's referral link). Drawn on a canvas, so nothing is uploaded. */
(function (FX) {
  'use strict';
  const { h, api, S, toast, busy, field, inp } = FX;
  const t = FX.t;
  const FONT = 'Inter, "Noto Sans Devanagari", -apple-system, "Segoe UI", system-ui, sans-serif';
  const ICON = {
    qr: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h-3zM20 14v3M14 20h3M20 20v1',
    check: 'M4 12l5 5L20 6',
    gift: 'M20 12v9H4v-9M2 7h20v5H2zM12 22V7M12 7H7.5a2.5 2.5 0 1 1 0-5C11 2 12 7 12 7zM12 7h4.5a2.5 2.5 0 1 0 0-5C13 2 12 7 12 7z',
    mega: 'M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1zM15 9a4 4 0 0 1 0 6M18 6a8 8 0 0 1 0 12',
    bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
    image: 'M3 5h18v14H3zM8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3zM21 16l-5-5-9 8',
    pie: 'M21 12a9 9 0 1 1-3-6.7M21 4v5h-5',
    chart: 'M4 20V10M10 20V4M16 20v-8M22 20H2',
    users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
    shop: 'M3 9l1-5h16l1 5M4 9v11h16V9M9 20v-6h6v6',
    mark: 'M5 3h14v18l-7-5-7 5z',
    chai: 'M17 8h1a4 4 0 0 1 0 8h-1M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4zM7 1v3M11 1v3M15 1v3'
  };
  /* Colours of the feature tiles: [icon, tile]. Same palette as the app's coloured icons. */
  const TILE = { qr: ['#c23b22', '#ece4fa'], check: ['#0f9d58', '#dff5e8'], gift: ['#e11d48', '#fde4ea'], mega: ['#f59e0b', '#fff0cf'], bolt: ['#ea580c', '#ffe6d6'],
    image: ['#0284c7', '#dcf0fb'], pie: ['#7c3aed', '#ece4fa'], chart: ['#0d9488', '#d9f3ef'], users: ['#4f46e5', '#e3e4fb'], shop: ['#c23b22', '#ece4fa'], mark: ['#0284c7', '#dcf0fb'], chai: ['#0d9488', '#d9f3ef'] };

  /* ---------- the words (English and Hindi) ---------- */
  const STEPS = {
    customers: { en: [['Scan the QR', 'At the shop counter'], ['Add your bill', 'Photo and amount'], ['Get rewarded', 'Stamps, coins, free items']],
      hi: [['QR स्कैन करें', 'दुकान के काउंटर पर'], ['बिल जोड़ें', 'फ़ोटो और रकम'], ['इनाम पाएँ', 'स्टैंप, कॉइन, मुफ़्त चीज़ें']] },
    owners: { en: [['Put the QR at your counter', 'Print your OFFLet QR card'], ['Customers scan and add the bill', 'No forms to fill in'], ['You approve in one tap', 'They earn and come back']],
      hi: [['QR काउंटर पर लगाएँ', 'अपना OFFLet QR कार्ड छापें'], ['ग्राहक स्कैन करके बिल जोड़ते हैं', 'कोई फ़ॉर्म नहीं भरना'], ['एक टैप में मंज़ूरी', 'वे इनाम पाकर वापस आते हैं']] }
  };
  STEPS.shop = STEPS.customers;
  const FEATS = {
    customers: { en: [['shop', 'Your shops', 'Every shop in one list'], ['gift', 'Stamps and coins', 'Every approved bill adds up'], ['check', 'Rewards', 'Show the code at the counter'], ['mega', 'Local offers', 'Deals from shops near you'], ['image', 'Posts and reels', 'Post about a shop, earn coins'], ['chai', 'Chai Invite', 'Your first invite is free']],
      hi: [['shop', 'आपकी दुकानें', 'सब दुकानें एक सूची में'], ['gift', 'स्टैंप और कॉइन', 'हर मंज़ूर बिल जुड़ता है'], ['check', 'इनाम', 'काउंटर पर कोड दिखाएँ'], ['mega', 'आसपास के ऑफ़र', 'पास की दुकानों के डील'], ['image', 'पोस्ट और रील', 'दुकान पर पोस्ट करें, कॉइन पाएँ'], ['chai', 'चाय इनवाइट', 'पहला इनवाइट मुफ़्त']] },
    shop: { en: [['gift', 'Stamps and coins', 'Every approved bill adds up'], ['check', 'Free rewards', 'Show the code at the counter'], ['mega', 'Offers', 'Deals just for you'], ['mark', 'Save offers', 'We remind you before they end'], ['image', 'Post and earn', 'Share a photo, earn coins'], ['pie', 'Spin and Win', 'Spin the wheel for a prize']],
      hi: [['gift', 'स्टैंप और कॉइन', 'हर मंज़ूर बिल जुड़ता है'], ['check', 'मुफ़्त इनाम', 'काउंटर पर कोड दिखाएँ'], ['mega', 'ऑफ़र', 'सिर्फ़ आपके लिए डील'], ['mark', 'ऑफ़र सेव करें', 'खत्म होने से पहले याद दिलाएँगे'], ['image', 'पोस्ट करें, कमाएँ', 'फ़ोटो डालें, कॉइन पाएँ'], ['pie', 'स्पिन और जीतें', 'पहिया घुमाकर इनाम जीतें']] },
    owners: { en: [['qr', 'Your QR card', 'One card at your counter'], ['check', 'One-tap approvals', 'See the bill, press Approve'], ['gift', 'Stamps and coins', 'Stamp cards and coin rewards'], ['mega', 'Offers and Quick Sell', 'Offers people nearby can see'], ['image', 'Customer posts', 'Photos and reels about you'], ['chart', 'Insights', 'See who comes back']],
      hi: [['qr', 'आपका QR कार्ड', 'काउंटर पर एक कार्ड'], ['check', 'एक टैप में मंज़ूरी', 'बिल देखें, मंज़ूर दबाएँ'], ['gift', 'स्टैंप और कॉइन', 'स्टैंप कार्ड और कॉइन इनाम'], ['mega', 'ऑफ़र और क्विक सेल', 'आसपास के लोग देखते हैं'], ['image', 'ग्राहकों की पोस्ट', 'आपके बारे में फ़ोटो और रील'], ['chart', 'इनसाइट्स', 'देखें कौन वापस आता है']] }
  };
  const HEAD = {
    shop: { en: n => 'Scan to collect rewards at ' + n, hi: n => n + ' पर स्कैन करें, इनाम पाएँ' },
    customers: { en: () => 'Every bill earns you a reward.', hi: () => 'हर बिल पर इनाम पाइए।' },
    owners: { en: () => 'Bring customers back to your shop.', hi: () => 'ग्राहकों को दुकान पर वापस लाएँ।' }
  };
  const SUB = {
    shop: { en: 'Earn stamps and coins on every bill. Claim free rewards.', hi: 'हर बिल पर स्टैंप और कॉइन पाएँ। मुफ़्त इनाम लें।' },
    customers: { en: 'Collect stamps and coins. Find offers near you. Free for customers.', hi: 'स्टैंप और कॉइन जमा करें। पास के ऑफ़र खोजें। ग्राहकों के लिए मुफ़्त।' },
    owners: { en: 'Stamps, coins, offers and customer posts. One QR card at your counter.', hi: 'स्टैंप, कॉइन, ऑफ़र और ग्राहकों की पोस्ट। काउंटर पर एक QR कार्ड।' }
  };
  const BADGE = {
    shop: { en: 'Free for customers', hi: 'ग्राहकों के लिए मुफ़्त' }, customers: { en: 'Free for customers', hi: 'ग्राहकों के लिए मुफ़्त' },
    owners: { en: 'For shop owners', hi: 'दुकानदारों के लिए' }
  };
  const CTA = {
    shop: { en: 'Scan the QR to join', hi: 'जुड़ने के लिए QR स्कैन करें' }, customers: { en: 'Scan the QR to start', hi: 'शुरू करने के लिए QR स्कैन करें' },
    owners: { en: 'Start your free trial', hi: 'मुफ़्त ट्रायल शुरू करें' }
  };
  const SCANLINE = { en: 'Scan to join', hi: 'जुड़ने के लिए स्कैन करें' };
  const HOW = { en: 'How it works', hi: 'यह कैसे काम करता है' };
  const POWERED = { en: 'Powered by OFFLet · offlet.in', hi: 'OFFLet द्वारा · offlet.in' };

  /* ---------- small drawing helpers ---------- */
  const loadImg = src => new Promise(res => { if (!src) return res(null); const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => res(null); i.src = src; });
  const hex = v => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : '#c23b22');
  const lum = c => { const n = parseInt(hex(c).slice(1), 16), r = [n >> 16, (n >> 8) & 255, n & 255].map(v => { v /= 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * r[0] + .7152 * r[1] + .0722 * r[2]; };
  const mix = (c, to, a) => { const n = parseInt(hex(c).slice(1), 16), m = parseInt(hex(to).slice(1), 16), f = (s) => Math.round(((n >> s) & 255) * (1 - a) + ((m >> s) & 255) * a); return '#' + [16, 8, 0].map(s => f(s).toString(16).padStart(2, '0')).join(''); };
  const rr = (x, px, py, w, hh, r) => { x.beginPath(); if (x.roundRect) x.roundRect(px, py, w, hh, r); else x.rect(px, py, w, hh); };
  function wrap(x, str, maxW, maxLines) {
    const words = String(str || '').split(/\s+/).filter(Boolean), lines = []; let cur = '';
    for (const w of words) { const test = cur ? cur + ' ' + w : w; if (!cur || x.measureText(test).width <= maxW) cur = test; else { lines.push(cur); cur = w; } }
    if (cur) lines.push(cur);
    if (lines.length > maxLines) { lines.length = maxLines; let l = lines[maxLines - 1]; while (l.length > 1 && x.measureText(l + '…').width > maxW) l = l.slice(0, -1); lines[maxLines - 1] = l + '…'; }
    return lines;
  }
  /* draws wrapped text; returns the y just below the last line */
  function text(x, str, px, py, o) {
    const size = o.size, lh = o.lh || 1.3;
    x.font = (o.weight || 600) + ' ' + size + 'px ' + FONT; x.fillStyle = o.color || '#1b1233'; x.textAlign = o.align || 'left'; x.textBaseline = 'alphabetic';
    const lines = o.maxW ? wrap(x, str, o.maxW, o.maxLines || 1) : [String(str || '')];
    lines.forEach((l, i) => x.fillText(l, px, py + size + i * size * lh));
    return py + size + (lines.length - 1) * size * lh + size * (lh - 1) / 2 + size * .25;
  }
  function fitSize(x, str, maxW, size, min, weight) { let s = size; x.font = weight + ' ' + s + 'px ' + FONT; while (s > min && x.measureText(str).width > maxW) { s -= 2; x.font = weight + ' ' + s + 'px ' + FONT; } return s; }
  function icon(x, name, cx, cy, size, tile) {
    const [fg, bg] = TILE[name] || TILE.qr;
    if (tile !== false) { x.fillStyle = bg; rr(x, cx - size / 2, cy - size / 2, size, size, size * .28); x.fill(); }
    x.save(); x.translate(cx - size * .3, cy - size * .3); x.scale(size * .6 / 24, size * .6 / 24);
    x.strokeStyle = fg; x.lineWidth = 2.1; x.lineCap = 'round'; x.lineJoin = 'round'; x.stroke(new Path2D(ICON[name] || ICON.qr)); x.restore();
  }
  function shadow(x, on) { if (on) { x.shadowColor = 'rgba(30,12,70,.22)'; x.shadowBlur = 36; x.shadowOffsetY = 12; } else { x.shadowColor = 'transparent'; x.shadowBlur = 0; x.shadowOffsetY = 0; } }
  function badge(x, str, px, py, bg, fg, size) {
    x.font = '700 ' + size + 'px ' + FONT; const w = x.measureText(str).width + size * 1.6, hh = size * 2;
    x.fillStyle = bg; rr(x, px, py, w, hh, hh / 2); x.fill(); x.fillStyle = fg; x.textAlign = 'left'; x.textBaseline = 'middle'; x.fillText(str, px + size * .8, py + hh / 2 + 1); x.textBaseline = 'alphabetic';
    return w;
  }
  function logoMark(x, A, px, py, size, onLight) {
    const tile = onLight ? A.brand : A.onBrandSoft, glyph = onLight ? A.onBrand : A.brand;
    if (A.logo) {
      x.save(); rr(x, px, py, size, size, size * .28); x.clip(); x.fillStyle = '#fff'; x.fillRect(px, py, size, size);
      const k = Math.min(size / A.logo.width, size / A.logo.height); x.drawImage(A.logo, px + (size - A.logo.width * k) / 2, py + (size - A.logo.height * k) / 2, A.logo.width * k, A.logo.height * k); x.restore();
    } else if (A.mode === 'offlet') {
      x.fillStyle = tile; rr(x, px, py, size, size, size * .28); x.fill();
      x.save(); x.translate(px + size * .22, py + size * .22); x.scale(size * .56 / 24, size * .56 / 24); x.strokeStyle = glyph; x.lineWidth = 2.2; x.lineCap = 'round'; x.lineJoin = 'round'; x.stroke(new Path2D(ICON.gift)); x.restore();
    } else {
      x.fillStyle = tile; rr(x, px, py, size, size, size * .28); x.fill(); x.fillStyle = glyph; x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '800 ' + size * .5 + 'px ' + FONT;
      x.fillText((A.name || '?').trim().charAt(0).toUpperCase(), px + size / 2, py + size / 2 + 2); x.textBaseline = 'alphabetic';
    }
  }
  function qrPanel(x, A, px, py, size, o) {
    o = o || {}; const pad = Math.round(size * .07);
    shadow(x, true); x.fillStyle = '#ffffff'; rr(x, px, py, size, size, size * .08); x.fill(); shadow(x, false);
    if (A.qr) { x.imageSmoothingEnabled = false; x.drawImage(A.qr, px + pad, py + pad, size - pad * 2, size - pad * 2); x.imageSmoothingEnabled = true; }
    if (o.label) { text(x, A.scanline, px + size / 2, py + size + 18, { size: o.labelSize || 30, weight: 800, color: o.labelColor || '#1b1233', align: 'center', maxW: size + 80 }); }
  }
  function contact(A) { return [A.phone ? (A.hi ? 'फ़ोन: ' : 'Call: ') + A.phone : '', A.note].filter(Boolean); }

  /* ---------- the four layouts ---------- */
  function start(A, W, H) { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'); x.fillStyle = A.tint; x.fillRect(0, 0, W, H); return [c, x]; }
  const lh = A => (A.hi ? 1.42 : 1.2);

  function drawPoster(A) {
    const W = 1240, H = 1754, [c, x] = start(A, W, H), M = 90;
    x.fillStyle = A.brand; rr(x, 0, -80, W, 760, 90); x.fill();
    logoMark(x, A, M, 70, 92);
    text(x, A.name, M + 116, 84, { size: fitSize(x, A.name, W - M * 2 - 120 - 250, 46, 28, 800), weight: 800, color: A.onBrand, maxW: W - M * 2 - 120 - 250 });
    badge(x, A.badge, W - M - (x.measureText(A.badge).width + 56), 88, '#ffffff', '#3b1f7a', 24);
    const y = text(x, A.head, M, 230, { size: A.hi ? 78 : 88, weight: 800, color: A.onBrand, maxW: W - M * 2, maxLines: 3, lh: lh(A) });
    text(x, A.sub, M, y + 6, { size: 34, weight: 500, color: A.onBrand, maxW: W - M * 2, maxLines: 2, lh: 1.35 });
    const q = 520; qrPanel(x, A, (W - q) / 2, 600, q);
    text(x, A.scanline, W / 2, 600 + q + 34, { size: 46, weight: 800, color: A.ink, align: 'center', maxW: W - 160 });
    text(x, A.link, W / 2, 600 + q + 100, { size: 32, weight: 700, color: A.brandText, align: 'center', maxW: W - 160 });
    const cw = (W - M * 2 - 48) / 3, cy = 1330;
    A.steps.forEach((s, i) => {
      const px = M + i * (cw + 24); shadow(x, false); x.fillStyle = '#fff'; rr(x, px, cy, cw, 230, 28); x.fill();
      icon(x, ['qr', 'image', 'gift'][i], px + 54, cy + 56, 64);
      text(x, s[0], px + 24, cy + 102, { size: 26, weight: 800, color: A.ink, maxW: cw - 48, maxLines: 2, lh: lh(A) });
      text(x, s[1], px + 24, cy + 168, { size: 21, weight: 500, color: '#5b5470', maxW: cw - 48, maxLines: 2, lh: lh(A) });
    });
    const lines = contact(A); let fy = 1610;
    lines.forEach(l => { fy = text(x, l, W / 2, fy, { size: 28, weight: 700, color: A.ink, align: 'center', maxW: W - 160 }); });
    text(x, POWERED[A.lang], W / 2, H - 70, { size: 22, weight: 600, color: '#6b6580', align: 'center' });
    return c;
  }

  function drawPamphlet(A) {
    const W = 1240, H = 1754, [c, x] = start(A, W, H), M = 80;
    logoMark(x, A, M, 64, 84, true);
    text(x, A.name, M + 106, 76, { size: fitSize(x, A.name, 520, 44, 28, 800), weight: 800, color: A.ink, maxW: 520 });
    badge(x, A.badge, W - M - (x.measureText(A.badge).width + 52), 76, A.brand, A.onBrand, 23);
    let y = text(x, A.head, M, 210, { size: A.hi ? 70 : 78, weight: 800, color: A.ink, maxW: W - M * 2, maxLines: 3, lh: lh(A) });
    y = text(x, A.sub, M, y + 8, { size: 32, weight: 500, color: '#4b4561', maxW: W - M * 2, maxLines: 2, lh: 1.35 });
    y = Math.max(y + 36, 520);
    const bandTop = H - 380, cw = (W - M * 2 - 28) / 2, ch = Math.max(168, Math.min(250, (bandTop - y - 50 - 44) / 3));
    A.feats.slice(0, 6).forEach((f, i) => {
      const px = M + (i % 2) * (cw + 28), py = y + Math.floor(i / 2) * (ch + 22);
      shadow(x, false); x.fillStyle = '#fff'; rr(x, px, py, cw, ch, 28); x.fill();
      icon(x, f[0], px + 66, py + ch / 2, 80);
      text(x, f[1], px + 128, py + 34, { size: 31, weight: 800, color: A.ink, maxW: cw - 150, maxLines: 1 });
      text(x, f[2], px + 128, py + 34 + 31 * lh(A) + 8, { size: 24, weight: 500, color: '#5b5470', maxW: cw - 150, maxLines: 2, lh: A.hi ? 1.4 : 1.3 });
    });
    const bandH = 380, by = H - bandH;
    x.fillStyle = A.brand; x.fillRect(0, by, W, bandH);
    text(x, A.cta, M, by + 56, { size: A.hi ? 48 : 54, weight: 800, color: A.onBrand, maxW: W - M * 2 - 330, maxLines: 2, lh: lh(A) });
    let cy = by + 200;
    const rows = [A.link].concat(contact(A));
    rows.forEach((l, i) => { cy = text(x, l, M, cy, { size: i ? 27 : 31, weight: i ? 600 : 800, color: A.onBrand, maxW: W - M * 2 - 330, maxLines: 2 }); });
    const q = 270; qrPanel(x, A, W - M - q, by + (bandH - q) / 2 - 10, q);
    return c;
  }

  function drawBanner(A) {
    const W = 1200, H = 628, [c, x] = start(A, W, H), M = 64, RW = 480;
    x.fillStyle = A.brand; x.fillRect(W - RW, 0, RW, H);
    logoMark(x, A, M, 48, 64, true);
    text(x, A.name, M + 82, 58, { size: fitSize(x, A.name, W - RW - M * 2 - 80, 34, 24, 800), weight: 800, color: A.ink, maxW: W - RW - M * 2 - 80 });
    let y = text(x, A.head, M, 150, { size: A.hi ? 50 : 58, weight: 800, color: A.ink, maxW: W - RW - M * 1.6, maxLines: 3, lh: lh(A) });
    text(x, A.sub, M, y + 4, { size: 24, weight: 500, color: '#4b4561', maxW: W - RW - M * 1.6, maxLines: 2, lh: 1.35 });
    const lines = contact(A); let cy = H - 56 - 38 * (lines.length + 1);
    x.font = '800 26px ' + FONT; const cw = Math.min(W - RW - M * 1.6, x.measureText(A.cta).width + 56);
    x.fillStyle = A.brand; rr(x, M, cy - 18, cw, 56, 16); x.fill(); text(x, A.cta, M + 28, cy - 4, { size: 26, weight: 800, color: A.onBrand, maxW: cw - 40 });
    cy += 54; lines.forEach(l => { cy = text(x, l, M, cy, { size: 24, weight: 700, color: A.ink, maxW: W - RW - M * 1.6 }) + 4; });
    const q = 340, qx = W - RW + (RW - q) / 2; qrPanel(x, A, qx, 70, q);
    text(x, A.scanline, W - RW / 2, 70 + q + 22, { size: 30, weight: 800, color: A.onBrand, align: 'center', maxW: RW - 40 });
    text(x, A.link, W - RW / 2, 70 + q + 70, { size: 24, weight: 600, color: A.onBrand, align: 'center', maxW: RW - 40 });
    return c;
  }

  function drawStory(A) {
    const W = 1080, H = 1920, [c, x] = start(A, W, H), M = 70;
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, A.brand); g.addColorStop(1, mix(A.brand, '#000000', .35)); x.fillStyle = g; x.fillRect(0, 0, W, H);
    logoMark(x, A, M, 200, 88);
    text(x, A.name, M + 112, 214, { size: fitSize(x, A.name, W - M * 2 - 120, 42, 26, 800), weight: 800, color: A.onBrand, maxW: W - M * 2 - 120 });
    let y = text(x, A.head, M, 340, { size: A.hi ? 78 : 92, weight: 800, color: A.onBrand, maxW: W - M * 2, maxLines: 4, lh: lh(A) });
    y = text(x, A.sub, M, y + 6, { size: 32, weight: 500, color: A.onBrand, maxW: W - M * 2, maxLines: 2, lh: 1.35 });
    y = Math.max(y + 30, 760);
    A.feats.slice(0, 3).forEach((f, i) => {
      const py = y + i * 150; shadow(x, false); x.fillStyle = '#fff'; rr(x, M, py, W - M * 2, 126, 30); x.fill();
      icon(x, f[0], M + 70, py + 63, 76);
      text(x, f[1], M + 140, py + 24, { size: 33, weight: 800, color: A.ink, maxW: W - M * 2 - 170 });
      text(x, f[2], M + 140, py + 24 + 33 * lh(A) + 4, { size: 24, weight: 500, color: '#5b5470', maxW: W - M * 2 - 170 });
    });
    const q = 400, qy = y + 3 * 150 + 40; qrPanel(x, A, (W - q) / 2, qy, q);
    text(x, A.scanline, W / 2, qy + q + 26, { size: 40, weight: 800, color: A.onBrand, align: 'center', maxW: W - 140 });
    text(x, A.link, W / 2, qy + q + 84, { size: 28, weight: 600, color: A.onBrand, align: 'center', maxW: W - 140 });
    return c;
  }

  const FORMATS = [
    { id: 'pamphlet', label: 'Pamphlet', hint: 'A5 or A4 leaflet with all the features', draw: drawPamphlet, print: 'A5' },
    { id: 'poster', label: 'Poster', hint: 'Counter poster with a big QR code', draw: drawPoster, print: 'A4' },
    { id: 'banner', label: 'Banner', hint: '1200 x 628 for Facebook, WhatsApp and websites', draw: drawBanner, print: null },
    { id: 'story', label: 'Story', hint: '1080 x 1920 for WhatsApp status and Instagram', draw: drawStory, print: null }
  ];

  /* ---------- gather the data for one ad ---------- */
  async function build(ctx, aud, lang, details) {
    try { await Promise.all([document.fonts.load('800 40px Inter'), document.fonts.load('500 30px Inter'), document.fonts.load('700 40px "Noto Sans Devanagari"')]); } catch (e) { /* system fonts are fine */ }
    const shop = ctx.mode === 'shop', b = ctx.biz || {};
    const brand = shop ? hex(b.brand_color) : '#c23b22', onBrand = lum(brand) > .55 ? '#1c1530' : '#ffffff';
    const qrSrc = shop ? '/api/b/' + b.shop_code + '/qr.png' : '/qr/offlet.png' + (ctx.partner && ctx.partner.code ? '?ref=' + encodeURIComponent(ctx.partner.code) : '');
    const [qr, logo] = await Promise.all([loadImg(qrSrc), shop && b.logo_url ? loadImg(b.logo_url) : null]);
    if (!qr) throw new Error(t('Could not load the QR code. Check your connection.'));
    const hi = lang === 'hi', key = shop ? 'shop' : aud, name = shop ? b.name : 'OFFLet';
    const base = (shop ? location.origin : 'https://offlet.in').replace(/^https?:\/\//, '');
    return { mode: ctx.mode, lang, hi, name, brand, onBrand, onBrandSoft: lum(brand) > .55 ? 'rgba(28,21,48,.12)' : 'rgba(255,255,255,.22)', brandText: lum(brand) > .6 ? mix(brand, '#000000', .45) : brand,
      tint: mix(brand, '#ffffff', .93), ink: '#1b1233', qr, logo, phone: details.phone, note: details.note,
      link: shop ? base + '/b/' + b.shop_code : (ctx.partner && ctx.partner.code ? 'offlet.in · ' + (hi ? 'कोड ' : 'code ') + ctx.partner.code : 'offlet.in'),
      head: HEAD[key][lang](name), sub: SUB[key][lang], badge: BADGE[key][lang], cta: CTA[key][lang], scanline: shop || aud === 'customers' ? SCANLINE[lang] : (hi ? 'ट्रायल के लिए स्कैन करें' : 'Scan to start your free trial'),
      steps: STEPS[key][lang], feats: FEATS[key][lang], how: HOW[lang] };
  }

  function printCanvas(canvas, size, title) {
    const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'; document.body.appendChild(f);
    const d = f.contentDocument; d.open();
    d.write('<!doctype html><title>' + String(title || 'OFFLet').replace(/[<>&]/g, '') + '</title><style>@page{size:' + size + ';margin:0}html,body{margin:0}img{display:block;width:100%;height:auto}</style><img src="' + canvas.toDataURL('image/png') + '">'); d.close();
    const img = d.querySelector('img'), go = () => { try { f.contentWindow.focus(); f.contentWindow.print(); } finally { setTimeout(() => f.remove(), 60000); } };
    if (img.complete) go(); else img.onload = go;
  }

  /* ---------- the page ---------- */
  const store = (k, v) => { try { if (v === undefined) return JSON.parse(localStorage[k] || 'null'); localStorage[k] = JSON.stringify(v); } catch (e) { /* storage blocked */ } return null; };
  async function partnerInfo() {
    if (S.role !== 'vendor' && S.role !== 'owner') return null;
    try { const k = await api('vendor/kit/'); return { code: k.code, name: k.name }; } catch (e) { return null; }
  }

  async function page() {
    const canShop = S.role === 'owner' && S.biz, partner = await partnerInfo();
    let mode = canShop ? 'shop' : 'offlet', aud = S.role === 'owner' || S.role === 'vendor' ? 'owners' : 'customers', fmt = 'pamphlet', canvas = null;
    let lang = FX.lang === 'hi' ? 'hi' : 'en', details = {};
    const ctx = () => ({ mode, biz: S.biz, partner });
    const defaults = () => mode === 'shop' ? { phone: (S.biz.phone || '').trim(), note: (S.biz.address || '').trim() } : { phone: '', note: partner && partner.name ? (lang === 'hi' ? 'संपर्क: ' : 'Contact: ') + partner.name : '' };
    const dkey = () => 'fx_ads_' + (mode === 'shop' ? S.biz.shop_code : 'offlet');
    const loadDetails = () => { details = Object.assign(defaults(), store(dkey()) || {}); };
    loadDetails();

    const box = h('div.ads-preview', { role: 'status', 'aria-live': 'polite' }, h('div.spin'));
    const hint = h('p.muted.small', { style: 'text-align:center;margin:0' });
    const phone = inp({ type: 'tel', maxlength: 40, autocomplete: 'off', oninput: e => { details.phone = e.target.value; later(); } });
    const note = inp({ type: 'text', maxlength: 90, autocomplete: 'off', oninput: e => { details.note = e.target.value; later(); } });
    const seg = (label, items, get, set) => { const el = h('div.seg', { role: 'group', 'aria-label': label }); const draw = () => el.replaceChildren(...items.map(([id, text]) => h('button', { type: 'button', 'aria-selected': String(get() === id), 'aria-pressed': String(get() === id), onclick: () => { set(id); draw(); paint(); } }, text))); draw(); return el; };
    const modeSeg = h('div'), audSeg = h('div'), langSeg = h('div'), fmtSeg = h('div');
    let timer = 0; const later = () => { clearTimeout(timer); timer = setTimeout(() => { store(dkey(), { phone: details.phone, note: details.note }); paint(); }, 350); };
    let token = 0;
    const paint = () => {
      const my = ++token; canvas = null; box.replaceChildren(h('div.spin'));
      const f = FORMATS.find(x => x.id === fmt); hint.textContent = t(f.hint);
      build(ctx(), aud, lang, details).then(A => { const c = f.draw(A); if (my !== token) return; canvas = c; c.className = 'ads-canvas ads-' + fmt; c.setAttribute('role', 'img'); c.setAttribute('aria-label', t(f.label)); box.replaceChildren(c); })
        .catch(e => { if (my !== token) return; box.replaceChildren(h('p.err', e.message), h('button.btn.ghost.sm', { onclick: paint }, t('Try again'))); });
    };
    const mount = () => {
      modeSeg.hidden = !canShop; modeSeg.replaceChildren(canShop ? seg(t('Choose ads'), [['shop', t('My shop ads')], ['offlet', t('OFFLet ads')]], () => mode, v => { mode = v; loadDetails(); phone.value = details.phone; note.value = details.note; mount(); }) : '');
      audSeg.hidden = mode !== 'offlet'; audSeg.replaceChildren(mode === 'offlet' ? seg(t('Who is it for'), [['owners', t('For shop owners')], ['customers', t('For customers')]], () => aud, v => { aud = v; }) : '');
      langSeg.replaceChildren(seg(t('Language'), [['en', 'English'], ['hi', 'हिन्दी']], () => lang, v => { lang = v; }));
      fmtSeg.replaceChildren(seg(t('Format'), FORMATS.map(f => [f.id, t(f.label)]), () => fmt, v => { fmt = v; }));
      phone.value = details.phone || ''; note.value = details.note || ''; paint();
    };
    const fname = () => ((mode === 'shop' ? S.biz.name : 'offlet') || 'offlet').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '-' + (mode === 'offlet' ? aud + '-' : '') + fmt + '-' + lang + '.png';
    const blob = () => new Promise((res, rej) => canvas.toBlob(b => (b ? res(b) : rej(new Error(t('Something went wrong. Please try again.')))), 'image/png'));
    const download = btn => busy(btn, async () => { if (!canvas) return; const a = h('a', { href: URL.createObjectURL(await blob()), download: fname() }); document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); });
    const share = btn => busy(btn, async () => {
      if (!canvas) return; const file = new File([await blob()], fname(), { type: 'image/png' }), link = mode === 'shop' ? location.origin + '/b/' + S.biz.shop_code + '/' : (partner && partner.code ? location.origin + '/app/?ref=' + partner.code : 'https://offlet.in/');
      if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file], text: link }); } catch (e) { if (e.name !== 'AbortError') throw e; } } else FX.share(t('Collect rewards with OFFLet'), link);
    });
    const printBtn = h('button.btn.ghost', { type: 'button', onclick: () => { const f = FORMATS.find(x => x.id === fmt); if (canvas && f.print) printCanvas(canvas, f.print, fname()); else toast(t('Download the banner and post it online.')); } }, t('Print'));
    const root = h('div.stack.l.ads-page', { style: 'max-width:820px;min-width:0' },
      h('div', h('h1', t('Posters and banners')), h('p.muted', t(canShop ? 'Pamphlets, posters, banners and stories with your shop name and QR code. Download and print or share.' : 'OFFLet pamphlets, posters, banners and stories. Download and print or share.'))),
      h('div.card.stack.ads-tools', modeSeg, audSeg, langSeg, fmtSeg, box, hint,
        h('div.stack.s', { style: 'width:100%;max-width:420px;margin:0 auto' }, h('button.btn', { type: 'button', onclick: e => download(e.currentTarget) }, t('Download')),
          h('div.g2', printBtn, h('button.btn.ghost', { type: 'button', onclick: e => share(e.currentTarget) }, t('Share'))))),
      h('div.card.stack', h('h3', t('Your details on the ad')), h('p.muted.small', t('Printed on the ad under the QR code. Leave empty to hide.')),
        field('Phone or WhatsApp number', phone), field(mode === 'shop' ? 'Address or a short line' : 'Your name or a short line', note)));
    mount();
    return root;
  }

  ['customer', 'owner', 'staff', 'vendor'].forEach(r => { FX.routes[r].ads = page; });
  FX.ads = { page };
})(window.FX);
