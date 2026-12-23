// Kohtaamo – selainsovellus (ei kehyksiä)
'use strict';

const $app = document.getElementById('app');
const S = { me: null, config: {}, deck: [], matches: [], likes: [], es: null, chatId: null, chatMsgs: [] };

// ---------- apurit ----------
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const bg = (url) => `background-image:url('${esc(url).replace(/'/g, '%27')}')`;
const LOOKING = { ystavia: '👋 Ystäviä', treffit: '🥂 Treffejä', suhde: '💞 Suhdetta', seuraa: '🔥 Seuraa' };
const GENDER = { mies: 'Mies', nainen: 'Nainen', muu: 'Muu' };

async function api(path, opts = {}) {
  const init = { method: opts.method || 'GET', headers: {}, credentials: 'same-origin' };
  if (opts.body instanceof FormData) init.body = opts.body;
  else if (opts.body !== undefined) { init.body = JSON.stringify(opts.body); init.headers['Content-Type'] = 'application/json'; }
  const res = await fetch(path, init);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && !path.startsWith('/api/auth')) { S.me = null; route(); throw new Error('Kirjaudu sisään'); }
  if (!res.ok) throw new Error(data.error || 'Jokin meni vikaan');
  return data;
}
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2600);
}
function timeAgo(iso) {
  if (!iso) return '';
  const d = new Date(iso.replace(' ', 'T') + 'Z'), s = (Date.now() - d) / 1000;
  if (s < 60) return 'nyt';
  if (s < 3600) return Math.floor(s / 60) + ' min';
  if (s < 86400) return Math.floor(s / 3600) + ' h';
  return d.toLocaleDateString('fi-FI', { day: 'numeric', month: 'numeric' });
}
const clock = (iso) => new Date(iso.replace(' ', 'T') + 'Z').toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit' });
const distTxt = (p) => (p.distance_km == null ? '' : `📍 ${p.distance_km} km`);
const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };

// ---------- reititys ----------
window.addEventListener('hashchange', route);
async function boot() {
  S.config = await api('/api/config').catch(() => ({}));
  try { S.me = (await api('/api/me')).user; } catch { S.me = null; }
  route();
}
function route() {
  if (!S.me) { closeEvents(); return renderAuth(); }
  openEvents();
  if (!S.me.complete) return renderOnboarding();
  const [, tab, id] = (location.hash || '#/selaa').split('/');
  S.chatId = null;
  if (tab === 'viestit' && id) return renderChat(Number(id));
  ({ selaa: renderSwipe, lahella: renderNearby, tykkaykset: renderLikes, viestit: renderMatches, profiili: renderProfile }[tab] || renderSwipe)();
}

function nav(active) {
  const unread = S.matches.reduce((n, m) => n + (m.unread || 0), 0);
  const tabs = [['selaa', '🔥', 'Selaa'], ['lahella', '📍', 'Lähellä'], ['tykkaykset', '💛', 'Tykkäykset', S.likes.length], ['viestit', '💬', 'Viestit', unread], ['profiili', '👤', 'Profiili']];
  return `<nav class="tabs">${tabs.map(([k, ic, label, b]) => `<button class="${k === active ? 'on' : ''}" onclick="go('#/${k}')"><span class="ic">${ic}</span>${label}${b ? `<span class="badge">${b > 99 ? '99+' : b}</span>` : ''}</button>`).join('')}</nav>`;
}
async function refreshCounts() {
  try {
    const [m, l] = await Promise.all([api('/api/matches'), api('/api/likes')]);
    S.matches = m.matches; S.likes = l.profiles;
    const n = document.querySelector('nav.tabs');
    if (n) n.outerHTML = nav(location.hash.split('/')[1] || 'selaa');
  } catch {}
}

// ---------- reaaliaikaiset tapahtumat ----------
function openEvents() {
  if (S.es) return;
  S.es = new EventSource('/api/events');
  S.es.addEventListener('message', (e) => {
    const { match_id, message } = JSON.parse(e.data);
    if (S.chatId === match_id) { appendMsg(message); api(`/api/matches/${match_id}/messages?after=${message.id - 1}`).catch(() => {}); }
    else { toast('💬 Uusi viesti'); }
    refreshCounts().then(() => { if (location.hash === '#/viestit') renderMatches(); });
  });
  S.es.addEventListener('match', (e) => { const d = JSON.parse(e.data); showMatch(d.user, d.match_id); refreshCounts(); });
  S.es.addEventListener('unmatch', (e) => { const d = JSON.parse(e.data); if (S.chatId === d.match_id) { toast('Keskustelu päättyi'); go('#/viestit'); } refreshCounts(); });
}
function closeEvents() { S.es?.close(); S.es = null; }

