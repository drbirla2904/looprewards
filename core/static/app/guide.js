/* "How OFFLet works": a short visual guide for every role. One numbered flow (a real sequence), then expandable feature rows.
   Content is plain data below, so it is easy to edit. Opened from Account > Help and the home card. */
(function (FX) {
  'use strict';
  const { h, ico } = FX;
  const t = FX.t;

  /* flow = ordered steps; features = [icon, title, one line, [how it works...], route]; faq = [question, answer] */
  const GUIDE = {
    customer: {
      title: 'How OFFLet works', sub: 'Collect rewards at the shops you love.', icon: 'gift',
      flow: [['qr', 'Scan', 'Scan a shop QR to join. No forms.'], ['card', 'Visit', 'Pay at the shop. They confirm your visit.'], ['star', 'Earn', 'Stamps, spend progress and coins grow.'], ['gift', 'Redeem', 'Show your reward code at the counter.']],
      features: [
        ['home', 'Your shops', 'Every shop card in one place.', ['Each shop shows stamps, spend progress and your next gift.', 'Tap a shop to see its offers, rating and rewards.'], ''],
        ['gift', 'Rewards', 'See what is ready to use.', ['Ready rewards appear when you reach the goal.', 'Open one and show the code at the counter.', 'Coins can be spent on rewards too.'], 'rewards'],
        ['mega', 'Local offers', 'Deals from shops near you.', ['Like or save offers you want.', 'Filter by Following, Near me or Ending soon.', 'Quick Sell deals are short and discounted.'], 'offers'],
        ['mark', 'Saved offers', 'Keep deals for later.', ['Tap the bookmark on any offer.', 'We remind you before it ends.'], 'saved'],
        ['image', 'Posts and reels', 'Make a post for a shop.', ['Open a shop and tap the camera.', 'Take a photo or a reel up to 90 seconds. Add text and filters.', 'The shop reviews it and may reward you with coins.'], 'myposts'],
        ['chai', 'Chai Invite', 'Meet a friend at a partner café.', ['Finish your profile first.', 'Pick a café and invite a friend.', 'You pay the café a few coins. Nothing else.'], 'chai']],
      faq: [['Is OFFLet free for me?', 'Yes. Customers never pay OFFLet.'], ['Where do I get help?', 'Account, then Help.']]
    },
    owner: {
      title: 'How OFFLet works', sub: 'Bring customers back, one visit at a time.', icon: 'home',
      flow: [['home', 'Set up', 'Add your shop name, logo and details.'], ['gift', 'Add a reward', 'Pick a starter reward in one tap.'], ['qr', 'Print your QR', 'Put the QR card at the counter.'], ['check', 'Approve visits', 'Customers scan. You approve the purchase.'], ['chart', 'Grow', 'Offers, Quick Sell, spin and customer posts.']],
      features: [
        ['home', 'Today', 'Your daily home.', ['Approve or decline purchases.', 'See bookings, redemptions and customer posts waiting.'], ''],
        ['users', 'Customers', 'Who visits and how often.', ['See each customer, their stamps and visits.'], 'customers'],
        ['gift', 'Rewards', 'What customers earn.', ['Stamp cards, spend goals and coin rewards.', 'Quick add a starter reward in one tap.', 'Redeem a customer code when they claim.'], 'rewards'],
        ['mega', 'Offers', 'Promote a deal.', ['Create an offer. Customers nearby see it in Local offers.'], 'campaigns'],
        ['image', 'Quick Sell', 'Clear stock fast.', ['Post a discounted item with a photo.', 'It shows to customers as a short, timed deal.'], 'posts'],
        ['image', 'Customer posts', 'Free content from customers.', ['Customers send photos and reels from your shop.', 'You approve, edit the caption and give coins.', 'Connect Instagram to post approved ones with one tap.'], 'ugc'],
        ['pie', 'Spin & Win', 'A fun bonus for visits.', ['Turn on spin and set the prizes.'], 'spin'],
        ['qr', 'QR card', 'Your shop sign.', ['Download, print or share your QR card.'], 'qr'],
        ['chart', 'Insights', 'See what works.', ['Visits, rewards and offers over time.'], 'insights'],
        ['share', 'Refer and earn', 'Invite other shops.', ['Share your link. Earn when they subscribe.'], 'refer'],
        ['card', 'Billing', 'Your plan.', ['Start with a free trial, then pick a plan.'], 'billing']],
      faq: [['What does it cost?', 'A free trial first. Then a simple monthly or yearly plan.'], ['Do customers need to pay?', 'No. Customers use OFFLet free.']]
    },
    staff: {
      title: 'How OFFLet works', sub: 'Help customers at the counter.', icon: 'check',
      flow: [['check', 'Open the queue', 'New purchases show up here.'], ['users', 'Check', 'Match the customer and the bill.'], ['gift', 'Approve or redeem', 'Approve the visit, or redeem a reward code.']],
      features: [
        ['check', 'Queue', 'Purchases waiting for you.', ['Approve or decline each one.'], ''],
        ['cal', 'Bookings', 'Customer bookings.', ['See today and upcoming bookings.'], 'bookings'],
        ['scan', 'Counter code', 'A code for customers.', ['Show it so customers can add a visit.'], 'counter']],
      faq: [['Something looks wrong?', 'Decline it and tell the owner.']]
    },
    vendor: {
      title: 'How OFFLet works', sub: 'Earn by bringing shops to OFFLet.', icon: 'share',
      flow: [['user', 'Apply', 'Add your PAN and UPI ID once.'], ['share', 'Share', 'Send your link or onboard a shop.'], ['card', 'Shop subscribes', 'The shop starts a paid plan.'], ['star', 'Earn', 'Commission appears in Earnings.']],
      features: [
        ['home', 'Dashboard', 'Your shops and totals.', ['See shops you brought and their status.'], ''],
        ['mega', 'Marketing kit', 'Ready to share.', ['Posters, messages and your referral link.'], 'kit'],
        ['card', 'Earnings', 'Your commission.', ['See statements and payouts.'], 'statements']],
      faq: [['When do I get paid?', 'See Earnings for each statement.']]
    }
  };

  const seen = () => { try { return localStorage.getItem('ol_guide_seen') === '1'; } catch (e) { return false; } };
  const markSeen = () => { try { localStorage.setItem('ol_guide_seen', '1'); } catch (e) { /* ignore */ } };

  /* a small card on the home screens, until the person has opened the guide once */
  FX.guideNudge = function () {
    if (seen()) return null;
    return h('a.guide-nudge', { href: '#/guide' }, h('span.guide-nudge-ico', ico('help')),
      h('span.grow', h('b', t('New here?')), h('small', t('See how OFFLet works'))), h('span.guide-nudge-go', ico('chev')));
  };

  function page(role) {
    const G = GUIDE[role];
    markSeen();
    const flow = h('ol.guide-flow', G.flow.map((s, i) => h('li.guide-step', h('span.guide-dot', String(i + 1)),
      h('div.guide-step-body', h('b', t(s[1])), h('p', t(s[2]))), h('span.guide-step-ico', ico(s[0])))));
    const features = h('div.guide-list', G.features.map(f => h('details.guide-item',
      h('summary', h('span.guide-ico', ico(f[0])), h('span.grow', h('b', t(f[1])), h('small', t(f[2]))), h('span.guide-chev', ico('chev'))),
      h('div.guide-more', h('ul', f[3].map(x => h('li', t(x)))),
        f[4] !== undefined && f[4] !== '' ? h('a.btn.sm', { href: '#/' + f[4] }, t('Open ' + f[1])) : null))));
    const faq = h('div.guide-list', G.faq.map(q => h('details.guide-item.plain', h('summary', h('span.grow', h('b', t(q[0]))), h('span.guide-chev', ico('chev'))), h('div.guide-more', h('p', t(q[1]))))));
    return h('div.stack.l.guide', h('div.guide-hero', h('span.guide-hero-ico', ico(G.icon)), h('div', h('h1', t(G.title)), h('p', t(G.sub)))),
      h('section', h('h2', t('The flow')), flow),
      h('section', h('h2', t('Features')), features),
      h('section', h('h2', t('Good to know')), faq),
      h('a.btn.ghost.block', { href: '/how-it-works/', target: '_blank', rel: 'noopener' }, t('Open the full guide')));
  }

  ['customer', 'owner', 'staff', 'vendor'].forEach(role => { FX.routes[role].guide = async function () { return page(role); }; });
})(window.FX);
