/* Customer posts and reels: in-app camera -> edit (crop, filters, text) -> send to the shop. Owners review them in "Customer posts".
   The finished file and the OFFLet watermark are made on the server; this file only collects the shot and the choices. */
(function (FX) {
  'use strict';
  const { h, api, S, pill, empty, toast, busy, confirmBox } = FX;
  const t = FX.t;
  const MAX_REEL = 90;
  const RATIOS = [['9:16', 9 / 16, 'Story'], ['4:5', 4 / 5, 'Portrait'], ['1:1', 1, 'Square']];
  /* the same looks as the server's ffmpeg filters, so the preview matches the result closely */
  const FILTERS = [['none', 'Original', ''], ['warm', 'Warm', 'sepia(.25) saturate(1.1) hue-rotate(-8deg)'],
    ['cool', 'Cool', 'saturate(1.05) hue-rotate(10deg)'], ['vivid', 'Vivid', 'saturate(1.5) contrast(1.08)'],
    ['fade', 'Fade', 'saturate(.78) contrast(.9) brightness(1.05)'], ['mono', 'Mono', 'grayscale(1) contrast(1.1)'],
    ['noir', 'Noir', 'grayscale(1) contrast(1.4) brightness(.94)']];
  const COLORS = ['#ffffff', '#111111', '#ffd54f', '#ff6b81', '#7ee0a4', '#9ec9ff', '#b79cff'];
  const FONT = "'Baloo 2', 'Poppins', system-ui, sans-serif";
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const mimeFor = () => {
    if (!window.MediaRecorder) return '';
    return ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4']
      .find(m => { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } }) || '';
  };

  /* ---------------------------------------------------------------- the capture flow */
  FX.ugcStart = function (biz) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast(t('This browser cannot open the camera.')); return;
    }
    const root = h('div.ugc-root', { role: 'dialog', 'aria-modal': 'true', 'aria-label': t('Create a post for {shop}', { shop: biz.name }) });
    document.body.appendChild(root);
    document.documentElement.classList.add('ugc-open');
    const st = { facing: 'environment', mode: 'photo', stream: null, media: null, ratio: '9:16', px: .5, py: .5, zoom: 1, filter: 'none', texts: [], sel: -1, url: '' };
    const stopStream = () => { if (st.stream) { st.stream.getTracks().forEach(x => x.stop()); st.stream = null; } };
    const close = () => {
      stopStream(); if (st.rec && st.rec.state === 'recording') { st.rec.ondataavailable = st.rec.onstop = null; try { st.rec.stop(); } catch (e) { /* already stopped */ } }
      clearInterval(st.timer); if (st.url) URL.revokeObjectURL(st.url);
      root.remove(); document.documentElement.classList.remove('ugc-open');
    };
    const leave = async () => {
      if (st.media && !st.sent && !await confirmBox(t('Discard this post?'), t('Discard'), true)) return;
      close();
    };

    /* ---------- step 1: camera ---------- */
    async function openCamera() {
      stopStream();
      try {
        st.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: st.facing, width: { ideal: 1080 }, height: { ideal: 1920 } }, audio: false });
      } catch (e) {
        root.replaceChildren(h('div.ugc-msg', h('h2', t('Camera is off')),
          h('p', t('Allow camera access for OFFLet in your browser settings, then try again.')),
          h('div.row.s', h('button.btn', { type: 'button', onclick: openCamera }, t('Try again')), h('button.btn.ghost', { type: 'button', onclick: close }, t('Close')))));
        return;
      }
      drawCamera();
    }
    function drawCamera() {
      const video = h('video', { autoplay: true, muted: true, playsinline: true });
      video.srcObject = st.stream; video.muted = true; video.play().catch(() => {});
      video.className = 'ugc-live' + (st.facing === 'user' ? ' mirror' : '');
      const hasRec = !!mimeFor() && biz.ugc_reels !== false;
      const ringSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      ringSvg.setAttribute('viewBox', '0 0 80 80'); ringSvg.classList.add('ugc-ring');
      const track = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      ['cx:40', 'cy:40', 'r:36', 'fill:none', 'stroke:rgba(255,255,255,.45)', 'stroke-width:5'].forEach(p => { const [k, v] = p.split(':'); track.setAttribute(k, v); });
      const arc = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      [['cx', 40], ['cy', 40], ['r', 36], ['fill', 'none'], ['stroke', '#ff4d6d'], ['stroke-width', 5], ['stroke-linecap', 'round'], ['stroke-dasharray', 226.2], ['stroke-dashoffset', 226.2], ['transform', 'rotate(-90 40 40)']]
        .forEach(([k, v]) => arc.setAttribute(k, v));
      ringSvg.append(track, arc);
      const clock = h('div.ugc-clock', { hidden: true }, '0:00');
      const shutter = h('button.ugc-shutter', { type: 'button', 'aria-label': t('Take photo') }, ringSvg, h('span.core'));
      const flip = h('button.ugc-flip', { type: 'button', 'aria-label': t('Switch camera'), onclick: () => { st.facing = st.facing === 'user' ? 'environment' : 'user'; openCamera(); } }, '⟲');
      const modes = h('div.ugc-modes');
      const paintModes = () => {
        modes.replaceChildren(...[['photo', 'Photo'], ['reel', 'Reel']].filter(([k]) => k === 'photo' || hasRec).map(([k, l]) =>
          h('button', { type: 'button', 'aria-pressed': String(st.mode === k), onclick: () => { if (st.recording) return; st.mode = k; paintModes(); } }, t(l))));
        shutter.className = 'ugc-shutter' + (st.mode === 'reel' ? ' reel' : '');
        shutter.setAttribute('aria-label', t(st.mode === 'reel' ? 'Start recording' : 'Take photo'));
        hint.textContent = st.mode === 'reel' ? t('Tap to record up to {n} seconds', { n: MAX_REEL }) : t('Tap to take a photo');
      };
      const hint = h('p.ugc-hint');
      const finish = (blob, kind, w, hgt, secs) => {
        stopStream();
        st.media = { blob, kind, w, h: hgt, secs };
        if (st.url) URL.revokeObjectURL(st.url);
        st.url = URL.createObjectURL(blob);
        st.px = st.py = .5; st.zoom = 1; st.filter = 'none'; st.texts = []; st.sel = -1;
        drawEditor();
      };
      shutter.addEventListener('click', async () => {
        if (st.mode === 'photo') {
          const vw = video.videoWidth, vh = video.videoHeight;
          if (!vw) return;
          const k = Math.min(1, 1920 / Math.max(vw, vh));
          const c = document.createElement('canvas'); c.width = Math.round(vw * k); c.height = Math.round(vh * k);
          c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
          const blob = await new Promise(res => c.toBlob(res, 'image/jpeg', .92));
          if (blob) finish(blob, 'photo', c.width, c.height, 0);
          return;
        }
        if (st.recording) { st.rec.stop(); return; }
        /* reel: add the microphone only now, so a photo never asks for it */
        let tracks = st.stream.getTracks();
        try {
          const mic = await navigator.mediaDevices.getUserMedia({ audio: true });
          tracks = [...st.stream.getVideoTracks(), ...mic.getAudioTracks()];
          st.mic = mic;
        } catch (e) { toast(t('No microphone, so this reel will have no sound.')); }
        const mime = mimeFor(), chunks = [];
        const vw = video.videoWidth, vh = video.videoHeight;
        try { st.rec = new MediaRecorder(new MediaStream(tracks), mime ? { mimeType: mime, videoBitsPerSecond: 2500000 } : undefined); }
        catch (e) { toast(t('This browser cannot record video.')); return; }
        st.rec.ondataavailable = ev => { if (ev.data && ev.data.size) chunks.push(ev.data); };
        st.rec.onstop = () => {
          clearInterval(st.timer); st.recording = false;
          if (st.mic) { st.mic.getTracks().forEach(x => x.stop()); st.mic = null; }
          const secs = (Date.now() - st.t0) / 1000;
          if (secs < 1.2 || !chunks.length) { toast(t('Too short. Hold on a little longer.')); drawCamera(); return; }
          finish(new Blob(chunks, { type: (st.rec.mimeType || mime || 'video/webm').split(';')[0] }), 'reel', vw, vh, Math.min(secs, MAX_REEL));
        };
        st.recording = true; st.t0 = Date.now(); st.rec.start(1000);
        shutter.classList.add('on'); clock.hidden = false; flip.hidden = true; modes.hidden = true;
        hint.textContent = t('Tap to stop');
        st.timer = setInterval(() => {
          const s = (Date.now() - st.t0) / 1000;
          arc.setAttribute('stroke-dashoffset', String(226.2 * (1 - Math.min(1, s / MAX_REEL))));
          clock.textContent = Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
          if (s >= MAX_REEL && st.rec.state === 'recording') st.rec.stop();
        }, 200);
      });
      paintModes();
      root.replaceChildren(h('div.ugc-cam', video,
        h('div.ugc-top', h('button.ugc-x', { type: 'button', 'aria-label': t('Close'), onclick: close }, '✕'), clock, flip),
        h('div.ugc-bottom', hint, h('div.ugc-shutter-row', shutter), modes)));
    }

    /* ---------- step 2: edit ---------- */
    function frameSize() {
      const A = RATIOS.find(r => r[0] === st.ratio)[1];
      const maxH = Math.max(240, window.innerHeight - 400);
      const fw = Math.floor(Math.min(window.innerWidth, maxH * A, 520));
      return { fw, fh: Math.round(fw / A), A };
    }
    function drawEditor() {
      const { fw, fh } = frameSize();
      const m = st.media, isVid = m.kind === 'reel';
      let el;
      if (isVid) { el = h('video', { src: st.url, autoplay: true, loop: true, muted: true, playsinline: true }); el.muted = true; }
      else el = h('img', { src: st.url, alt: '', draggable: 'false' });
      el.className = 'ugc-src';
      const frame = h('div.ugc-frame', { style: `width:${fw}px;height:${fh}px`, 'aria-label': t('Preview') }, el);
      let nat = { w: m.w || 0, h: m.h || 0 };
      const place = () => {
        if (!nat.w || !nat.h) return;
        const s = Math.max(fw / nat.w, fh / nat.h) * st.zoom, W = nat.w * s, H = nat.h * s;
        el.style.width = W + 'px'; el.style.height = H + 'px';
        el.style.left = (-st.px * Math.max(0, W - fw)) + 'px'; el.style.top = (-st.py * Math.max(0, H - fh)) + 'px';
        const f = FILTERS.find(x => x[0] === st.filter); el.style.filter = f ? f[2] : '';
      };
      const learn = () => { nat = { w: isVid ? el.videoWidth : el.naturalWidth, h: isVid ? el.videoHeight : el.naturalHeight }; place(); };
      el.addEventListener(isVid ? 'loadedmetadata' : 'load', learn);
      if (isVid) el.addEventListener('loadeddata', learn);
      place();
      /* drag to move the crop */
      let drag = null;
      el.addEventListener('pointerdown', ev => { drag = { x: ev.clientX, y: ev.clientY, px: st.px, py: st.py }; el.setPointerCapture(ev.pointerId); st.sel = -1; paintTexts(); paintTools(); });
      el.addEventListener('pointermove', ev => {
        if (!drag || !nat.w) return;
        const s = Math.max(fw / nat.w, fh / nat.h) * st.zoom, ox = nat.w * s - fw, oy = nat.h * s - fh;
        if (ox > 0) st.px = clamp(drag.px - (ev.clientX - drag.x) / ox, 0, 1);
        if (oy > 0) st.py = clamp(drag.py - (ev.clientY - drag.y) / oy, 0, 1);
        place();
      });
      ['pointerup', 'pointercancel'].forEach(n => el.addEventListener(n, () => { drag = null; }));
      /* text layer */
      const layer = h('div.ugc-texts');
      const paintTexts = () => {
        layer.replaceChildren(...st.texts.map((tx, i) => {
          const d = h('div.ugc-text' + (i === st.sel ? '.sel' : '') + (tx.bg ? '.bg' : ''), {
            style: `left:${tx.x * 100}%;top:${tx.y * 100}%;font-size:${tx.size * fw}px;color:${tx.bg ? (tx.color === '#ffffff' ? '#111' : '#fff') : tx.color};` + (tx.bg ? `background:${tx.color};` : ''), tabindex: '0'
          }, tx.text);
          let g = null;
          d.addEventListener('pointerdown', ev => { ev.stopPropagation(); g = { x: ev.clientX, y: ev.clientY, tx: tx.x, ty: tx.y, moved: false }; d.setPointerCapture(ev.pointerId); if (st.sel !== i) { st.sel = i; paintTools(); layer.querySelectorAll('.sel').forEach(n => n.classList.remove('sel')); d.classList.add('sel'); } });
          d.addEventListener('pointermove', ev => {
            if (!g) return; g.moved = true;
            tx.x = clamp(g.tx + (ev.clientX - g.x) / fw, .05, .95); tx.y = clamp(g.ty + (ev.clientY - g.y) / fh, .04, .96);
            d.style.left = tx.x * 100 + '%'; d.style.top = tx.y * 100 + '%';
          });
          ['pointerup', 'pointercancel'].forEach(n => d.addEventListener(n, () => { g = null; }));
          return d;
        }));
      };
      frame.append(layer, h('img.ugc-wm', { src: '/static/app/ugc-watermark.png', alt: '', style: `width:24%;right:${36 / 1080 * fw}px;top:${(st.ratio === '9:16' ? 150 : 48) / 1080 * fw}px` }));
      paintTexts();
      /* tools */
      const tools = h('div.ugc-tools');
      const textIn = h('input.ugc-text-in', { type: 'text', maxlength: 60, placeholder: t('Type your text'), 'aria-label': t('Text on your post') });
      const addText = () => {
        const v = textIn.value.trim(); if (!v) return;
        if (st.texts.length >= 6) { toast(t('Up to 6 texts.')); return; }
        st.texts.push({ text: v, x: .5, y: .5, size: .075, color: '#ffffff', bg: false }); st.sel = st.texts.length - 1; textIn.value = '';
        paintTexts(); paintTools();
      };
      textIn.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); addText(); } });
      const chips = (items, active, on) => h('div.ugc-chips', items.map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(k === active), onclick: () => on(k) }, t(l))));
      const paintTools = () => {
        const sel = st.texts[st.sel];
        tools.replaceChildren(
          h('div.ugc-row', textIn, h('button.btn.sm', { type: 'button', onclick: addText }, t('Add text'))),
          sel ? h('div.ugc-row.wrap', h('div.ugc-colors', COLORS.map(c => h('button', { type: 'button', style: `background:${c}`, 'aria-label': c, 'aria-pressed': String(sel.color === c), onclick: () => { sel.color = c; paintTexts(); paintTools(); } }))),
            h('label.ugc-size', h('span', 'A'), h('input', { type: 'range', min: '4', max: '14', value: String(Math.round(sel.size * 100)), 'aria-label': t('Text size'), oninput: ev => { sel.size = Number(ev.target.value) / 100; paintTexts(); } })),
            h('button.btn.ghost.sm', { type: 'button', onclick: () => { sel.bg = !sel.bg; paintTexts(); } }, t('Background')),
            h('button.btn.ghost.sm', { type: 'button', onclick: () => { st.texts.splice(st.sel, 1); st.sel = -1; paintTexts(); paintTools(); } }, t('Remove'))) : null,
          h('div.ugc-row', h('span.ugc-lbl', t('Crop')), chips(RATIOS.map(r => [r[0], r[0] + ' ' + r[2]]), st.ratio, k => { st.ratio = k; st.px = st.py = .5; drawEditor(); }),
            h('label.ugc-size', h('span', '🔍'), h('input', { type: 'range', min: '100', max: '300', value: String(Math.round(st.zoom * 100)), 'aria-label': t('Zoom'), oninput: ev => { st.zoom = Number(ev.target.value) / 100; place(); } }))),
          h('div.ugc-row', h('span.ugc-lbl', t('Filter')), chips(FILTERS.map(f => [f[0], f[1]]), st.filter, k => { st.filter = k; place(); paintTools(); })));
      };
      paintTools();
      root.replaceChildren(h('div.ugc-edit',
        h('div.ugc-top.solid', h('button.ugc-x', { type: 'button', 'aria-label': t('Back'), onclick: async () => { if (await confirmBox(t('Retake? This one will be discarded.'), t('Retake'), true)) { st.media = null; openCamera(); } } }, '←'),
          h('b', t(isVid ? 'Edit reel' : 'Edit photo')),
          h('button.btn.sm', { type: 'button', onclick: () => { st.frame = { fw, fh }; drawSend(frame, fw, fh); } }, t('Next'))),
        h('div.ugc-stage', frame), tools));
      st.nodes = { frame };
    }

    /* the text layer as a transparent PNG at preview resolution; the server scales it to the final size */
    function overlayBlob(fw, fh) {
      if (!st.texts.length) return Promise.resolve(null);
      const k = 2, c = document.createElement('canvas'); c.width = fw * k; c.height = fh * k;
      const g = c.getContext('2d'); g.textAlign = 'center'; g.textBaseline = 'middle';
      st.texts.forEach(tx => {
        const px = tx.size * fw * k; g.font = `700 ${px}px ${FONT}`;
        const cx = tx.x * c.width, cy = tx.y * c.height;
        if (tx.bg) {
          const w = g.measureText(tx.text).width + px * 1, hh = px * 1.4;
          g.fillStyle = tx.color; g.beginPath();
          if (g.roundRect) g.roundRect(cx - w / 2, cy - hh / 2, w, hh, px * .3); else g.rect(cx - w / 2, cy - hh / 2, w, hh);
          g.fill(); g.fillStyle = tx.color === '#ffffff' ? '#111' : '#fff';
        } else { g.fillStyle = tx.color; g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = px * .15; }
        g.fillText(tx.text, cx, cy); g.shadowBlur = 0;
      });
      return new Promise(res => c.toBlob(res, 'image/png'));
    }

    /* ---------- step 3: caption and send ---------- */
    function drawSend(frame, fw, fh) {
      st.sel = -1; frame.querySelectorAll('.sel').forEach(n => n.classList.remove('sel'));
      const k = Math.min(1, 200 / fh);
      const mini = h('div.ugc-mini', { style: `width:${fw * k}px;height:${fh * k}px` }, frame);
      frame.style.transform = `scale(${k})`; frame.style.transformOrigin = 'top left'; frame.style.pointerEvents = 'none';
      const caption = h('textarea', { maxlength: 300, rows: 3, placeholder: t('Say something about it (optional)'), 'aria-label': t('Caption') });
      const consent = h('input', { type: 'checkbox' });
      const bar = h('div.ugc-prog', { hidden: true }, h('i'));
      const coins = Number(biz.ugc_reward_coins || 0);
      const send = h('button.btn.lg.block', { type: 'button', onclick: e => busy(e.target, async () => {
        if (!consent.checked) throw new Error(t('Tick the box to agree first.'));
        const fd = new FormData(), m = st.media;
        fd.append('media', m.blob, m.kind === 'reel' ? (m.blob.type.includes('mp4') ? 'reel.mp4' : 'reel.webm') : 'photo.jpg');
        fd.append('kind', m.kind); fd.append('crop_ratio', st.ratio); fd.append('crop_x', st.px.toFixed(4)); fd.append('crop_y', st.py.toFixed(4));
        fd.append('zoom', st.zoom.toFixed(3)); fd.append('filter', st.filter); fd.append('caption', caption.value.trim()); fd.append('consent', 'true');
        const ov = await overlayBlob(fw, fh); if (ov) fd.append('overlay', ov, 'text.png');
        bar.hidden = false;
        const res = await api('b/' + biz.shop_code + '/ugc/', 'POST', fd, f => { bar.firstChild.style.width = Math.round(f * 100) + '%'; });
        st.sent = true; drawDone(res);
      }) }, t('Send to {shop}', { shop: biz.name }));
      root.replaceChildren(h('div.ugc-send',
        h('div.ugc-top.solid', h('button.ugc-x', { type: 'button', 'aria-label': t('Back'), onclick: drawEditor }, '←'), h('b', t('Send to {shop}', { shop: biz.name })), h('span')),
        h('div.ugc-form', mini,
          h('div.stack.s', caption,
            coins ? h('div.ugc-earn', '🪙 ' + t('Earn up to {n} coins if {shop} approves it', { n: coins, shop: biz.name })) : null,
            h('p.small.muted', t('{shop} reviews it first. If they approve, it may be posted on their Instagram with the OFFLet watermark.', { shop: biz.name })),
            h('label.row.s.ugc-consent', consent, h('span.small', t('I took this myself, and {shop} may share it publicly, including on Instagram.', { shop: biz.name }))),
            bar, send))));
    }

    function drawDone(res) {
      root.replaceChildren(h('div.ugc-msg',
        h('div.ugc-check', '✓'),
        h('h2', t(res.status === 'failed' ? 'Could not process it' : 'Sent for approval')),
        h('p', res.status === 'failed' ? (res.error || t('Please try again.')) : t(res.kind === 'reel' ? 'Your reel is being prepared. {shop} will review it, and we will tell you when they decide.' : '{shop} will review it, and we will tell you when they decide.', { shop: biz.name })),
        h('div.row.s', h('button.btn', { type: 'button', onclick: () => { close(); FX.go('myposts'); } }, t('See my posts')), h('button.btn.ghost', { type: 'button', onclick: close }, t('Done')))));
    }

    openCamera();
  };

  /* entry card on the shop page */
  FX.ugcShopCard = function (biz) {
    if (!biz.ugc_enabled || !S.user || S.role !== 'customer') return null;
    return h('div.ugc-cta',
      h('button.ugc-cta-main', { type: 'button', onclick: () => FX.ugcStart(biz) },
        h('span.ugc-cta-icon', '📸'),
        h('span.grow', h('b', t('Post a photo or reel')), h('small', biz.ugc_reward_coins ? t('Earn up to {n} coins if {shop} approves it', { n: biz.ugc_reward_coins, shop: biz.name }) : t('Show {shop} some love', { shop: biz.name }))),
        h('span.ugc-cta-arrow', '›')),
      h('a.ugc-cta-link', { href: '#/myposts' }, t('My posts')),
      (biz.ugc_top && biz.ugc_top.length) ? h('div.ugc-top3', '🏆 ' + t('Top creators') + ': ' + biz.ugc_top.map(x => x.name + ' (' + x.n + ')').join(', ')) : null);
  };

  /* card on the customer home: pick one of the joined shops that takes posts */
  FX.ugcHomeCard = function (shops) {
    const best = Math.max(...shops.map(s => s.ugc_reward_coins || 0));
    const start = s => FX.ugcStart({ shop_code: s.shop_code, name: s.shop, ugc_reward_coins: s.ugc_reward_coins, ugc_reels: true });
    const pick = () => {
      const m = FX.modal(t('Post for which shop?'), h('div.stack.s', shops.map(s => h('button.btn.ghost.block', { type: 'button', onclick: () => { m.close && m.close(); start(s); } }, s.shop + (s.ugc_reward_coins ? ' · 🪙 ' + s.ugc_reward_coins : '')))));
    };
    return h('div.ugc-cta.ugc-home', h('button.ugc-cta-main', { type: 'button', onclick: () => shops.length === 1 ? start(shops[0]) : pick() },
      h('span.ugc-cta-icon', '📸'),
      h('span.grow', h('b', t('Post a reel, earn coins')), h('small', best ? t('Earn up to {n} coins when a shop approves your photo or reel', { n: best }) : t('Show your favourite shop some love'))),
      h('span.ugc-cta-arrow', '›')));
  };

  /* ---------------------------------------------------------------- customer: my posts */
  const STATUS = { processing: ['Preparing', 'info'], pending: ['Waiting for the shop', 'warn'], approved: ['Approved', 'ok'], rejected: ['Not used', ''], failed: ['Could not process', 'danger'] };
  const thumb = p => p.kind === 'reel' ? h('div.ugc-th', p.poster_url ? h('img', { src: p.poster_url, alt: '', loading: 'lazy' }) : null, h('span.play', '▶'))
    : h('div.ugc-th', p.media_url ? h('img', { src: p.media_url, alt: '', loading: 'lazy' }) : null);
  FX.routes.customer.myposts = async function () {
    const list = await api('me/ugc/');
    if (list.some(p => p.status === 'processing')) {
      clearTimeout(FX._ugcPoll);
      FX._ugcPoll = setTimeout(() => { if (/^#\/myposts/.test(location.hash)) FX.render(true); }, 6000);
    }
    const row = p => {
      const [lbl, cls] = STATUS[p.status] || [p.status, ''];
      return h('div.ugc-row-card', thumb(p), h('div.grow.stack.xs',
        h('div.row.s.wrap', h('b', p.shop), pill(t(lbl), cls)),
        p.caption ? h('p.small', p.caption) : null,
        p.reward_coins ? h('div.ugc-earned', '🪙 ' + t('You earned {n} coins', { n: p.reward_coins })) : null,
        p.status === 'failed' && p.error ? h('small.err', p.error) : null,
        p.owner_note ? h('small.muted', t('Shop note: {n}', { n: p.owner_note })) : null,
        h('div.row.s.wrap', h('small.muted', FX.ago(p.created_at)), p.posted ? pill(t('On Instagram'), 'ok') : null,
          p.permalink ? h('a.small', { href: p.permalink, target: '_blank', rel: 'noopener noreferrer' }, t('View')) : null,
          p.permalink ? h('button.btn.ghost.sm', { type: 'button', onclick: () => {
            const text = t('Look, my reel is on {shop}\'s Instagram!', { shop: p.shop }) + ' ' + p.permalink;
            if (navigator.share) navigator.share({ text }).catch(() => {}); else window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank', 'noopener');
          } }, t('Share')) : null,
          (p.status === 'pending' || p.status === 'failed' || p.status === 'rejected' || (p.status === 'approved' && !p.posted)) ? h('button.btn.ghost.sm', { type: 'button', onclick: async e => {
            if (!await confirmBox(t('Remove this post?'), t('Remove'), true)) return;
            await busy(e.target, async () => { await api('ugc/' + p.id + '/', 'DELETE'); FX.render(true); });
          } }, t('Remove')) : null)));
    };
    return h('div.stack.l', h('div', h('h1', t('My posts')), h('p.muted', t('Photos and reels you sent to shops'))),
      list.length ? h('div.stack.s', list.map(row)) : empty('No posts yet', 'Open a shop you joined and tap "Post a photo or reel".'));
  };

  /* ---------------------------------------------------------------- owner: review and Instagram */
  const R = FX.routes.owner;
  const code = () => S.biz.shop_code;
  R.ugc = async function () {
    const seg = location.hash.replace(/^#\/?/, '').split('/');
    const tab = ['pending', 'approved', 'rejected', 'settings'].includes(seg[1]) ? seg[1] : 'pending';
    if (seg[2]) { const m = { connected: 'Instagram is connected.', cancelled: 'Instagram connection cancelled.', failed: 'Could not connect Instagram. Try again.' }[seg[2]]; if (m) toast(t(m)); history.replaceState(null, '', '#/ugc/settings'); }
    const cfg = await api('b/' + code() + '/ugc/settings/');
    const ig = cfg.instagram;
    const data = tab === 'settings' ? { counts: {}, posts: [] } : await api('b/' + code() + '/ugc/?status=' + tab);
    const counts = tab === 'settings' ? await api('b/' + code() + '/ugc/?status=pending').then(r => r.counts) : data.counts;
    const tabs = h('div.seg.ugc-tabs', [['pending', 'Waiting'], ['approved', 'Approved'], ['rejected', 'Declined'], ['settings', 'Settings']].map(([k, l]) =>
      h('button', { 'aria-selected': String(k === tab), onclick: () => FX.go('ugc/' + k) }, t(l) + (counts[k] ? ' (' + counts[k] + ')' : ''))));
    const media = p => !p.media_url ? h('div.ugc-gone', t('The file was removed to save space.')) : p.kind === 'reel'
      ? h('video.ugc-prev', { src: p.media_url, poster: p.poster_url || null, controls: true, playsinline: true, preload: 'metadata' })
      : h('img.ugc-prev', { src: p.media_url, alt: '', loading: 'lazy' });
    const head = p => h('div.row.s.wrap', h('b', p.author), p.author_mobile ? h('small.muted', p.author_mobile) : null, pill(t(p.kind === 'reel' ? 'Reel' : 'Photo'), 'info'),
      p.kind === 'reel' ? h('small.muted', Math.round(p.duration) + 's') : null, h('small.muted', FX.ago(p.created_at)));
    const pendingCard = p => {
      let coins = cfg.reward_coins, toIG = ig.connected;
      const chipsBox = h('div.ugc-chips');
      const custom = h('input', { type: 'number', min: '0', max: '500', value: String(coins), 'aria-label': t('Reward coins') });
      const paint = () => chipsBox.replaceChildren(...[0, 10, 20, 50, 100].map(n => h('button', { type: 'button', 'aria-pressed': String(n === coins), onclick: () => { coins = n; custom.value = n; paint(); } }, n ? '🪙 ' + n : t('No reward'))));
      custom.addEventListener('input', () => { coins = clamp(Math.round(Number(custom.value) || 0), 0, 500); paint(); });
      paint();
      const cap = h('textarea', { rows: 2, maxlength: 1000, 'aria-label': t('Caption for Instagram'), placeholder: t('Caption (you can edit it, add hashtags or a location)') }, p.caption || '');
      const note = h('input', { type: 'text', maxlength: 200, placeholder: t('Reason if you decline (optional)'), 'aria-label': t('Note to the customer') });
      const igBox = ig.connected ? h('label.row.s', h('input', { type: 'checkbox', checked: true, onchange: e => { toIG = e.target.checked; } }), h('span.small', t('Also post to @{u} on Instagram', { u: ig.username }))) : null;
      const decide = (action, e) => busy(e.target, async () => {
        await api('b/' + code() + '/ugc/' + p.id + '/decide/', 'POST', { action, coins, note: note.value.trim(), publish: action === 'approve' && toIG, caption: cap.value });
        toast(t(action === 'approve' ? (toIG ? 'Approved. Posting to Instagram…' : 'Approved.') : 'Declined.')); FX.render(true);
      });
      return h('div.card.stack.s.ugc-card', head(p), media(p), cap,
        h('div.ugc-lbl', t('Reward for this customer')), chipsBox, h('label.row.s.small', t('Custom'), custom), igBox, note,
        h('div.row.s', h('button.btn.grow', { type: 'button', onclick: e => decide('approve', e) }, t('Approve')), h('button.btn.ghost', { type: 'button', onclick: e => decide('reject', e) }, t('Decline'))));
    };
    const doneCard = p => h('div.card.stack.s.ugc-card', head(p), media(p), p.caption ? h('p', p.caption) : null,
      h('div.row.s.wrap', p.rewarded ? pill('🪙 ' + t('{n} coins given', { n: p.reward_coins }), 'ok') : null,
        p.ig_state === 'published' ? pill(t('On Instagram'), 'ok') : p.ig_state === 'publishing' ? pill(t('Posting…'), 'info') : p.ig_state === 'failed' ? pill(t('Instagram failed'), 'danger') : null,
        p.permalink ? h('a.small', { href: p.permalink, target: '_blank', rel: 'noopener noreferrer' }, t('Open on Instagram')) : null),
      p.ig_error ? h('small.err', p.ig_error) : null, p.owner_note ? h('small.muted', t('Your note: {n}', { n: p.owner_note })) : null,
      tab === 'approved' ? h('div.row.s.wrap',
        ig.connected && (p.ig_state === '' || p.ig_state === 'failed') ? h('button.btn.sm', { type: 'button', onclick: e => busy(e.target, async () => { await api('b/' + code() + '/ugc/' + p.id + '/publish/', 'POST'); toast(t('Posting to Instagram…')); FX.render(true); }) }, t('Post to Instagram')) : null,
        p.media_url ? h('a.btn.ghost.sm', { href: p.media_url, download: '' }, t('Download')) : null) : null,
      (tab === 'approved' && p.media_url) ? h('button.btn.ghost.sm', { type: 'button', onclick: async e => {
        if (!await confirmBox(t('Remove this post from OFFLet?'), t('Remove'), true)) return;
        await busy(e.target, async () => { const r = await api('b/' + code() + '/ugc/' + p.id + '/remove/', 'POST'); toast(r.delete_on_instagram ? t('Removed here. Delete it on Instagram too.') : t('Removed.')); FX.render(true); });
      } }, t('Remove')) : null);
    let body;
    if (tab === 'settings') {
      const on = h('input', { type: 'checkbox', checked: cfg.enabled });
      const coins = h('input', { type: 'number', min: '0', max: '500', value: String(cfg.reward_coins) });
      const igCard = !ig.configured
        ? h('div.card.stack.s', h('h3', t('Instagram')), h('p.small.muted', t('Posting to Instagram is not set up on this server yet. You can still approve posts and download them to post by hand.')))
        : ig.connected
          ? h('div.card.stack.s', h('h3', t('Instagram')), h('div.row.s', pill(t('Connected'), 'ok'), h('b', '@' + ig.username)),
            h('p.small.muted', t('Approved posts can go to this account with one tap. The connection renews itself.')),
            h('button.btn.ghost.sm', { type: 'button', onclick: async e => { if (!await confirmBox(t('Disconnect Instagram?'), t('Disconnect'), true)) return; await busy(e.target, async () => { await api('b/' + code() + '/instagram/disconnect/', 'POST'); FX.render(true); }); } }, t('Disconnect')))
          : h('div.card.stack.s', h('h3', t('Instagram')), h('p.small.muted', ig.expired ? t('The Instagram connection expired. Connect again.') : t('Connect your shop\'s Instagram Professional (Business or Creator) account. Approved customer posts can then go live with one tap.')),
            h('button.btn', { type: 'button', onclick: e => busy(e.target, async () => { const r = await api('b/' + code() + '/instagram/connect/'); location.href = r.url; }) }, t('Connect Instagram')));
      body = h('div.stack.l',
        h('div.card.stack.s', h('h3', t('Customer posts')),
          h('label.row.s', on, h('span', t('Let customers post photos and reels for my shop'))),
          h('label.stack.xs', h('span.small', t('Default reward (coins)')), coins),
          cfg.reels_available ? null : h('p.small.muted', t('Reels need ffmpeg on the server. Photos work now.')),
          h('button.btn', { type: 'button', onclick: e => busy(e.target, async () => { await api('b/' + code() + '/ugc/settings/', 'PATCH', { enabled: on.checked, reward_coins: Number(coins.value) || 0 }); toast(t('Saved')); FX.render(true); }) }, t('Save'))),
        igCard);
    } else {
      const posts = data.posts;
      body = h('div.stack.s', posts.length ? posts.map(tab === 'pending' ? pendingCard : doneCard)
        : empty(tab === 'pending' ? 'Nothing waiting' : 'Nothing here', cfg.enabled ? 'When a customer sends a photo or reel it shows up here.' : 'Turn on customer posts in Settings first.'));
    }
    return h('div.stack.l.ugc-page', h('div', h('h1', t('Customer posts')), h('p.muted', t('Photos and reels your customers made in your shop') + (cfg.week ? ' · ' + t('{n} this week', { n: cfg.week }) : ''))), tabs, body);
  };
})(window.FX);