// ---------- kirjautuminen ----------
function renderAuth(mode = 'login') {
  $app.innerHTML = `
  <div class="auth">
    <div class="auth-hero">
      <div class="logo"><span>💞</span> Kohtaamo</div>
      <p>Tutustu uusiin ihmisiin lähelläsi</p>
    </div>
    <div class="auth-card">
      ${S.config.googleClientId ? '<div id="googleBtn"></div>' : '<div class="google-off">Google-kirjautuminen otetaan käyttöön asettamalla <code>GOOGLE_CLIENT_ID</code> palvelimelle.</div>'}
      <div class="divider">tai</div>
      <div class="seg" style="margin-bottom:16px">
        <button class="${mode === 'login' ? 'on' : ''}" onclick="renderAuth('login')">Kirjaudu</button>
        <button class="${mode === 'register' ? 'on' : ''}" onclick="renderAuth('register')">Luo tili</button>
      </div>
      <form id="authForm" novalidate>
        ${mode === 'login' ? `
          <label class="field"><span>Sähköposti tai käyttäjätunnus</span><input class="input" name="identifier" autocomplete="username" required></label>
          <label class="field"><span>Salasana</span><input class="input" type="password" name="password" autocomplete="current-password" required></label>
        ` : `
          <label class="field"><span>Etunimi</span><input class="input" name="name" autocomplete="given-name" maxlength="50" required></label>
          <label class="field"><span>Sähköposti</span><input class="input" type="email" name="email" autocomplete="email" placeholder="nimi@esimerkki.fi"></label>
          <label class="field"><span>Käyttäjätunnus (valinnainen, jos annoit sähköpostin)</span><input class="input" name="username" autocomplete="username" placeholder="esim. aurinko_88"></label>
          <label class="field"><span>Salasana (vähintään 8 merkkiä)</span><input class="input" type="password" name="password" autocomplete="new-password" minlength="8" required></label>
        `}
        <div class="error" id="authErr"></div>
        <button class="btn" type="submit">${mode === 'login' ? 'Kirjaudu sisään' : 'Luo tili'}</button>
      </form>
      <div class="legal">Jatkamalla vahvistat olevasi vähintään 18-vuotias.</div>
    </div>
  </div>`;
  document.getElementById('authForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true;
    try {
      S.me = (await api(mode === 'login' ? '/api/auth/login' : '/api/auth/register', { method: 'POST', body: f })).user;
      location.hash = '#/selaa'; route();
    } catch (err) { document.getElementById('authErr').textContent = err.message; btn.disabled = false; }
  };
  mountGoogle();
}
function mountGoogle() {
  const id = S.config.googleClientId;
  if (!id) return;
  const init = () => {
    google.accounts.id.initialize({
      client_id: id,
      callback: async ({ credential }) => {
        try { S.me = (await api('/api/auth/google', { method: 'POST', body: { credential } })).user; location.hash = '#/selaa'; route(); }
        catch (err) { toast(err.message); }
      },
    });
    const el = document.getElementById('googleBtn');
    if (el) google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', locale: 'fi', width: 300 });
  };
  if (window.google?.accounts) return init();
  const s = document.createElement('script');
  s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = init;
  document.head.appendChild(s);
}

