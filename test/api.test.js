const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createApp, distanceKm, ageOf } = require('../server');
const { openDb } = require('../db');

let server, base, tmp;

before(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kohtaamo-'));
  const app = createApp({ db: openDb(path.join(tmp, 't.db')), uploadDir: path.join(tmp, 'up'), demoReplyMs: -1 });
  await new Promise((r) => { server = app.listen(0, r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => { server.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

// Pieni asiakas, joka pitää evästeen tallessa
function client() {
  let cookie = '';
  return async (p, { method = 'GET', body } = {}) => {
    const res = await fetch(base + p, { method, headers: { 'Content-Type': 'application/json', cookie }, body: body && JSON.stringify(body) });
    const sc = res.headers.get('set-cookie');
    if (sc) cookie = sc.split(';')[0];
    return { status: res.status, data: await res.json().catch(() => null) };
  };
}
const adult = (y = 25) => `${new Date().getFullYear() - y}-01-15`;

test('apufunktiot', () => {
  assert.equal(Math.round(distanceKm({ lat: 60.1699, lng: 24.9384 }, { lat: 61.4978, lng: 23.761 })), 161); // Helsinki–Tampere
  assert.equal(ageOf(adult(30)), 30);
});

test('rekisteröinti, kirjautuminen ja validointi', async () => {
  const c = client();
  assert.equal((await c('/api/auth/register', { method: 'POST', body: { email: 'huono', password: '12345678' } })).status, 400);
  assert.equal((await c('/api/auth/register', { method: 'POST', body: { email: 'a@b.fi', password: 'lyhyt' } })).status, 400);
  const r = await c('/api/auth/register', { method: 'POST', body: { email: 'anna@test.fi', password: 'salasana1', name: 'Anna' } });
  assert.equal(r.status, 201);
  assert.equal(r.data.user.complete, false);
  assert.equal((await c('/api/auth/register', { method: 'POST', body: { email: 'ANNA@test.fi', password: 'salasana1' } })).status, 409);

  // pelkällä käyttäjätunnuksella
  const c2 = client();
  assert.equal((await c2('/api/auth/register', { method: 'POST', body: { username: 'pekka_1', password: 'salasana2', name: 'Pekka' } })).status, 201);
  await c2('/api/auth/logout', { method: 'POST' });
  assert.equal((await c2('/api/me')).status, 401);
  assert.equal((await c2('/api/auth/login', { method: 'POST', body: { identifier: 'pekka_1', password: 'väärä' } })).status, 401);
  assert.equal((await c2('/api/auth/login', { method: 'POST', body: { identifier: 'PEKKA_1', password: 'salasana2' } })).status, 200);
  assert.equal((await c2('/api/me')).data.user.name, 'Pekka');
});

test('Google ilman määritystä palauttaa 501', async () => {
  const c = client();
  assert.equal((await c('/api/auth/google', { method: 'POST', body: { credential: 'x' } })).status, 501);
});

test('profiili: alaikäinen estetään, täysi-ikäinen hyväksytään', async () => {
  const c = client();
  await c('/api/auth/register', { method: 'POST', body: { email: 'teini@test.fi', password: 'salasana1', name: 'T' } });
  assert.equal((await c('/api/me', { method: 'PUT', body: { birthdate: adult(16), gender: 'mies' } })).status, 400);
  const ok = await c('/api/me', { method: 'PUT', body: { name: 'Timo', birthdate: adult(22), gender: 'mies', interested_in: 'kaikki', lat: 60.17, lng: 24.94, interests: ['a', 'b'] } });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.complete, true);
  assert.deepEqual(ok.data.user.interests, ['a', 'b']);
});

test('swipe → match → viestit, esto piilottaa', async () => {
  const a = client(), b = client();
  await a('/api/auth/register', { method: 'POST', body: { email: 'aa@test.fi', password: 'salasana1' } });
  await b('/api/auth/register', { method: 'POST', body: { email: 'bb@test.fi', password: 'salasana1' } });
  await a('/api/me', { method: 'PUT', body: { name: 'Aada', birthdate: adult(27), gender: 'nainen', interested_in: 'miehet', lat: 60.17, lng: 24.94 } });
  const bMe = await b('/api/me', { method: 'PUT', body: { name: 'Bertta-ei', birthdate: adult(28), gender: 'mies', interested_in: 'naiset', lat: 60.18, lng: 24.95 } });
  const bId = bMe.data.user.id;

  const disc = await a('/api/discover');
  assert.ok(disc.data.profiles.some((p) => p.id === bId), 'B näkyy A:lle');
  assert.ok(disc.data.profiles.every((p) => p.gender === 'mies'), 'sukupuolisuodatin toimii');
  assert.ok(disc.data.profiles.find((p) => p.id === bId).distance_km <= 2);

  const s1 = await a('/api/swipe', { method: 'POST', body: { target_id: bId, action: 'like' } });
  assert.equal(s1.data.match, false);
  const aId = (await a('/api/me')).data.user.id;
  assert.ok((await b('/api/likes')).data.profiles.some((p) => p.id === aId), 'B näkee tykkäyksen');
  const s2 = await b('/api/swipe', { method: 'POST', body: { target_id: aId, action: 'like' } });
  assert.equal(s2.data.match, true);
  const mid = s2.data.match_id;

  assert.equal((await a('/api/discover')).data.profiles.some((p) => p.id === bId), false, 'swipattu ei näy enää');
  assert.equal((await a(`/api/matches/${mid}/messages`, { method: 'POST', body: { body: 'Moikka!' } })).status, 201);
  const msgs = await b(`/api/matches/${mid}/messages`);
  assert.equal(msgs.data.messages[0].body, 'Moikka!');
  assert.equal(msgs.data.messages[0].mine, false);
  assert.equal((await b('/api/matches')).data.matches[0].last_message, 'Moikka!');

  // ulkopuolinen ei pääse keskusteluun
  const c = client();
  await c('/api/auth/register', { method: 'POST', body: { email: 'cc@test.fi', password: 'salasana1' } });
  assert.equal((await c(`/api/matches/${mid}/messages`)).status, 404);

  // esto poistaa matchin ja piilottaa
  await b('/api/block', { method: 'POST', body: { user_id: aId } });
  assert.equal((await a('/api/matches')).data.matches.length, 0);
  assert.equal((await a('/api/nearby')).data.profiles.some((p) => p.id === bId), false);
  assert.equal((await a(`/api/users/${bId}`)).status, 404);
});

test('demokäyttäjät näkyvät ja tykkäävät takaisin', async () => {
  const c = client();
  await c('/api/auth/register', { method: 'POST', body: { email: 'demo@test.fi', password: 'salasana1' } });
  await c('/api/me', { method: 'PUT', body: { name: 'Kokeilija', birthdate: adult(28), gender: 'muu', interested_in: 'kaikki', lat: 60.17, lng: 24.94, max_km: 500 } });
  const { profiles } = (await c('/api/discover')).data;
  assert.ok(profiles.length >= 10);
  const liker = profiles.find((p) => p.id % 3 !== 0);
  const r = await c('/api/swipe', { method: 'POST', body: { target_id: liker.id, action: 'like' } });
  assert.equal(r.data.match, true);
});

test('suojatut reitit vaativat kirjautumisen', async () => {
  const c = client();
  for (const p of ['/api/me', '/api/discover', '/api/nearby', '/api/matches', '/api/likes']) assert.equal((await c(p)).status, 401, p);
});
