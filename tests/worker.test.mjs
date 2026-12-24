import { test } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../worker/index.js';
import { easternWallToUtc, utcToEastern, offsetAt } from '../worker/time.js';
import { assignSeats, normalizeName, roleFor } from '../worker/game.js';
import { makeEnv } from '../worker/d1-shim.mjs';

const H = 'https://infusion-raids.example.workers.dev';
const call = (env, method, path, body, headers = {}) => worker.fetch(new Request(H + path, {
  method, headers: { 'cf-connecting-ip': '1.2.3.4', 'content-type': 'application/json', ...headers },
  body: body ? JSON.stringify(body) : undefined }), env);

test('Eastern wall time: EDT, EST and DST edges', () => {
  assert.equal(easternWallToUtc('2026-07-04T20:00').epoch, Date.UTC(2026, 6, 5, 0, 0) / 1000);
  assert.equal(easternWallToUtc('2026-12-26T20:00').epoch, Date.UTC(2026, 11, 27, 1, 0) / 1000);
  // Spring forward 2026-03-08 02:30 does not exist.
  assert.equal(easternWallToUtc('2026-03-08T02:30').ok, false);
  // Fall back 2026-11-01 01:30 happens twice: needs a choice.
  const amb = easternWallToUtc('2026-11-01T01:30');
  assert.equal(amb.ambiguous, true);
  assert.equal(easternWallToUtc('2026-11-01T01:30', 'edt').epoch, Date.UTC(2026, 10, 1, 5, 30) / 1000);
  assert.equal(easternWallToUtc('2026-11-01T01:30', 'est').epoch, Date.UTC(2026, 10, 1, 6, 30) / 1000);
  assert.match(utcToEastern(Date.UTC(2026, 6, 5, 0, 0) / 1000), /EDT$/);
  assert.equal(offsetAt(Date.UTC(2026, 0, 15)), -5 * 3600000);
});

test('Seats: first committed first seated, bench overflow, Tentative/Out not counted', () => {
  const rows = [
    { id: 1, status: 'Going', committed_at: 2000 }, { id: 2, status: 'Late', committed_at: 1000 },
    { id: 3, status: 'Tentative', committed_at: null }, { id: 4, status: 'Out', committed_at: null },
    { id: 5, status: 'Going', committed_at: 3000 },
  ];
  const s = assignSeats(rows, 2);
  assert.deepEqual(s.seated.map(r => r.id), [2, 1]); assert.deepEqual(s.bench.map(r => r.id), [5]);
  assert.deepEqual(s.other.map(r => r.id), [3, 4]); assert.equal(s.count, 2);
  assert.equal(normalizeName('  Ash  Hammer '), 'ash hammer');
  assert.equal(roleFor('Druid', 'Feral Combat', 'tank'), 'tank'); assert.equal(roleFor('Druid', 'Feral Combat', null), 'melee');
  assert.equal(roleFor('Hunter', 'Survival'), 'melee'); assert.equal(roleFor('Paladin', 'Protection'), 'tank');
  assert.equal(roleFor('Priest', 'Discipline'), 'healer'); assert.equal(roleFor('Mage', 'Frost'), 'ranged');
});

test('Wrong passwords are rejected by the API and CORS is restricted', async () => {
  const env = makeEnv();
  const r = await call(env, 'POST', '/api/raids', { title: 'x', size: 20, starts_local: '2026-12-26T20:00' }, { 'x-officer-key': 'nope' });
  assert.equal(r.status, 401); assert.equal((await r.json()).error, 'Wrong password.');
  assert.equal(r.headers.get('access-control-allow-origin'), 'https://infusionraids.github.io');
  const created = await (await call(env, 'POST', '/api/raids', { title: 't', size: 20, starts_local: '2026-12-26T20:00' }, { 'x-officer-key': 'officer-pw' })).json();
  const g = await call(env, 'PUT', `/api/raids/${created.raid.id}/signups`, { name: 'Ash' }, { 'x-guild-key': 'nope' });
  assert.equal(g.status, 401);
});

test('Rate limit: 10 wrong attempts lock the IP', async () => {
  const env = makeEnv();
  for (let i = 0; i < 10; i++) await call(env, 'POST', '/api/raids', {}, { 'x-officer-key': 'bad' });
  const r = await call(env, 'POST', '/api/raids', {}, { 'x-officer-key': 'officer-pw' });
  assert.equal(r.status, 429);
});