// ---------- profiilin luonti ----------
function profileFields(u) {
  const max = new Date(); max.setFullYear(max.getFullYear() - 18);
  return `
    <label class="field"><span>Etunimi</span><input class="input" name="name" value="${esc(u.name)}" maxlength="50" required></label>
    <label class="field"><span>Syntymäaika</span><input class="input" type="date" name="birthdate" value="${esc(u.birthdate || '')}" max="${max.toISOString().slice(0, 10)}" required></label>
    <div class="row">
      <label class="field"><span>Olen</span><select class="input" name="gender">${['', 'mies', 'nainen', 'muu'].map((g) => `<option value="${g}" ${u.gender === g ? 'selected' : ''}>${g ? GENDER[g] : 'Valitse…'}</option>`).join('')}</select></label>
      <label class="field"><span>Näytä minulle</span><select class="input" name="interested_in">${[['kaikki', 'Kaikki'], ['naiset', 'Naiset'], ['miehet', 'Miehet']].map(([v, l]) => `<option value="${v}" ${u.interested_in === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    </div>
    <label class="field"><span>Etsin</span><select class="input" name="looking_for">${Object.entries(LOOKING).map(([v, l]) => `<option value="${v}" ${u.looking_for === v ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    <label class="field"><span>Kerro itsestäsi</span><textarea class="input" name="bio" maxlength="500" placeholder="Mitä tykkäät tehdä? Mikä saa sinut nauramaan?">${esc(u.bio)}</textarea></label>
    <label class="field"><span>Kiinnostuksen kohteet (pilkulla eroteltuna)</span><input class="input" name="interests" value="${esc((u.interests || []).join(', '))}" placeholder="kahvi, jooga, lautapelit"></label>`;
}
function readProfileForm(form) {
  const f = Object.fromEntries(new FormData(form));
  f.interests = (f.interests || '').split(',').map((s) => s.trim()).filter(Boolean);
  return f;
}
function getLocation() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition((p) => resolve({ lat: +p.coords.latitude.toFixed(3), lng: +p.coords.longitude.toFixed(3) }), () => resolve(null), { timeout: 8000 });
  });
}
function renderOnboarding() {
  $app.innerHTML = `
  <div class="screen" style="padding-bottom:30px">
    <div class="topbar"><h1>Luo profiilisi ✨</h1><button class="iconbtn" title="Kirjaudu ulos" onclick="logout()">⎋</button></div>
    <p class="muted" style="margin-top:0">Muutama tieto, niin löydämme sinulle sopivia ihmisiä.</p>
    <form id="ob" class="panel">
      ${profileFields(S.me)}
      <div class="error" id="obErr"></div>
      <button class="btn" type="submit">Jatka</button>
    </form>
  </div>`;
  document.getElementById('ob').onsubmit = async (e) => {
    e.preventDefault();
    const body = readProfileForm(e.target);
    if (!body.name || !body.birthdate || !body.gender) { document.getElementById('obErr').textContent = 'Täytä nimi, syntymäaika ja sukupuoli'; return; }
    const loc = await getLocation();
    if (loc) Object.assign(body, loc);
    else if (S.me.lat == null) { Object.assign(body, { lat: 60.17, lng: 24.94 }); toast('Sijaintia ei saatu – käytetään Helsinkiä. Voit päivittää sen profiilissa.'); }
    try { S.me = (await api('/api/me', { method: 'PUT', body })).user; location.hash = '#/selaa'; route(); }
    catch (err) { document.getElementById('obErr').textContent = err.message; }
  };
}

