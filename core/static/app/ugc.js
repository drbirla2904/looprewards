/* Customer posts and reels: pick the shop -> in-app camera (HD, with sound) -> edit (looks, adjust, text, crop) -> send to the shop.
   Owners review them in "Customer posts". The finished file and the OFFLet watermark are made on the server (ffmpeg);
   this file only collects the shot and the choices, and shows a close preview of the look with CSS filters. */
(function (FX) {
  'use strict';
  const { h, api, S, pill, empty, toast, busy, confirmBox } = FX;
  const t = FX.t, ico = FX.ico;
  const MAX_REEL = 90;
  const RATIOS = [['9:16', 9 / 16, 'Story'], ['4:5', 4 / 5, 'Portrait'], ['1:1', 1, 'Square'], ['16:9', 16 / 9, 'Wide']];
  /* looks: the same numbers the server uses (core/ugc_render.py PRESETS). b brightness, c contrast, s saturation, w warmth, v vignette, f fade */
  const NEUTRAL = { b: 0, c: 1, s: 1, w: 0, v: 0, f: 0 };
  const LOOKS = [['none', 'Original', {}], ['clean', 'Clean', { c: 1.06, s: 1.12, b: .01 }], ['sunny', 'Sunny', { w: .55, s: 1.18, b: .03, c: 1.04 }],
    ['golden', 'Golden', { w: .85, c: 1.05, s: 1.05, f: .25, v: .2 }], ['cool', 'Cool', { w: -.55, s: 1.05, c: 1.04 }], ['teal', 'Teal', { w: -.35, c: 1.16, s: 1.12, v: .2 }],
    ['vivid', 'Vivid', { s: 1.55, c: 1.1 }], ['matte', 'Matte', { c: .92, s: .88, b: .03, f: .5 }], ['film', 'Film', { c: 1.1, s: .9, w: .25, f: .3, v: .4 }],
    ['cine', 'Cine', { c: 1.18, s: .82, w: -.2, v: .45 }], ['mono', 'Mono', { s: 0, c: 1.1 }], ['noir', 'Noir', { s: 0, c: 1.4, b: -.05, v: .5 }]];
  const ADJUST = [['b', 'Brightness', -30, 30, 0], ['c', 'Contrast', 70, 140, 100], ['s', 'Saturation', 0, 200, 100], ['w', 'Warmth', -100, 100, 0], ['v', 'Vignette', 0, 100, 0]];
  const COLORS = ['#ffffff', '#111111', '#ffd54f', '#ff6b81', '#7ee0a4', '#9ec9ff', '#b79cff'];
  const FONT = "'Baloo 2', 'Poppins', system-ui, sans-serif";
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  /* Pick the encoder the phone can run in hardware. VP9 is software-only on most phones and at 1080p it makes the camera
     lag and the recording stutter, so it is the last choice. H.264 (mp4) first, then VP8, then VP9. */
  const mimeFor = () => {
    if (!window.MediaRecorder) return '';
    return ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4;codecs=avc1.4d0028,mp4a.40.2', 'video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4',
      'video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm']
      .find(m => { try { return MediaRecorder.isTypeSupported(m); } catch (e) { return false; } }) || '';
  };
  /* final look numbers = preset eased by strength + the person's own adjustments (same maths as the server) */
  const lookOf = st => {
    const pre = (LOOKS.find(x => x[0] === st.filter) || LOOKS[0])[2], k = st.strength;
    const p = {}; Object.keys(NEUTRAL).forEach(n => { p[n] = NEUTRAL[n] + ((pre[n] == null ? NEUTRAL[n] : pre[n]) - NEUTRAL[n]) * k; });
    p.b += st.adj.b; p.c *= st.adj.c; p.s *= st.adj.s; p.w += st.adj.w; p.v = clamp(p.v + st.adj.v, 0, 1);
    return p;
  };
  const cssFilter = p => {
    const f = [`brightness(${(1 + p.b + p.f * .05).toFixed(3)})`, `contrast(${(p.c * (1 - p.f * .1)).toFixed(3)})`, `saturate(${p.s.toFixed(3)})`];
    if (Math.abs(p.w) > .02) f.push(p.w > 0 ? `sepia(${(p.w * .3).toFixed(3)}) hue-rotate(${(-8 * p.w).toFixed(1)}deg)` : `hue-rotate(${(-p.w * 18).toFixed(1)}deg)`);
    return f.join(' ');
  };
  const freshState = () => ({ filter: 'none', strength: 1, adj: { b: 0, c: 1, s: 1, w: 0, v: 0 } });
  const bytes = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  const coinLine = s => [s.ugc_reward_coins ? '🪙 ' + s.ugc_reward_coins : '', s.ugc_reward_item ? '🎁 ' + s.ugc_reward_item : ''].filter(Boolean).join('  ');

  /* ---------------------------------------------------------------- the capture flow
     FX.ugcStart(biz)             : post for that shop (from a shop page)
     FX.ugcStart(null, {shops})   : choose the shop first (from the home screen) */
  FX.ugcStart = function (biz, opts) {
    opts = opts || {};
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      toast(t('This browser cannot open the camera.')); return;
    }
    const shops = opts.shops || [];
    const root = h('div.ugc-root', { role: 'dialog', 'aria-modal': 'true', 'aria-label': t('Create a post') });
    document.body.appendChild(root);
    document.documentElement.classList.add('ugc-open');
    const st = Object.assign(freshState(), { facing: 'environment', mode: 'photo', stream: null, media: null, ratio: '9:16', px: .5, py: .5, zoom: 1, texts: [], sel: -1, url: '', timer: 0, tab: 'looks', snap: '', muted: false });
    const stopStream = () => {
      cancelAnimationFrame(st.meter);
      if (st.stream) { st.stream.getTracks().forEach(x => x.stop()); st.stream = null; }
    };
    const close = () => {
      if (st.rec && st.rec.state === 'recording') { st.rec.ondataavailable = st.rec.onstop = null; try { st.rec.stop(); } catch (e) { /* already stopped */ } }
      stopStream(); clearInterval(st.clock); clearTimeout(st.count); if (st.url) URL.revokeObjectURL(st.url);
      root.remove(); document.documentElement.classList.remove('ugc-open');
    };
    const shopChip = () => biz ? h('button.ugc-shopchip', { type: 'button', disabled: shops.length < 2 || !!st.recording, 'aria-label': t('Change shop'), onclick: () => { if (st.media) return; stopStream(); pickShop(); } },
      biz.logo_url ? h('img', { src: biz.logo_url, alt: '' }) : h('span.ugc-av', (biz.name || '?')[0]), h('span', biz.name), shops.length > 1 ? h('i', '▾') : null) : h('span');

    /* ---------- step 0: choose the shop ---------- */
    function pickShop() {
      let chosen = biz || null;
      const list = h('div.ugc-shoplist');
      const go = h('button.btn.lg.block', { type: 'button', disabled: !chosen, onclick: () => { biz = chosen; openCamera(); } }, t('Continue'));
      const paint = () => {
        go.disabled = !chosen;
        go.textContent = chosen ? t('Post for {shop}', { shop: chosen.name }) : t('Choose a shop');
        list.replaceChildren(...shops.map(s => h('button.ugc-shop' + (chosen && chosen.shop_code === s.shop_code ? '.on' : ''), {
          type: 'button', 'aria-pressed': String(!!chosen && chosen.shop_code === s.shop_code), onclick: () => { chosen = s; paint(); }
        }, s.logo_url ? h('img', { src: s.logo_url, alt: '' }) : h('span.ugc-av', (s.name || '?')[0]),
        h('span.grow', h('b', s.name), h('small', coinLine(s) ? t('You may get') + ' ' + coinLine(s) : t('The shop can post it on Instagram'))),
        h('span.ugc-radio'))));
      };
      paint();
      root.replaceChildren(h('div.ugc-pick',
        h('div.ugc-top.solid', h('button.ugc-x', { type: 'button', 'aria-label': t('Close'), onclick: close }, '✕'), h('b', t('New post')), h('span')),
        h('div.ugc-pick-body', h('h2', t('Which shop is this for?')), h('p.muted', t('The shop reviews it first. You can earn a reward if they approve.')),
          shops.length ? list : h('p.muted', t('None of your shops take customer posts yet.'))),
        h('div.ugc-pick-foot', go)));
    }

    /* ---------- step 1: camera ---------- */
    async function openCamera() {
      stopStream();
      const video = { facingMode: { ideal: st.facing }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } };
      const audio = mimeFor() ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true } : false;
      const gum = c => navigator.mediaDevices.getUserMedia(c);
      st.noMic = false;
      try {
        st.stream = await gum({ video, audio });
      } catch (e) {
        if (audio && e && e.name !== 'NotAllowedError' && e.name !== 'SecurityError') {
          /* a missing mic must not stop the camera: continue without sound and say so */
          try { st.stream = await gum({ video, audio: false }); st.noMic = true; } catch (e2) { e = e2; }
        } else if (audio && e && e.name === 'NotAllowedError') {
          try { st.stream = await gum({ video, audio: false }); st.noMic = true; } catch (e2) { e = e2; }
        }
        if (!st.stream) {
          const why = e && e.name === 'NotAllowedError' ? t('Allow camera access for OFFLet in your browser settings, then try again.')
            : e && e.name === 'NotFoundError' ? t('No camera was found on this device.')
              : e && e.name === 'NotReadableError' ? t('Another app is using the camera. Close it and try again.')
                : t('The camera could not start. Try again.');
          root.replaceChildren(h('div.ugc-msg', h('h2', t('Camera is off')), h('p', why),
            h('div.row.s', h('button.btn', { type: 'button', onclick: openCamera }, t('Try again')), h('button.btn.ghost', { type: 'button', onclick: close }, t('Close')))));
          return;
        }
      }
      drawCamera();
    }
    function drawCamera() {
      const video = h('video', { autoplay: true, muted: true, playsinline: true });
      video.srcObject = st.stream; video.muted = true; video.play().catch(() => {});
      video.className = 'ugc-live' + (st.facing === 'user' ? ' mirror' : '');
      const track = st.stream.getVideoTracks()[0], caps = (track && track.getCapabilities) ? track.getCapabilities() : {};
      const hasMic = st.stream.getAudioTracks().length > 0;
      const canRec = !!mimeFor();
      /* a landscape picture (laptop webcam) is shown whole, not cropped to fill a tall screen */
      const qual = h('span.ugc-q', '');
      const fit = () => { if (video.videoWidth) video.classList.toggle('contain', video.videoWidth / video.videoHeight > .75); qual.textContent = Math.min(video.videoWidth, video.videoHeight) + 'p'; };
      video.addEventListener('loadedmetadata', fit);
      const svgNS = 'http://www.w3.org/2000/svg';
      const circle = (stroke, w, extra) => { const c = document.createElementNS(svgNS, 'circle'); Object.entries(Object.assign({ cx: 48, cy: 48, r: 43, fill: 'none', stroke, 'stroke-width': w }, extra || {})).forEach(([k, v]) => c.setAttribute(k, v)); return c; };
      const ringSvg = document.createElementNS(svgNS, 'svg'); ringSvg.setAttribute('viewBox', '0 0 96 96'); ringSvg.classList.add('ugc-ring');
      const arc = circle('#ff3b5c', 5, { 'stroke-linecap': 'round', 'stroke-dasharray': 270, 'stroke-dashoffset': 270, transform: 'rotate(-90 48 48)' });
      ringSvg.append(circle('#fff', 4), arc);
      const clock = h('div.ugc-clock', { hidden: true }, '0:00');
      const countEl = h('div.ugc-count', { hidden: true });
      const focus = h('div.ugc-focus', { hidden: true });
      const zoomPill = h('div.ugc-zoompill', { hidden: true });
      const shutter = h('button.ugc-shutter', { type: 'button', 'aria-label': t('Take photo') }, ringSvg, h('span.core'));
      const flip = h('button.ugc-flip.big', { type: 'button', 'aria-label': t('Switch camera'), onclick: () => { st.facing = st.facing === 'user' ? 'environment' : 'user'; openCamera(); } }, ico('flip'));
      /* tools on the right, like Instagram's camera */
      let torchOn = false;
      const torch = caps.torch ? h('button.ugc-rail-btn', { type: 'button', 'aria-label': t('Flash'), 'aria-pressed': 'false', onclick: async e => {
        torchOn = !torchOn; try { await track.applyConstraints({ advanced: [{ torch: torchOn }] }); } catch (x) { torchOn = false; }
        e.currentTarget.setAttribute('aria-pressed', String(torchOn));
      } }, ico('bolt'), h('small', t('Flash'))) : null;
      const timerBtn = h('button.ugc-rail-btn', { type: 'button', 'aria-label': t('Timer'), onclick: e => { st.timer = st.timer === 0 ? 3 : st.timer === 3 ? 10 : 0; e.currentTarget.querySelector('b').textContent = st.timer ? st.timer + 's' : '⏱'; e.currentTarget.setAttribute('aria-pressed', String(!!st.timer)); } },
        h('b', st.timer ? st.timer + 's' : '⏱'), h('small', t('Timer')));
      const zoomBar = (caps.zoom && caps.zoom.max > 1.2) ? h('div.ugc-zoom', [1, 2, 3].filter(z => z <= caps.zoom.max + .01).map(z => h('button', { type: 'button', 'aria-pressed': String(z === 1), onclick: async e => {
        try { await track.applyConstraints({ advanced: [{ zoom: clamp(z, caps.zoom.min || 1, caps.zoom.max) }] }); zoomBar.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', 'false')); e.currentTarget.setAttribute('aria-pressed', 'true'); st.zoomNow = z; } catch (x) { /* not supported */ }
      } }, z + '×'))) : null;
      const modes = h('div.ugc-modes');
      const paintModes = () => {
        modes.replaceChildren(...[['photo', 'POST'], ['reel', 'REEL']].filter(([k]) => k === 'photo' || canRec).map(([k, l]) =>
          h('button', { type: 'button', 'aria-pressed': String(st.mode === k), onclick: () => { if (st.recording) return; st.mode = k; paintModes(); } }, t(l))));
        shutter.classList.toggle('reel', st.mode === 'reel');
        shutter.setAttribute('aria-label', t(st.mode === 'reel' ? 'Start recording' : 'Take photo'));
        hint.textContent = canRec ? (st.mode === 'reel' ? t('Tap to record, or hold. Up to {n} seconds', { n: MAX_REEL }) : t('Tap for a photo. Hold to record a reel')) : t('Tap to take a photo');
      };
      const hint = h('p.ugc-hint');
      /* microphone level, shown only while recording so the person can see sound is being captured */
      const mic = h('div.ugc-mic', { hidden: true }, h('span', hasMic ? '🎙' : '🔇'), h('small', hasMic ? t('Sound on') : t('No sound')));
      if (canRec && !hasMic) toast(t('Microphone is off. Allow it in your browser settings to record sound.'), true);
      /* no AudioContext here on purpose: tapping the microphone with one while recording makes some phones record slow, deep audio */
      const snapNow = () => { try { const c = document.createElement('canvas'), k = 240 / Math.max(video.videoWidth, video.videoHeight); c.width = Math.round(video.videoWidth * k); c.height = Math.round(video.videoHeight * k); c.getContext('2d').drawImage(video, 0, 0, c.width, c.height); return c.toDataURL('image/jpeg', .8); } catch (e) { return ''; } };
      const finish = (blob, kind, w, hgt, secs, snap) => {
        stopStream();
        st.media = { blob, kind, w, h: hgt, secs };
        if (st.url) URL.revokeObjectURL(st.url);
        st.url = URL.createObjectURL(blob);
        Object.assign(st, freshState(), { px: .5, py: .5, zoom: 1, texts: [], sel: -1, panel: '', snap });
        /* start with the shape that crops the least */
        const A = w / hgt; st.ratio = RATIOS.slice().sort((a, b) => Math.abs(Math.log(A / a[1])) - Math.abs(Math.log(A / b[1])))[0][0];
        drawEditor();
      };
      /* a photo or video already on the phone (the gallery tile) */
      const fromFile = f => {
        const u = URL.createObjectURL(f), bad = msg => { URL.revokeObjectURL(u); toast(msg, true); };
        if (/^video\//.test(f.type)) {
          if (f.size > 150 * 1048576) return bad(t('That video is over 150 MB. Choose a shorter one.'));
          const v = document.createElement('video'); v.preload = 'metadata'; v.muted = true; v.playsInline = true;
          v.onloadedmetadata = () => {
            if (v.duration > MAX_REEL + .5) return bad(t('Reels can be up to {n} seconds. Choose a shorter video.', { n: MAX_REEL }));
            const w = v.videoWidth, hh = v.videoHeight, secs = v.duration;
            v.onseeked = () => { let snap = ''; try { const c = document.createElement('canvas'), k = 240 / Math.max(w, hh); c.width = Math.round(w * k); c.height = Math.round(hh * k); c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); snap = c.toDataURL('image/jpeg', .8); } catch (x) { /* optional */ } URL.revokeObjectURL(u); finish(f, 'reel', w, hh, secs, snap); };
            v.currentTime = Math.min(.5, secs / 2);
          };
          v.onerror = () => bad(t('That video could not be opened.'));
          v.src = u; return;
        }
        if (f.size > 12 * 1048576) return bad(t('That photo is over 12 MB. Choose a smaller one.'));
        const im = new Image();
        im.onload = () => { const c = document.createElement('canvas'), k = 240 / Math.max(im.naturalWidth, im.naturalHeight); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); c.getContext('2d').drawImage(im, 0, 0, c.width, c.height); const snap = c.toDataURL('image/jpeg', .8); URL.revokeObjectURL(u); finish(f, 'photo', im.naturalWidth, im.naturalHeight, 0, snap); };
        im.onerror = () => bad(t('Choose a JPG or PNG photo.'));
        im.src = u;
      };
      const pick = h('input', { type: 'file', accept: 'image/*,video/*', hidden: true, onchange: e => { const f = e.target.files[0]; e.target.value = ''; if (f) fromFile(f); } });
      const gallery = h('button.ugc-gallery', { type: 'button', 'aria-label': t('Choose from your phone'), onclick: () => pick.click() }, ico('image'));
      const takePhoto = () => {
        const vw = video.videoWidth, vh = video.videoHeight;
        if (!vw) return;
        const snap = snapNow();
        shutter.classList.add('flash'); setTimeout(() => shutter.classList.remove('flash'), 150);
        const fromFrame = () => {
          const k = Math.min(1, 2560 / Math.max(vw, vh));
          const c = document.createElement('canvas'); c.width = Math.round(vw * k); c.height = Math.round(vh * k);
          const g = c.getContext('2d');
          if (st.facing === 'user') { g.translate(c.width, 0); g.scale(-1, 1); }   /* the front camera is saved the way it was shown */
          g.drawImage(video, 0, 0, c.width, c.height);
          c.toBlob(blob => { if (blob) finish(blob, 'photo', c.width, c.height, 0, snap); }, 'image/jpeg', .95);
        };
        /* the live picture is 720p to keep recording smooth, so a still uses the camera's own full-size photo where it can */
        const tr = st.stream && st.stream.getVideoTracks()[0];
        if (st.facing !== 'user' && window.ImageCapture && tr) {
          new ImageCapture(tr).takePhoto().then(async blob => {
            const bmp = await createImageBitmap(blob), k = Math.min(1, 2560 / Math.max(bmp.width, bmp.height));
            const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
            c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
            c.toBlob(b2 => { if (b2) finish(b2, 'photo', c.width, c.height, 0, snap); else fromFrame(); }, 'image/jpeg', .95);
          }).catch(fromFrame);
        } else fromFrame();
      };
      const startReel = () => {
        const mime = mimeFor(), chunks = [], vw = video.videoWidth, vh = video.videoHeight;
        let snap = '';
        try { st.rec = new MediaRecorder(st.stream, Object.assign(mime ? { mimeType: mime } : {}, { videoBitsPerSecond: 4000000, audioBitsPerSecond: 128000 })); }
        catch (e) { toast(t('This browser cannot record video.'), true); return false; }
        st.rec.ondataavailable = ev => { if (ev.data && ev.data.size) chunks.push(ev.data); };
        st.rec.onstop = () => {
          clearInterval(st.clock); st.recording = false;
          const secs = (Date.now() - st.t0) / 1000;
          if (secs < 1.2 || !chunks.length) { toast(t('Too short. Hold on a little longer.'), true); drawCamera(); return; }
          finish(new Blob(chunks, { type: (st.rec.mimeType || mime || 'video/webm').split(';')[0] }), 'reel', vw, vh, Math.min(secs, MAX_REEL), snap || snapNow());
        };
        st.recording = true; st.t0 = Date.now(); st.rec.start(1000);
        setTimeout(() => { snap = snapNow(); }, 800);
        cam.classList.add('rec'); shutter.classList.add('on'); clock.hidden = false; mic.hidden = false; hint.textContent = t('Release or tap to stop');
        st.clock = setInterval(() => {
          const s = (Date.now() - st.t0) / 1000;
          arc.setAttribute('stroke-dashoffset', String(270 * (1 - Math.min(1, s / MAX_REEL))));
          clock.textContent = Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
          if (s >= MAX_REEL && st.rec.state === 'recording') st.rec.stop();
        }, 200);
        return true;
      };
      /* shutter: tap = photo (POST) or start/stop (REEL); hold = record while pressed, like Instagram */
      const withTimer = fn => {
        if (!st.timer) { fn(); return; }
        let n = st.timer; st.counting = true; countEl.hidden = false; countEl.textContent = n;
        const tick = () => { n -= 1; if (n <= 0) { st.counting = false; countEl.hidden = true; fn(); } else { countEl.textContent = n; st.count = setTimeout(tick, 1000); } };
        st.count = setTimeout(tick, 1000);
      };
      let holdT = 0, pressedWhileRec = false, heldStart = false;
      shutter.addEventListener('pointerdown', e => {
        if (st.counting) { clearTimeout(st.count); st.counting = false; countEl.hidden = true; return; }
        pressedWhileRec = !!st.recording; heldStart = false;
        try { shutter.setPointerCapture(e.pointerId); } catch (x) { /* ignore */ }
        if (canRec && !st.recording && !st.timer) holdT = setTimeout(() => { if (startReel()) heldStart = true; }, 380);
      });
      const release = () => {
        clearTimeout(holdT);
        if (st.recording) { if (heldStart || pressedWhileRec) st.rec.stop(); return; }
        if (st.counting || heldStart) return;
        withTimer(() => { if (st.mode === 'reel' && canRec) startReel(); else takePhoto(); });
      };
      shutter.addEventListener('pointerup', release);
      shutter.addEventListener('pointercancel', () => { clearTimeout(holdT); if (st.recording && heldStart) st.rec.stop(); });
      shutter.addEventListener('contextmenu', e => e.preventDefault());
      /* gestures on the picture: tap to focus, double tap to flip, pinch to zoom */
      const cam = h('div.ugc-cam', video);
      const ptrs = new Map(); let pinch0 = 0, zoom0 = 1, lastTap = 0, zTimer = 0;
      const setZoom = async z => {
        if (!caps.zoom) return; z = clamp(z, caps.zoom.min || 1, caps.zoom.max);
        try { await track.applyConstraints({ advanced: [{ zoom: z }] }); st.zoomNow = z; zoomPill.hidden = false; zoomPill.textContent = z.toFixed(1) + '×'; clearTimeout(zTimer); zTimer = setTimeout(() => { zoomPill.hidden = true; }, 900); } catch (x) { /* not supported */ }
      };
      const dist = () => { const [a, b] = [...ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
      video.addEventListener('pointerdown', e => { ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, t: Date.now() }); if (ptrs.size === 2) { pinch0 = dist(); zoom0 = st.zoomNow || 1; } });
      video.addEventListener('pointermove', e => { if (!ptrs.has(e.pointerId)) return; ptrs.set(e.pointerId, Object.assign(ptrs.get(e.pointerId), { x: e.clientX, y: e.clientY })); if (ptrs.size === 2 && pinch0) setZoom(zoom0 * dist() / pinch0); });
      video.addEventListener('pointerup', e => {
        const p = ptrs.get(e.pointerId); ptrs.delete(e.pointerId);
        if (!p || ptrs.size || pinch0) { pinch0 = 0; return; }
        if (Date.now() - p.t > 300) return;
        const now = Date.now();
        if (now - lastTap < 320 && !st.recording) { lastTap = 0; flip.click(); return; }
        lastTap = now;
        const r = cam.getBoundingClientRect();
        focus.style.left = (e.clientX - r.left) + 'px'; focus.style.top = (e.clientY - r.top) + 'px'; focus.hidden = false; focus.classList.remove('go'); void focus.offsetWidth; focus.classList.add('go');
        setTimeout(() => { focus.hidden = true; }, 900);
        try { track.applyConstraints({ advanced: [{ focusMode: 'single-shot', pointsOfInterest: [{ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }] }] }).catch(() => {}); } catch (x) { /* optional */ }
      });
      ['pointercancel', 'pointerleave'].forEach(n => video.addEventListener(n, e => { ptrs.delete(e.pointerId); if (!ptrs.size) pinch0 = 0; }));
      paintModes();
      const rail = h('div.ugc-rail', ...[timerBtn, torch].filter(Boolean));
      cam.append(
        h('div.ugc-top', h('button.ugc-x', { type: 'button', 'aria-label': t('Close'), onclick: close }, '✕'), clock, shopChip(), h('span.ugc-top-sp')),
        rail, qual, countEl, focus, zoomPill, mic,
        h('div.ugc-bottom', hint, zoomBar,
          h('div.ugc-shutter-row', gallery, shutter, flip),
          modes), pick);
      root.replaceChildren(cam);
    }

    /* ---------- step 2: edit ---------- */
    function frameSize() {
      const A = RATIOS.find(r => r[0] === st.ratio)[1];
      const maxH = window.innerHeight;
      const fw = Math.floor(Math.min(window.innerWidth, maxH * A, 560));
      return { fw, fh: Math.round(fw / A), A };
    }
    function drawEditor() {
      const { fw, fh } = frameSize();
      const m = st.media, isVid = m.kind === 'reel';
      let el;
      if (isVid) { el = h('video', { src: st.url, autoplay: true, loop: true, playsinline: true }); el.muted = st.muted; }
      else el = h('img', { src: st.url, alt: '', draggable: 'false' });
      el.className = 'ugc-src';
      const vig = h('div.ugc-vig');
      const frame = h('div.ugc-frame', { style: `width:${fw}px;height:${fh}px`, 'aria-label': t('Preview') }, el);
      let nat = { w: m.w || 0, h: m.h || 0 };
      const look = () => { const p = lookOf(st); el.style.filter = cssFilter(p); vig.style.opacity = String(clamp(p.v, 0, 1) * .85); };
      const place = () => {
        if (!nat.w || !nat.h) return;
        const s = Math.max(fw / nat.w, fh / nat.h) * st.zoom, W = nat.w * s, H = nat.h * s;
        el.style.width = W + 'px'; el.style.height = H + 'px';
        el.style.left = (-st.px * Math.max(0, W - fw)) + 'px'; el.style.top = (-st.py * Math.max(0, H - fh)) + 'px';
        look();
      };
      const learn = () => { nat = { w: isVid ? el.videoWidth : el.naturalWidth, h: isVid ? el.videoHeight : el.naturalHeight }; place(); };
      el.addEventListener(isVid ? 'loadedmetadata' : 'load', learn);
      if (isVid) el.addEventListener('loadeddata', learn);
      place();
      /* name of the look, shown in the middle for a moment when it changes (like Instagram) */
      const fname = h('div.ugc-fname', { hidden: true }); let fnT = 0;
      const lookIndex = () => Math.max(0, LOOKS.findIndex(x => x[0] === st.filter));
      const setLook = i => {
        i = (i + LOOKS.length) % LOOKS.length; st.filter = LOOKS[i][0]; place(); paintStrip();
        fname.textContent = t(LOOKS[i][1]); fname.hidden = false; clearTimeout(fnT); fnT = setTimeout(() => { fname.hidden = true; }, 900);
      };
      /* drag moves the crop (only with the Crop tool or when zoomed); a quick sideways swipe changes the look */
      let drag = null;
      el.addEventListener('pointerdown', ev => { drag = { x: ev.clientX, y: ev.clientY, px: st.px, py: st.py, t: Date.now() }; el.setPointerCapture(ev.pointerId); if (st.sel !== -1) { st.sel = -1; paintTexts(); } });
      el.addEventListener('pointermove', ev => {
        if (!drag || !nat.w || !(st.panel === 'crop' || st.zoom > 1.01)) return;
        const s = Math.max(fw / nat.w, fh / nat.h) * st.zoom, ox = nat.w * s - fw, oy = nat.h * s - fh;
        if (ox > 0) st.px = clamp(drag.px - (ev.clientX - drag.x) / ox, 0, 1);
        if (oy > 0) st.py = clamp(drag.py - (ev.clientY - drag.y) / oy, 0, 1);
        place();
      });
      el.addEventListener('pointerup', ev => {
        if (drag && !(st.panel === 'crop' || st.zoom > 1.01)) {
          const dx = ev.clientX - drag.x, dy = ev.clientY - drag.y;
          if (Math.abs(dx) > 50 && Math.abs(dy) < 60) setLook(lookIndex() + (dx < 0 ? 1 : -1));
          else if (Math.abs(dx) < 8 && Math.abs(dy) < 8 && st.panel) { st.panel = ''; paintTools(); }
        }
        drag = null;
      });
      el.addEventListener('pointercancel', () => { drag = null; });
      /* text layer */
      const layer = h('div.ugc-texts');
      const textColor = tx => tx.style === 'box' ? (tx.color === '#ffffff' ? '#111' : '#fff') : tx.color;
      const paintTexts = () => {
        layer.replaceChildren(...st.texts.map((tx, i) => {
          const d = h('div.ugc-text' + (i === st.sel ? '.sel' : '') + (tx.style === 'box' ? '.bg' : '') + (tx.style === 'outline' ? '.outline' : ''), {
            style: `left:${tx.x * 100}%;top:${tx.y * 100}%;font-size:${tx.size * fw}px;color:${tx.style === 'outline' ? tx.color : textColor(tx)};` + (tx.style === 'box' ? `background:${tx.color};` : ''), tabindex: '0'
          }, tx.text);
          let g = null;
          d.addEventListener('pointerdown', ev => { ev.stopPropagation(); g = { x: ev.clientX, y: ev.clientY, tx: tx.x, ty: tx.y }; d.setPointerCapture(ev.pointerId); if (st.sel !== i) { st.sel = i; st.panel = 'text'; paintTools(); layer.querySelectorAll('.sel').forEach(n => n.classList.remove('sel')); d.classList.add('sel'); } });
          d.addEventListener('pointermove', ev => {
            if (!g) return;
            tx.x = clamp(g.tx + (ev.clientX - g.x) / fw, .05, .95); tx.y = clamp(g.ty + (ev.clientY - g.y) / fh, .04, .96);
            d.style.left = tx.x * 100 + '%'; d.style.top = tx.y * 100 + '%';
          });
          ['pointerup', 'pointercancel'].forEach(n => d.addEventListener(n, () => { g = null; }));
          return d;
        }));
      };
      frame.append(vig, layer, h('img.ugc-wm', { src: '/static/app/ugc-watermark.png', alt: '', style: `width:24%;right:${36 / 1080 * fw}px;top:${(st.ratio === '9:16' ? 150 : 48) / 1080 * fw}px` }), fname);
      paintTexts();
      const slider = (label, min, max, value, on, fmt) => {
        const out = h('output', fmt ? fmt(value) : String(value));
        const inpt = h('input', { type: 'range', min: String(min), max: String(max), value: String(value), 'aria-label': t(label), oninput: ev => { const v = Number(ev.target.value); out.textContent = fmt ? fmt(v) : String(v); on(v); } });
        return h('label.ugc-sl', h('span', t(label)), inpt, out);
      };
      const textIn = h('input.ugc-text-in', { type: 'text', maxlength: 60, placeholder: t('Type your text'), 'aria-label': t('Text on your post') });
      const addText = () => {
        const v = textIn.value.trim(); if (!v) return;
        if (st.texts.length >= 6) { toast(t('Up to 6 texts.')); return; }
        st.texts.push({ text: v, x: .5, y: .5, size: .075, color: '#ffffff', style: 'plain' }); st.sel = st.texts.length - 1; textIn.value = '';
        paintTexts(); paintTools();
      };
      textIn.addEventListener('keydown', ev => { if (ev.key === 'Enter') { ev.preventDefault(); addText(); } });
      const panels = {
        adjust: () => h('div.stack.s', ADJUST.map(([k, label, min, max]) => {
          const cur = k === 'c' || k === 's' ? Math.round(st.adj[k] * 100) : Math.round(st.adj[k] * 100);
          return slider(label, min, max, cur, v => { st.adj[k] = v / 100; place(); }, v => (v > 0 && min < 0 ? '+' : '') + (k === 'c' || k === 's' ? v - 100 : v));
        }).concat([st.filter !== 'none' ? slider('Look strength', 0, 100, Math.round(st.strength * 100), v => { st.strength = v / 100; place(); }, v => v + '%') : null,
          h('button.btn.ghost.sm', { type: 'button', onclick: () => { st.adj = freshState().adj; st.strength = 1; place(); paintTools(); } }, t('Reset'))].filter(Boolean))),
        text: () => {
          const sel = st.texts[st.sel];
          return h('div.stack.s', h('div.ugc-row', textIn, h('button.btn.sm', { type: 'button', onclick: addText }, t('Add'))),
            sel ? h('div.stack.s', h('div.ugc-colors', COLORS.map(c => h('button', { type: 'button', style: `background:${c}`, 'aria-label': c, 'aria-pressed': String(sel.color === c), onclick: () => { sel.color = c; paintTexts(); paintTools(); } }))),
              h('div.ugc-chips', [['plain', 'Plain'], ['box', 'Box'], ['outline', 'Outline']].map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(sel.style === k), onclick: () => { sel.style = k; paintTexts(); paintTools(); } }, t(l))).concat([
                h('button', { type: 'button', onclick: () => { st.texts.splice(st.sel, 1); st.sel = -1; paintTexts(); paintTools(); } }, t('Remove'))])),
              slider('Size', 4, 14, Math.round(sel.size * 100), v => { sel.size = v / 100; paintTexts(); })) : h('p.small.muted', t('Add text, then drag it where you want.')));
        },
        crop: () => h('div.stack.s', h('div.ugc-chips', RATIOS.map(r => h('button', { type: 'button', 'aria-pressed': String(st.ratio === r[0]), onclick: () => { st.ratio = r[0]; st.px = st.py = .5; drawEditor(); } }, r[0] + ' ' + t(r[2])))),
          slider('Zoom', 100, 300, Math.round(st.zoom * 100), v => { st.zoom = v / 100; place(); }, v => (v / 100).toFixed(1) + '×'),
          h('p.small.muted', t('Drag the picture to move it.')))
      };
      /* bottom: the look strip (swipe the picture or tap a look) or the open tool's sheet */
      const strip = h('div.ugc-strip'), sheet = h('div.ugc-sheet'), rail = h('div.ugc-rail.ed');
      function paintStrip() {
        strip.replaceChildren(...LOOKS.map(([k, label]) => {
          const p = lookOf(Object.assign({}, st, { filter: k, strength: 1, adj: freshState().adj }));
          return h('button.ugc-look', { type: 'button', 'aria-pressed': String(k === st.filter), 'aria-label': t(label), onclick: () => { st.filter = k; place(); paintStrip(); } },
            h('span.ugc-look-img', st.snap ? h('img', { src: st.snap, alt: '', style: `filter:${cssFilter(p)}` }) : null), h('small', t(label)));
        }));
        const on = strip.querySelector('[aria-pressed=true]'); if (on) strip.scrollTo({ left: on.offsetLeft - strip.clientWidth / 2 + 30, behavior: 'smooth' });
      }
      function paintTools() {
        const tools = [['looks', 'Looks', ico('wand')], ['text', 'Aa', null], ['adjust', 'Adjust', ico('sliders')], ['crop', 'Crop', ico('crop')]];
        rail.replaceChildren(...[...tools.map(([k, l, ic]) => h('button.ugc-rail-btn', { type: 'button', 'aria-pressed': String((k === 'looks' && !st.panel) || st.panel === k), 'aria-label': t(l), onclick: () => { st.panel = k === 'looks' ? '' : (st.panel === k ? '' : k); paintTools(); } }, ic || h('b', 'Aa'), h('small', t(k === 'text' ? 'Text' : l)))),
          isVid ? h('button.ugc-rail-btn', { type: 'button', 'aria-label': t('Sound'), 'aria-pressed': String(!st.muted), onclick: e => { st.muted = !st.muted; el.muted = st.muted; paintTools(); } }, h('b', st.muted ? '🔇' : '🔊'), h('small', t('Sound'))) : null].filter(Boolean));
        sheet.hidden = !st.panel; strip.hidden = !!st.panel;
        sheet.replaceChildren(...(st.panel ? [panels[st.panel](), h('button.ugc-done', { type: 'button', onclick: () => { st.panel = ''; paintTools(); } }, t('Done'))] : []));
        if (!st.panel) paintStrip();
      }
      paintTools();
      root.replaceChildren(h('div.ugc-edit.ig', h('div.ugc-stage', frame),
        h('div.ugc-top', h('button.ugc-x', { type: 'button', 'aria-label': t('Back'), onclick: async () => { if (await confirmBox(t('Retake? This one will be discarded.'), t('Retake'), true)) { st.media = null; openCamera(); } } }, '←'), h('span.ugc-top-sp'), h('span.ugc-top-sp')),
        rail,
        h('div.ugc-ebottom', strip, sheet, h('div.ugc-nextrow', h('span.ugc-kind', t(isVid ? 'Reel' : 'Photo')), h('button.ugc-next', { type: 'button', onclick: () => { st.frame = { fw, fh }; drawSend(frame, fw, fh); } }, t('Next'), ' ›')))));
    }

    /* the text layer as a transparent PNG at preview resolution; the server scales it to the final size */
    function overlayBlob(fw, fh) {
      if (!st.texts.length) return Promise.resolve(null);
      const k = 2, c = document.createElement('canvas'); c.width = fw * k; c.height = fh * k;
      const g = c.getContext('2d'); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
      st.texts.forEach(tx => {
        const px = tx.size * fw * k; g.font = `700 ${px}px ${FONT}`;
        const cx = tx.x * c.width, cy = tx.y * c.height;
        if (tx.style === 'box') {
          const w = g.measureText(tx.text).width + px * 1, hh = px * 1.4;
          g.fillStyle = tx.color; g.beginPath();
          if (g.roundRect) g.roundRect(cx - w / 2, cy - hh / 2, w, hh, px * .3); else g.rect(cx - w / 2, cy - hh / 2, w, hh);
          g.fill(); g.fillStyle = tx.color === '#ffffff' ? '#111' : '#fff';
        } else if (tx.style === 'outline') {
          g.lineWidth = px * .14; g.strokeStyle = '#000'; g.strokeText(tx.text, cx, cy); g.fillStyle = tx.color;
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
      const snd = frame.querySelector('.ugc-snd'); if (snd) snd.remove();
      const caption = h('textarea', { maxlength: 300, rows: 3, placeholder: t('Say something about it (optional)'), 'aria-label': t('Caption') });
      const consent = h('input', { type: 'checkbox' });
      const consentRow = h('label.row.s.ugc-consent', consent, h('span.small', t('I took this myself, and {shop} may share it publicly, including on Instagram.', { shop: biz.name })));
      const err = h('p.ugc-err', { role: 'alert', hidden: true });
      const bar = h('div.ugc-prog', { hidden: true }, h('i'));
      const reward = coinLine(biz);
      const m = st.media;
      const send = h('button.btn.lg.block', { type: 'button', onclick: e => busy(e.target, async () => {
        err.hidden = true; consentRow.classList.remove('bad');
        if (!consent.checked) { consentRow.classList.add('bad'); err.textContent = t('Tick the box above to agree, then send.'); err.hidden = false; consentRow.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
        const fd = new FormData();
        fd.append('media', m.blob, m.kind === 'reel' ? (/quicktime/.test(m.blob.type) ? 'reel.mov' : m.blob.type.includes('mp4') ? 'reel.mp4' : 'reel.webm') : 'photo.jpg');
        fd.append('kind', m.kind); fd.append('crop_ratio', st.ratio); fd.append('crop_x', st.px.toFixed(4)); fd.append('crop_y', st.py.toFixed(4));
        fd.append('zoom', st.zoom.toFixed(3)); fd.append('filter', st.filter); fd.append('strength', st.strength.toFixed(3));
        Object.keys(st.adj).forEach(a => fd.append('adj_' + a, String(st.adj[a])));
        fd.append('caption', caption.value.trim()); fd.append('consent', 'true');
        const ov = await overlayBlob(fw, fh); if (ov) fd.append('overlay', ov, 'text.png');
        bar.hidden = false;
        try {
          const res = await api('b/' + biz.shop_code + '/ugc/', 'POST', fd, f => { bar.firstChild.style.width = Math.round(f * 100) + '%'; });
          st.sent = true; drawDone(res);
        } catch (failure) {
          bar.hidden = true;
          err.textContent = (failure && failure.message && !/went wrong/i.test(failure.message)) ? failure.message : t('The upload did not finish. Check your connection and tap Send again.');
          err.hidden = false;
        }
      }) }, t('Send to {shop}', { shop: biz.name }));
      root.replaceChildren(h('div.ugc-send',
        h('div.ugc-top.solid', h('button.ugc-x', { type: 'button', 'aria-label': t('Back'), onclick: drawEditor }, '←'), h('b', t('Send')), h('span')),
        h('div.ugc-form', h('div.ugc-to', biz.logo_url ? h('img', { src: biz.logo_url, alt: '' }) : h('span.ugc-av', (biz.name || '?')[0]), h('div', h('small', t('Sending to')), h('b', biz.name))),
          mini,
          h('div.ugc-size-note', t(m.kind === 'reel' ? 'Reel' : 'Photo') + ' · ' + bytes(m.blob.size) + (m.kind === 'reel' ? ' · ' + Math.round(m.secs) + 's' : '')),
          h('div.stack.s', caption,
            reward ? h('div.ugc-earn', h('b', t('If {shop} approves it, you get', { shop: biz.name })), h('span', reward)) : null,
            h('p.small.muted', t('{shop} reviews it first. If they approve, it may be posted on their Instagram with the OFFLet watermark.', { shop: biz.name })),
            consentRow, err, bar, send))));
    }

    function drawDone(res) {
      root.replaceChildren(h('div.ugc-msg',
        h('div.ugc-check', '✓'),
        h('h2', t(res.status === 'failed' ? 'Could not process it' : 'Sent for approval')),
        h('p', res.status === 'failed' ? (res.error || t('Please try again.')) : t(res.kind === 'reel' ? 'Your reel is being prepared. {shop} will review it, and we will tell you when they decide.' : '{shop} will review it, and we will tell you when they decide.', { shop: biz.name })),
        h('div.row.s', h('button.btn', { type: 'button', onclick: () => { close(); FX.go('myposts'); } }, t('See my posts')), h('button.btn.ghost', { type: 'button', onclick: close }, t('Done')))));
    }

    if (biz) openCamera(); else pickShop();
  };

  /* entry card on the shop page */
  FX.ugcShopCard = function (biz) {
    if (!biz.ugc_enabled || !S.user || S.role !== 'customer') return null;
    return h('div.ugc-cta',
      h('button.ugc-cta-main', { type: 'button', onclick: () => FX.ugcStart(biz, { shops: [] }) },
        h('span.ugc-cta-icon', '📸'),
        h('span.grow', h('b', t('Post a photo or reel')), h('small', biz.ugc_reward_coins ? t('Earn up to {n} coins if {shop} approves it', { n: biz.ugc_reward_coins, shop: biz.name }) : t('Show {shop} some love', { shop: biz.name }))),
        h('span.ugc-cta-arrow', '›')),
      h('a.ugc-cta-link', { href: '#/myposts' }, t('My posts')),
      (biz.ugc_top && biz.ugc_top.length) ? h('div.ugc-top3', '🏆 ' + t('Top creators') + ': ' + biz.ugc_top.map(x => x.name + ' (' + x.n + ')').join(', ')) : null);
  };

  /* card on the customer home: the shop is chosen first, inside the flow */
  FX.ugcHomeCard = function (shops) {
    const best = Math.max(...shops.map(s => s.ugc_reward_coins || 0));
    const list = shops.map(s => ({ shop_code: s.shop_code, name: s.shop, logo_url: s.logo_url || '', ugc_reward_coins: s.ugc_reward_coins, ugc_reward_item: s.ugc_reward_item || '', ugc_reels: true }));
    return h('div.ugc-cta.ugc-home', h('button.ugc-cta-main', { type: 'button', onclick: () => FX.ugcStart(null, { shops: list }) },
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
        p.reward_item ? h('div.ugc-earned', '🎁 ' + t('You earned: {i}', { i: p.reward_item })) : null,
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
      let coins = cfg.reward_coins, toIG = ig.connected, item = cfg.reward_item || '';
      const chipsBox = h('div.ugc-chips');
      const custom = h('input', { type: 'number', min: '0', max: '500', value: String(coins), 'aria-label': t('Reward coins') });
      const paint = () => chipsBox.replaceChildren(...[0, 10, 20, 50, 100].map(n => h('button', { type: 'button', 'aria-pressed': String(n === coins), onclick: () => { coins = n; custom.value = n; paint(); } }, n ? '🪙 ' + n : t('No reward'))));
      custom.addEventListener('input', () => { coins = clamp(Math.round(Number(custom.value) || 0), 0, 500); paint(); });
      paint();
      const itemIn = h('input', { type: 'text', maxlength: 60, value: item, placeholder: t('e.g. Free coffee'), 'aria-label': t('Free item'), oninput: e => { item = e.target.value.trim(); } });
      const cap = h('textarea', { rows: 2, maxlength: 1000, 'aria-label': t('Caption for Instagram'), placeholder: t('Caption (you can edit it, add hashtags or a location)') }, p.caption || '');
      const note = h('input', { type: 'text', maxlength: 200, placeholder: t('Reason if you decline (optional)'), 'aria-label': t('Note to the customer') });
      const igBox = ig.connected ? h('label.row.s', h('input', { type: 'checkbox', checked: true, onchange: e => { toIG = e.target.checked; } }), h('span.small', t('Also post to @{u} on Instagram', { u: ig.username }))) : null;
      const decide = (action, e) => busy(e.target, async () => {
        await api('b/' + code() + '/ugc/' + p.id + '/decide/', 'POST', { action, coins, item, note: note.value.trim(), publish: action === 'approve' && toIG, caption: cap.value });
        toast(t(action === 'approve' ? (toIG ? 'Approved. Posting to Instagram…' : 'Approved.') : 'Declined.')); FX.render(true);
      });
      return h('div.card.stack.s.ugc-card', head(p), media(p), cap,
        h('div.ugc-lbl', t('Reward for this customer')), chipsBox, h('label.row.s.small', t('Custom'), custom), h('label.stack.xs', h('span.small', t('Free item (optional)')), itemIn), igBox, note,
        h('div.row.s', h('button.btn.grow', { type: 'button', onclick: e => decide('approve', e) }, t('Approve')), h('button.btn.ghost', { type: 'button', onclick: e => decide('reject', e) }, t('Decline'))));
    };
    const doneCard = p => h('div.card.stack.s.ugc-card', head(p), media(p), p.caption ? h('p', p.caption) : null,
      h('div.row.s.wrap', p.rewarded && p.reward_coins ? pill('🪙 ' + t('{n} coins given', { n: p.reward_coins }), 'ok') : null, p.rewarded && p.reward_item ? pill('🎁 ' + p.reward_item, 'ok') : null,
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
      const itemSet = h('input', { type: 'text', maxlength: 60, value: cfg.reward_item || '', placeholder: t('e.g. Free coffee, 10% off next visit') });
      const giftPhoto = FX.itemPhoto(cfg.reward_image_url, 'Free item photo');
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
          h('div.g2', h('label.stack.xs', h('span.small', t('Reward coins')), coins), h('label.stack.xs', h('span.small', t('Free item (optional)')), itemSet)),
          giftPhoto.el,
          h('p.small.muted', t('Approved customers get the coins, the free item, or both. You can change it for each post.')),
          cfg.reels_available ? null : h('p.small.muted', t('Reels need ffmpeg on the server. Photos work now.')),
          h('button.btn', { type: 'button', onclick: e => busy(e.target, async () => { const f = new FormData(); f.append('enabled', on.checked ? 'true' : 'false'); f.append('reward_coins', Number(coins.value) || 0); f.append('reward_item', itemSet.value.trim());
            if (giftPhoto.file()) f.append('reward_image', giftPhoto.file()); else if (giftPhoto.removed()) f.append('remove_reward_image', '1');
            await api('b/' + code() + '/ugc/settings/', 'PATCH', f); toast(t('Saved')); FX.render(true); }) }, t('Save'))),
        igCard);
    } else {
      const posts = data.posts;
      body = h('div.stack.s', posts.length ? posts.map(tab === 'pending' ? pendingCard : doneCard)
        : empty(tab === 'pending' ? 'Nothing waiting' : 'Nothing here', cfg.enabled ? 'When a customer sends a photo or reel it shows up here.' : 'Turn on customer posts in Settings first.'));
    }
    return h('div.stack.l.ugc-page', h('div', h('h1', t('Customer posts')), h('p.muted', t('Photos and reels your customers made in your shop') + (cfg.week ? ' · ' + t('{n} this week', { n: cfg.week }) : ''))), tabs, body);
  };
})(window.FX);
