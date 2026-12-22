/* OFFLet v2 customer screens: wallet home, shop page (earn / rewards / book / history / invite), rewards, bookings. */
(function (FX) {
  'use strict';
  const { h, t, api, S, field, inp, sel, pill, empty, avatar, stampRow, tierPill, toast, modal, busy } = Object.assign({}, FX, { t: FX.t, S: FX.S });
  const R = FX.routes.customer;
  const TYPE_HINT = { count: 'How many?', amount: 'Bill amount (₹)', visit: 'Visit' };
  const MAX_BILL_SOURCE_SIZE = 20 * 1024 * 1024;
  const MAX_BILL_UPLOAD_SIZE = 5 * 1024 * 1024;
  function billProgress() {
    const bar = h('progress', { max: 100, value: 0, 'aria-label': t('Bill upload progress') });
    const label = h('small.muted', t('Preparing bill photo…'));
    const el = h('div.bill-upload-progress', { hidden: true }, bar, label);
    return {
      el,
      start() { el.hidden = false; bar.value = 0; label.textContent = t('Preparing bill photo…'); },
      update(fraction) {
        const percent = Math.max(0, Math.min(100, Math.round(fraction * 100)));
        bar.value = percent;
        label.textContent = percent === 100
          ? t('Upload complete. Waiting for confirmation…')
          : t('Uploading bill: {n}%', { n: percent });
      }
    };
  }
  async function decodeBillImage(file) {
    if (typeof window.createImageBitmap === 'function') {
      try {
        const bitmap = await window.createImageBitmap(file);
        return { image: bitmap, dispose: () => bitmap.close() };
      } catch { /* Fall back to the browser image decoder. */ }
    }
    const url = URL.createObjectURL(file), image = new Image();
    try {
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = reject;
        image.src = url;
      });
      return { image, dispose: () => URL.revokeObjectURL(url) };
    } catch (error) {
      URL.revokeObjectURL(url);
      throw new Error(t('Could not read this image. Choose a JPEG, PNG or WebP photo.'));
    }
  }
  async function prepareBillImage(file) {
    if (file.size > MAX_BILL_SOURCE_SIZE) throw new Error(t('Bill photos must be 20 MB or smaller.'));
    const decoded = await decodeBillImage(file);
    try {
      const { image } = decoded;
      const width = image.width || image.naturalWidth, height = image.height || image.naturalHeight;
      if (!width || !height) throw new Error(t('Could not read this image. Choose a JPEG, PNG or WebP photo.'));
      const scale = Math.min(1, 2000 / Math.max(width, height));
      if (file.size <= 768 * 1024 && scale === 1 && ['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return file;
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(width * scale);
      canvas.height = Math.round(height * scale);
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw new Error(t('Could not prepare this bill photo. Please try another image.'));
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const encode = quality => new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      let blob = await encode(0.84);
      if (blob && blob.size > MAX_BILL_UPLOAD_SIZE) blob = await encode(0.68);
      if (!blob || blob.size > MAX_BILL_UPLOAD_SIZE) {
        throw new Error(t('Could not reduce this bill photo enough. Please choose a smaller image.'));
      }
      const name = (file.name.replace(/\.[^.]+$/, '') || 'bill') + '.jpg';
      return new File([blob], name, { type: 'image/jpeg', lastModified: file.lastModified });
    } finally {
      decoded.dispose();
    }
  }
  const SOCIALS = [
    ['instagram_url', 'Instagram', 'instagram'],
    ['facebook_url', 'Facebook', 'facebook'],
    ['youtube_url', 'YouTube', 'youtube'],
    ['tiktok_url', 'TikTok', 'tiktok'],
    ['x_url', 'X', 'x']
  ];
  const svg = (name, attrs, ...kids) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
    kids.forEach(child => el.appendChild(child));
    return el;
  };
  const SHOP_ICONS = {
    instagram: svg('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'aria-hidden': 'true' },
      svg('rect', { x: 3, y: 3, width: 18, height: 18, rx: 5 }), svg('circle', { cx: 12, cy: 12, r: 4 }),
      svg('circle', { cx: 17.5, cy: 6.5, r: 1, fill: 'currentColor', stroke: 'none' })),
    facebook: svg('svg', { viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': 'true' },
      svg('path', { d: 'M13.5 21v-8h2.7l.4-3h-3.1V8.1c0-.9.3-1.6 1.6-1.6h1.7V3.8c-.3 0-1.3-.1-2.5-.1-2.5 0-4.2 1.5-4.2 4.3V10H7.3v3h2.8v8h3.4Z' })),
    tiktok: svg('svg', { viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': 'true' },
      svg('path', { d: 'M19.6 6.2a5.3 5.3 0 0 1-3.3-3.8V2h-4v13.6a2.8 2.8 0 1 1-2-2.7V8.8a6.8 6.8 0 1 0 6 6.8V9.1a9.3 9.3 0 0 0 5 1.5v-4a5.3 5.3 0 0 1-1.7-.4Z' })),
    x: svg('svg', { viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': 'true' },
      svg('path', { d: 'M18.9 2H22l-6.8 7.8L23.2 22h-6.3L12 14.6 5.6 22H2.5l7.3-8.4L1.9 2h6.5l4.5 6.8L18.9 2Zm-1.1 18h1.7L7.4 3.9H5.6L17.8 20Z' })),
    youtube: svg('svg', { viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': 'true' },
      svg('path', { d: 'M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31 31 0 0 0 0 12a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31 31 0 0 0 24 12a31 31 0 0 0-.5-5.8ZM9.6 15.6V8.4l6.3 3.6-6.3 3.6Z' })),
    whatsapp: svg('svg', { viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': 'true' },
      svg('path', { d: 'M20.52 3.48A11.88 11.88 0 0 0 12.08 0C5.48 0 .11 5.36.11 11.96c0 2.11.55 4.17 1.6 5.99L0 24l6.22-1.63a11.97 11.97 0 0 0 5.86 1.49h.01c6.6 0 11.97-5.37 11.97-11.97 0-3.2-1.25-6.2-3.54-8.41ZM12.09 21.83h-.01c-1.83 0-3.63-.49-5.2-1.42l-.37-.22-3.69.97.99-3.6-.24-.37a9.82 9.82 0 0 1-1.51-5.23c0-5.43 4.42-9.85 9.86-9.85a9.8 9.8 0 0 1 6.97 2.89 9.78 9.78 0 0 1 2.88 6.96c0 5.44-4.43 9.86-9.87 9.86Zm5.41-7.38c-.3-.15-1.77-.87-2.05-.97-.28-.1-.48-.15-.68.15-.2.3-.78.97-.95 1.17-.17.2-.35.23-.65.08-.3-.15-1.27-.47-2.42-1.5-.9-.8-1.51-1.78-1.68-2.08-.18-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.18.2-.3.3-.5.1-.2.05-.38-.03-.53-.07-.15-.68-1.64-.93-2.24-.24-.59-.49-.51-.68-.52h-.58c-.2 0-.53.08-.8.38-.28.3-1.05 1.02-1.05 2.5s1.08 2.9 1.23 3.1c.15.2 2.12 3.24 5.13 4.54.72.31 1.28.5 1.72.64.72.23 1.37.2 1.88.12.57-.08 1.77-.72 2.02-1.42.25-.7.25-1.3.18-1.42-.08-.13-.28-.2-.58-.35Z' })),
    phone: svg('svg', { viewBox: '0 0 24 24', fill: 'currentColor', 'aria-hidden': 'true' },
      svg('path', { d: 'M6.62 10.79a15.05 15.05 0 0 0 6.59 6.59l2.2-2.2a1 1 0 0 1 1.02-.24 11.36 11.36 0 0 0 3.56.57 1 1 0 0 1 1 1V20a1 1 0 0 1-1 1A17 17 0 0 1 3 4a1 1 0 0 1 1-1h3.5a1 1 0 0 1 1 1 11.36 11.36 0 0 0 .57 3.56 1 1 0 0 1-.25 1.02l-2.2 2.21Z' })),
    map: svg('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'aria-hidden': 'true' },
      svg('path', { d: 'M20 10c0 5-8 12-8 12S4 15 4 10a8 8 0 1 1 16 0Z' }), svg('circle', { cx: 12, cy: 10, r: 2.5 })),
    clock: svg('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'aria-hidden': 'true' },
      svg('circle', { cx: 12, cy: 12, r: 9 }), svg('path', { d: 'M12 7v5l3 2' }))
  };
  const shopIcon = name => SHOP_ICONS[name].cloneNode(true);

  function ratingSummary(shop) {
    const average = shop.rating_average;
    const count = Number(shop.rating_count || 0);
    if (!count) return null;
    return h('span.shop-rating', { 'aria-label': t('Average rating: {rating} out of 5', {
      rating: Number(average).toFixed(1)
    }) }, FX.stars(Number(average)), h('b', Number(average).toFixed(1)));
  }

  /* ---------- home: one punch card per shop ---------- */
  /* heart / upvote on an offer: optimistic, reverts if the server says no */
  function heartIcon(filled) {
    const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', 'M12 21s-7.5-4.6-9.6-9.2C.9 8.4 2.7 4.5 6.4 4.5c2 0 3.5 1.1 4.2 2.4L12 8.6l1.4-1.7c.7-1.3 2.2-2.4 4.2-2.4 3.7 0 5.5 3.9 4 7.3C19.5 16.4 12 21 12 21z');
    path.setAttribute('fill', filled ? 'currentColor' : 'none'); path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.9'); path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
    return svg;
  }
  function likeButton(offer, extraClass, base) {
    if (!offer || !offer.id || S.role !== 'customer') return null;
    let liked = Boolean(offer.liked), count = Number(offer.likes || 0);
    const btn = h('button.ig-like' + (extraClass || ''), { type: 'button' });
    const paint = () => {
      btn.classList.toggle('liked', liked);
      btn.setAttribute('aria-pressed', String(liked));
      btn.setAttribute('aria-label', t(liked ? 'Unlike this offer' : 'Like this offer') + (count ? ' (' + count + ')' : ''));
      btn.replaceChildren(heartIcon(liked), h('span', count ? String(count) : ''));
    };
    btn.addEventListener('click', async e => {
      e.stopPropagation();
      const before = { liked, count };
      liked = !liked; count = Math.max(0, count + (liked ? 1 : -1)); paint();
      btn.classList.remove('pop'); void btn.offsetWidth; if (liked) btn.classList.add('pop');
      FX.haptic(liked ? 14 : 8);
      try {
        const r = await api((base || 'offers/') + offer.id + '/like/', liked ? 'POST' : 'DELETE', {});
        liked = r.liked; count = r.likes; offer.liked = liked; offer.likes = count; paint();
      } catch (err) { liked = before.liked; count = before.count; paint(); toast(err.message, true); }
    });
    paint();
    return btn;
  }
  /* share an offer through the phone's share sheet (WhatsApp, Instagram, SMS...), or copy the link */
  function saveButton(offer) {
    if (!offer || !offer.id || S.role !== 'customer') return null;
    let saved = Boolean(offer.saved);
    const btn = h('button.ig-like.on-media', { type: 'button' });
    const icon = on => {
      const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg'), path = document.createElementNS(ns, 'path');
      svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
      path.setAttribute('d', 'M6 3h12v18l-6-4.5L6 21z'); path.setAttribute('fill', on ? 'currentColor' : 'none'); path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', '1.9'); path.setAttribute('stroke-linejoin', 'round'); svg.appendChild(path); return svg;
    };
    const paint = () => { btn.classList.toggle('liked', saved); btn.setAttribute('aria-pressed', String(saved)); btn.setAttribute('aria-label', t(saved ? 'Remove from saved' : 'Save this offer')); btn.replaceChildren(icon(saved), h('span', '')); };
    btn.addEventListener('click', async e => {
      e.stopPropagation();
      const was = saved; saved = !saved; paint(); FX.haptic(saved ? 14 : 8);
      try { const r = await api('offers/' + offer.id + '/save/', saved ? 'POST' : 'DELETE', {}); saved = r.saved; offer.saved = saved; paint(); if (saved) toast(t('Saved. We will remind you before it ends.')); }
      catch (err) { saved = was; paint(); toast(err.message, true); }
    });
    paint();
    return btn;
  }
  /* opens the phone's share window (WhatsApp, Instagram, SMS...) with the shop link; copies the link when the browser has no share window */
  FX.shareShop = async (shop, offer) => {
    const url = location.origin + '/app/#/shop/' + encodeURIComponent(shop.shop_code) + (offer ? '?tab=offers' : '');
    const text = (offer && offer.title ? offer.title + ' - ' : '') + (shop.name || shop.shop);
    try {
      if (navigator.share) await navigator.share({ title: shop.name || shop.shop, text, url });
      else { await navigator.clipboard.writeText(text + ' ' + url); toast(t('Link copied')); }
    } catch (err) { /* cancelled */ }
  };
  function shareButton(shop, offer) {
    const btn = h('button.ig-like.on-media', { type: 'button', 'aria-label': t('Share this offer') });
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', 'M22 3 9.5 10.5M22 3l-7 18-4.2-7.8L3 9z'); path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.9'); path.setAttribute('stroke-linejoin', 'round'); svg.appendChild(path);
    btn.append(svg);
    btn.setAttribute('aria-label', t('Share this offer')); btn.title = t('Share');
    btn.addEventListener('click', e => { e.stopPropagation(); FX.shareShop(shop, offer); });
    return btn;
  }
  /* one background colour for every shop, so the home feed looks calm and consistent */
  const CARD_COLOR = '#5e35b1';
  function shopCard(s) {
    const b = s.best, tier = s.tier;
    const ring = (inner, hot) => h('span.ig-ring' + (hot ? '.hot' : ''), h('span.ig-ring-in', inner));
    const avatarNode = s.logo_url ? h('img', { src: s.logo_url, alt: '' }) : h('span.ig-initial', FX.initial(s.shop));
    const left = b ? Math.max(0, Number(b.target) - Number(b.current)) : 0;
    const isSpend = b && b.type === 'amount';
    /* spend programs show what you have spent against the goal; visit programs show the stamps */
    const stamps = !b ? null : isSpend
      ? h('div.ig-spend-wrap', stampRow(Math.floor(Math.min(100, b.pct) / 20), 5, 'visits'),   // a stamp for every fifth of the goal
        h('div.ig-spend', h('div.ig-spend-row', h('span', t('Spent {n}', { n: FX.fmtVal('amount', b.current) })), h('span', t('Goal {n}', { n: FX.fmtVal('amount', b.target) }))),
        h('div.meter', h('i', { style: { width: Math.min(100, b.pct) + '%' } }))))
      : (stampRow(b.current, b.target, b.type) || h('div.meter', h('i', { style: { width: Math.min(100, b.pct) + '%' } })));
    const gift = b && b.rewards[0] ? b.rewards[0].title : '';
    const unlock = !gift ? null : left > 0
      ? (isSpend ? t('Spend {n} more to unlock', { n: FX.fmtVal('amount', left) }) : b.type === 'visits' ? t('{n} more visits to unlock', { n: FX.fmtVal(b.type, left) }) : t('{n} more to unlock', { n: FX.fmtVal(b.type, left) }))
      : t('Unlocked! Show it at the shop');
    const rating = ratingSummary(s);
    const coins = Number(s.coins || 0);
    return h('article.shopcard.ig-post' + (s.active_rewards ? '.ready' : ''), { style: FX.shopVars(CARD_COLOR) },
      h('header.ig-post-head', ring(avatarNode, s.active_rewards),
        h('a.ig-post-who', { href: '#/shop/' + s.shop_code }, h('b', s.shop),
          h('small', rating || null, (FX.lang === 'hi' ? s.category_label_hi : s.category_label) || '')),
        tierPill(tier.tier)),
      h('a.ig-post-media', { href: '#/shop/' + s.shop_code, 'aria-label': s.shop },
        h('div.ig-stamp-card' + (b ? '' : '.empty'),
          b ? h('small', b.title) : null,
          b ? stamps : h('b', t('Make your first purchase to start collecting.')),
          gift ? h('div.ig-unlock' + (left > 0 ? '' : '.done'), FX.ico('gift'), h('span', h('b', gift), h('small', unlock))) : null,
          s.active_rewards ? h('b.ig-ready', t('{n} reward ready', { n: s.active_rewards })) : null,
          h('div.ig-chips',
            coins > 0 ? h('span.pill.coin-chip', h('img', { src: '/static/app/offlet-rupee-coin.svg', alt: '', width: 16, height: 16 }), t('{n} coins', { n: coins })) : null,
            s.streak ? h('span.pill', '🔥 ' + t('{n}-week streak', { n: s.streak })) : null,
            s.boosts_now[0] ? h('span.pill', '⚡ ' + s.boosts_now[0].multiplier + 'x ' + t('today')) : null,
            s.next_booking ? h('span.pill', '📅 ' + FX.fmtDT(s.next_booking.starts_at)) : null),
          tier.next ? h('small.ig-tier-hint', t('{n} more visits to {tier}', { n: tier.to_next, tier: t(tier.next === 'gold' ? 'Gold' : 'Silver') })) : null)),
      h('div.ig-actions', h('a.ig-act', { href: '#/shop/' + s.shop_code, 'aria-label': t('Earn') }, FX.ico('check')),
        h('a.ig-act', { href: '#/shop/' + s.shop_code, 'aria-label': t('Rewards') }, FX.ico('gift')),
        h('button.ig-act', { type: 'button', 'aria-label': t('Share'), onclick: () => FX.shareShop({ shop_code: s.shop_code, name: s.shop }) }, FX.ico('share'))));
  }
  /* Quick Sell / Stock release labels on a feed post */
  function leftText(iso) {
    const ms = new Date(iso) - Date.now();
    if (!(ms > 0)) return t('Ended');
    const mins = Math.floor(ms / 60000), hrs = Math.floor(mins / 60);
    return hrs >= 24 ? t('{n}d left', { n: Math.floor(hrs / 24) }) : hrs > 0 ? t('Ends in {h}h {m}m', { h: hrs, m: mins % 60 }) : t('Ends in {m}m', { m: Math.max(1, mins) });
  }
  function saleBadge(post) {
    if (post.kind === 'quick_sell') return h('span.local-offer-badge.sale', '🔥 ' + t('Quick Sell') + (post.discount_percent ? ' · ' + post.discount_percent + '% ' + t('OFF') : ''));
    if (post.kind === 'stock_release') return h('span.local-offer-badge.fresh', '🆕 ' + t('Fresh stock'));
    return null;
  }
  function saleMeta(post) {
    const bits = [];
    if (post.quantity) bits.push(h('span.sale-chip', post.quantity <= 5 ? t('Only {n} left', { n: post.quantity }) : t('{n} left', { n: post.quantity })));
    if (post.ends_at && post.kind === 'quick_sell') {
      const chip = h('span.sale-chip.time', '⏱ ' + leftText(post.ends_at));
      const tick = setInterval(() => { if (!chip.isConnected) return clearInterval(tick); chip.textContent = '⏱ ' + leftText(post.ends_at); }, 30000);
      bits.push(chip);
    }
    bits.push(h('small', FX.ago(post.created_at)));
    return h('div.sale-meta', ...bits);
  }
  /* story-style row: tap a bubble to open the shop; gradient ring = a reward is waiting */
  function storiesRow(w, onAdd) {
    const bubble = (label, href, inner, hot) => h('a.ig-story', { href, 'aria-label': label },
      h('span.ig-ring' + (hot ? '.hot' : ''), h('span.ig-ring-in', inner)), h('span.ig-story-name', label));
    return h('div.ig-stories', { role: 'list', 'aria-label': t('My shops') },
      h('button.ig-story.add', { type: 'button', onclick: onAdd, 'aria-label': t('Add shop') },
        h('span.ig-ring.plain', h('span.ig-ring-in', FX.ico('plus'))), h('span.ig-story-name', t('Add shop'))),
      ...(w.shops || []).map(s => bubble(s.shop, '#/shop/' + s.shop_code,
        s.logo_url ? h('img', { src: s.logo_url, alt: '' }) : h('span.ig-initial', FX.initial(s.shop)), s.active_rewards)));
  }
  /* ---------- Wallet home (v3.37): hero balance card + swipeable shop pass cards ---------- */
  function walletHero(w, name, hello, onAdd) {
    const rewards = Number(w.total_rewards || 0);
    const coins = (w.shops || []).reduce((n, x) => n + Number(x.coins || 0), 0);
    const shops = (w.shops || []).length;
    return h('section.wl-hero',
      h('div.wl-hero-top', h('small', t(hello) + (name ? ', ' + name : '')), h('span.wl-chip', FX.ico('gift'), t('{n} shops', { n: shops }))),
      h('div.wl-big', h('b', String(rewards)), h('span', t(rewards === 1 ? 'reward ready' : 'rewards ready'))),
      h('div.wl-sub', h('span', h('img', { src: '/static/app/offlet-rupee-coin.svg', alt: '', width: 18, height: 18 }), t('{n} coins', { n: coins })),
        shops ? null : h('span', t('Scan a shop QR code to get your first stamp.'))),
      h('div.wl-hero-actions',
        h('a.wl-btn.solid', { href: '#/scan' }, FX.ico('scan'), t('Scan to earn')),
        h('a.wl-btn.glass', { href: '#/rewards' }, FX.ico('gift'), t('My rewards'))));
  }
  function passCard(s) {
    const b = s.best, tier = s.tier || {};
    const col = /^#[0-9a-f]{6}$/i.test(s.brand_color || '') ? s.brand_color : CARD_COLOR;
    const isSpend = b && b.type === 'amount';
    const total = b ? Math.max(1, Math.round(Number(b.target))) : 0;
    const cur = b ? Math.min(total, Math.floor(Number(b.current))) : 0;
    const dots = !b ? null : (isSpend || total > 12)
      ? h('div.wl-bar', h('i', { style: { width: Math.min(100, b.pct) + '%' } }))
      : h('div.wl-dots', Array.from({ length: total }, (_, i) => h('i' + (i < cur ? '.on' : ''))));
    const left = b ? Math.max(0, Number(b.target) - Number(b.current)) : 0;
    const gift = b && b.rewards && b.rewards[0] ? b.rewards[0].title : '';
    const line = !b ? t('Make your first purchase to start collecting.')
      : left > 0 ? (isSpend ? t('Spend {n} more to unlock', { n: FX.fmtVal('amount', left) }) : t('{n} more to unlock', { n: FX.fmtVal(b.type, left) }))
      : t('Unlocked! Show it at the shop');
    return h('article.wl-pass' + (s.active_rewards ? '.ready' : ''), { style: '--pc:' + col },
      h('a.wl-pass-main', { href: '#/shop/' + s.shop_code, 'aria-label': s.shop },
        h('div.wl-pass-head',
          h('span.wl-logo', s.logo_url ? h('img', { src: s.logo_url, alt: '' }) : FX.initial(s.shop)),
          h('span.wl-pass-name', h('b', s.shop), h('small', (FX.lang === 'hi' ? s.category_label_hi : s.category_label) || '')),
          tier.tier && tier.tier !== 'member' ? h('span.wl-tier', t(String(tier.tier).charAt(0).toUpperCase() + String(tier.tier).slice(1))) : null),
        dots,
        h('div.wl-pass-foot', h('span', b ? h('b', cur + ' / ' + total) : null), h('small', gift ? gift + ' · ' + line : line))),
      h('button.wl-share', { type: 'button', 'aria-label': t('Share'), onclick: () => FX.shareShop({ shop_code: s.shop_code, name: s.shop }) }, FX.ico('share')));
  }
  function passRail(w, onAdd) {
    return h('div.wl-rail', { role: 'list' },
      ...(w.shops || []).map(passCard),
      h('button.wl-pass.add', { type: 'button', onclick: onAdd }, h('span.wl-plus', FX.ico('plus')), h('b', t('Add shop'))));
  }
  function shopAdBanner() {
    const collapsed = localStorage.getItem('fx_shop_ads_collapsed') === '1';
    const link = h('a.local-ad-link', { href: '#', hidden: true });
    const content = h('div.local-ad-content', { hidden: collapsed }, link);
    const toggle = h('button.local-ad-toggle', {
      type: 'button',
      'aria-expanded': String(!collapsed),
      'aria-label': t(collapsed ? 'Show shop ads' : 'Hide shop ads'),
      title: t(collapsed ? 'Show shop ads' : 'Hide shop ads'),
      onclick: () => {
        content.hidden = !content.hidden;
        const isExpanded = !content.hidden;
        toggle.textContent = isExpanded ? '⌃' : '⌄';
        toggle.setAttribute('aria-expanded', String(isExpanded));
        toggle.setAttribute('aria-label', t(isExpanded ? 'Hide shop ads' : 'Show shop ads'));
        toggle.title = t(isExpanded ? 'Hide shop ads' : 'Show shop ads');
        localStorage.setItem('fx_shop_ads_collapsed', isExpanded ? '0' : '1');
      }
    }, collapsed ? '⌄' : '⌃');
    const shell = h('section.local-ad-shell', { hidden: true, 'aria-label': t('Nearby shop ads') },
      h('div.local-ad-heading', h('span', t('Nearby shops')), toggle), content);
    let timer = null;
    let ads = [];
    let current = 0;
    const show = index => {
      current = index;
      const ad = ads[current];
      link.href = '#/shop/' + encodeURIComponent(ad.shop_code);
      link.setAttribute('aria-label', t('Visit {shop}', { shop: ad.name }));
      link.replaceChildren(
        h('img', { src: ad.banner_image_url, alt: ad.name }),
        h('span.local-ad-caption', h('span.local-ad-sponsored', t('Sponsored')),
          ad.distance_km != null ? h('small', ad.distance_km < 1 ? '< 1 km' : ad.distance_km + ' km') : null)
      );
      link.hidden = false;
    };
    const refresh = async userLoc => {
      if (timer) clearInterval(timer);
      timer = null;
      try {
        const params = new URLSearchParams();
        if (userLoc) { params.set('lat', userLoc.lat); params.set('lng', userLoc.lng); }
        const result = await api('shops/ads/?' + params.toString());
        ads = Array.isArray(result.shops) ? result.shops : [];
        if (!ads.length) { shell.hidden = true; return; }
        content.replaceChildren(link);
        shell.hidden = false;
        show(0);
        timer = setInterval(() => {
          if (!shell.isConnected) { clearInterval(timer); timer = null; return; }
          if (content.hidden || ads.length < 2) return;
          link.classList.add('changing');
          setTimeout(() => {
            if (!shell.isConnected) return;
            show((current + 1) % ads.length);
            link.classList.remove('changing');
          }, 180);
        }, 2000);
      } catch (error) {
        shell.hidden = false;
        content.hidden = false;
        content.replaceChildren(h('p.local-ad-error', t('Shop ads are unavailable right now.')));
        console.error('Could not load nearby shop ads:', error);
      }
    };
    refresh();
    return { element: shell, refresh };
  }
  R[''] = async function () {
    const w = await api('me/wallet/');
    const code = inp({ ph: 'Shop code', maxlength: 12, 'aria-label': t('Shop code') });
    const search = inp({ type: 'search', ph: 'Search shops, items or area', maxlength: 120, 'aria-label': t('Search shops and offers') });
    const categoryFilter = h('select.discover-category', {
      'aria-label': FX.lang === 'hi' ? 'श्रेणी के अनुसार दुकानें फ़िल्टर करें' : t('Filter shops by category')
    }, h('option', { value: '' }, FX.lang === 'hi' ? 'सभी श्रेणियाँ' : t('All categories')));
    const discoverBox = h('div.ig-grid');
    let userLoc = FX.cachedLoc();
    let categoriesLoaded = false;
    const discover = async () => {
      discoverBox.replaceChildren(h('div.card.muted', t('Finding shops...')));
      try {
        const params = new URLSearchParams();
        if (search.value.trim()) params.set('q', search.value.trim());
        if (categoryFilter.value) params.set('category', categoryFilter.value);
        if (userLoc) { params.set('lat', userLoc.lat); params.set('lng', userLoc.lng); }
        const r = await api('shops/discover/?' + params.toString());
        if (!categoriesLoaded && Array.isArray(r.categories)) {
          const selected = categoryFilter.value;
          categoryFilter.replaceChildren(
            h('option', { value: '' }, FX.lang === 'hi' ? 'सभी श्रेणियाँ' : t('All categories')),
            ...r.categories.map(category => h('option', { value: category.key },
              (FX.lang === 'hi' ? category.label_hi : category.label) + ' ' + category.emoji))
          );
          categoryFilter.value = selected;
          categoriesLoaded = true;
        }
        discoverBox.replaceChildren(...(r.shops.length ? r.shops.map(s => h('a.ig-tile', {
          href: '#/shop/' + s.shop_code, style: FX.shopVars(s.brand_color), 'aria-label': s.name
        }, s.logo_url ? h('img', { src: s.logo_url, alt: '', loading: 'lazy' }) : h('span.ig-tile-emoji', s.category_emoji || '🏪'),
          s.is_demo ? h('span.ig-tile-flag', FX.lang === 'hi' ? 'डेमो' : 'DEMO') : null,
          s.distance_km != null ? h('span.ig-tile-flag.dist', s.distance_km < 1 ? '< 1 km' : (Math.round(s.distance_km * 10) / 10) + ' km') : null,
          h('span.ig-tile-cap', h('b', s.name),
            h('small', s.matched_items && s.matched_items.length
              ? s.matched_items[0].name + (Number(s.matched_items[0].offer_price) > 0 ? ' · ' + FX.rupee(s.matched_items[0].offer_price) : '')
              : (s.joined ? t('Joined') : (FX.lang === 'hi' ? s.category_label_hi : s.category_label) || t('View shop')))))) : [empty('No shops or offers found', 'Try a shop name, area or item name.')]));
      } catch (e) {
        discoverBox.replaceChildren(h('div.card', h('p.err', e.message)));
      }
    };
    categoryFilter.addEventListener('change', discover);
    let searchTimer = null;
    search.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(discover, 300);
    });
    const nearbyBtn = h('button.btn.ghost', { onclick: () => {
      if (!navigator.geolocation) return toast(t('Location is not supported on this device.'));
      navigator.geolocation.getCurrentPosition(pos => {
        userLoc = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        discover();
      }, () => toast(t('Location permission was denied. Search by name instead.')), {
        enableHighAccuracy: false, timeout: 10000, maximumAge: 300000
      });
    } }, FX.ico('pin'), t('Near me'));
    discover();
    const hr = new Date().getHours(), hello = hr < 12 ? 'Good morning' : hr < 17 ? 'Good afternoon' : 'Good evening';
    const name = (S.user && S.user.name) || '';
    const chaiOn = S.user && S.user.chai_enabled && !S.user.chai_suspended;
    const tileItems = [...(chaiOn ? [['chai', 'Chai Invite', '#/chai']] : [['plus', 'Add shop', () => { code.focus(); code.scrollIntoView({ behavior: 'smooth', block: 'center' }); }]]), ['gift', 'My rewards', '#/rewards', w.total_rewards || null], ['cal', 'Bookings', '#/bookings'], ['bell', 'Alerts', FX.inbox, S.unread || null]];
    const tiles = FX.tiles(tileItems);
    if (chaiOn) api('chai/invites/').then(list => {   // a number on the Chai tile when someone has invited you
      const n = (list || []).length, icon = tiles.querySelector('.tile .ti');
      if (n && icon) icon.append(h('span.dot', String(n)));
    }).catch(() => {});
    const hero = h('div.hero-me', h('div', h('h1', t(hello) + (name ? ', ' + name : '')),
      !w.shops.length ? h('p', t('Scan a shop QR code to get your first stamp.')) : null),
      tiles);
    const how = h('div.card.stack', h('h3', t('How it works')),
      [['📷', 'Scan the QR code at the counter'], ['✅', 'Tap once after you buy to collect a stamp'], ['🎁', 'Show your reward pass and enjoy']].map(([e, x]) => h('div.row', h('span', { style: 'font-size:calc(26px * var(--font-scale, .8))' }, e), h('span', t(x)))));
    const stories = storiesRow(w, () => { code.focus(); code.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
    FX.prefetchOffers();   // warm the Local offers feed in the background so that tab opens instantly
    const ugcShops = (w.shops || []).filter(s => s.ugc_enabled);
    const ugcHome = ugcShops.length && FX.ugcHomeCard ? FX.ugcHomeCard(ugcShops) : null;
    const onAdd = () => { code.focus(); code.scrollIntoView({ behavior: 'smooth', block: 'center' }); };
    return h('div.stack.l.customer-home.wallet-home', walletHero(w, name, hello, onAdd), tiles, FX.guideNudge ? FX.guideNudge() : null, ugcHome,
      h('div.wl-sec', h('h3', t('My shops')), h('a', { href: '#/rewards' }, t('My rewards'))),
      w.shops.length ? passRail(w, onAdd) : how,
      h('section.ig-explore', h('div.row.between', h('h3', t('Discover shops')), nearbyBtn),
        h('div.ig-search', FX.ico('pin'), search, categoryFilter), discoverBox),
      h('div.card.stack', h('h3', t('Add a shop by code')), h('div.row', code, h('button.btn', { onclick: () => { const c = code.value.trim(); if (c) FX.go('shop/' + encodeURIComponent(c)); } }, t('Open')))),
      h('div.card.stack', h('div', h('h3', t('Support OFFLet')), h('p.muted.small', t('OFFLet is free for customers. Your voluntary support helps keep it available.'))),
        FX.donationButton('OFFLet is free for customers. Your voluntary support helps keep it available.')));
  };
  R.offers = async function () {
    const feed = h('div.local-offers-feed');
    const shell = h('div.local-offers-template', h('div.local-offers-heading', h('div', h('h1', t('Local offers')), h('p.muted', t('Offers and Spin & Win near you'))), h('a.iconbtn.saved-link', { href: '#/saved', 'aria-label': t('Saved offers'), title: t('Saved offers') }, '🔖'), h('button.iconbtn', { type: 'button', 'aria-label': t('Refresh local offers'), title: t('Refresh'), onclick: () => FX.render(true) }, '↻')), feed);
    try {
      let lat = null, lng = null;
      let here = FX.cachedLoc();                      // use the last known spot so the feed opens at once
      if (here) FX.fetchLoc(6000); else here = await FX.fetchLoc(2500);   // refresh quietly; only wait briefly the very first time
      if (here) { lat = here.lat; lng = here.lng; }
      const params = new URLSearchParams();
      if (lat != null && lng != null) { params.set('lat', lat); params.set('lng', lng); }
      const [result, postsRes] = await Promise.all([
        api('shops/discover/?' + params.toString()),
        api('posts/feed/?' + params.toString()).catch(() => ({ posts: [], next: null }))
      ]);
      let postNext = postsRes.next, loadingPosts = false;
      const postCard = post => {
        const shop = post.shop;
        let following = Boolean(shop.followed);
        const follow = h('button.btn.sm' + (following ? '.ghost' : ''), { type: 'button', 'aria-pressed': String(following), onclick: async () => {
          const data = await api('shops/' + encodeURIComponent(shop.shop_code) + '/follow/', following ? 'DELETE' : 'POST', {});
          following = data.followed; follow.textContent = t(following ? 'Following' : 'Follow');
          follow.classList.toggle('ghost', following); follow.setAttribute('aria-pressed', String(following));
        } }, t(following ? 'Following' : 'Follow'));
        const go = () => { location.hash = '/shop/' + shop.shop_code; };
        const dist = shop.distance_km != null ? h('span.local-offer-distance', shop.distance_km < 1 ? '< 1 km' : shop.distance_km + ' km') : null;
        const avatar = h('span.post-avatar', shop.logo_url ? h('img', { src: shop.logo_url, alt: '' }) : h('span', FX.initial(shop.name)));
        return h('article.local-offer-card.is-post', { role: 'link', tabindex: '0', 'aria-label': t('View offers from {shop}', { shop: shop.name }),
          onclick: e => { if (!e.target.closest('button')) go(); },
          onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } } },
          h('div.local-offer-media', h('img', { src: post.image_url, alt: post.text ? post.text.slice(0, 80) : shop.name, loading: 'lazy' })),
          h('div.local-offer-overlay'),
          h('div.local-offer-side', likeButton(post, '.on-media', 'posts/'), shareButton(shop, { title: post.text ? post.text.slice(0, 60) : '' })),
          h('div.local-offer-content',
            h('div.row.between', h('div.local-offer-shop.post-who', avatar, h('div', h('b', shop.name), h('div.local-offer-meta', ratingSummary(shop), dist))), follow),
            h('div.local-offer-copy', saleBadge(post),
              post.price ? h('div.sale-price', h('b', FX.rupee(post.price)), post.mrp ? h('s', FX.rupee(post.mrp)) : null) : null,
              post.text ? h('p.post-text', post.text) : null, saleMeta(post))));
      };
      const shops = (result.shops || [])
        .filter(shop => shop.banner_image_url || shop.active_offers?.length || shop.spin_available)
        .sort((a, b) => Number(b.followed) - Number(a.followed)
          || Number(b.rating_average || 0) - Number(a.rating_average || 0)
          || (a.distance_km == null) - (b.distance_km == null)
          || Number(a.distance_km || 0) - Number(b.distance_km || 0));
      if (!shops.length && !postsRes.posts.length) {
        feed.replaceChildren(h('article.local-offer-card.local-offer-empty', empty('No local offers yet', 'Nearby shops can publish offers and Spin & Win wheels here.')));
        return shell;
      }
      const reelItems = [];
      shops.forEach(shop => {
        const offers = (shop.active_offers || []).slice(0, 5);
        if (offers.length) offers.forEach((offer, index) => reelItems.push({ shop, offer, index }));
        else reelItems.push({ shop, offer: null, index: 0 });
      });
      const dayMs = 864e5, todayMid = new Date(new Date().toDateString());
      const daysLeft = o => o && o.ends_on ? Math.round((new Date(o.ends_on + 'T00:00:00') - todayMid) / dayMs) : null;
      const dealOf = (o, it) => {
        if (!o || !it) return null;
        const base = Number(it.price) || 0, now = o.offer_type === 'percent_off' && base ? base * (1 - Number(o.value) / 100) : Number(it.offer_price) || 0;
        return now > 0 ? { now, was: base > now ? base : 0 } : null;
      };
      const endsText = n => n === 0 ? t('Ends today') : n === 1 ? t('Ends tomorrow') : t('Ends in {n} days', { n });
      const offerEls = reelItems.map(({ shop, offer }) => {
        const offerLabel = offer
          ? offer.offer_type === 'percent_off' ? Number(offer.value) + '% off'
            : offer.offer_type === 'fixed_price' ? t('Fixed price') : offer.offer_type === 'bogo' ? t('Buy 1 get 1') : t('Special offer')
          : null;
        const follow = h('button.offer-follow', { type: 'button', 'aria-pressed': String(Boolean(shop.followed)), onclick: async () => {
          const data = await api('shops/' + encodeURIComponent(shop.shop_code) + '/follow/', shop.followed ? 'DELETE' : 'POST', {});
          shop.followed = data.followed; paintFollow();
        } });
        const paintFollow = () => { follow.textContent = shop.followed ? '✓ ' + t('Following') : '+ ' + t('Follow'); follow.classList.toggle('on', Boolean(shop.followed));
          follow.setAttribute('aria-pressed', String(Boolean(shop.followed))); };
        paintFollow();
        const firstItem = offer?.items?.[0];
        const galleryImage = firstItem?.media?.find(media => media.kind === 'image')?.url;
        const itemImage = galleryImage || firstItem?.image_url;
        const media = h('div.local-offer-media', itemImage || shop.banner_image_url
          ? h('img', { src: itemImage || shop.banner_image_url, alt: offer?.items?.[0]?.name || shop.name, loading: 'lazy' })
          : h('div.local-offer-placeholder', h('span.category-emoji', shop.category_emoji || '🏪')));
        const distance = shop.distance_km != null ? h('span.local-offer-distance', shop.distance_km < 1 ? '< 1 km' : shop.distance_km + ' km') : null;
        const visibleOffers = (shop.active_offers || []).slice(0, 5);
        const deal = dealOf(offer, offer && offer.items && offer.items[0]), left = daysLeft(offer);
        const offerHash = '/shop/' + shop.shop_code + '?tab=offers&item=' + encodeURIComponent(offer?.items?.[0]?.name || '');
        const goShop = () => { location.hash = '/shop/' + shop.shop_code; };
        const goOffer = () => { location.hash = '/shop/' + shop.shop_code + '?tab=offers&item=' + encodeURIComponent(offer?.items?.[0]?.name || ''); };
        const itemName = offer ? (offer.items && offer.items[0] ? offer.items[0].name : offer.title) : '';
        const urgent = left != null && left >= 0 && left <= 7;
        /* icon-first card: badge + item + price on the left, round action icons on the right */
        const offerCopy = offer ? h('div.local-offer-copy',
          h('div.row.s.wrap', h('span.local-offer-badge', offerLabel), urgent ? h('span.local-offer-badge.urgent', { title: endsText(left) }, '⏳ ' + (left === 0 ? t('Today') : left + t('d'))) : null),
          itemName ? h('h2.offer-item', itemName) : null,
          deal ? h('div.sale-price', h('b', FX.rupee(Math.round(deal.now))), deal.was ? h('s', FX.rupee(deal.was)) : null, deal.was ? h('span.save-chip', '−' + FX.rupee(Math.round(deal.was - deal.now))) : null) : null) : null;
        const dirBtn = shop.lat != null && shop.lng != null ? h('button.ig-like.on-media.dir', { type: 'button', 'aria-label': t('Directions'), title: t('Directions'),
          onclick: e => { e.stopPropagation(); window.open('https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(shop.lat + ',' + shop.lng), '_blank', 'noopener'); } }, FX.ico('pin')) : null;
        const shopRow = h('div.offer-shop-row', h('span.offer-avatar', shop.logo_url ? h('img', { src: shop.logo_url, alt: '' }) : h('span', FX.initial(shop.name))),
          h('div.offer-shop-name', h('b', shop.name), h('div.local-offer-meta', ratingSummary(shop), distance)), follow);
        const card = h('article.local-offer-card', { role: 'link', tabindex: '0', 'aria-label': t('View offers from {shop}', { shop: shop.name }), onclick: e => {
          if (e.target.closest('button')) return;
          goOffer();
        }, onkeydown: e => {
          if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); goOffer(); }
        }}, media,
          h('div.local-offer-overlay'),
          h('div.local-offer-side', offer ? likeButton(offer, '.on-media') : null, offer ? saveButton(offer) : null, shareButton(shop, offer), dirBtn),
          h('div.local-offer-content', shopRow, offerCopy));
        card._m = { shop, offer, left };
        return card;
      });
      /* mix posts in: one post after every two offers, the rest follow */
      const wrapPost = p => { const el = postCard(p); el._m = { shop: p.shop, post: p }; return el; };
      const postEls = postsRes.posts.map(wrapPost), merged = [];
      offerEls.forEach((el, i) => { merged.push(el); if (i % 2 === 1 && postEls.length) merged.push(postEls.shift()); });
      merged.push(...postEls);
      /* filter chips: everything is already loaded, so switching is instant */
      const cats = new Map();
      shops.forEach(sh => { if (sh.category && !cats.has(sh.category)) cats.set(sh.category, (sh.category_emoji || '') + ' ' + (FX.lang === 'hi' && sh.category_label_hi ? sh.category_label_hi : (sh.category_label || sh.category))); });
      const FILTERS = [['all', t('All'), () => true], ['following', t('Following'), m => m.shop.followed],
        ['near', t('Near me'), m => m.shop.distance_km != null && m.shop.distance_km < 3],
        ['ending', t('Ending soon'), m => m.left != null && m.left >= 0 && m.left <= 3], ['quick', t('Quick sell'), m => Boolean(m.post)],
        ...[...cats].slice(0, 6).map(([k, label]) => ['cat:' + k, label.trim(), m => m.shop.category === k])];
      const pass = {}; FILTERS.forEach(f => { pass[f[0]] = f[2]; });
      let active = 'all';
      const chipBar = h('div.offer-chips', { role: 'tablist', 'aria-label': t('Filter offers') });
      const showing = () => merged.filter(el => pass[active](el._m || {}));
      const paintFeed = () => {
        const list = showing();
        feed.replaceChildren(...(list.length ? list : [h('article.local-offer-card.local-offer-empty', empty('Nothing here yet', 'Try another filter, or check back soon.'))]));
        feed.scrollTo({ top: 0 });
      };
      const paintChips = () => chipBar.replaceChildren(...FILTERS.filter(f => f[0] === 'all' || f[0] === active || merged.some(el => f[2](el._m || {})))
        .map(f => h('button', { type: 'button', role: 'tab', 'aria-selected': String(f[0] === active), onclick: () => { active = f[0]; paintChips(); paintFeed(); } }, f[1])));
      if (FILTERS.length > 1 && merged.length > 2) { paintChips(); shell.insertBefore(chipBar, feed); }
      paintFeed();
      let loopReset = false;
      feed.addEventListener('scroll', () => {
        if (loopReset || feed.children.length < 2) return;
        const reachedEnd = feed.scrollTop + feed.clientHeight >= feed.scrollHeight - feed.clientHeight * 0.35;
        if (reachedEnd && postNext && !loadingPosts) {      // more posts waiting: load the next page as you scroll
          loadingPosts = true;
          const q = new URLSearchParams(params); q.set('before', postNext);
          api('posts/feed/?' + q.toString()).then(more => {
            postNext = more.next;
            const els = (more.posts || []).map(wrapPost); merged.push(...els);
            feed.append(...els.filter(el => pass[active](el._m)));
          }).catch(() => {}).finally(() => { loadingPosts = false; });
          return;
        }
        if (reachedEnd && !postNext) {
          loopReset = true;
          feed.scrollTo({ top: 0, behavior: 'smooth' });
          setTimeout(() => { loopReset = false; }, 700);
        }
      }, { passive: true });
      return shell;
    } catch (e) {
      console.error('Local offers route failed:', e);
      feed.replaceChildren(h('article.local-offer-card.local-offer-empty', h('p.err', e.message || 'Something went wrong. Please try again.')));
      return shell;
    }
  };

  R.saved = async function () {
    const list = await api('me/saved/');
    const row = o => {
      const left = o.days_left, was = Number(o.price), now = o.offer_type === 'percent_off' && was ? was * (1 - Number(o.value) / 100) : Number(o.offer_price);
      const label = o.offer_type === 'percent_off' ? Number(o.value) + '% off' : o.offer_type === 'bogo' ? t('Buy 1 get 1') : t('Special offer');
      return h('a.saved-row', { href: '#/shop/' + o.shop.shop_code + '?tab=offers&item=' + encodeURIComponent(o.item || '') },
        h('span.post-avatar', o.shop.logo_url ? h('img', { src: o.shop.logo_url, alt: '' }) : h('span', FX.initial(o.shop.name))),
        h('div.grow.stack.xs', h('b', o.shop.name), h('span', o.title || o.item || label), now > 0 ? h('span.small', h('b', FX.rupee(Math.round(now))), was > now ? h('s.muted', ' ' + FX.rupee(was)) : null) : h('span.small.muted', label),
          left != null ? h('small', { class: left <= 1 ? 'err' : 'muted' }, left === 0 ? t('Ends today') : left === 1 ? t('Ends tomorrow') : t('Ends in {n} days', { n: left })) : h('small.muted', t('No end date'))),
        h('button.btn.ghost.sm', { type: 'button', 'aria-label': t('Remove from saved'), onclick: async e => { e.preventDefault(); e.stopPropagation(); await api('offers/' + o.id + '/save/', 'DELETE', {}); FX.render(true); } }, '✕'));
    };
    return h('div.stack.l', h('div', h('h1', t('Saved offers')), h('p.muted', t('We remind you the day before they end'))),
      list.length ? h('div.stack.s', list.map(row)) : empty('Nothing saved yet', 'Tap Save on an offer in Local offers to keep it here.'));
  };

  R.shop = async function (args) {
    const [codeAndQuery = ''] = args;
    const [code, query = ''] = codeAndQuery.split('?');
    const params = new URLSearchParams(query);
    return FX.shopPage(code, params.get('tab'), params.get('ref'));
  };

  /* ---------- logged-out shop page (QR landing) ---------- */
  FX.publicShop = async function (code) {
    let biz;
    try { biz = await api('b/' + code + '/'); } catch (e) { return h('div.page', empty('Shop not found', 'Check the code and try again.', h('a.btn', { href: '/app/' }, t('Go to OFFLet')))); }
    if (biz.paused) return h('div.page', empty(biz.name, 'This shop is not taking rewards right now.'));
    const perk = biz.perks && biz.perks.welcome;
    return h('div.page', { style: 'max-width:720px' }, head(biz), offerCatalog(biz),
      h('div.card.stack', { style: 'margin-top:16px' }, h('h2', t('Collect rewards at {shop}', { shop: biz.name })),
        h('p.muted', t('Join in 10 seconds with your mobile number. No app to install.')),
        perk ? h('div.banner.green', '🎁 ' + t('Welcome gift: {r}', { r: perk.title })) : null,
        biz.boosts_now.length ? h('div.boost', '⚡ ' + biz.boosts_now[0].title + ' (' + biz.boosts_now[0].multiplier + 'x)') : null,
        biz.programs.slice(0, 1).map(p => h('div.stack.s', p.tasks.map(tk => h('div.li', h('span', '✦'), h('div.grow', h('b', tk.title), tk.rewards[0] ? h('div.small.muted', t('Reward: {r}', { r: tk.rewards[0].title })) : null))))),
        h('button.btn.lg', { onclick: () => { const m = modal(t('Join {shop}', { shop: biz.name }), FX.authScreen({ mode: 'register', role: 'customer' }).querySelector('.form')); } }, t('Join and start earning')),
        h('button.btn.ghost', { onclick: () => { const m = modal(t('Log in'), FX.authScreen({ mode: 'login' }).querySelector('.form')); } }, t('I already have an account'))),
      biz.services.length ? h('div.card', h('h3', t('Services')), biz.services.map(s => h('div.li', h('span.grow', s.name), h('b.num', FX.rupee(s.price))))) : null);
  };

  function offerCatalog(biz, shopCode, me) {
    if (!biz.offers || !biz.offers.length) return null;
    const canRequest = Boolean(shopCode && me && S.role === 'customer');
    const requestedItems = new Set((me && me.offer_interest_item_ids || []).map(Number));
    return h('div.card.stack', h('h2', t('Shop offers')), biz.offers.map(offer => {
      const label = offer.offer_type === 'percent_off' ? Number(offer.value) + '% off' :
        offer.offer_type === 'fixed_price' ? t('Fixed price') : t('Buy 1 get 1');
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const left = offer.ends_on ? Math.round((new Date(offer.ends_on + 'T00:00:00') - today) / 864e5) : null;
      return h('div.offer-group.stack.s',
        h('div.offer-group-head', h('div.stack.s', h('span.offer-badge', label),
          offer.title ? h('b.offer-title', offer.title) : null),
        h('div.row.s', left != null ? h('span.offer-left' + (left <= 2 ? '.hot' : ''), left <= 0 ? t('Ends today') : left === 1 ? t('1 day left') : t('{n} days left', { n: left })) : null,
          likeButton(offer))),
        h('div.offer-customer-items', offer.items.map(item => {
          const price = Number(item.price);
          const discounted = offer.offer_type !== 'bogo';
          const current = offer.offer_type === 'percent_off' ? price * (1 - Number(offer.value) / 100) : Number(item.offer_price);
          const savings = Math.max(0, price - current);
          const image = item.image
            ? h('img.offer-thumb', { src: item.image, alt: item.name, loading: 'lazy', decoding: 'async' })
            : h('div.offer-thumb-placeholder', { 'aria-hidden': 'true' }, '✦');
          const requested = requestedItems.has(Number(item.id));
          const requestButton = canRequest ? h('button.btn.gold.sm.offer-request-button', {
            type: 'button',
            disabled: requested,
            onclick: async e => {
              const button = e.currentTarget;
              await busy(button, async () => {
                const note = h('textarea', { maxlength: 240, rows: 3, placeholder: t('Optional message for the shop') });
                const explain = h('p.small.muted', t('Your name and mobile number will be shared. The shop will confirm availability and payment; this is not a payment or confirmed order.'));
                const send = h('button.btn.gold.block', {
                  type: 'button',
                  onclick: async event => busy(event.currentTarget, async () => {
                    const result = await api('b/' + shopCode + '/offer-interests/', 'POST', {
                      item_id: item.id, message: note.value.trim()
                    });
                    requestedItems.add(Number(item.id));
                    button.disabled = true;
                    button.textContent = t('Request sent');
                    requestModal.close();
                    toast(t(result.already_requested ? 'You already asked about this item.' : 'Request sent. The shop will contact you to confirm.'));
                  })
                }, t('Send request to shop'));
                const requestModal = modal(t('Request to buy'), h('div.stack',
                  h('div.card.stack.s', h('b', item.name), h('span.offer-price', FX.rupee(discounted ? current : price))),
                  explain, field('Message (optional)', note), send));
              });
            }
          }, requested ? t('Request sent') : t('Request to buy')) : null;
          const openDetail = () => {
            const gallery = (item.media || []).filter(media => media.kind === 'image').map(media => h('img.offer-detail-thumb', { src: media.url, alt: item.name, loading: 'lazy' }));
            const hero = item.video
              ? h('video.offer-detail-hero', { src: item.video, controls: true, preload: 'metadata', playsinline: true })
              : h('img.offer-detail-hero', { src: (item.media && item.media[0] && item.media[0].kind === 'image' ? item.media[0].url : item.image) || '', alt: item.name });
            const detailRequest = h('button.btn.gold.block', { type: 'button', onclick: () => {
              requestModal.close();
              if (!requested && requestButton) requestButton.click();
            } }, requested ? t('Request sent') : t('Request to buy'));
            const detail = h('div.offer-detail-modal.stack',
              hero,
              gallery.length ? h('div.offer-detail-gallery', ...gallery) : null,
              h('div.offer-detail-copy', h('span.offer-badge', label), h('h2', item.name),
                h('div.offer-price', discounted
                  ? [h('b', FX.rupee(current)), h('del', FX.rupee(price)), savings > 0 ? h('span.offer-saving', t('Save {a}', { a: FX.rupee(savings) })) : null]
                  : [h('b', FX.rupee(price)), h('span.offer-saving', t('Buy 1 get 1'))]),
                item.description ? h('p.offer-detail-description', item.description) : h('p.muted', t('Details are available from the shop.')),
                detailRequest));
            const requestModal = modal(t('Offer details'), detail);
          };
          const hashItem = new URLSearchParams(location.hash.split('?')[1] || '').get('item');
          const selected = hashItem && hashItem === item.name;
          if (selected) setTimeout(() => { document.querySelector('.offer-customer-item.selected')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); setTimeout(openDetail, 450); }, 250);
          return h('article.offer-customer-item' + (selected ? '.selected' : ''), { role: 'button', tabindex: '0', onclick: e => {
            if (e.target.closest('button')) return;
            openDetail();
          }, onkeydown: e => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(); }
          }}, image,
            h('div.offer-customer-copy', h('b.offer-item-name', item.name), item.description ? h('p.offer-item-description', item.description) : null,
              h('div.offer-price', discounted
                ? [h('b', FX.rupee(current)), h('del', FX.rupee(price)),
                  savings > 0 ? h('span.offer-saving', t('Save {a}', { a: FX.rupee(savings) })) : null]
                : [h('b', FX.rupee(price)), h('span.offer-saving', t('Buy 1 get 1'))])),
            requestButton);
      })));
    }));
  }

  function shopFollowButton(biz) {
    if (!biz.shop_code) return null;
    const button = h('button.btn.sm.shop-follow-button', { type: 'button', 'aria-pressed': String(Boolean(biz.followed)), onclick: async e => {
      if (S.role !== 'customer') {
        modal(t('Log in'), FX.authScreen({ mode: 'login' }).querySelector('.form'));
        return;
      }
      busy(e.currentTarget, async () => {
        const method = biz.followed ? 'DELETE' : 'POST';
        const data = await api('shops/' + encodeURIComponent(biz.shop_code) + '/follow/', method, {});
        biz.followed = data.followed;
        biz.followers_count = data.followers;
        button.textContent = t(biz.followed ? 'Following' : 'Follow');
        button.classList.toggle('ghost', biz.followed);
        button.setAttribute('aria-pressed', String(biz.followed));
        toast(t(biz.followed ? 'Shop followed' : 'Shop unfollowed'));
      });
    } }, t(biz.followed ? 'Following' : 'Follow'));
    if (biz.followed) button.classList.add('ghost');
    return button;
  }

  /* a clear reason to come to the shop with someone: shown on the shop page when Chai Invite is on */
  function chaiShopCard(biz) {
    if (!(S.user && S.user.chai_enabled && !S.user.chai_suspended && biz.chai_enabled)) return null;
    const n = Number(biz.chai_meetups_30d || 0);
    return h('a.chai-home-cta', { href: '#/chai/new?shop=' + encodeURIComponent(biz.shop_code) },
      h('span.chai-home-icon', FX.ico('chai')),
      h('span.grow', h('b', t('Meet someone over chai here')),
        h('small', t('First invite free, then {n} coins', { n: biz.chai_invite_cost_coins != null ? biz.chai_invite_cost_coins : 10 }) + (n ? ' · ' + t('{n} meet-ups this month', { n }) : ''))),
      h('span.chai-home-arrow', FX.ico('arrow')));
  }
  function head(biz, me) {
    const c = FX.shopVars(biz.brand_color);
    const hasLocation = biz.lat != null && biz.lng != null && Number.isFinite(Number(biz.lat)) && Number.isFinite(Number(biz.lng));
    const directionsUrl = biz.maps_url || (hasLocation ? 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(biz.lat + ',' + biz.lng) : '');
    const socialLinks = SOCIALS.filter(([key]) => biz[key]).map(([key, name, icon]) =>
      h('a.social-link.' + icon, { href: biz[key], target: '_blank', rel: 'noopener noreferrer', title: t('Follow on {platform}', { platform: name }), 'aria-label': t('Follow on {platform}', { platform: name }) }, shopIcon(icon)));
    const contactLink = (href, label, icon, extra) =>
      h('a.shop-contact-action', Object.assign({ href, title: t(label), 'aria-label': t(label) }, extra || {}), shopIcon(icon));
    const links = [
      biz.phone && contactLink('tel:' + biz.phone, 'Call', 'phone'),
      biz.whatsapp && contactLink('https://wa.me/' + biz.whatsapp.replace(/\D/g, ''), 'WhatsApp', 'whatsapp', { target: '_blank', rel: 'noopener noreferrer' }),
      directionsUrl && contactLink(directionsUrl, 'Directions', 'map', { target: '_blank', rel: 'noopener noreferrer' })
    ].filter(Boolean);
    const contactActions = biz.hours || socialLinks.length || links.length ? h('div.shop-contact-actions',
      biz.hours ? h('span.shop-hours', { title: t('Open: {h}', { h: biz.hours }) },
        shopIcon('clock'), h('span', t('Open: {h}', { h: biz.hours }))) : null,
      socialLinks, links) : null;
    const stat = (n, label) => h('div.ig-stat', h('b.num', n), h('span', label));
    const ratingN = Number(biz.rating_count || 0);
    const avatarNode = biz.logo_url ? h('img', { src: biz.logo_url, alt: '' }) : h('span.ig-initial', biz.category_emoji || FX.initial(biz.name));
    return h('div.stack', h('div.shophead.ig-profile', { style: c },
      h('div.ig-prof-top', h('span.ig-ring.big' + (biz.followed ? '' : '.plain'), h('span.ig-ring-in', avatarNode)),
        h('div.ig-stats', stat(biz.followers_count != null ? biz.followers_count : 0, t('Followers')),
          stat((biz.offers || []).length, t('Offers')),
          stat(ratingN ? Number(biz.rating_average).toFixed(1) : '–', t('Rating')))),
      h('div.ig-bio', h('h1', biz.name),
        h('div.row.wrap', h('span.ig-cat', FX.lang === 'hi' ? biz.category_label_hi : biz.category_label),
          biz.is_demo ? h('span.pill.info', FX.lang === 'hi' ? 'डेमो' : 'DEMO') : null,
          me && me.tier ? tierPill(me.tier.tier) : null),
        biz.tagline ? h('div', biz.tagline) : null, biz.address ? h('div.small.muted', biz.address) : null),
      h('div.ig-prof-actions', shopFollowButton(biz), contactActions)),
      biz.is_demo ? h('div.banner.blue', '🧪 ' + (FX.lang === 'hi'
        ? 'डेमो दुकान: ऑफ़र, कीमतें और इनाम उदाहरण हैं। अनुरोध किसी वास्तविक दुकान को नहीं भेजे जाते।'
        : 'Demo listing: offers, prices and rewards are examples. Requests are not sent to a real shop.')) : null,
      biz.about ? h('p.muted', biz.about) : null);
  }

  /* ---------- logged-in shop page ---------- */
  FX.shopPage = async function (code, tab, referral) {
    let biz = await api('b/' + code + '/'), me;
    if (biz.paused) return empty(biz.name, 'This shop is not taking rewards right now.');
    try { me = await api('me/shop/' + code + '/'); } catch (e) { me = null; }
    if (!me) return joinView(biz, referral);
    let spinData = null;
    try { spinData = await api('b/' + code + '/spin/'); } catch (e) { /* A missing wheel is not an error on the shop page. */ }
    const asked = new URLSearchParams(location.search).get('tab');  // set when a notification is tapped
    tab = tab || (['earn', 'rewards', 'book', 'history', 'invite', 'spin'].includes(asked) ? asked : null) || sessionStorage['tab_' + code] || 'earn';
    const body = h('div.stack');
    const tabs = [['earn', 'Earn'], ['rewards', 'Rewards' + (me.active_rewards ? ' (' + me.active_rewards + ')' : '')]];
    if (spinData && spinData.available) tabs.push(['spin', 'Spin & Win']);
    if (biz.bookings_enabled && biz.services.length) tabs.push(['book', 'Book']);
    tabs.push(['history', 'History'], ['invite', 'Invite']);
    if (!tabs.some(([key]) => key === tab)) tab = 'earn';
    const bar = h('div.seg', { role: 'tablist', style: 'overflow:auto;max-width:100%' });
    const draw = () => {
      sessionStorage['tab_' + code] = tab;
      bar.replaceChildren(...tabs.map(([k, l]) => h('button', { role: 'tab', 'aria-selected': String(k === tab), onclick: () => { tab = k; draw(); } }, t(l.split(' (')[0]) + (l.includes('(') ? ' (' + me.active_rewards + ')' : ''))));
      body.replaceChildren(tab === 'spin' ? FX.spinTab(biz, spinData) :
        ({ earn: earnTab, rewards: rewardsTab, book: bookTab, history: historyTab, invite: inviteTab })[tab](biz, me));
    };
    const goTab = k => { tab = k; draw(); window.scrollTo({ top: bar.offsetTop - 70, behavior: 'smooth' }); };
    draw();
    watchPending(biz, me);
    const ti = me.tier;
    return h('div.stack.l', { style: Object.assign({ maxWidth: '760px', margin: '0 auto', width: '100%' }, FX.shopVars(biz.brand_color)) }, head(biz, me), socialFollowCard(biz, me), FX.ugcShopCard && FX.ugcShopCard(biz), offerCatalog(biz, code, me), focusCard(biz, me, goTab),
      h('div.card.row.between.wrap', h('div.row', tierPill(ti.tier), h('div', h('div.bold', t('{n} visits', { n: ti.visits })), ti.perk ? h('small.muted', ti.perk) : null)),
        ti.next ? h('small.muted', t('{n} more visits to {tier}', { n: ti.to_next, tier: t(ti.next === 'gold' ? 'Gold' : 'Silver') }) + (ti.next_perk ? ': ' + ti.next_perk : '')) : h('small.muted', t('Top tier reached')),
        streakView(me)),
      me.boosts_now[0] ? h('div.boost', '⚡ ' + t('{t}: earn {n}x stamps right now', { t: me.boosts_now[0].title, n: me.boosts_now[0].multiplier })) : null,
      chaiShopCard(biz), bar, body);
  };

  /* what matters most right now: a ready reward, or how close the next one is */
  function focusCard(biz, me, goTab) {
    if (me.active_rewards) {
      return h('div.focus.ready', FX.ring(100, '🎁', '', 84), h('div.stack.s', h('h3', t('{n} reward ready to use', { n: me.active_rewards })),
        h('div.row.wrap', h('button.btn.gold', { onclick: () => goTab('rewards') }, t('Show my reward')), me.next_expiry ? h('small.muted', FX.until(me.next_expiry)) : null)));
    }
    const b = me.best;
    if (!b) return null;
    const left = Math.max(0, Number(b.target) - Number(b.current)), whole = Math.ceil(left - 1e-9);
    const msg = b.type === 'amount' ? t('Spend {a} more to unlock: {r}', { a: FX.rupee(left), r: b.rewards[0].title })
      : whole <= 1 ? t('One more to unlock: {r}', { r: b.rewards[0].title }) : t('{n} more to unlock: {r}', { n: whole, r: b.rewards[0].title });
    return h('div.focus', FX.ring(b.pct, Math.round(b.pct) + '%', t('done'), 84), h('div.stack.s', h('small.muted', b.title), h('h3', b.rewards[0].title), h('div.nudge', msg)));
  }
  function streakView(me) {
    if (!me.streak) return h('small.muted', t('Visit this week to start a streak'));
    const dots = h('div.week', Array.from({ length: Math.min(me.streak, 8) }, (_, i) => h('i.on' + (i === Math.min(me.streak, 8) - 1 && me.streak_this_week ? '.now' : ''), '🔥')));
    return h('div.stack.s', h('span.flame', '🔥 ' + t('{n}-week streak', { n: me.streak })), dots,
      me.streak_this_week ? null : h('small', { style: 'color:var(--red)' }, t('Visit this week to keep your streak')));
  }

  /* While a purchase waits for the shop, quietly check and celebrate the moment it is approved. */
  let watcher = null;
  function watchPending(biz, me) {
    clearInterval(watcher);
    const waiting = new Set(me.entries.filter(e => e.status === 'pending').map(e => e.id));
    if (!waiting.size) return;
    const seen = new Set(me.rewards.map(g => g.code));
    watcher = setInterval(async () => {
      if (document.hidden) return;
      if (!document.querySelector('.focus, .shophead')) { clearInterval(watcher); return; }
      let fresh;
      try { fresh = await api('me/shop/' + biz.shop_code + '/'); } catch (e) { return; }
      const done = fresh.entries.filter(e => waiting.has(e.id) && e.status !== 'pending');
      if (!done.length) return;
      clearInterval(watcher);
      await afterEntry(biz, fresh, seen, done.some(e => e.status === 'approved') ? 'approved' : 'rejected', me);
    }, 6000);
  }
  async function refreshShop(code) { const v = document.querySelector('#view'); if (v) v.replaceChildren(await FX.shopPage(code)); }
  /* Show every benefit from an approved visit together, then refresh the shop wallet. */
  async function afterEntry(biz, me, seenCodes, status, previousMe) {
    const fresh = me.rewards.filter(g => g.status === 'active' && !seenCodes.has(g.code));
    if (status === 'approved') {
      const oldTickets = new Set((previousMe && previousMe.scratch_tickets || []).map(ticket => ticket.id));
      const newTickets = (me.scratch_tickets || []).filter(ticket => !oldTickets.has(ticket.id));
      const coinGain = Math.max(0, Number(me.coins && me.coins.balance || 0) - Number(previousMe && previousMe.coins && previousMe.coins.balance || 0));
      const moments = [
        ...fresh.map(grant => ['🎁', grant.title]),
        ...(coinGain ? [['🪙', t('Coins earned') + ': +' + coinGain]] : []),
        ...(newTickets.length ? [['🎟️', t(newTickets.length === 1 ? 'Scratch card ready' : '{n} scratch cards ready', { n: newTickets.length })]] : [])
      ];
      const actions = [];
      if (fresh.length) actions.push([t('Show reward pass'), () => passModal(fresh[0], biz.brand_color, biz.name)]);
      if (newTickets.length) actions.push([t('Scratch now'), () => {
        sessionStorage['tab_' + biz.shop_code] = 'rewards';
        FX.go('shop/' + biz.shop_code + '?tab=rewards');
      }]);
      const b = me.best;
      const title = fresh.length ? t('Reward unlocked!') : newTickets.length ? t('Scratch card ready') :
        coinGain ? t('Coins earned') : t('Stamp added!');
      FX.celebrate({
        icon: fresh.length ? '🎁' : newTickets.length ? '🎟️' : coinGain ? '🪙' : '✅',
        ok: !fresh.length && !newTickets.length && !coinGain,
        big: Boolean(fresh.length || newTickets.length),
        title,
        text: moments.length ? '' : b && b.rewards[0] ? t('{p}% of the way to: {r}', { p: Math.round(b.pct), r: b.rewards[0].title }) : '',
        body: moments.length ? h('div.activity-recap', moments.map(([icon, label]) =>
          h('div.activity-recap-item', h('span', icon), h('b', label)))) : null,
        actions
      });
    } else if (status === 'rejected') {
      FX.toast(t('The shop could not confirm your last purchase.'), true);
    } else {
      FX.toast(t('Sent to the shop for confirmation.'));
    }
    await refreshShop(biz.shop_code);
  }

  function joinView(biz, referral) {
    const consent = h('input', { type: 'checkbox' });
    const ref = referral || new URLSearchParams(location.search).get('ref') || '';
    const perk = biz.perks && biz.perks.welcome;
    const socialPerk = biz.perks && biz.perks.social && SOCIALS.some(([key]) => biz[key]);
    return h('div.stack.l', { style: 'max-width:720px;margin:0 auto' }, head(biz), h('div.card.stack', h('h2', t('Join {shop}', { shop: biz.name })),
      perk ? h('div.banner.green', '🎁 ' + t('Welcome gift: {r}', { r: perk.title })) : null,
      socialPerk ? h('div.banner.green', '🎁 ' + t('Follow a social profile and show staff in store to claim: {r}', { r: socialPerk.title })) : null,
      biz.tiers.length ? h('p.muted', biz.tiers.map(x => t(x.tier === 'gold' ? 'Gold' : 'Silver') + ' = ' + x.visits + ' ' + t('visits')).join('  ·  ')) : null,
      h('label.check', consent, h('span', t('Send me offers from this shop (you can turn this off any time)'))),
      h('button.btn.lg', { onclick: e => busy(e.target, async () => { await api('b/' + biz.shop_code + '/join/', 'POST', { consent: consent.checked, ref }); await FX.start(true); if (perk) FX.celebrate({ icon: '🎁', title: t('Welcome!'), text: t('Your welcome gift unlocks after your first purchase: {r}', { r: perk.title }) }); }) }, t('Join now'))));
  }

  function socialFollowCard(biz, me) {
    const reward = me.social_follow_reward, claim = me.social_follow_claim;
    const hasSocialProfiles = SOCIALS.some(([key]) => biz[key]);
    if ((!reward && !claim) || (!hasSocialProfiles && !claim)) return null;
    const status = claim && claim.status;
    let message = hasSocialProfiles
      ? t('Follow any profile above and show it to staff in store. Staff verify before issuing this reward.')
      : t('Your shop removed its social profiles. Ask staff about your pending request.');
    if (status === 'pending') message = t('Your request is pending. Show your followed profile to shop staff.');
    else if (status === 'approved') message = t('Staff approved your follow. Your reward is in the Rewards tab.');
    else if (status === 'rejected') message = t('Staff could not verify the follow. Follow a listed profile and request again.');
    const canRequest = reward && hasSocialProfiles && status !== 'pending' && status !== 'approved';
    return h('div.card.stack.social-follow-card',
      h('div.row', h('span.social-reward-icon', '🎁'), h('div.grow', h('b', t('Social follow reward')), h('div.small.muted', (claim && claim.reward_title) || (reward && reward.title) || ''))),
      h('p.small.muted', message),
      canRequest ? h('button.btn.soft.sm', { style: 'justify-self:start', onclick: e => busy(e.target, async () => {
        await api('b/' + biz.shop_code + '/social-follow/claim/', 'POST', {});
        toast(t('Follow request sent. Show your profile to staff for verification.'));
        await refreshShop(biz.shop_code);
      }) }, t(status === 'rejected' ? 'Request again' : 'I followed — request reward')) : null);
  }

  /* ---------- earn: one big tap ---------- */
  const mmss = n => Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
  function claimBtn(biz, me, tk, live, seen) {
    const b = h('button.claim', { type: 'button' });
    let left = me.cooldown_seconds || 0;
    const paint = () => {
      b.disabled = true;
      if (!live) return b.replaceChildren(t('Not taking rewards right now'));
      if (me.entries_left_today <= 0) return b.replaceChildren(t('Daily limit reached. See you tomorrow!'));
      if (left > 0) return b.replaceChildren('⏱ ' + t('Next entry in {m}', { m: mmss(left) }));
      b.disabled = false;
      b.replaceChildren(h('span', tk.type === 'visit' ? '📍' : '✨'), t(tk.type === 'visit' ? 'Check in' : 'I made a purchase'));
    };
    paint();
    if (live && left > 0 && me.entries_left_today > 0) {
      const iv = setInterval(() => { if (!document.body.contains(b)) { if (b.dataset.seen) clearInterval(iv); return; } b.dataset.seen = '1'; left -= 1; paint(); if (left <= 0) clearInterval(iv); }, 1000);
    }
    b.addEventListener('click', e => { FX.ripple(b, e); FX.haptic(); submitSheet(biz, me, tk, seen); });
    return b;
  }
  function earnTab(biz, me) {
    const live = me.live && me.status === 'active';
    const pend = me.entries.filter(e => e.status === 'pending');
    const seen = new Set(me.rewards.map(g => g.code));
    const coinCollect = coinPurchaseCard(me.coins, biz, () => refreshShop(biz.shop_code));
    const list = me.tasks.map(tk => h('div.task' + (pend.length ? '.waiting' : ''), h('div.row.between', h('b', tk.title), tk.repeatable && tk.completed ? pill(t('Earned {n}x', { n: tk.completed }), 'ok') : null),
      stampRow(tk.current, tk.target, tk.type, true) || null,
      h('div.bar', {
        role: 'progressbar',
        'aria-label': tk.title,
        'aria-valuemin': '0',
        'aria-valuemax': '100',
        'aria-valuenow': String(Math.round(Math.max(0, Math.min(100, tk.pct)))),
        'aria-valuetext': FX.fmtVal(tk.type, tk.current) + ' / ' + FX.fmtVal(tk.type, tk.target)
      }, h('i', { style: { width: tk.pct + '%' } })),
      h('div.row.between', h('small.muted', FX.fmtVal(tk.type, tk.current) + ' / ' + FX.fmtVal(tk.type, tk.target)), tk.rewards[0] ? h('small', '🎁 ' + tk.rewards[0].title) : null),
      claimBtn(biz, me, tk, live, seen),
      live && me.entries_left_today > 0 ? h('div.claim-note', me.approval_mode === 'auto' ? t('Approved instantly at this shop') : t('Scan the counter QR for instant approval')) : null));
    return h('div.stack', me.status === 'blocked' ? h('div.banner.red', t('This shop has paused your account.')) : null,
      pend.length ? h('div.banner.blue', '⏳ ' + t('{n} purchase waiting for the shop to confirm', { n: pend.length }) + ' · ' + t('We will tell you the moment it is approved.')) : null,
      coinCollect,
      list.length ? list : empty('No rewards running right now', 'Check back soon.'),
      biz.pay_link ? h('a.btn.ghost', { href: biz.pay_link }, t('Pay with UPI')) : null);
  }
  /* bill photo: take it now or pick one, see it, change or remove it */
  function billPicker(required) {
    const cam = h('input', { type: 'file', accept: 'image/*', capture: 'environment', hidden: true });
    const gal = h('input', { type: 'file', accept: 'image/*', hidden: true });
    const box = h('div.bill-pick');
    const api2 = { el: box, file: null, required };
    let url = '';
    const paint = () => {
      if (url) { URL.revokeObjectURL(url); url = ''; }
      if (!api2.file) {
        box.className = 'bill-pick';
        box.replaceChildren(
          h('div.bill-empty', h('span.bill-ico', FX.ico('image')), h('div.grow', h('b', t(required ? 'Add your bill photo' : 'Add bill photo (optional)')), h('small', t('A clear photo of the whole bill')))),
          h('div.bill-actions', h('button.btn.soft', { type: 'button', onclick: () => cam.click() }, t('Take photo')), h('button.btn.ghost', { type: 'button', onclick: () => gal.click() }, t('Choose photo'))));
      } else {
        url = URL.createObjectURL(api2.file); box.className = 'bill-pick has';
        box.replaceChildren(h('img', { src: url, alt: t('Bill photo') }),
          h('div.grow', h('b', t('Bill photo added')), h('small', Math.max(1, Math.round(api2.file.size / 1024)) + ' KB')),
          h('button.btn.ghost.sm', { type: 'button', onclick: () => gal.click() }, t('Change')),
          h('button.btn.ghost.sm', { type: 'button', 'aria-label': t('Remove'), onclick: () => { api2.file = null; paint(); } }, '✕'));
      }
    };
    const take = e => { const f = e.target.files[0]; e.target.value = ''; if (f) { api2.file = f; paint(); } };
    cam.addEventListener('change', take); gal.addEventListener('change', take);
    box.append(cam, gal); paint();
    return api2;
  }
  const counterCodeFrom = raw => {
    const v = String(raw || '').trim();
    if (/^\d{6}$/.test(v)) return v;
    try { const c = new URL(v, location.origin).searchParams.get('c'); return /^\d{6}$/.test(c || '') ? c : null; } catch (e) { return null; }
  };
  async function submitSheet(biz, me, tk, seen) {
    const q = new URLSearchParams(location.search), isVisit = tk.type === 'visit';
    const cc = inp({ inputmode: 'numeric', maxlength: 6, value: q.get('c') || '', ph: '6-digit counter code', autocomplete: 'one-time-code' });
    const billRequired = biz.require_bill_photo || !!(me.coins && me.coins.enabled);
    const bill = billPicker(billRequired);
    const progress = billProgress();
    const err = h('div.err', { role: 'alert' });
    const note = h('div.instant');
    const setNote = () => { const fast = cc.value.trim() || me.approval_mode === 'auto'; note.className = 'instant' + (fast ? '' : ' wait'); note.replaceChildren(h('span', fast ? '⚡' : '⏳'), t(fast ? 'This will be approved instantly.' : 'The shop will confirm this shortly.')); };
    cc.addEventListener('input', setNote); setNote();
    let val = null, quick = null;
    if (!isVisit) {
      const amt = tk.type === 'amount', vals = amt ? [100, 200, 500, 1000] : [1, 2, 3, 5];
      val = inp({ type: 'number', inputmode: amt ? 'decimal' : 'numeric', min: '1', step: amt ? '0.01' : '1', value: amt ? '' : '1', 'aria-label': t(TYPE_HINT[tk.type]) });
      const paint = () => [...quick.children].forEach((x, i) => x.setAttribute('aria-pressed', String(String(vals[i]) === String(val.value))));
      quick = h('div.quick', vals.map(v => h('button', { type: 'button', onclick: () => { val.value = v; paint(); FX.haptic(8); } }, amt ? FX.rupee(v) : '×' + v)));
      val.addEventListener('input', paint); paint();
      if (!amt) {
        const step = d => () => { val.value = Math.max(1, (parseInt(val.value, 10) || 1) + d); paint(); FX.haptic(8); };
        val._wrap = h('div.qty', h('button', { type: 'button', 'aria-label': '−1', onclick: step(-1) }, '−'), val, h('button', { type: 'button', 'aria-label': '+1', onclick: step(1) }, '+'));
      } else { val.placeholder = '₹ 0'; val.style.cssText = 'height:56px;text-align:center;font-size:calc(26px * var(--font-scale, .8));font-family:var(--f-d);font-weight:700'; val._wrap = val; }
    }
    const go = h('button.claim', { type: 'button', onclick: () => busy(go, async () => {
      err.textContent = '';
      const photo = bill.file;
      if (billRequired && !photo) { err.textContent = t('Add a photo of your bill first.'); FX.haptic([30, 40, 30]); return; }
      if (val && !(Number(val.value) > 0)) { err.textContent = t(tk.type === 'amount' ? 'Enter the bill amount.' : 'Enter how many.'); val.focus(); return; }
      let result;
      try {
        const fd = new FormData();
        fd.append('task', tk.task_id); fd.append('value', val ? val.value : '1');
        if (cc.value.trim()) fd.append('counter_code', cc.value.trim());
        if (photo) {
          progress.start();
          fd.append('bill_photo', await prepareBillImage(photo));
          progress.update(0);
        }
        const pos = await FX.getPos(); if (pos) { fd.append('lat', pos.latitude); fd.append('lng', pos.longitude); }
        result = await api('entries/', 'POST', fd, photo ? fraction => progress.update(fraction) : null);
      } catch (error) {
        err.textContent = error.message;
        FX.haptic([30, 40, 30]);
        return;
      }
      m.close();
      const fresh = await api('me/shop/' + biz.shop_code + '/');
      await afterEntry(biz, fresh, seen, result.status, me);
    }) }, h('span', '✓'), t(isVisit ? 'Confirm check-in' : 'Confirm'));
    const m = modal(tk.title, h('div.stack', h('div.grab'),
      tk.rewards[0] ? h('div.row', h('span', { style: 'font-size:calc(22px * var(--font-scale, .8))' }, '🎁'), h('small.muted', t('Reward: {r}', { r: tk.rewards[0].title }))) : null,
      isVisit ? h('p.muted', t('Records one visit.')) : [h('div.field', h('span', t(TYPE_HINT[tk.type])), val._wrap), quick],
      h('div.field', h('span', t('Counter code (optional)')), h('div.cc-row', cc, window.isSecureContext ? h('button.btn.soft', { type: 'button', onclick: () => FX.scanShopQR({ title: 'Scan counter QR', parse: counterCodeFrom, onCode: c => { cc.value = c; setNote(); toast(t('Counter code added.')); } }) }, FX.ico('scan'), t('Scan')) : null), h('small', t('Scan the QR at the counter for instant approval.'))),
      bill.el,
      progress.el, note, err, go), { cls: 'sheet' });
    if (val) setTimeout(() => val.focus && val.focus(), 250);
  }

  /* ---------- rewards ---------- */
  function passModal(g, color, shop) {
    modal(t('Reward pass'), h('div.passbody', shop ? h('small', shop) : null, g.image ? h('img.offer-image', { src: g.image, alt: g.item_name || g.title }) : null,
      g.item_name ? h('div.offer-item', g.item_name) : null, h('div.t', g.title),
      g.offer_price && Number(g.offer_price) > 0 ? h('div.offer-price', h('b', FX.rupee(g.offer_price)), g.original_price && Number(g.original_price) > 0 ? h('del', FX.rupee(g.original_price)) : null) : null,
      g.type === 'percent_off' ? h('div.offer-badge', g.value + '% OFF') : g.type === 'flat_off' ? h('div.offer-badge', FX.rupee(g.value) + ' OFF') : null,
      h('div.qrw', h('img', { src: '/api/rewards/qr/' + encodeURIComponent(g.code) + '.png', alt: t('QR code for this reward'), width: 230, height: 230 })),
      h('div.big', g.code), h('small', FX.until(g.expires_at)), g.terms ? h('small', g.terms) : null,
      h('small', t('Show this to the staff. They scan it or type the code.')),
      h('button.btn.block', { style: 'background:#fff;color:#15192b;background-image:none', onclick: () => FX.copy(g.code) }, t('Copy code'))),
      { cls: 'pass', style: FX.shopVars(color) });
  }
  const ticket = (g, shop, color, shopName) => {
    const requestStatus = g.redemption_request_status;
    const requestButton = () => h('button.btn.gold.sm', { onclick: e => busy(e.target, async () => {
      await api('rewards/' + g.id + '/request/', 'POST');
      toast(t('Claim request sent. The shop will approve it.'));
      FX.render(true);
    }) }, t('Claim reward'));
    const requestActions = g.status === 'active' ? requestStatus === 'pending'
      ? h('div.ticket-actions', h('span.pill.warn', t('Waiting for shop approval')),
        h('button.btn.ghost.sm', { onclick: e => busy(e.target, async () => {
          await api('rewards/' + g.id + '/request/', 'DELETE');
          toast(t('Claim request cancelled.'));
          FX.render(true);
        }) }, t('Cancel request')))
      : h('div.ticket-actions',
        requestStatus === 'declined' ? h('small.muted', t('The shop declined your last request. Your reward is still available.')) : null,
        requestButton()) : null;
    const content = [
      g.image ? h('img.offer-thumb', { src: g.image, alt: g.item_name || g.title }) : null,
      g.item_name ? h('b', g.item_name) : null,
      h('b', g.title),
      g.type === 'percent_off' ? h('span.offer-badge', g.value + '% OFF') :
        g.type === 'flat_off' ? h('span.offer-badge', FX.rupee(g.value) + ' OFF') : null,
      g.offer_price && Number(g.offer_price) > 0 ? h('div.offer-price', h('b', FX.rupee(g.offer_price)),
        g.original_price && Number(g.original_price) > 0 ? h('del', FX.rupee(g.original_price)) : null) : null,
      shop ? h('small.muted', shop) : null,
      g.terms ? h('small.muted', g.terms) : null,
      h('small', g.status === 'active' ? FX.until(g.expires_at) :
        t(g.status === 'used' ? 'Used' : g.status === 'expired' ? 'Expired' : 'Cancelled')),
      g.trigger === 'welcome' ? pill(t('Welcome gift'), 'ok') :
        g.trigger === 'winback' ? pill(t('Welcome-back gift'), 'ok') :
          g.trigger === 'referral' ? pill(t('Referral reward'), 'info') :
            g.trigger === 'social' ? pill(t('Social follow reward'), 'info') : null
    ];
    if (g.status === 'active') {
      /* redemption at a glance: ask the shop, they approve, show the pass */
      const at = requestStatus === 'pending' ? 1 : 0;
      content.push(h('ol.rd-steps', { 'aria-label': t('How to claim') },
        [['Ask', 'Request'], ['Approve', 'Shop approves'], ['Enjoy', 'Show at counter']].map(([k, label], i) =>
          h('li' + (i < at ? '.done' : i === at ? '.now' : ''), h('i', i < at ? '✓' : String(i + 1)), h('span', t(label))))));
      content.push(h('div.ticket-controls', requestActions,
        h('button.btn.ghost.sm', { onclick: () => passModal(g, color, shopName || shop) }, t('Show at counter'))));
    } else {
      content.push(h('div.stub', h('small.muted', t('Reward code')), h('div.code', g.code)));
    }
    return h('div.ticket.' + g.status, h('div.main', content));
  };
  const coinWhy = (it) => it.kind === 'bonus' ? t(it.reason === 'welcome' ? 'Welcome bonus' : it.reason === 'referrer' ? 'A friend joined: referral bonus' : 'Joining bonus (invited by a friend)') :
    it.kind === 'purchase' ? t('Earned from your visit') : it.kind === 'redemption' ? t('Spent on {item}', { item: it.title }) :
    it.kind === 'refund' ? t('Returned: {item}', { item: it.title }) : t('Visit undone by the shop');
  function coinRules(c) {
    const r = c.rules || {}, out = [];
    if (r.spend_per_coin) out.push(t('1 coin for every ₹{n} you spend', { n: r.spend_per_coin }));
    if (r.visit_coins) out.push(t('{n} coins on every visit', { n: r.visit_coins }));
    if (r.welcome_bonus) out.push(t('{n} welcome coins on your first purchase', { n: r.welcome_bonus }));
    if (r.referrer_bonus) out.push(t('{n} coins for each friend you bring', { n: r.referrer_bonus }));
    return out;
  }
  function coinPurchaseSheet(biz, onChange) {
    const amount = inp({ type: 'number', inputmode: 'decimal', min: '0.01', step: '0.01', ph: 'Amount on bill' });
    const bill = h('input', { type: 'file', accept: 'image/*', required: true });
    const progress = billProgress();
    const err = h('div.err', { role: 'alert' });
    const submit = h('button.btn.gold.lg.block', { type: 'button', onclick: e => busy(e.currentTarget, async () => {
      err.textContent = '';
      try {
        if (!amount.value || Number(amount.value) <= 0) throw new Error(t('Enter the amount shown on your bill.'));
        if (!bill.files || !bill.files[0]) throw new Error(t('Bill photo is required.'));
        progress.start();
        const data = new FormData();
        data.append('amount', amount.value);
        data.append('bill_photo', await prepareBillImage(bill.files[0]));
        progress.update(0);
        const pos = await FX.getPos();
        if (pos) { data.append('lat', pos.latitude); data.append('lng', pos.longitude); }
        await api('b/' + biz.shop_code + '/coin-purchases/', 'POST', data, fraction => progress.update(fraction));
      } catch (error) {
        err.textContent = error.message;
        return;
      }
      m.close();
      toast(t('Bill submitted. Coins are added after the shop verifies it.'));
      await onChange();
    }) }, t('Submit bill for coins'));
    const m = modal(t('Collect coins for this purchase'), h('div.stack',
      h('p.muted', t('Add your bill for any purchase; the shop checks it before crediting coins.')),
      field('Amount on bill', amount),
      field('Bill photo', bill, 'Use a clear photo, up to 20 MB. It will be optimized before upload.'),
      progress.el, err, submit), { cls: 'coin-purchase-modal' });
  }
  function coinPurchaseCard(coins, biz, onChange) {
    if (!coins || !coins.enabled || !biz) return null;
    const pending = coins.pending_purchases || [];
    return h('div.coin-collect',
      h('b', t('Collect coins on every purchase')),
      pending.length ? h('div.coin-purchase-pending', pending.map(p =>
        h('div.row.between', h('b', t('Bill awaiting shop approval')), h('span.num', FX.rupee(p.amount))))) : null,
      h('div.coin-actions',
        h('button.btn.gold.sm', { type: 'button', onclick: () => coinPurchaseSheet(biz, onChange) }, t('Add bill')),
        h('details.coin-help', h('summary', t('How it works')),
          h('small.muted', t('Add your bill for any purchase; the shop checks it before crediting coins.')),
          h('small.muted', t('If you already submit this bill for a shop reward, it will earn coins automatically. Submit each bill only once.')))));
  }
  function coinRewardsCard(coins, onChange, biz) {
    coins = coins || { enabled: false, balance: 0, rewards: [], redemptions: [], history: [] };
    if (!coins.enabled && !coins.balance && !coins.redemptions.length) return null;
    const next = coins.next_reward, rules = coinRules(coins), history = coins.history || [];
    const pending = coins.redemptions.filter(r => r.status === 'pending');
    return h('div.card.stack.coin-card',
      h('div.coin-hero', h('div.coin-balance', h('div.coin-big', h('img.coin-emoji', { src: '/static/app/offlet-rupee-coin.svg', alt: '', width: 34, height: 34 }), h('span.num', String(coins.balance)))),
        next ? h('div.coin-next',
          h('div.bar', {
            role: 'progressbar',
            'aria-label': t('{n} more coins to unlock {item}', { n: next.needed, item: next.title }),
            'aria-valuemin': '0',
            'aria-valuemax': String(next.cost),
            'aria-valuenow': String(Math.min(coins.balance, next.cost))
          }, h('i', { style: { width: next.pct + '%' } })),
          h('small', t('{n} more coins to unlock {item}', { n: next.needed, item: next.title }))) :
          coins.rewards.length ? h('small', '🎉 ' + t('You can afford every reward below')) : null),
      coinPurchaseCard(coins, biz, onChange),
      rules.length ? h('details.coin-rules-more', h('summary', t('Coin earning rules')),
        h('div.coin-rules', rules.map(r => h('span.chip', r)))) : null,
      pending.map(r => h('div.coin-pass', h('div.stack.s', h('b', r.title), h('small.muted', t('Show this code to the shop') + ' · ' + t('{n} coins', { n: r.coins }))),
        h('div.row', h('span.coin-code', r.code), h('button.btn.ghost.sm', { onclick: async e => {
          if (!await FX.confirmBox(t('Cancel this request and get your {n} coins back?', { n: r.coins }), t('Cancel request'), true)) return;
          await busy(e.target, async () => { await api('coin-redemptions/' + r.id + '/cancel/', 'POST', {}); toast(t('Request cancelled. Your coins are back.')); await onChange(); });
        } }, t('Cancel'))))),
      coins.enabled && coins.rewards.length ? coins.rewards.map(reward => {
        const can = coins.balance >= reward.cost;
        return h('div.li.coin-reward-row',
          reward.image_url ? h('img.coin-thumb', { src: reward.image_url, alt: reward.title, loading: 'lazy' }) : null,
          h('div.grow.stack.s', h('div.row.wrap', h('b', reward.title), pill(t('{n} coins', { n: reward.cost }), can ? 'ok' : 'info')),
            reward.description ? h('small.muted', reward.description) : null,
            can ? null : h('div.bar.thin', h('i', { style: { width: Math.min(100, Math.floor(100 * coins.balance / reward.cost)) + '%' } }))),
          h('button.btn.sm', { disabled: !can, onclick: async e => {
            if (!await FX.confirmBox(t('Request {item} for {n} coins? The shop must approve it.', { item: reward.title, n: reward.cost }), t('Request item'))) return;
            await busy(e.target, async () => {
              await api('coin-rewards/' + reward.id + '/request/', 'POST', {});
              toast(t('Coin claim requested. The shop will review it.'));
              await onChange();
            });
          } }, can ? t('Get it') : t('{n} to go', { n: reward.cost - coins.balance })));
      }) : coins.enabled ? empty('No coin rewards available', 'The shop has not added any coin rewards yet.') :
        h('p.small.muted', t('Coin claims are paused by the shop.')),
      history.length ? h('details', h('summary.muted', t('Coin history')),
        h('div.stack.s', { style: 'margin-top:10px' }, history.map(it => h('div.li',
          h('div.grow', h('b', coinWhy(it)), h('small.muted', FX.fmtDT(it.at))),
          h('b.num.coin-delta' + (it.delta > 0 ? '.up' : '.down'), (it.delta > 0 ? '+' : '') + it.delta))))) : null,
      coins.redemptions.filter(r => r.status !== 'pending').length ? h('details', h('summary.muted', t('Coin claim history')),
        h('div.stack.s', { style: 'margin-top:10px' }, coins.redemptions.filter(r => r.status !== 'pending').map(item => h('div.li',
          h('div.grow', h('b', item.title), h('small.muted', t('{n} coins', { n: item.coins }) + ' · ' + item.code)),
          pill(t(item.status), item.status === 'approved' ? 'ok' : ''))))) : null);
  }
  function rewardsTab(biz, me) {
    const act = me.rewards.filter(g => g.status === 'active'), old = me.rewards.filter(g => g.status !== 'active');
    const coinCard = coinRewardsCard(me.coins, () => refreshShop(biz.shop_code), biz);
    const tickets = me.scratch_tickets || [];
    const scratchCard = tickets.length ? h('div.card.stack.scratch-cards',
      h('div.row', h('span.scratch-section-icon', '🎟️'), h('h3', t('Scratch Cards')), pill(t('{n} ready', { n: tickets.filter(item => !item.revealed).length }), 'info')),
      tickets.map(item => h('div.scratch-ticket' + (item.revealed ? '.revealed' : '.ready'),
        h('div.scratch-ticket-art', h('span.scratch-art-icon', item.revealed ? item.is_winner ? '🎁' : '✨' : '🎟️'),
          item.revealed ? null : h('span.scratch-foil', h('b', 'OFFLet'), h('i', '✦'))),
        h('div.grow.stack.s', h('b', item.revealed
          ? item.is_winner ? t('You won: {prize}', { prize: item.prize_title }) : t('No prize this time')
          : t('Scratch card ready')),
        item.revealed && item.reward_code ? h('small.muted', t('Reward code: {code}', { code: item.reward_code })) :
          h('small.muted', FX.fmtDT(item.issued_at))),
        item.revealed ? pill(t('Revealed'), item.is_winner ? 'ok' : '') :
          h('button.btn.sm.scratch-trigger', { onclick: e => busy(e.currentTarget, async () => {
            const result = await api('scratch-tickets/' + item.id + '/reveal/', 'POST', {});
            await FX.render(true);
            FX.celebrate({
              icon: result.is_winner ? '🎁' : '🎟️',
              big: result.is_winner,
              title: t(result.is_winner ? 'You won!' : 'No prize this time'),
              text: result.is_winner ? t('You won: {prize}', { prize: result.prize_title }) : t('No prize this time. Keep shopping!'),
              body: result.is_winner ? h('div.scratch-prize', h('img', {
                src: '/api/rewards/qr/' + encodeURIComponent(result.reward_code) + '.png',
                width: 144, height: 144, alt: t('Reward code: {code}', { code: result.reward_code })
              }), h('b', result.reward_code)) : null,
              actions: result.is_winner ? [[t('Show reward pass'), () => {
                sessionStorage['tab_' + biz.shop_code] = 'rewards';
                FX.go('shop/' + biz.shop_code + '?tab=rewards');
              }]] : []
            });
          }) }, t('Scratch now'))))) : null;
    return h('div.stack', coinCard, scratchCard,
      act.length ? act.map(g => ticket(g, null, biz.brand_color, biz.name)) : empty('No rewards ready', 'Keep collecting stamps. Your rewards appear here.'),
      old.length ? h('details', h('summary.muted', t('Past rewards ({n})', { n: old.length })), h('div.stack', { style: 'margin-top:10px' }, old.map(g => ticket(g)))) : null);
  }
  R.rewards = async function () {
    const w = await api('me/wallet/');
    const groups = await Promise.all(w.shops.map(async shop => {
      const me = await api('me/shop/' + shop.shop_code + '/');
      return { shop, me, active: me.rewards.filter(g => g.status === 'active') };
    }));
    const available = groups.filter(({ me, active }) =>
      active.length || me.coins.enabled || me.coins.balance || me.coins.redemptions.length);
    if (!available.length) return h('div.stack.l', h('h1', t('My rewards')),
      empty('No rewards ready', 'Keep collecting stamps. Your rewards appear here.', h('a.btn', { href: '#/' }, t('Find shops'))));
    const ready = available.reduce((n, g) => n + g.active.length, 0);
    const coins = available.reduce((n, g) => n + (Number(g.me.coins.balance) || 0), 0);
    /* purple summary: what is ready to use and how many coins in total */
    const hero = h('div.rw-hero',
      h('span.rw-hero-ico', FX.ico('gift')),
      h('div.rw-hero-txt', h('b', ready ? t('{n} rewards ready', { n: ready }) : t('No rewards ready yet')),
        h('small', t('{n} coins in {s} shops', { n: coins, s: available.length }))));
    const sections = available.map(({ shop, me, active }) => {
      const avatar = shop.logo_url ? h('img', { src: shop.logo_url, alt: '' }) : h('span.ig-initial', FX.initial(shop.shop));
      const sub = [active.length ? t('{n} ready', { n: active.length }) : null, me.coins.balance ? t('{n} coins', { n: me.coins.balance }) : null].filter(Boolean).join(' · ');
      return h('section.rw-shop', { 'data-ready': active.length ? '1' : '', 'data-coins': (me.coins.enabled || me.coins.balance) ? '1' : '' },
        h('a.rw-shop-head', { href: '#/b/' + shop.shop_code },
          h('span.ig-ring.plain', h('span.ig-ring-in', avatar)),
          h('div.grow', h('b', shop.shop), sub ? h('small', sub) : null), h('span.rw-go', '›')),
        coinRewardsCard(me.coins, () => FX.render(true), shop),
        active.length ? active.map(g => ticket(g, shop.shop, shop.brand_color, shop.shop)) : null);
    });
    const chips = h('div.rw-chips', { role: 'tablist' });
    const filters = [['all', 'All'], ['ready', 'Ready to use'], ['coins', 'Coins']];
    let cur = 'all';
    const draw = () => {
      chips.replaceChildren(...filters.map(([k, label]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(cur === k), onclick: () => { cur = k; draw(); } }, t(label))));
      sections.forEach(sec => { sec.hidden = (cur === 'ready' && !sec.dataset.ready) || (cur === 'coins' && !sec.dataset.coins); });
    };
    draw();
    return h('div.stack.l', h('h1', t('My rewards')), hero, chips, ...sections);
  };

  /* ---------- history + rating ---------- */
  function rateModal(entry) {
    let v = 0; const c = inp({ maxlength: 300, ph: 'Tell the shop how it went (optional)' });
    const m = modal(t('Rate your visit'), h('div.stack', h('p.muted', t('Your rating helps customers choose a shop.')), FX.stars(0, n => { v = n; }), c, h('button.btn', { onclick: e => busy(e.target, async () => { if (!v) throw new Error(t('Choose a rating from 1 to 5.')); await api('feedback/', 'POST', Object.assign({ rating: v, comment: c.value }, entry)); m.close(); toast(t('Thanks for your feedback!')); FX.start(true); }) }, t('Send'))));
  }
  function historyTab(biz, me) {
    return h('div.card', me.entries.length ? me.entries.map(e => h('div.li', h('div.grow', h('b', e.task_title), h('div.small.muted', FX.fmtDT(e.created_at))),
      e.bill_url ? h('button.btn.ghost.sm', {
        type: 'button', onclick: () => FX.showPrivateImage(e.bill_url, t('Purchase bill'))
      }, t('View bill')) : null,
      e.multiplier > 1 ? pill(e.multiplier + 'x', 'warn') : null,
      e.status === 'approved' && !e.rated ? h('button.btn.ghost.sm', { onclick: () => rateModal({ entry: e.id }) }, '★ ' + t('Rate')) : null,
      pill(t(e.status === 'approved' ? 'Approved' : e.status === 'pending' ? 'Waiting' : e.status === 'rejected' ? 'Declined' : 'Reversed'), e.status === 'approved' ? 'ok' : e.status === 'pending' ? 'warn' : 'bad'))) : empty('No activity yet'));
  }

  /* ---------- invite ---------- */
  function inviteGives(biz, r) {
    const you = [], friend = [];
    if (r.reward) you.push('🎁 ' + r.reward);
    if (r.referrer_bonus) you.push('🪙 ' + t('{n} coins', { n: r.referrer_bonus }));
    const welcome = biz.perks && biz.perks.welcome;
    if (welcome) friend.push('🎁 ' + welcome.title);
    if (r.friend_bonus) friend.push('🪙 ' + t('{n} coins', { n: r.friend_bonus }));
    return { you, friend };
  }
  function inviteTab(biz, me) {
    const r = me.referral || { code: me.referral_code, url: me.referral_url, reward: me.referral_reward, joined: me.friends_referred, purchased: 0, coins_earned: 0, friends: [] };
    const brand = biz.brand || { name: 'OFFLet', domain: location.host };
    const text = t('Join me at {shop} on {brand} and we both earn rewards! {domain}', { shop: biz.name, brand: brand.name, domain: brand.domain });
    const g = inviteGives(biz, r);
    return h('div.stack',
      me.referral && me.referral.invited_pending && (r.friend_bonus || (biz.perks && biz.perks.welcome)) ? h('div.banner.blue', '🤝 ' + t('{name} invited you. Make your first purchase to unlock your joining bonus.', { name: r.invited_by })) : null,
      h('div.card.stack.invite-hero',
        h('h3', t('Invite friends. You both win.')),
        h('div.g2.invite-gives',
          h('div.give', h('small', t('You get')), g.you.length ? g.you.map(x => h('b', x)) : h('b', t('Rewards from this shop'))),
          h('div.give', h('small', t('Your friend gets')), g.friend.length ? g.friend.map(x => h('b', x)) : h('b', t('Rewards from this shop')))),
        h('small.muted', t('Paid after your friend’s first approved purchase.')),
        h('div.invite-code', h('div', h('small.muted', t('Your code')), h('div.code-big', r.code)), h('button.btn.ghost.sm', { onclick: () => FX.copy(r.code) }, t('Copy'))),
        h('div.row.wrap', h('button.btn.grow', { onclick: () => FX.share(text, r.url) }, t('Share on WhatsApp')), h('button.btn.ghost', { onclick: () => FX.copy(r.url) }, t('Copy link')))),
      h("div.invite-stats", FX.kpi(t("Friends joined"), r.joined), FX.kpi(t("Made a purchase"), r.purchased), FX.kpi(t("Coins earned"), r.coins_earned)),
      r.friends && r.friends.length ? h('div.card', h('h3', t('Your friends')), r.friends.map(f => h('div.li', h('div.grow', h('b', f.name), h('div.small.muted', FX.fmtDT(f.joined_at))),
        pill(t(f.status === 'purchased' ? 'Purchased' : 'Joined'), f.status === 'purchased' ? 'ok' : 'warn')))) : null);
  }

  function localInputValue(date) {
    return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }
  async function chaiRequestForm() {
    let userLocation = null, selectedShop = null;
    let sendButton = null;
    const search = inp({ type: 'search', maxlength: 120, ph: t('Search city, area or partner shop'), 'aria-label': t('Search by city, area or shop') });
    const results = h('div.chai-shop-results');
    const selected = h('div.chai-selected-shop', { hidden: true });
    const searchStatus = h('p.small.muted', t('Browse active partner shops, search by city or area, or use your current location.'));
    const error = h('p.err', { role: 'alert' });
    const find = h('button.btn.ghost', { type: 'button', onclick: () => findShops() }, t('Search'));
    const nearby = h('button.btn.ghost', { type: 'button', onclick: () => {
      if (!navigator.geolocation) { searchStatus.textContent = t('Location is not supported on this device. Search by city or area instead.'); return; }
      searchStatus.textContent = t('Finding nearby partner shops…');
      navigator.geolocation.getCurrentPosition(position => {
        userLocation = { lat: position.coords.latitude, lng: position.coords.longitude };
        searchStatus.textContent = t('Location is used only to sort nearby shops and is not saved.');
        findShops();
      }, () => { searchStatus.textContent = t('Location permission was denied. Search by city or area instead.'); },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 300000 });
    } }, t('Near me'));
    const browseAll = h('button.btn.ghost.sm', { type: 'button', onclick: () => {
      userLocation = null;
      search.value = '';
      searchStatus.textContent = t('Showing active partner shops across the city.');
      findShops();
    } }, t('Browse city-wide'));
    const startDate = new Date(Date.now() + 30 * 60000);
    startDate.setSeconds(0, 0);
    const endDate = new Date(startDate.getTime() + 60 * 60000);
    const start = inp({ type: 'datetime-local', value: localInputValue(startDate), min: localInputValue(new Date()) });
    const end = inp({ type: 'datetime-local', value: localInputValue(endDate), min: start.value });
    start.addEventListener('change', () => {
      const next = new Date(start.value);
      if (Number.isFinite(next.getTime())) {
        end.min = start.value;
        end.value = localInputValue(new Date(next.getTime() + 60 * 60000));
      }
    });
    const item = sel([['tea', t('Tea')], ['coffee', t('Coffee')], ['other', t('Other')]], 'tea');
    const pay = sel([['split', t('Split')], ['treat', t('I will treat')]], 'split');
    const topic = sel(['cricket', 'study', 'business', 'music', 'books', 'food', 'other'].map(value => [value, t(value[0].toUpperCase() + value.slice(1))]), 'cricket');
    const note = h('textarea', { maxlength: 100, rows: 2, placeholder: t('Optional note') });
    let walletShops = {}, firstFree = false, step = 1, reviewHost = null;
    const shopMap = {};
    const feeOf = shop => firstFree ? 0 : Number(shop && shop.chai_invite_cost_coins != null ? shop.chai_invite_cost_coins : 10);
    const balanceOf = shop => Number(shop && walletShops[shop.shop_code] || 0);
    const costBadge = shop => feeOf(shop) ? h('span.chai-cost', '🪙 ', t('{n} coins', { n: feeOf(shop) })) : h('span.chai-cost.free', t('Free'));
    const refreshCosts = () => {
      results.querySelectorAll('.chai-shop-option').forEach(btn => {
        const shop = shopMap[btn.dataset.shopCode], old = btn.querySelector('.chai-cost');
        if (shop && old) old.replaceWith(costBadge(shop));
      });
      drawSummary();
    };
    api('me/wallet/').then(wallet => {
      walletShops = Object.fromEntries((wallet.shops || []).map(shop => [shop.shop_code, shop.coins == null ? 0 : shop.coins]));
      refreshCosts();
    }).catch(() => {});
    api('chai/stats/').then(st => { firstFree = Boolean(st.first_invite_free); refreshCosts(); }).catch(() => {});
    const costMini = h('div'), costFull = h('div');
    const costCard = full => {
      const shop = selectedShop;
      if (!shop) return h('p.small.muted', t('Select a cafe or restaurant to meet at.'));
      const fee = feeOf(shop), bal = balanceOf(shop), short = fee > bal;
      if (!fee) return h('div.chai-fee.free', h('div.chai-fee-top', h('b', t('Free')), h('span', t('Your first invite'))),
        h('p', t('No coins needed. After this, each invite costs the shop\'s coin fee.')));
      return h('div.chai-fee' + (short ? '.short' : ''),
        h('div.chai-fee-top', h('span', t('Invite cost')), h('b', '🪙 ', t('{n} coins', { n: fee }))),
        h('div.chai-fee-rows', h('div', h('span', t('Your coins at {shop}', { shop: shop.name })), h('b', String(bal))),
          h('div', h('span', t('After sending')), h('b', String(Math.max(0, bal - fee))))),
        full || !short ? h('p', t('Held now. Paid to {shop} when you meet. Refunded if nobody accepts or you cancel.', { shop: shop.name })) : null,
        short ? h('p.chai-fee-warn', t('You need {n} more coins at this shop. Visit {shop} to earn coins, then come back.', { n: fee - bal, shop: shop.name }),
          h('a', { href: '#/shop/' + shop.shop_code }, t('Open shop'))) : null);
    };
    const locationStatus = h('p.small.muted');
    const chooseShop = shop => {
      selectedShop = shop;
      selected.hidden = false;
      selected.replaceChildren(
        h('div.row.between', h('div.grow', h('b', shop.name), shop.address ? h('small.muted', { style: 'display:block' }, shop.address) : null),
          shop.distance_km != null ? pill(shop.distance_km < 1 ? '< 1 km' : shop.distance_km + ' km', 'info') : null),
        costMini, locationStatus);
      locationStatus.textContent = shop.lat != null && shop.lng != null
        ? t('Eligible, verified customers connected to partner shops within {n} km may receive this invite.', {
          n: shop.chai_invite_radius_km || 5
        })
        : t('This shop has no map location yet, so nearby distance matching is unavailable. A small city-wide eligible pool will be used until the shop adds its location.');
      drawSummary();
      results.querySelectorAll('.chai-shop-option').forEach(button => {
        button.setAttribute('aria-pressed', String(button.dataset.shopCode === shop.shop_code));
        const lab = button.querySelector('.chai-shop-select');
        if (lab) lab.textContent = t(button.dataset.shopCode === shop.shop_code ? 'Selected' : 'Choose');
      });
    };
    const nextBtn1 = h('button.btn.lg.block', { type: 'button', disabled: true, onclick: () => goStep(2) }, t('Next'));
    function drawSummary() {
      costMini.replaceChildren(costCard(false));
      costFull.replaceChildren(costCard(true));
      nextBtn1.disabled = !selectedShop;
      if (sendButton) {
        const shop = selectedShop, short = shop ? feeOf(shop) > balanceOf(shop) : false;
        sendButton.disabled = !shop || short;
        sendButton.textContent = short ? t('Need {n} coins', { n: feeOf(shop) }) : feeOf(shop) ? t('Send invite for {n} coins', { n: feeOf(shop) }) : t('Send Chai Invite');
      }
      if (reviewHost) drawReview();
    }
    async function findShops() {
      error.textContent = '';
      searchStatus.textContent = userLocation
        ? t('Finding active partner shops near you…')
        : search.value.trim() ? t('Searching partner shops…') : t('Loading active partner shops across the city…');
      results.replaceChildren(h('div.muted', t('Loading partner shops…')));
      const params = new URLSearchParams();
      if (search.value.trim()) params.set('q', search.value.trim());
      if (userLocation) {
        params.set('lat', userLocation.lat);
        params.set('lng', userLocation.lng);
      }
      try {
        const response = await api('shops/discover/?' + params.toString());
        const shops = (response.shops || []).filter(shop => !shop.is_demo && shop.chai_enabled);
        const hasLocatedShops = shops.some(shop => shop.distance_km != null);
        searchStatus.textContent = userLocation
          ? hasLocatedShops
            ? t('Nearby results are sorted by distance. Your exact location is not saved.')
            : t('Partner shops have not added map locations yet, so nearby sorting is unavailable. Showing active city shops.')
          : t('Choose a partner shop. Its owner will be notified when you send the request.');
        if (!shops.length) {
          selectedShop = null;
          selected.hidden = true;
          drawSummary();
          results.replaceChildren(empty('No partner shops found', 'Try another city or area, or browse all shops.'));
          return;
        }
        if (selectedShop && !shops.some(shop => shop.shop_code === selectedShop.shop_code)) {
          selectedShop = null;
          selected.hidden = true;
          drawSummary();
        }
        shops.forEach(shop => { shopMap[shop.shop_code] = shop; });
        results.replaceChildren(...shops.map(shop => h('button.chai-shop-option', {
          type: 'button',
          'aria-pressed': String(selectedShop && selectedShop.shop_code === shop.shop_code),
          'data-shop-code': shop.shop_code,
          onclick: () => chooseShop(shop)
        }, h('span.chai-shop-emoji', shop.category_emoji || '🏪'),
        h('span.grow', h('b', shop.name), h('small', shop.address || shop.category_label),
          shop.distance_km != null ? h('small.muted', shop.distance_km < 1 ? '< 1 km' : shop.distance_km + ' km') : null),
        costBadge(shop),
        h('span.chai-shop-select', t(selectedShop && selectedShop.shop_code === shop.shop_code ? 'Selected' : 'Choose')))));
        if (selectedShop) {
          const current = shops.find(shop => shop.shop_code === selectedShop.shop_code);
          if (current) chooseShop(current);
        }
      } catch (failure) {
        results.replaceChildren();
        searchStatus.textContent = t('Could not load partner shops. Try again.');
        error.textContent = failure.message;
      }
    }
    let searchTimer = null;
    search.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); findShops(); } });
    search.addEventListener('input', () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(findShops, 350);
    });
    await findShops();
    sendButton = h('button.btn.lg.block', { disabled: !selectedShop, onclick: e => busy(e.currentTarget, async () => {
      error.textContent = '';
      /* check in order and send the person to the first thing that is missing */
      const fix = (step, el, msg) => { error.textContent = msg; goStep(step); setTimeout(() => { try { el.focus(); el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (x) { /* ignore */ } }, 80); };
      if (!selectedShop) { fix(1, search, t('Step 1: choose a partner shop.')); return; }
      if (!start.value || !end.value) { fix(2, start.value ? end : start, t('Step 2: pick when the meet-up starts and ends.')); return; }
      if (new Date(start.value) < new Date()) { fix(2, start, t('Step 2: the start time has already passed. Pick a later time.')); return; }
      if (new Date(end.value) <= new Date(start.value)) { fix(2, end, t('Step 2: the end time must be after the start time.')); return; }
      if (!String(topic.value || '').trim()) { fix(2, topic, t('Step 2: choose what you want to talk about.')); return; }
      try {
        const created = await api('chai/requests/', 'POST', {
          shop_code: selectedShop.shop_code,
          time_slot_start: new Date(start.value).toISOString(),
          time_slot_end: new Date(end.value).toISOString(),
          item: item.value, pay_type: pay.value, topic: topic.value, note: note.value
        });
        sessionStorage.chai_view = 'requests';
        const count = Number(created.invites_sent || 0);
        toast(count
          ? t('Request sent. The shop was notified and {n} customers were invited.', { n: count })
          : t('Request sent to the shop, but no customers met the 18+ age, verified-phone, recent-activity, matching-preference and shop-location requirements.'), !count);
        FX.go('chai');
      } catch (failure) { error.textContent = failure.message; }
    }) }, t('Send Chai Invite'));
    drawSummary();
    const preselect = new URLSearchParams((location.hash.split('?')[1] || '')).get('shop');
    if (preselect) {   // came from a shop page: that shop is already chosen
      api('shops/discover/').then(r => {
        const found = (r.shops || []).find(x => x.shop_code === preselect && x.chai_enabled);
        if (found) { chooseShop(found); goStep(2); }
      }).catch(() => {});
    }
    /* three short steps: shop (with the coin cost visible), details, review and send */
    const stepTitles = ['Shop', 'Details', 'Review'];
    const stepper = h('ol.chai-steps');
    const s1 = h('section.stack.chai-location-section', h('h2', t('Choose a shop')),
      h('div.row.wrap', nearby, browseAll),
      h('div.row.chai-shop-search', search, find), searchStatus, selected, nextBtn1, results);
    const timeError = h('p.err', { role: 'alert' });
    const s2 = h('section.stack.chai-details-section', h('h2', t('Meet-up details')),
      h('div.g2', field('Time slot starts', start), field('Time slot ends', end)),
      h('div.g2', field('Item', item), field('Pay type', pay)),
      h('div.g2', field('Topic', topic), field('Note (optional)', note)),
      h('p.small.muted', t('Your phone, photo and exact location are never shared with other customers.')), timeError,
      h('div.row', h('button.btn.ghost', { type: 'button', onclick: () => goStep(1) }, t('Back')),
        h('button.btn.grow', { type: 'button', onclick: () => {
          const a = new Date(start.value), b = new Date(end.value);
          if (!(a.getTime() > Date.now() - 60000) || !(b > a)) { timeError.textContent = t('Choose a future time slot. It must end after it starts.'); return; }
          timeError.textContent = ''; goStep(3);
        } }, t('Review'))));
    reviewHost = h('div.stack');
    const s3 = h('section.stack.chai-review-section', h('h2', t('Review and send')), reviewHost, costFull, error, sendButton,
      h('button.btn.ghost.block', { type: 'button', onclick: () => goStep(2) }, t('Back')));
    function drawReview() {
      const shop = selectedShop;
      if (!shop) { reviewHost.replaceChildren(); return; }
      const row = (k, v) => h('div.chai-sum-row', h('span', t(k)), h('b', v));
      reviewHost.replaceChildren(h('div.card.chai-sum',
        row('Shop', shop.name), row('When', FX.fmtDT(new Date(start.value).toISOString()) + ' – ' + new Date(end.value).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })),
        row('Item', t(item.options[item.selectedIndex].text)), row('Pay', t(pay.options[pay.selectedIndex].text)), row('Topic', t(topic.options[topic.selectedIndex].text))));
    }
    function goStep(n) {
      step = n;
      s1.hidden = n !== 1; s2.hidden = n !== 2; s3.hidden = n !== 3;
      stepper.replaceChildren(...stepTitles.map((label, i) => h('li' + (i + 1 === n ? '.on' : i + 1 < n ? '.done' : ''), h('span.chai-step-dot', i + 1 < n ? '✓' : String(i + 1)), h('b', t(label)))));
      if (n === 3) drawReview();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    goStep(1);
    return h('div.stack.l.chai-create-page',
      h('a.btn.ghost', { href: '#/chai' }, t('Back to Chai Invites')),
      h('div.chai-page-heading', h('div', h('h1', t('Plan a chai meet-up')),
        h('p.muted', t('Pick a partner shop. We invite a few nearby customers.')))),
      stepper, s1, s2, s3);
  }

  function chaiStatusLabel(status) {
    return t(({ open: 'Waiting for someone to accept', active: 'Matched', matched: 'Matched', completed: 'Meet-up confirmed',
      expired: 'Expired', cancelled: 'Cancelled', no_show: 'Meet-up not completed' })[status] || status);
  }

  function chaiMatchCard(entry) {
    const match = entry.match, request = entry.request;
    return h('div.card.stack.chai-match-card',
      h('div.row.between', h('div.grow', h('b', request.shop), h('div.small.muted', FX.fmtDT(request.time_slot_start))),
        pill(chaiStatusLabel(match.status), match.status === 'completed' ? 'ok' : match.status === 'active' ? 'warn' : '')),
      h('div.small', [t(request.item), t(request.topic), t(request.pay_type === 'treat' ? 'I will treat' : 'Split')].join(' · ')),
      h('a.btn.ghost', { href: '#/chai/' + match.id }, t(match.status === 'active' ? 'Open chat and confirm' : 'View meet-up')));
  }

  /* progress + badges + a one-tap way to bring a friend: the reason to keep coming back for chai */
  function chaiJourney(st) {
    if (!st) return null;
    const prev = [...st.badges].reverse().find(b => b.earned), next = st.badges.find(b => !b.earned);
    const pct = next ? ((st.meetups - (prev ? prev.need : 0)) / (next.need - (prev ? prev.need : 0))) * 100 : 100;
    const stat = (n, label) => h('div.chai-stat', h('b', String(n)), h('small', t(label)));
    const invite = h('button.btn.ghost', { type: 'button', onclick: async () => {
      const text = t('Join me for chai at a cafe on OFFLet. It is free!'), url = location.origin + '/app/';
      try { if (navigator.share) await navigator.share({ title: 'OFFLet Chai', text, url }); else { await navigator.clipboard.writeText(text + ' ' + url); toast(t('Link copied')); } } catch (e) { /* cancelled */ }
    } }, FX.ico('share'), t('Invite a friend'));
    return h('section.card.stack.chai-journey',
      h('div.row.between.wrap', h('div', h('small.muted', t('Your chai journey')), h('h3', st.badge ? t(st.badge) : t('Your first meet-up awaits'))),
        next ? h('span.pill', t('{n} more for {b}', { n: st.meetups_to_next, b: t(next.name) })) : h('span.pill.ok', t('Top badge'))),
      h('div.meter', h('i', { style: { width: Math.max(4, pct) + '%' } })),
      h('div.chai-stats', stat(st.meetups, 'Meet-ups'), stat(st.shops, 'Shops'), stat(st.friends, 'Friends'), stat(st.meetups_30d, 'This month')),
      st.first_invite_free ? h('p.small.chai-reward-note', t('Your first invite is free. After that, each invite costs the shop\'s coin fee, paid from your coins at that shop.')) : null,
      h('div.row.wrap', invite));
  }
  /* a small person row; tap to see their profile before you decide */
  function chaiPerson(p, onOpen) {
    const photo = p.photos && p.photos[0];
    const av = photo ? h('img.cp-av', { src: photo, alt: '' }) : h('span.cp-av.ph', (p.name || '?').slice(0, 1).toUpperCase());
    return h('button.cp-row', { type: 'button', onclick: onOpen, 'aria-label': t('View profile') }, av,
      h('span.grow', h('b', p.name + (p.age ? ', ' + p.age : '')),
        h('small', p.trusted ? '⭐ ' + t('Trusted chai regular') : p.meetups ? t('{n} meet-ups done', { n: p.meetups }) : t('New to Chai Invite'))),
      h('span.cp-go', t('View profile'), ' ›'));
  }
  /* the profile sheet: photos, age, bio, track record, and the decision buttons */
  function chaiProfileSheet(p, request, actions) {
    const photos = (p.photos || []);
    const gallery = photos.length
      ? h('div.cp-gallery', { tabindex: '0', 'aria-label': t('Photos') }, photos.map(u => h('img', { src: u, alt: t('Photo of {name}', { name: p.name }) })))
      : h('div.cp-gallery.none', h('span.cp-av.ph.big', (p.name || '?').slice(0, 1).toUpperCase()), h('small', t('No photo added yet')));
    const dots = photos.length > 1 ? h('div.cp-dots', photos.map((_, i) => h('i' + (i === 0 ? '.on' : '')))) : null;
    if (dots) gallery.addEventListener('scroll', () => {
      const i = Math.round(gallery.scrollLeft / gallery.clientWidth);
      [...dots.children].forEach((d, k) => d.classList.toggle('on', k === i));
    }, { passive: true });
    const m = modal(t('Before you accept'), h('div.stack.cp-sheet', gallery, dots,
      h('div.stack.s', h('h2', p.name + (p.age ? ', ' + p.age : '')),
        p.bio ? h('p', p.bio) : h('p.muted', t('No bio yet')),
        h('div.row.wrap.s', p.trusted ? pill(t('Trusted chai regular'), 'ok') : null,
          pill(p.meetups ? t('{n} meet-ups done', { n: p.meetups }) : t('First meet-up'), p.meetups ? 'info' : ''),
          pill(t('Member since {y}', { y: p.member_since }), ''))),
      request ? h('div.cp-plan', h('b', request.shop), h('div.small.muted', FX.fmtDT(request.time_slot_start)),
        h('div.small', [t(request.item), t(request.topic), t(request.pay_type === 'treat' ? 'I will treat' : 'Split')].join(' · ')),
        request.note ? h('p.small.muted', '“' + request.note + '”') : null) : null,
      h('p.small.muted.cp-safe', '🔒 ' + t('Their phone number and exact location stay private. You meet at a partner shop.')),
      actions ? actions(() => m.close()) : null), { cls: 'sheet' });
    return m;
  }
  R.chai = async function (args) {
    if (!S.user || !S.user.chai_enabled) return empty('Chai Invite is unavailable', 'This feature is turned off right now.');
    if (S.user.chai_suspended) return h('div.stack.l', h('h1', t('Chai Invites')),
      h('div.card.stack', h('h2', t('Access paused')),
        h('p.banner.red', t('Your Chai Invite access is paused while reports are reviewed.')),
        h('p.muted', t('You can still use the rest of OFFLet. Contact support if you think this is a mistake.')),
        h('a.btn.ghost', { href: '/contact/' }, t('Contact support'))));
    if (!S.user.dob || !S.user.phone_verified) return h('div.stack.l', h('h1', t('Chai Invites')),
      h('div.card.stack', h('h2', t('Finish your Chai profile')),
        h('p.muted', t('Add your date of birth and verify your phone before creating or accepting invites.')),
        h('a.btn', { href: '#/account' }, t('Complete verification'))));
    const raw = args && args[0] ? args[0] : '';
    if (raw.split('?')[0] === 'new') return chaiRequestForm();
    if (raw) {
      const matchId = Number(raw.split('?')[0]);
      if (Number.isInteger(matchId) && matchId > 0) return chaiMatchPage(matchId);
    }
    const [incoming, ownRequests, matches, journey] = await Promise.all([
      api('chai/invites/'), api('chai/requests/'), api('chai/matches/'), api('chai/stats/').catch(() => null)
    ]);
    const inviteCards = incoming.map(entry => {
      const request = entry.request, who = entry.from;
      const accept = e => busy(e.currentTarget, async () => {
        const result = await api('chai/requests/' + request.id + '/accept/', 'POST', {});
        FX.go('chai/' + result.id);
      });
      const decline = e => busy(e.currentTarget, async () => {
        await api('chai/requests/' + request.id + '/decline/', 'POST', {});
        await FX.render(true);
      });
      const openProfile = () => chaiProfileSheet(who, request, () => h('div.row.wrap',
        h('button.btn.grow', { onclick: accept }, t('Accept')), h('button.btn.ghost', { onclick: decline }, t('Decline'))));
      return h('div.card.stack.chai-invite-card',
        h('div.row.between', h('div.grow', h('b', request.shop), h('div.small.muted', FX.fmtDT(request.time_slot_start))),
          pill(t('New invite'), 'info')),
        who ? chaiPerson(who, openProfile) : null,
        h('div.small', [t(request.item), t(request.topic), t(request.pay_type === 'treat' ? 'I will treat' : 'Split')].join(' · ')),
        h('p.small.chai-reward-note', t('Free to join. Scan the shop counter code together when you meet.')),
        request.note ? h('p.small.muted', request.note) : null,
        h('div.row.wrap',
          h('button.btn', { onclick: who ? openProfile : accept }, t(who ? 'View profile and accept' : 'Accept')),
          h('button.btn.ghost', { onclick: decline }, t('Decline'))));
    });
    const waiting = ownRequests.filter(row => row.status === 'open').map(row => {
      const canWiden = Date.now() >= new Date(row.created_at).getTime() + 5 * 60000;
      return h('div.card.stack.chai-request-card', h('div.row.between', h('div.grow', h('b', row.shop), h('div.small.muted', FX.fmtDT(row.time_slot_start))),
        pill(chaiStatusLabel(row.status), 'warn')),
        h('div.small', [t(row.item), t(row.topic), t(row.pay_type === 'treat' ? 'I will treat' : 'Split')].join(' · ')),
        row.coins_held ? h('p.small.chai-escrow-note', row.coins_refunded
          ? t('{n} coins refunded', { n: row.coin_cost })
          : t('{n} coins held until a match is accepted or the request is cancelled.', { n: row.coin_cost })) : null,
        row.invites_sent > 0
          ? h('p.small.muted', t('{n} eligible customers invited. The shop was notified.', { n: row.invites_sent }))
          : h('p.banner.warn.chai-no-recipients', t('No eligible customers were invited yet. The shop was notified. Invitees need an 18+ date of birth, verified phone, recent app activity, compatible preferences and no active Chai match; shop location can limit nearby matching.')),
        h('div.row.wrap',
          canWiden && !row.match_anyone ? h('button.btn.ghost', { onclick: async e => busy(e.currentTarget, async () => {
            await api('chai/requests/' + row.id + '/widen/', 'POST', {});
            toast(t('Your invite is now open to anyone who matches their own preferences.'));
            await FX.render(true);
          }) }, t('Match with anyone')) : null,
          h('button.btn.ghost', { onclick: async e => busy(e.currentTarget, async () => {
            await api('chai/requests/' + row.id + '/cancel/', 'POST', {});
            await FX.render(true);
          }) }, t('Cancel'))));
    });
    const matchCards = matches.map(chaiMatchCard);
    const views = {
      invites: inviteCards.length ? h('div.stack', inviteCards) : empty('No invitations yet', 'Invites from partner shops will appear here.'),
      meetups: matchCards.length ? h('div.stack', matchCards) : empty('No meet-ups yet', 'Accept an invite or start one from a partner shop.'),
      requests: waiting.length ? h('div.stack', waiting) : h('div.stack', empty('No open requests', 'Choose a nearby partner shop or search your city to start a meet-up.'),
        h('a.btn', { href: '#/chai/new' }, t('Create a Chai Invite')))
    };
    const categories = [
      ['invites', 'Invites', incoming.length],
      ['meetups', 'Meet-ups', matches.length],
      ['requests', 'Requests', waiting.length]
    ];
    let active = sessionStorage.chai_view || (incoming.length ? 'invites' : matches.length ? 'meetups' : 'requests');
    if (!views[active]) active = 'invites';
    const tabBar = h('div.seg.chai-tabs', { role: 'tablist', 'aria-label': t('Chai Invite sections') });
    const content = h('div.chai-view');
    const draw = () => {
      sessionStorage.chai_view = active;
      tabBar.replaceChildren(...categories.map(([key, label, count]) => h('button', {
        type: 'button', role: 'tab', 'aria-selected': String(active === key),
        onclick: () => { active = key; draw(); }
      }, t(label), h('span.chai-tab-count', count))));
      content.replaceChildren(views[active]);
    };
    draw();
    return h('div.stack.l.chai-page',
      h('div.chai-page-heading', h('div', h('h1', t('Chai Invites')),
        h('p.muted', t('Meet at a partner shop. Your phone and exact location stay private.'))),
        h('a.btn', { href: '#/chai/new' }, t('Create a Chai Invite'))),
      chaiJourney(journey), tabBar, content);
  };

  async function chaiMatchPage(matchId) {
    const allMatches = await api('chai/matches/');
    const entry = allMatches.find(row => row.match.id === matchId);
    if (!entry) return empty('Meet-up not found', 'This meet-up is not available to your account.');
    const { match, request } = entry;
    let chat;
    if (match.chat_open) {
      try { chat = await api('chai/matches/' + matchId + '/messages/'); } catch { chat = null; }
    }
    if (chat) return chaiChat(matchId, match, request, chat);
    const controls = [];
    if (match.status === 'completed' && !match.friends) controls.push(h('button.btn', { onclick: async e => busy(e.currentTarget, async () => {
      const result = await api('chai/matches/' + matchId + '/friend/', 'POST', {});
      toast(t(result.friends ? 'You are both friends. Chat is open again.' : 'Friend request sent. Chat opens when they accept too.'));
      await FX.render(true);
    }) }, t(match.friend_requested ? 'Accept friend request' : 'Add as friend')));
    return h('div.stack.l', h('a.btn.ghost', { href: '#/chai' }, t('Back to Chai Invites')),
      h('div.card.stack.chai-status', h('div.row.between', h('div.grow', h('h1', t('Meet-up status')), h('div.muted', request.shop)),
        pill(chaiStatusLabel(match.status), match.status === 'completed' ? 'ok' : match.status === 'active' ? 'warn' : '')),
        match.other_user ? (match.other_user.profile ? chaiPerson(match.other_user.profile, () => chaiProfileSheet(match.other_user.profile, null, null))
          : h('div.row.chai-person', h('span.chai-avatar', match.other_user.avatar), h('b', match.other_user.name),
          match.other_user.trusted ? pill(t('Trusted chai regular'), 'ok') : null)) : null,
        h('div.small', [t(request.item), t(request.topic), t(request.pay_type === 'treat' ? 'I will treat' : 'Split')].join(' · ')),
        match.status === 'active' ? h('div.stack', h('p.muted', t('Meet at the shop during your agreed time slot. Each person scans the shop counter QR to confirm.')),
          h('div.row.wrap', pill(match.requester_scanned ? t('Requester scanned') : t('Requester has not scanned'), match.requester_scanned ? 'ok' : 'warn'),
            pill(match.accepter_scanned ? t('Guest scanned') : t('Guest has not scanned'), match.accepter_scanned ? 'ok' : 'warn')),
          chaiScanControl(matchId, request.shop_code)) : null,
        match.status === 'completed' ? h('p.banner.green', t('Both scans confirmed. Bonus coins were added to both shop wallets.')) : null,
        controls));
  }

  function chaiScanControl(matchId, shopCode) {
    const counterCode = inp({ inputmode: 'numeric', maxlength: 6, autocomplete: 'one-time-code', ph: '6-digit counter QR code' });
    const fromQr = new URLSearchParams(location.search).get('c');
    if (fromQr && /^\d{6}$/.test(fromQr)) counterCode.value = fromQr;
    const status = h('p.small.muted');
    return h('div.stack.chai-scan', field('Shop counter code', counterCode), status,
      h('button.btn', { onclick: async e => busy(e.currentTarget, async () => {
        const result = await api('chai/matches/' + matchId + '/scan/', 'POST', { counter_code: counterCode.value.trim() });
        status.textContent = t(result.status === 'completed' ? 'Meet-up confirmed. Coins added.' : 'Scan confirmed. Waiting for the other person.');
        await FX.render(true);
      }) }, t('Confirm shop scan')));
  }

  function chaiChat(matchId, match, request, initial) {
    const history = h('div.chai-messages', { 'aria-live': 'polite' });
    const message = h('textarea', { maxlength: 200, rows: 2, placeholder: t('Write a short message') });
    const drawMessages = rows => history.replaceChildren(...rows.map(row => h('div.chai-message' + (row.sender_id === S.user.id ? '.mine' : ''),
      h('p', row.body), h('small', FX.fmtDT(row.created_at)))));
    drawMessages(initial.messages);
    const update = async () => {
      if (!document.body.contains(history)) { clearInterval(polling); return; }
      try { const latest = await api('chai/matches/' + matchId + '/messages/'); drawMessages(latest.messages); }
      catch { clearInterval(polling); }
    };
    const polling = setInterval(update, 5000);
    const send = async body => {
      const cleanBody = (body || message.value).trim();
      if (!cleanBody) return;
      await api('chai/matches/' + matchId + '/messages/', 'POST', { body: cleanBody });
      message.value = '';
      await update();
    };
    const reportReason = h('textarea', { maxlength: 200, rows: 2, placeholder: t('Short reason for report') });
    return h('div.stack.l', h('a.btn.ghost', { href: '#/chai' }, t('Back to Chai Invites')),
      h('div.card.stack.chai-chat', h('div.row.between', h('div.row.chai-person', h('span.chai-avatar', match.other_user.avatar), h('div', h('b', match.other_user.name), h('div.small.muted', request.shop)),
        match.other_user.trusted ? pill(t('Trusted chai regular'), 'ok') : null),
        h('div.row',
          h('button.btn.ghost.sm', { onclick: async () => {
            if (await FX.confirmBox(t('Block this person? You will no longer be matched or chat.'), t('Block'), true)) {
              await api('chai/matches/' + matchId + '/block/', 'POST', {});
              FX.go('chai');
            }
          } }, t('Block')),
          h('button.btn.ghost.sm', { onclick: () => modal(t('Report this person'), h('div.stack', field('Reason', reportReason), h('button.btn.danger', { onclick: async e => busy(e.currentTarget, async () => {
            await api('chai/matches/' + matchId + '/report/', 'POST', { reason: reportReason.value });
            toast(t('Report sent for review.'));
            await FX.render(true);
          }) }, t('Send report')))) }, t('Report')))),
        h('div.small.muted', [t(request.item), t(request.topic), t(request.pay_type === 'treat' ? 'I will treat' : 'Split')].join(' · ')),
        history,
        h('div.row.wrap.chai-quick', initial.quick_messages.map(text => h('button.btn.ghost.sm', { type: 'button', onclick: async () => send(text) }, t(text)))),
        h('div.row.wrap', message, h('button.btn', { onclick: async e => busy(e.currentTarget, async () => send()) }, t('Send'))),
        h('a.btn.ghost', { href: '#/chai/' + matchId }, t('Meet-up status'))));
  }

  /* ---------- booking ---------- */
  function bookTab(biz, me) {
    const svc = sel(biz.services.map(s => [s.id, s.name + ' (' + FX.rupee(s.price) + ', ' + s.duration_min + ' min)']), biz.services[0].id);
    const d = new Date(Date.now() + 36e5); d.setMinutes(0, 0, 0);
    const iso = new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
    const when = inp({ type: 'datetime-local', value: iso, min: iso }), note = inp({ maxlength: 200, ph: 'Note for the shop (optional)' });
    const bookingError = h('div.err', { role: 'alert' });
    when.addEventListener('input', () => { when.setCustomValidity(''); bookingError.textContent = ''; });
    const mine = me.bookings.filter(b => ['requested', 'confirmed'].includes(b.status));
    return h('div.stack', h('div.card.stack', h('h3', t('Book a service')), field('Service', svc), field('Date and time', when), field('Note', note),
      bookingError,
      h('button.btn.lg', { onclick: e => busy(e.target, async () => {
        const startsAt = new Date(when.value);
        if (!when.value || !Number.isFinite(startsAt.getTime()) || startsAt <= new Date()) {
          bookingError.textContent = t('Choose a valid future date and time.');
          when.setCustomValidity(bookingError.textContent);
          when.reportValidity();
          return;
        }
        bookingError.textContent = '';
        when.setCustomValidity('');
        await api('b/' + biz.shop_code + '/bookings/', 'POST', { service: svc.value, starts_at: startsAt.toISOString(), note: note.value });
        toast(t('Booking requested. The shop will confirm.'));
        FX.start(true);
      }) }, t('Request booking'))),
      mine.length ? h('div.card', h('h3', t('Upcoming')), mine.map(bookingRow)) : null);
  }
  const bookingRow = b => h('div.li', h('div.grow', h('b', b.service_name), h('div.small.muted', FX.fmtDT(b.starts_at) + (b.shop ? ' · ' + b.shop : ''))),
    pill(t(b.status.replace('_', ' ')), b.status === 'confirmed' ? 'ok' : b.status === 'requested' ? 'warn' : b.status === 'completed' ? 'info' : 'bad'),
    ['requested', 'confirmed'].includes(b.status) ? h('button.btn.ghost.sm', { onclick: async () => { if (await FX.confirmBox(t('Cancel this booking?'), t('Cancel booking'), true)) { await api('bookings/' + b.id + '/action/', 'POST', { action: 'cancel' }); FX.render(true); FX.start(true); } } }, t('Cancel')) : null,
    b.status === 'completed' && !b.rated ? h('button.btn.ghost.sm', { onclick: () => rateModal({ booking: b.id }) }, '★ ' + t('Rate')) : null);
  R.bookings = async function () {
    const list = await api('me/bookings/');
    return h('div.stack.l', h('h1', t('My bookings')), h('div.card', list.length ? list.map(bookingRow) : empty('No bookings yet', 'Open a shop that takes bookings to book a service.')));
  };
})(window.FX);