// ---------- selaa (swipe) ----------
async function renderSwipe() {
  $app.innerHTML = `
  <div class="screen">
    <div class="topbar"><h1 class="brand">💞 Kohtaamo</h1><button class="iconbtn" title="Hakuasetukset" onclick="go('#/profiili')">⚙️</button></div>
    <div class="deck" id="deck"><div class="empty"><div class="pulse">💞</div>Etsitään ihmisiä lähelläsi…</div></div>
    <div class="actions" id="actions" hidden>
      <button class="act big nope" title="Ohita" onclick="swipeTop('pass')">✕</button>
      <button class="act mid super" title="Supertykkäys" onclick="swipeTop('superlike')">★</button>
      <button class="act big like" title="Tykkää" onclick="swipeTop('like')">♥</button>
    </div>
  </div>${nav('selaa')}`;
  refreshCounts();
  try { S.deck = (await api('/api/discover')).profiles; } catch { return; }
  drawDeck();
}
function cardHtml(p, i) {
  const pi = p._pi || 0;
  return `<div class="card" data-id="${p.id}" style="${bg(p.photos[pi])};z-index:${100 - i}">
    ${p.photos.length > 1 ? `<div class="bars">${p.photos.map((_, k) => `<i class="${k === pi ? 'on' : ''}"></i>`).join('')}</div>` : ''}
    <div class="tapzone l" data-dir="-1"></div><div class="tapzone r" data-dir="1"></div>
    <div class="shade"></div>
    <div class="stamp like">TYKKÄÄ</div><div class="stamp nope">OHITA</div><div class="stamp super">SUPER</div>
    <div class="info">
      <h2>${esc(p.name)} <small>${p.age ?? ''}</small></h2>
      <div class="meta">${p.online ? '<span><span class="dot"></span> Paikalla</span>' : ''}<span>${distTxt(p)}</span><span>${LOOKING[p.looking_for] || ''}</span></div>
      ${p.bio ? `<div class="bio">${esc(p.bio)}</div>` : ''}
      <div class="chips" style="margin-top:8px">${p.interests.slice(0, 4).map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</div>
    </div>
    <button class="more" title="Näytä profiili" data-open="${p.id}">ⓘ</button>
  </div>`;
}
function drawDeck() {
  const deck = document.getElementById('deck');
  if (!deck) return;
  const acts = document.getElementById('actions');
  if (!S.deck.length) {
    deck.innerHTML = `<div class="empty"><div class="big">🌍</div><h3>Ei enempää ihmisiä juuri nyt</h3><p>Laajenna hakuetäisyyttä tai ikähaarukkaa profiilin asetuksista, tai katso kuka on lähellä.</p><button class="btn small" onclick="go('#/lahella')">Katso lähellä olevat</button></div>`;
    acts.hidden = true; return;
  }
  acts.hidden = false;
  deck.innerHTML = S.deck.slice(0, 3).map(cardHtml).reverse().join('');
  const top = deck.querySelector(`.card[data-id="${S.deck[0].id}"]`);
  attachDrag(top);
}
function attachDrag(card) {
  let sx = 0, sy = 0, dx = 0, dy = 0, dragging = false, moved = false;
  const like = card.querySelector('.stamp.like'), nope = card.querySelector('.stamp.nope'), sup = card.querySelector('.stamp.super');
  card.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.more')) return;
    dragging = true; moved = false; sx = e.clientX; sy = e.clientY; card.setPointerCapture(e.pointerId); card.classList.remove('anim');
  });
  card.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    dx = e.clientX - sx; dy = e.clientY - sy;
    if (Math.abs(dx) + Math.abs(dy) > 6) moved = true;
    card.style.transform = `translate(${dx}px, ${dy}px) rotate(${dx / 18}deg)`;
    like.style.opacity = Math.max(0, Math.min(1, dx / 100));
    nope.style.opacity = Math.max(0, Math.min(1, -dx / 100));
    sup.style.opacity = Math.max(0, Math.min(1, -dy / 120 - Math.abs(dx) / 200));
  });
  const end = (e) => {
    if (!dragging) return;
    dragging = false;
    if (!moved) { // napautus: kuvan vaihto tai profiilin avaus
      const tz = e.target.closest('.tapzone');
      if (tz) return flipPhoto(Number(tz.dataset.dir));
      return;
    }
    if (dx > 110) return flyOut('like', dx, dy);
    if (dx < -110) return flyOut('pass', dx, dy);
    if (dy < -130) return flyOut('superlike', dx, dy);
    card.classList.add('anim'); card.style.transform = ''; [like, nope, sup].forEach((s) => (s.style.opacity = 0));
  };
  card.addEventListener('pointerup', end);
  card.addEventListener('pointercancel', end);
  card.querySelector('.more').onclick = () => openProfile(S.deck[0].id, S.deck[0]);
}
function flipPhoto(dir) {
  const p = S.deck[0];
  if (!p || p.photos.length < 2) return;
  p._pi = Math.max(0, Math.min(p.photos.length - 1, (p._pi || 0) + dir));
  drawDeck();
}
function swipeTop(action) {
  if (!S.deck.length) return;
  flyOut(action, action === 'like' ? 1 : action === 'pass' ? -1 : 0, action === 'superlike' ? -1 : 0);
}
async function flyOut(action, dx, dy) {
  const p = S.deck.shift();
  const card = document.querySelector(`.card[data-id="${p.id}"]`);
  if (card) {
    card.classList.add('anim');
    const x = action === 'like' ? 1 : action === 'pass' ? -1 : 0;
    card.style.transform = `translate(${x * 600 + (x ? 0 : dx)}px, ${action === 'superlike' ? -900 : dy}px) rotate(${x * 30}deg)`;
    card.style.opacity = 0;
    card.querySelector(`.stamp.${action === 'like' ? 'like' : action === 'pass' ? 'nope' : 'super'}`).style.opacity = 1;
  }
  setTimeout(drawDeck, 260);
  doSwipe(p, action);
}
async function doSwipe(p, action) {
  try {
    const r = await api('/api/swipe', { method: 'POST', body: { target_id: p.id, action } });
    if (r.match) { showMatch(r.user, r.match_id); refreshCounts(); }
    else if (action === 'superlike') toast(`★ Supertykkäys lähetetty: ${p.name}`);
    return r;
  } catch (e) { toast(e.message); }
}