test('Full flow: create, sign up, edit keeps priority, recommit goes to back, HTML stays text, share page', async () => {
  const env = makeEnv();
  const off = { 'x-officer-key': 'officer-pw' }, guild = { 'x-guild-key': 'guild-pw' };
  let r = await call(env, 'POST', '/api/raids', { title: '<b>Hyjal</b> & more', raid_name: 'Hyjal Summit', size: 1, starts_local: '2026-12-26T20:00', notes: '<img src=x onerror=alert(1)>' }, off);
  assert.equal(r.status, 200); const raid = (await r.json()).raid; const id = raid.id;
  assert.equal(raid.title, '<b>Hyjal</b> & more'); // stored verbatim; rendered as text by the client

  r = await call(env, 'PUT', `/api/raids/${id}/signups`, { name: 'Ash', class: 'Rogue', spec: 'Combat', status: 'Going' }, guild); assert.equal(r.status, 200);
  assert.equal((await r.json()).raid.seats, 1);
  r = await call(env, 'PUT', `/api/raids/${id}/signups`, { name: '  ash ', class: 'Rogue', spec: 'Assassination', status: 'Going' }, guild);
  const raid2 = (await r.json()).raid; assert.equal(raid2.total, 1); assert.equal(raid2.seated[0].spec, 'Assassination'); // same name updates
  r = await call(env, 'PUT', `/api/raids/${id}/signups`, { name: 'Wisp', class: 'Mage', spec: 'Frost', status: 'Going' }, guild);
  let rd = (await r.json()).raid; assert.deepEqual(rd.bench.map(p => p.name), ['Wisp']);
  // Ash goes Out then back to Going -> behind Wisp (auto-promoted)
  await call(env, 'PUT', `/api/raids/${id}/signups`, { name: 'Ash', class: 'Rogue', spec: 'Assassination', status: 'Out' }, guild);
  await new Promise(res => setTimeout(res, 5));
  await call(env, 'PUT', `/api/raids/${id}/signups`, { name: 'Ash', class: 'Rogue', spec: 'Assassination', status: 'Going' }, guild);
  rd = (await (await call(env, 'GET', `/api/raids/${id}`)).json()).raid;
  assert.deepEqual(rd.seated.map(p => p.name), ['Wisp']); assert.deepEqual(rd.bench.map(p => p.name), ['Ash']);
  assert.equal(rd.seated[0].role, 'ranged');

  // Invalid spec rejected; officer removal; officer key also satisfies guild level
  r = await call(env, 'PUT', `/api/raids/${id}/signups`, { name: 'Bad', class: 'Mage', spec: 'Feral Combat', status: 'Going' }, guild); assert.equal(r.status, 400);
  r = await call(env, 'PUT', `/api/raids/${id}/signups`, { name: 'Oak', class: 'Druid', spec: 'Feral Combat', role: 'tank', status: 'Going' }, off); assert.equal(r.status, 200);
  rd = (await r.json()).raid; const oak = rd.bench.find(p => p.name === 'Oak'); assert.equal(oak.role, 'tank');
  r = await call(env, 'DELETE', `/api/raids/${id}/signups/${oak.id}`, undefined, guild); assert.equal(r.status, 401);
  r = await call(env, 'DELETE', `/api/raids/${id}/signups/${oak.id}`, undefined, off); assert.equal((await r.json()).raid.total, 2);

  assert.equal((await (await call(env, 'GET', '/api/raids')).json()).raids[0].seats, 1);
  // Share page: OG tags in HTML, escaped, no HTTP redirect, version bumps on time change
  let page = await (await call(env, 'GET', `/r/${id}?v=1`)).text();
  assert.doesNotMatch(page, /<\/main>\s*<\/main>/);
  assert.match(page, /property="og:title" content="&lt;b&gt;Hyjal&lt;\/b&gt; &amp; more · Hyjal Summit"/);
  assert.match(page, /property="og:image" content="https:\/\/infusionraids\.github\.io\/assets\/hyjal-summit\.jpg"/);
  assert.match(page, /Tap to sign up/); assert.match(page, /http-equiv="refresh"/); assert.doesNotMatch(page, /<img src=x/);
  r = await call(env, "PATCH", `/api/raids/${id}`, { starts_local: "2026-12-27T21:00" }, off);
  assert.equal((await r.json()).raid.version, 2);
  r = await call(env, 'PATCH', `/api/raids/${id}`, { notes: 'new notes only' }, off); assert.equal((await r.json()).raid.version, 2);
  page = await (await call(env, 'GET', '/r/nope')).text(); assert.match(page, /Raid not found/);
  await call(env, 'DELETE', `/api/raids/${id}`, undefined, off);
  page = await (await call(env, 'GET', `/r/${id}`)).text(); assert.match(page, /cancelled/i);
  rd = (await (await call(env, 'GET', `/api/raids/${id}`)).json()).raid; assert.equal(rd.readonly, true);
  r = await call(env, 'PUT', `/api/raids/${id}/signups`, { name: 'Late', class: 'Mage', spec: 'Fire', status: 'Going' }, guild); assert.equal(r.status, 409);
  assert.equal((await (await call(env, 'GET', '/api/raids')).json()).raids.length, 0); // cancelled hidden from list
});
