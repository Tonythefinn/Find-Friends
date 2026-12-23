// Kohtaamo – palvelin
const express = require('express');
const crypto = require('node:crypto');
const path = require('node:path');
const fs = require('node:fs');
const multer = require('multer');
const { OAuth2Client } = require('google-auth-library');
const { openDb } = require('./db');
const { seedDemo } = require('./seed');

const SESSION_DAYS = 30;
const COOKIE = 'kohtaamo_sid';

// ---------- apufunktiot ----------
function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString('hex')}$${hash.toString('hex')}`;
}
function verifyPassword(pw, stored) {
  if (!stored) return false;
  const [, saltHex, hashHex] = stored.split('$');
  const hash = crypto.scryptSync(pw, Buffer.from(saltHex, 'hex'), 64);
  return crypto.timingSafeEqual(hash, Buffer.from(hashHex, 'hex'));
}
function ageOf(birthdate) {
  if (!birthdate) return null;
  const b = new Date(birthdate);
  if (isNaN(b)) return null;
  const n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
  return a;
}
function distanceKm(a, b) {
  if (a.lat == null || b.lat == null) return null;
  const R = 6371, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map((c) => c.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, decodeURIComponent(v.join('='))]));
}
const isOnline = (lastSeen) => lastSeen && Date.now() - new Date(lastSeen + 'Z').getTime() < 5 * 60 * 1000;
const clean = (s, max) => String(s ?? '').trim().slice(0, max);
const GENDERS = ['mies', 'nainen', 'muu'];
const INTERESTED = ['miehet', 'naiset', 'kaikki'];
const LOOKING = ['ystavia', 'treffit', 'suhde', 'seuraa'];

function createApp({ db = openDb(), googleClientId = process.env.GOOGLE_CLIENT_ID || '', uploadDir = process.env.UPLOAD_DIR || path.join(__dirname, 'uploads'), seed = process.env.SEED_DEMO !== 'false', demoReplyMs = 2500 } = {}) {
  if (seed) seedDemo(db);
  fs.mkdirSync(uploadDir, { recursive: true });
  const googleClient = googleClientId ? new OAuth2Client(googleClientId) : null;
  const app = express();
  app.disable('x-powered-by');
  // Pilvipalveluissa (Render tms.) pyynnöt tulevat välityspalvelimen kautta: luotetaan sen X-Forwarded-For-otsakkeeseen,
  // jotta kirjautumisrajoitin näkee käyttäjän oikean IP-osoitteen.
  if (process.env.TRUST_PROXY !== 'false' && process.env.NODE_ENV === 'production') app.set('trust proxy', 1);
  app.use(express.json({ limit: '100kb' }));
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Frame-Options': 'DENY' });
    next();
  });

  // ---------- reaaliaikaiset tapahtumat (SSE) ----------
  const streams = new Map(); // userId -> Set<res>
  function push(userId, event, data) {
    for (const res of streams.get(userId) || []) res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  // ---------- istunnot ----------
  function createSession(res, userId) {
    const token = crypto.randomBytes(32).toString('hex');
    const expires = Date.now() + SESSION_DAYS * 864e5;
    db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)').run(token, userId, expires);
    res.cookie(COOKIE, token, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: SESSION_DAYS * 864e5, path: '/' });
  }
  function auth(req, res, next) {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    const row = token && db.prepare('SELECT user_id, expires_at FROM sessions WHERE token = ?').get(token);
    if (!row || row.expires_at < Date.now()) return res.status(401).json({ error: 'Kirjaudu sisään' });
    req.userId = row.user_id;
    req.token = token;
    db.prepare("UPDATE users SET last_seen = datetime('now') WHERE id = ?").run(row.user_id);
    next();
  }
  // Yksinkertainen kirjautumisyritysten rajoitin (IP-kohtainen)
  const attempts = new Map();
  function rateLimit(req, res, next) {
    const key = req.ip;
    const now = Date.now();
    const list = (attempts.get(key) || []).filter((t) => now - t < 15 * 60 * 1000);
    if (list.length >= 20) return res.status(429).json({ error: 'Liian monta yritystä, odota hetki' });
    list.push(now);
    attempts.set(key, list);
    next();
  }

  const getUser = (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  const photosOf = (id) => db.prepare('SELECT id, url FROM photos WHERE user_id = ? ORDER BY position, id').all(id);

  function publicProfile(u, viewer) {
    const photos = photosOf(u.id);
    const d = viewer ? distanceKm(viewer, u) : null;
    return {
      id: u.id, name: u.name, age: ageOf(u.birthdate), gender: u.gender, bio: u.bio,
      looking_for: u.looking_for, interests: JSON.parse(u.interests || '[]'),
      photos: photos.length ? photos.map((p) => p.url) : [`/avatar/${u.id}.svg?n=${encodeURIComponent(u.name || '?')}`],
      distance_km: d == null ? null : Math.max(1, Math.round(d)), online: isOnline(u.last_seen),
    };
  }
  function meView(u) {
    return {
      ...publicProfile(u, null), email: u.email, username: u.username, birthdate: u.birthdate,
      interested_in: u.interested_in, lat: u.lat, lng: u.lng, age_min: u.age_min, age_max: u.age_max, max_km: u.max_km,
      has_password: !!u.password_hash, google: !!u.google_sub,
      photo_items: photosOf(u.id),
      complete: !!(u.name && u.birthdate && u.gender),
    };
  }

  // ---------- julkiset ----------
  app.get('/healthz', (req, res) => res.json({ ok: true }));
  app.get('/api/config', (req, res) => res.json({ googleClientId }));

  app.get('/avatar/:id.svg', (req, res) => {
    const name = clean(req.query.n || '?', 40);
    const initials = name.split(/\s+/).map((w) => w[0] || '').join('').slice(0, 2).toUpperCase() || '?';
    const h = (Number(req.params.id) * 47) % 360;
    const esc = initials.replace(/[<>&"']/g, '');
    res.type('image/svg+xml').set('Cache-Control', 'public, max-age=86400').send(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 500"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="hsl(${h},75%,62%)"/><stop offset="1" stop-color="hsl(${(h + 60) % 360},70%,42%)"/></linearGradient></defs><rect width="400" height="500" fill="url(#g)"/><circle cx="200" cy="200" r="90" fill="rgba(255,255,255,.25)"/><rect x="80" y="310" width="240" height="190" rx="120" fill="rgba(255,255,255,.25)"/><text x="200" y="225" font-family="system-ui,sans-serif" font-size="80" font-weight="700" text-anchor="middle" fill="#fff">${esc}</text></svg>`
    );
  });

  // ---------- tunnistautuminen ----------
  app.post('/api/auth/register', rateLimit, (req, res) => {
    const email = clean(req.body.email, 200).toLowerCase();
    const username = clean(req.body.username, 30);
    const password = String(req.body.password || '');
    const name = clean(req.body.name, 50);
    if (!email && !username) return res.status(400).json({ error: 'Anna sähköposti tai käyttäjätunnus' });
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Virheellinen sähköpostiosoite' });
    if (username && !/^[a-zA-Z0-9_.]{3,30}$/.test(username)) return res.status(400).json({ error: 'Käyttäjätunnus: 3–30 merkkiä (kirjaimet, numerot, _ .)' });
    if (password.length < 8) return res.status(400).json({ error: 'Salasanan pitää olla vähintään 8 merkkiä' });
    if (email && db.prepare('SELECT 1 FROM users WHERE email = ?').get(email)) return res.status(409).json({ error: 'Sähköposti on jo käytössä' });
    if (username && db.prepare('SELECT 1 FROM users WHERE username = ?').get(username)) return res.status(409).json({ error: 'Käyttäjätunnus on jo käytössä' });
    const r = db.prepare('INSERT INTO users (email, username, password_hash, name) VALUES (?, ?, ?, ?)').run(email || null, username || null, hashPassword(password), name);
    createSession(res, Number(r.lastInsertRowid));
    res.status(201).json({ user: meView(getUser(Number(r.lastInsertRowid))) });
  });

  app.post('/api/auth/login', rateLimit, (req, res) => {
    const id = clean(req.body.identifier, 200);
    const u = db.prepare('SELECT * FROM users WHERE email = ? OR username = ?').get(id.toLowerCase(), id);
    if (!u || !verifyPassword(String(req.body.password || ''), u.password_hash)) return res.status(401).json({ error: 'Väärä tunnus tai salasana' });
    createSession(res, u.id);
    res.json({ user: meView(u) });
  });

  app.post('/api/auth/google', rateLimit, async (req, res) => {
    if (!googleClient) return res.status(501).json({ error: 'Google-kirjautumista ei ole määritetty (GOOGLE_CLIENT_ID puuttuu)' });
    try {
      const ticket = await googleClient.verifyIdToken({ idToken: String(req.body.credential || ''), audience: googleClientId });
      const p = ticket.getPayload();
      if (!p.email_verified) return res.status(401).json({ error: 'Google-tilin sähköpostia ei ole vahvistettu' });
      let u = db.prepare('SELECT * FROM users WHERE google_sub = ?').get(p.sub);
      if (!u) {
        // Yhdistetään olemassa olevaan tiliin samalla sähköpostilla, muuten luodaan uusi
        u = db.prepare('SELECT * FROM users WHERE email = ?').get(p.email.toLowerCase());
        if (u) db.prepare('UPDATE users SET google_sub = ? WHERE id = ?').run(p.sub, u.id);
        else {
          const r = db.prepare('INSERT INTO users (email, google_sub, name) VALUES (?, ?, ?)').run(p.email.toLowerCase(), p.sub, clean(p.given_name || p.name, 50));
          u = getUser(Number(r.lastInsertRowid));
          if (p.picture) db.prepare('INSERT INTO photos (user_id, url) VALUES (?, ?)').run(u.id, p.picture);
        }
      }
      createSession(res, u.id);
      res.json({ user: meView(getUser(u.id)) });
    } catch {
      res.status(401).json({ error: 'Google-kirjautuminen epäonnistui' });
    }
  });

  app.post('/api/auth/logout', auth, (req, res) => {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(req.token);
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  // ---------- oma profiili ----------
  app.get('/api/me', auth, (req, res) => res.json({ user: meView(getUser(req.userId)) }));

  app.put('/api/me', auth, (req, res) => {
    const u = getUser(req.userId);
    const b = req.body;
    const next = {
      name: b.name !== undefined ? clean(b.name, 50) : u.name,
      birthdate: b.birthdate !== undefined ? clean(b.birthdate, 10) : u.birthdate,
      gender: b.gender !== undefined ? b.gender : u.gender,
      interested_in: b.interested_in !== undefined ? b.interested_in : u.interested_in,
      looking_for: b.looking_for !== undefined ? b.looking_for : u.looking_for,
      bio: b.bio !== undefined ? clean(b.bio, 500) : u.bio,
      interests: b.interests !== undefined ? JSON.stringify((Array.isArray(b.interests) ? b.interests : []).map((i) => clean(i, 25)).filter(Boolean).slice(0, 10)) : u.interests,
      lat: b.lat !== undefined ? (b.lat === null ? null : Number(b.lat)) : u.lat,
      lng: b.lng !== undefined ? (b.lng === null ? null : Number(b.lng)) : u.lng,
      age_min: b.age_min !== undefined ? Math.max(18, Math.min(99, Number(b.age_min) || 18)) : u.age_min,
      age_max: b.age_max !== undefined ? Math.max(18, Math.min(99, Number(b.age_max) || 99)) : u.age_max,
      max_km: b.max_km !== undefined ? Math.max(1, Math.min(20000, Number(b.max_km) || 100)) : u.max_km,
    };
    if (next.birthdate) {
      const a = ageOf(next.birthdate);
      if (a == null) return res.status(400).json({ error: 'Virheellinen syntymäaika' });
      if (a < 18) return res.status(400).json({ error: 'Palvelu on vain täysi-ikäisille (18+)' });
    }
    if (next.gender && !GENDERS.includes(next.gender)) return res.status(400).json({ error: 'Virheellinen sukupuoli' });
    if (!INTERESTED.includes(next.interested_in)) return res.status(400).json({ error: 'Virheellinen valinta' });
    if (!LOOKING.includes(next.looking_for)) return res.status(400).json({ error: 'Virheellinen valinta' });
    if (next.lat != null && (!isFinite(next.lat) || Math.abs(next.lat) > 90 || !isFinite(next.lng) || Math.abs(next.lng) > 180)) return res.status(400).json({ error: 'Virheellinen sijainti' });
    if (next.age_min > next.age_max) [next.age_min, next.age_max] = [next.age_max, next.age_min];
    db.prepare(`UPDATE users SET name=?, birthdate=?, gender=?, interested_in=?, looking_for=?, bio=?, interests=?, lat=?, lng=?, age_min=?, age_max=?, max_km=? WHERE id=?`)
      .run(next.name, next.birthdate || null, next.gender || null, next.interested_in, next.looking_for, next.bio, next.interests, next.lat, next.lng, next.age_min, next.age_max, next.max_km, req.userId);
    res.json({ user: meView(getUser(req.userId)) });
  });

  app.delete('/api/me', auth, (req, res) => {
    for (const p of photosOf(req.userId)) if (p.url.startsWith('/uploads/')) fs.rm(path.join(uploadDir, path.basename(p.url)), () => {});
    db.prepare('DELETE FROM users WHERE id = ?').run(req.userId);
    res.clearCookie(COOKIE, { path: '/' });
    res.json({ ok: true });
  });

  const upload = multer({
    storage: multer.diskStorage({
      destination: uploadDir,
      filename: (req, file, cb) => cb(null, crypto.randomBytes(12).toString('hex') + ({ 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' }[file.mimetype] || '')),
    }),
    limits: { fileSize: 5 * 1024 * 1024 },
    fileFilter: (req, file, cb) => cb(null, ['image/jpeg', 'image/png', 'image/webp'].includes(file.mimetype)),
  });
  app.post('/api/me/photos', auth, (req, res) => {
    if (photosOf(req.userId).length >= 6) return res.status(400).json({ error: 'Enintään 6 kuvaa' });
    upload.single('photo')(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Kuva on liian suuri (max 5 Mt)' : 'Kuvan lataus epäonnistui' });
      if (!req.file) return res.status(400).json({ error: 'Vain JPG-, PNG- tai WebP-kuvat' });
      db.prepare('INSERT INTO photos (user_id, url, position) VALUES (?, ?, ?)').run(req.userId, '/uploads/' + req.file.filename, photosOf(req.userId).length);
      res.status(201).json({ user: meView(getUser(req.userId)) });
    });
  });
  app.delete('/api/me/photos/:id', auth, (req, res) => {
    const p = db.prepare('SELECT * FROM photos WHERE id = ? AND user_id = ?').get(Number(req.params.id), req.userId);
    if (!p) return res.status(404).json({ error: 'Kuvaa ei löydy' });
    db.prepare('DELETE FROM photos WHERE id = ?').run(p.id);
    if (p.url.startsWith('/uploads/')) fs.rm(path.join(uploadDir, path.basename(p.url)), () => {});
    res.json({ user: meView(getUser(req.userId)) });
  });

  // ---------- löytäminen ----------
  function candidates(me, { ignoreSwiped }) {
    const genderFilter = { miehet: ['mies'], naiset: ['nainen'], kaikki: GENDERS }[me.interested_in || 'kaikki'];
    const rows = db.prepare(`
      SELECT * FROM users u
      WHERE u.id != ? AND u.name != '' AND u.birthdate IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ? AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = ?))
        ${ignoreSwiped ? 'AND NOT EXISTS (SELECT 1 FROM swipes s WHERE s.from_id = ? AND s.to_id = u.id)' : ''}
    `).all(...(ignoreSwiped ? [me.id, me.id, me.id, me.id] : [me.id, me.id, me.id]));
    const myAge = ageOf(me.birthdate);
    return rows
      .filter((u) => genderFilter.includes(u.gender))
      .filter((u) => { const a = ageOf(u.birthdate); return a >= me.age_min && a <= me.age_max; })
      // molemminpuolisuus: myös toisen hakuehtojen pitää täsmätä
      .filter((u) => !me.gender || ({ miehet: ['mies'], naiset: ['nainen'], kaikki: GENDERS }[u.interested_in || 'kaikki']).includes(me.gender))
      .filter((u) => myAge == null || (myAge >= u.age_min && myAge <= u.age_max))
      .map((u) => ({ u, d: distanceKm(me, u) }))
      .filter(({ d }) => d == null || d <= me.max_km)
      .sort((a, b) => (a.d ?? 1e9) - (b.d ?? 1e9));
  }

  app.get('/api/discover', auth, (req, res) => {
    const me = getUser(req.userId);
    const list = candidates(me, { ignoreSwiped: true });
    // Ne jotka ovat jo tykänneet sinusta nostetaan hieman ylemmäs
    res.json({ profiles: list.slice(0, 30).map(({ u }) => publicProfile(u, me)) });
  });

  app.get('/api/nearby', auth, (req, res) => {
    const me = getUser(req.userId);
    res.json({ profiles: candidates(me, { ignoreSwiped: false }).slice(0, 60).map(({ u }) => publicProfile(u, me)) });
  });

  app.get('/api/users/:id', auth, (req, res) => {
    const u = getUser(Number(req.params.id));
    const blocked = u && db.prepare('SELECT 1 FROM blocks WHERE (blocker_id=? AND blocked_id=?) OR (blocker_id=? AND blocked_id=?)').get(req.userId, u.id, u.id, req.userId);
    if (!u || blocked) return res.status(404).json({ error: 'Käyttäjää ei löydy' });
    const swipe = db.prepare('SELECT action FROM swipes WHERE from_id = ? AND to_id = ?').get(req.userId, u.id);
    res.json({ profile: publicProfile(u, getUser(req.userId)), my_swipe: swipe?.action || null, match_id: findMatch(req.userId, u.id)?.id || null });
  });

  // ---------- tykkäykset & matchit ----------
  const pair = (a, b) => (a < b ? [a, b] : [b, a]);
  const findMatch = (a, b) => db.prepare('SELECT * FROM matches WHERE user_a = ? AND user_b = ?').get(...pair(a, b));

  function createMatch(a, b) {
    const existing = findMatch(a, b);
    if (existing) return { match: existing, created: false };
    const r = db.prepare('INSERT INTO matches (user_a, user_b) VALUES (?, ?)').run(...pair(a, b));
    return { match: { id: Number(r.lastInsertRowid) }, created: true };
  }

  app.post('/api/swipe', auth, (req, res) => {
    const to = Number(req.body.target_id);
    const action = req.body.action;
    if (!['like', 'pass', 'superlike'].includes(action)) return res.status(400).json({ error: 'Virheellinen toiminto' });
    const target = getUser(to);
    if (!target || to === req.userId) return res.status(404).json({ error: 'Käyttäjää ei löydy' });
    db.prepare('INSERT INTO swipes (from_id, to_id, action) VALUES (?, ?, ?) ON CONFLICT(from_id, to_id) DO UPDATE SET action = excluded.action, created_at = datetime(\'now\')').run(req.userId, to, action);
    if (action === 'pass') return res.json({ match: false });

    // Demokäyttäjät tykkäävät takaisin useimmiten, jotta sovellusta voi kokeilla heti
    if (target.is_demo && target.id % 3 !== 0) {
      db.prepare('INSERT OR IGNORE INTO swipes (from_id, to_id, action) VALUES (?, ?, ?)').run(to, req.userId, 'like');
    }
    const back = db.prepare("SELECT 1 FROM swipes WHERE from_id = ? AND to_id = ? AND action IN ('like','superlike')").get(to, req.userId);
    if (!back) return res.json({ match: false });
    const { match, created } = createMatch(req.userId, to);
    if (created) {
      push(to, 'match', { match_id: match.id, user: publicProfile(getUser(req.userId), target) });
    }
    res.json({ match: true, match_id: match.id, user: publicProfile(target, getUser(req.userId)) });
  });

  app.get('/api/likes', auth, (req, res) => {
    // Kuka on tykännyt sinusta (eikä ole vielä match)
    const rows = db.prepare(`
      SELECT u.* FROM swipes s JOIN users u ON u.id = s.from_id
      WHERE s.to_id = ? AND s.action IN ('like','superlike')
        AND NOT EXISTS (SELECT 1 FROM swipes m WHERE m.from_id = ? AND m.to_id = s.from_id)
        AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.blocker_id = ? AND b.blocked_id = u.id) OR (b.blocker_id = u.id AND b.blocked_id = ?))
      ORDER BY s.created_at DESC`).all(req.userId, req.userId, req.userId, req.userId);
    const me = getUser(req.userId);
    res.json({ profiles: rows.map((u) => publicProfile(u, me)) });
  });

  function matchFor(req, res) {
    const m = db.prepare('SELECT * FROM matches WHERE id = ? AND (user_a = ? OR user_b = ?)').get(Number(req.params.id), req.userId, req.userId);
    if (!m) { res.status(404).json({ error: 'Keskustelua ei löydy' }); return null; }
    m.other = m.user_a === req.userId ? m.user_b : m.user_a;
    return m;
  }

  app.get('/api/matches', auth, (req, res) => {
    const me = getUser(req.userId);
    const rows = db.prepare(`
      SELECT m.*, (SELECT body FROM messages WHERE match_id = m.id ORDER BY id DESC LIMIT 1) AS last_body,
             (SELECT created_at FROM messages WHERE match_id = m.id ORDER BY id DESC LIMIT 1) AS last_at,
             (SELECT COUNT(*) FROM messages WHERE match_id = m.id AND sender_id != ? AND read_at IS NULL) AS unread
      FROM matches m WHERE m.user_a = ? OR m.user_b = ?
      ORDER BY COALESCE(last_at, m.created_at) DESC`).all(req.userId, req.userId, req.userId);
    res.json({
      matches: rows.map((m) => {
        const other = getUser(m.user_a === req.userId ? m.user_b : m.user_a);
        return { id: m.id, created_at: m.created_at, last_message: m.last_body, last_at: m.last_at, unread: m.unread, user: publicProfile(other, me) };
      }),
    });
  });

  app.delete('/api/matches/:id', auth, (req, res) => {
    const m = matchFor(req, res); if (!m) return;
    db.prepare('DELETE FROM matches WHERE id = ?').run(m.id);
    db.prepare("UPDATE swipes SET action = 'pass' WHERE from_id = ? AND to_id = ?").run(req.userId, m.other);
    push(m.other, 'unmatch', { match_id: m.id });
    res.json({ ok: true });
  });

  // ---------- viestit ----------
  app.get('/api/matches/:id/messages', auth, (req, res) => {
    const m = matchFor(req, res); if (!m) return;
    const after = Number(req.query.after) || 0;
    const msgs = db.prepare('SELECT id, sender_id, body, created_at, read_at FROM messages WHERE match_id = ? AND id > ? ORDER BY id LIMIT 500').all(m.id, after);
    db.prepare("UPDATE messages SET read_at = datetime('now') WHERE match_id = ? AND sender_id != ? AND read_at IS NULL").run(m.id, req.userId);
    res.json({ messages: msgs.map((x) => ({ ...x, mine: x.sender_id === req.userId })), user: publicProfile(getUser(m.other), getUser(req.userId)) });
  });

  const DEMO_REPLIES = ['Hei! 😊 Kiva kun kirjoitit!', 'Haha, tuo kuulostaa hauskalta!', 'Mitä teet yleensä viikonloppuisin?', 'Mulla menee hyvin, entä sulla?', 'Lähtisitkö joskus kahville? ☕', 'Ollaanko samoilla suunnilla? 🙂'];
  app.post('/api/matches/:id/messages', auth, (req, res) => {
    const m = matchFor(req, res); if (!m) return;
    const body = clean(req.body.body, 2000);
    if (!body) return res.status(400).json({ error: 'Tyhjä viesti' });
    const r = db.prepare('INSERT INTO messages (match_id, sender_id, body) VALUES (?, ?, ?)').run(m.id, req.userId, body);
    const msg = db.prepare('SELECT id, sender_id, body, created_at, read_at FROM messages WHERE id = ?').get(Number(r.lastInsertRowid));
    push(m.other, 'message', { match_id: m.id, message: { ...msg, mine: false } });
    const other = getUser(m.other);
    if (other.is_demo && demoReplyMs >= 0) {
      setTimeout(() => {
        if (!findMatch(req.userId, m.other)) return;
        const count = db.prepare('SELECT COUNT(*) AS c FROM messages WHERE match_id = ? AND sender_id = ?').get(m.id, m.other).c;
        const rr = db.prepare('INSERT INTO messages (match_id, sender_id, body) VALUES (?, ?, ?)').run(m.id, m.other, DEMO_REPLIES[count % DEMO_REPLIES.length]);
        const reply = db.prepare('SELECT id, sender_id, body, created_at, read_at FROM messages WHERE id = ?').get(Number(rr.lastInsertRowid));
        push(req.userId, 'message', { match_id: m.id, message: { ...reply, mine: false } });
      }, demoReplyMs).unref?.();
    }
    res.status(201).json({ message: { ...msg, mine: true } });
  });

  // ---------- turvallisuus ----------
  app.post('/api/block', auth, (req, res) => {
    const id = Number(req.body.user_id);
    if (!getUser(id) || id === req.userId) return res.status(404).json({ error: 'Käyttäjää ei löydy' });
    db.prepare('INSERT OR IGNORE INTO blocks (blocker_id, blocked_id) VALUES (?, ?)').run(req.userId, id);
    const m = findMatch(req.userId, id);
    if (m) { db.prepare('DELETE FROM matches WHERE id = ?').run(m.id); push(id, 'unmatch', { match_id: m.id }); }
    res.json({ ok: true });
  });
  app.post('/api/report', auth, (req, res) => {
    const id = Number(req.body.user_id);
    if (!getUser(id) || id === req.userId) return res.status(404).json({ error: 'Käyttäjää ei löydy' });
    db.prepare('INSERT INTO reports (reporter_id, reported_id, reason) VALUES (?, ?, ?)').run(req.userId, id, clean(req.body.reason, 500));
    res.json({ ok: true });
  });

  // ---------- tapahtumavirta ----------
  app.get('/api/events', auth, (req, res) => {
    res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.flushHeaders();
    res.write('retry: 3000\n\n');
    if (!streams.has(req.userId)) streams.set(req.userId, new Set());
    streams.get(req.userId).add(res);
    const ping = setInterval(() => res.write(': ping\n\n'), 25000);
    req.on('close', () => { clearInterval(ping); streams.get(req.userId)?.delete(res); });
  });

  // ---------- staattiset ----------
  app.use('/uploads', express.static(uploadDir, { maxAge: '7d' }));
  app.use(express.static(path.join(__dirname, 'public')));
  app.get(/^\/(?!api\/).*/, (req, res) => res.sendFile(path.join(__dirname, 'public', 'index.html')));
  app.use((err, req, res, next) => { console.error(err); res.status(500).json({ error: 'Palvelinvirhe' }); });

  return app;
}

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  createApp().listen(port, () => console.log(`Kohtaamo käynnissä: http://localhost:${port}`));
}

module.exports = { createApp, hashPassword, distanceKm, ageOf };