// ---------- match ----------
function showMatch(user, matchId) {
  const el = document.createElement('div');
  el.className = 'match-bg';
  el.innerHTML = `
    <h2>Se on match!</h2>
    <div>Sinä ja ${esc(user.name)} tykkäätte toisistanne</div>
    <div class="match-avs"><div class="av" style="${bg(S.me.photos[0])}"></div><div class="av" style="${bg(user.photos[0])}"></div></div>
    <button class="btn" id="mSend">💬 Lähetä viesti</button>
    <button class="btn ghost" id="mClose">Jatka selaamista</button>`;
  document.body.appendChild(el);
  el.querySelector('#mClose').onclick = () => el.remove();
  el.querySelector('#mSend').onclick = () => { el.remove(); closeSheet(); go(`#/viestit/${matchId}`); };
}

// ---------- profiilin katselu ----------
async function openProfile(id, preview) {
  let p = preview, matchId = null, mySwipe = null;
  try { const r = await api(`/api/users/${id}`); p = r.profile; matchId = r.match_id; mySwipe = r.my_swipe; } catch (e) { if (!p) return toast(e.message); }
  let pi = 0;
  const bgEl = document.createElement('div');
  bgEl.className = 'sheet-bg';
  const draw = () => {
    bgEl.innerHTML = `<div class="sheet">
      <div class="gallery" style="${bg(p.photos[pi])}">
        ${p.photos.length > 1 ? `<div class="bars">${p.photos.map((_, k) => `<i class="${k === pi ? 'on' : ''}"></i>`).join('')}</div>` : ''}
        <button class="tapzone l" data-d="-1" aria-label="Edellinen kuva"></button><button class="tapzone r" data-d="1" aria-label="Seuraava kuva"></button>
        <button class="iconbtn close" data-close aria-label="Sulje">✕</button>
      </div>
      <div class="pbody">
        <h2>${esc(p.name)} <small>${p.age ?? ''}</small></h2>
        <div class="meta">${p.online ? '<span><span class="dot"></span> Paikalla nyt</span>' : ''}<span>${distTxt(p)}</span>${p.gender ? `<span>${GENDER[p.gender]}</span>` : ''}<span>${LOOKING[p.looking_for] || ''}</span></div>
        ${p.bio ? `<p>${esc(p.bio)}</p>` : ''}
        ${p.interests.length ? `<div class="section-title">Kiinnostukset</div><div class="chips">${p.interests.map((t) => `<span class="chip">${esc(t)}</span>`).join('')}</div>` : ''}
      </div>
      <div class="sticky-actions">
        ${matchId ? `<button class="btn" style="max-width:300px" data-chat>💬 Avaa keskustelu</button>` : `
          <button class="act big nope" data-sw="pass" title="Ohita">✕</button>
          <button class="act mid super" data-sw="superlike" title="Supertykkäys">★</button>
          <button class="act big like" data-sw="like" title="Tykkää">${mySwipe === 'like' || mySwipe === 'superlike' ? '✓' : '♥'}</button>`}
      </div>
      <div class="link-row">${matchId ? '<button data-unmatch>Poista match</button>' : ''}<button data-block>Estä</button><button data-report>Ilmoita</button></div>
    </div>`;
  };
  draw();
  document.body.appendChild(bgEl);
  bgEl.onclick = async (e) => {
    const t = e.target;
    if (t === bgEl || t.closest('[data-close]')) return closeSheet();
    if (t.closest('.tapzone')) { pi = Math.max(0, Math.min(p.photos.length - 1, pi + Number(t.closest('.tapzone').dataset.d))); return draw(); }
    if (t.closest('[data-chat]')) { closeSheet(); return go(`#/viestit/${matchId}`); }
    const sw = t.closest('[data-sw]')?.dataset.sw;
    if (sw) {
      closeSheet();
      if (S.deck[0]?.id === p.id) return swipeTop(sw);
      S.deck = S.deck.filter((x) => x.id !== p.id);
      const r = await doSwipe(p, sw);
      if (r && !r.match && sw !== 'pass') toast(`♥ Tykkäsit: ${p.name}`);
      if (location.hash.startsWith('#/lahella') || location.hash.startsWith('#/tykkaykset')) route();
      return;
    }
    if (t.closest('[data-unmatch]')) { if (confirm(`Poistetaanko match käyttäjän ${p.name} kanssa?`)) { await api(`/api/matches/${matchId}`, { method: 'DELETE' }); closeSheet(); toast('Match poistettu'); go('#/viestit'); } return; }
    if (t.closest('[data-block]')) return blockUser(p);
    if (t.closest('[data-report]')) return reportUser(p);
  };
}
function closeSheet() { document.querySelectorAll('.sheet-bg').forEach((el) => el.remove()); }
async function blockUser(p) {
  if (!confirm(`Estetäänkö ${p.name}? Hän ei näe sinua etkä sinä häntä.`)) return;
  await api('/api/block', { method: 'POST', body: { user_id: p.id } });
  closeSheet(); toast(`${p.name} estetty`);
  S.deck = S.deck.filter((x) => x.id !== p.id);
  refreshCounts(); route();
}
async function reportUser(p) {
  const reason = prompt(`Miksi ilmoitat käyttäjästä ${p.name}? (esim. häirintä, valeprofiili, sopimaton sisältö)`);
  if (reason === null) return;
  await api('/api/report', { method: 'POST', body: { user_id: p.id, reason } });
  toast('Kiitos ilmoituksesta – käsittelemme sen');
  if (confirm('Haluatko myös estää käyttäjän?')) blockUser(p);
}

// ---------- lähellä (ruudukko) ----------
async function renderNearby() {
  $app.innerHTML = `
  <div class="screen">
    <div class="topbar"><h1>Lähellä</h1><button class="iconbtn" title="Päivitä sijainti" onclick="updateLocation()">🎯</button></div>
    <div id="grid" class="empty">Ladataan…</div>
  </div>${nav('lahella')}`;
  refreshCounts();
  const { profiles } = await api('/api/nearby');
  const g = document.getElementById('grid');
  if (!profiles.length) { g.innerHTML = '<div class="big">🔭</div><p>Ketään ei löytynyt hakuehdoillasi. Kokeile laajentaa etäisyyttä profiilissa.</p>'; return; }
  g.className = 'grid';
  g.innerHTML = profiles.map((p) => `
    <button class="tile" style="${bg(p.photos[0])}" data-id="${p.id}">
      <div class="t">${p.online ? '<span class="dot"></span>' : ''}<div>${esc(p.name)}, ${p.age ?? ''}<small>${p.distance_km != null ? p.distance_km + ' km' : ''}</small></div></div>
    </button>`).join('');
  g.onclick = (e) => { const t = e.target.closest('.tile'); if (t) openProfile(Number(t.dataset.id), profiles.find((p) => p.id === Number(t.dataset.id))); };
}
async function updateLocation() {
  const loc = await getLocation();
  if (!loc) return toast('Sijaintia ei saatu. Salli sijainti selaimen asetuksista.');
  S.me = (await api('/api/me', { method: 'PUT', body: loc })).user;
  toast('📍 Sijainti päivitetty'); route();
}

// ---------- tykkäykset ----------
async function renderLikes() {
  $app.innerHTML = `
  <div class="screen">
    <div class="topbar"><h1>Tykkäykset</h1></div>
    <div id="likes" class="empty">Ladataan…</div>
  </div>${nav('tykkaykset')}`;
  const { profiles } = await api('/api/likes');
  S.likes = profiles;
  const el = document.getElementById('likes');
  if (!profiles.length) { el.innerHTML = '<div class="big">💛</div><p>Kukaan ei ole vielä tykännyt sinusta. Lisää kuvia ja täytä esittely – se auttaa!</p>'; refreshCounts(); return; }
  el.className = '';
  el.innerHTML = `<p class="muted" style="margin-top:0">${profiles.length} ${profiles.length === 1 ? 'ihminen on' : 'ihmistä on'} tykännyt sinusta. Tykkää takaisin, niin syntyy match!</p>
    <div class="likes-grid">${profiles.map((p) => `<button class="tile" style="${bg(p.photos[0])}" data-id="${p.id}"><div class="t"><div>${esc(p.name)}, ${p.age ?? ''}<small>${p.distance_km != null ? p.distance_km + ' km' : ''}</small></div></div></button>`).join('')}</div>`;
  el.onclick = (e) => { const t = e.target.closest('.tile'); if (t) openProfile(Number(t.dataset.id), profiles.find((p) => p.id === Number(t.dataset.id))); };
  refreshCounts();
}

// ---------- matchit & viestit ----------
async function renderMatches() {
  $app.innerHTML = `
  <div class="screen">
    <div class="topbar"><h1>Viestit</h1></div>
    <div id="mwrap" class="empty">Ladataan…</div>
  </div>${nav('viestit')}`;
  const { matches } = await api('/api/matches');
  S.matches = matches;
  const fresh = matches.filter((m) => !m.last_message), convo = matches.filter((m) => m.last_message);
  const w = document.getElementById('mwrap');
  if (!matches.length) { w.innerHTML = '<div class="big">💬</div><p>Ei vielä matcheja. Tykkää ihmisistä Selaa-välilehdellä – kun tykkäys on molemminpuolinen, voitte jutella.</p><button class="btn small" onclick="go(\'#/selaa\')">Aloita selaaminen</button>'; return; }
  w.className = '';
  w.innerHTML = `
    ${fresh.length ? `<div class="section-title">Uudet matchit</div><div class="newmatches">${fresh.map((m) => `<button data-m="${m.id}"><div class="av ring" style="${bg(m.user.photos[0])}">${m.user.online ? '<span class="dot"></span>' : ''}</div>${esc(m.user.name)}</button>`).join('')}</div>` : ''}
    ${convo.length ? `<div class="section-title">Keskustelut</div><div class="list">${convo.map((m) => `
      <button class="item" data-m="${m.id}">
        <div class="av" style="${bg(m.user.photos[0])}">${m.user.online ? '<span class="dot"></span>' : ''}</div>
        <div class="txt"><b>${esc(m.user.name)}</b><span class="${m.unread ? 'unread' : ''}">${esc(m.last_message)}</span></div>
        <div class="when">${timeAgo(m.last_at)}${m.unread ? `<br><span class="badge" style="position:static;display:inline-grid;margin-top:4px">${m.unread}</span>` : ''}</div>
      </button>`).join('')}</div>` : ''}`;
  w.onclick = (e) => { const b = e.target.closest('[data-m]'); if (b) go(`#/viestit/${b.dataset.m}`); };
  const n = document.querySelector('nav.tabs'); if (n) n.outerHTML = nav('viestit');
}

async function renderChat(matchId) {
  S.chatId = matchId;
  $app.innerHTML = `<div class="chat"><div class="chat-head"><button class="iconbtn" onclick="go('#/viestit')" aria-label="Takaisin">‹</button><div class="who">Ladataan…</div></div><div class="msgs" id="msgs"></div></div>`;
  let data;
  try { data = await api(`/api/matches/${matchId}/messages`); } catch (e) { toast(e.message); return go('#/viestit'); }
  const u = data.user;
  S.chatMsgs = data.messages;
  $app.innerHTML = `
  <div class="chat">
    <div class="chat-head">
      <button class="iconbtn" onclick="go('#/viestit')" aria-label="Takaisin">‹</button>
      <div class="av" style="${bg(u.photos[0])}"></div>
      <button class="who" id="who">${esc(u.name)}<small>${u.online ? '🟢 Paikalla' : 'Ei paikalla'}${u.distance_km != null ? ' · ' + u.distance_km + ' km' : ''}</small></button>
      <button class="iconbtn" id="cmenu" aria-label="Valikko">⋯</button>
    </div>
    <div class="msgs" id="msgs">
      <div class="chat-intro"><div class="av" style="${bg(u.photos[0])}"></div>Matchasit käyttäjän <b>${esc(u.name)}</b> kanssa.<br>Sano hei! 👋</div>
    </div>
    <form class="chat-form" id="cform"><input class="input" id="cinput" placeholder="Kirjoita viesti…" autocomplete="off" maxlength="2000"><button aria-label="Lähetä">➤</button></form>
  </div>`;
  data.messages.forEach(appendMsg);
  document.getElementById('who').onclick = () => openProfile(u.id, u);
  document.getElementById('cmenu').onclick = () => openProfile(u.id, u);
  document.getElementById('cform').onsubmit = async (e) => {
    e.preventDefault();
    const inp = document.getElementById('cinput');
    const body = inp.value.trim();
    if (!body) return;
    inp.value = '';
    try { const { message } = await api(`/api/matches/${matchId}/messages`, { method: 'POST', body: { body } }); appendMsg(message); }
    catch (err) { toast(err.message); inp.value = body; }
  };
  document.getElementById('cinput').focus();
}
function appendMsg(m) {
  const box = document.getElementById('msgs');
  if (!box || box.querySelector(`[data-mid="${m.id}"]`)) return;
  const el = document.createElement('div');
  el.className = `bubble ${m.mine ? 'me' : 'them'}`;
  el.dataset.mid = m.id;
  el.innerHTML = `${esc(m.body)}<time>${clock(m.created_at)}</time>`;
  box.appendChild(el);
  box.scrollTop = box.scrollHeight;
}

// ---------- oma profiili ----------
function renderProfile() {
  const u = S.me;
  const slots = Array.from({ length: 6 }, (_, i) => u.photo_items[i]);
  $app.innerHTML = `
  <div class="screen">
    <div class="topbar"><h1>Profiili</h1><button class="iconbtn" title="Kirjaudu ulos" onclick="logout()">⎋</button></div>
    <div class="profile-head">
      <div class="av" style="${bg(u.photos[0])}"></div>
      <div><h2>${esc(u.name)}, ${u.age ?? ''}</h2><div class="muted">${esc(u.email || '@' + (u.username || ''))}${u.google ? ' · Google' : ''}</div></div>
    </div>

    <div class="panel">
      <h3>Kuvat</h3>
      <div class="photos-edit">${slots.map((p) => p
        ? `<div class="ph has" style="${bg(p.url)}"><button class="x" data-del="${p.id}" aria-label="Poista kuva">✕</button></div>`
        : `<div class="ph">+<label><input type="file" accept="image/jpeg,image/png,image/webp" hidden data-up></label></div>`).join('')}</div>
      <div class="muted" style="font-size:13px">Enintään 6 kuvaa (JPG, PNG, WebP, max 5 Mt). Ensimmäinen kuva näkyy profiilikuvana.</div>
    </div>

    <form class="panel" id="pform">
      <h3>Tietoni</h3>
      ${profileFields(u)}
      <h3 style="margin-top:8px">Hakuasetukset</h3>
      <label class="field"><span>Ikähaarukka</span>
        <div class="row"><input class="input" type="number" name="age_min" min="18" max="99" value="${u.age_min}"><input class="input" type="number" name="age_max" min="18" max="99" value="${u.age_max}"></div></label>
      <label class="field"><span>Enimmäisetäisyys</span>
        <div class="range-row"><input type="range" name="max_km" min="1" max="500" value="${Math.min(500, u.max_km)}" oninput="this.nextElementSibling.value=this.value+' km'"><output>${Math.min(500, u.max_km)} km</output></div></label>
      <div class="error" id="pErr"></div>
      <button class="btn" type="submit">Tallenna</button>
    </form>

    <div class="panel">
      <h3>Sijainti</h3>
      <p class="muted" style="margin-top:0;font-size:14px">${u.lat != null ? 'Sijainti on asetettu. Muut näkevät vain likimääräisen etäisyyden, eivät tarkkaa sijaintiasi.' : 'Sijaintia ei ole asetettu.'}</p>
      <button class="btn ghost" onclick="updateLocation()">🎯 Päivitä sijaintini</button>
    </div>

    <div class="panel">
      <h3>Tili</h3>
      <button class="btn ghost" onclick="logout()" style="margin-bottom:10px">Kirjaudu ulos</button>
      <button class="btn danger" onclick="deleteAccount()">Poista tili pysyvästi</button>
    </div>
  </div>${nav('profiili')}`;

  document.getElementById('pform').onsubmit = async (e) => {
    e.preventDefault();
    try { S.me = (await api('/api/me', { method: 'PUT', body: readProfileForm(e.target) })).user; toast('✓ Tallennettu'); renderProfile(); }
    catch (err) { document.getElementById('pErr').textContent = err.message; }
  };
  document.querySelectorAll('[data-up]').forEach((inp) => (inp.onchange = async () => {
    const file = inp.files[0]; if (!file) return;
    const fd = new FormData(); fd.append('photo', file);
    try { S.me = (await api('/api/me/photos', { method: 'POST', body: fd })).user; toast('📸 Kuva lisätty'); renderProfile(); } catch (err) { toast(err.message); }
  }));
  document.querySelectorAll('[data-del]').forEach((b) => (b.onclick = async () => {
    try { S.me = (await api(`/api/me/photos/${b.dataset.del}`, { method: 'DELETE' })).user; renderProfile(); } catch (err) { toast(err.message); }
  }));
}
async function logout() {
  await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
  S.me = null; S.matches = []; S.likes = []; location.hash = ''; route();
}
async function deleteAccount() {
  if (!confirm('Poistetaanko tilisi ja kaikki tietosi pysyvästi? Tätä ei voi perua.')) return;
  await api('/api/me', { method: 'DELETE' });
  S.me = null; location.hash = ''; route(); toast('Tili poistettu');
}

boot();
