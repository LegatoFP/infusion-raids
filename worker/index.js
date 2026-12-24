import { easternWallToUtc, formatEastern, utcToEastern } from './time.js';
import { assignSeats, normalizeName, CLASSES, roleFor, STATUSES } from './game.js';

const SHOW_AFTER_START_SEC = 4 * 3600;
const MAX_TITLE = 80, MAX_NOTES = 2000, MAX_NAME = 40;
const SITE_BASE = env => `https://${env.SITE_HOST}${env.SITE_PREFIX || ''}`.replace(/\/$/, '');
const SHARE_BASE = env => `https://${env.WORKER_HOST}`.replace(/\/$/, '');

const json = (b, s = 200, h = {}) => new Response(JSON.stringify(b), {
  status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...h } });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const id = () => crypto.randomUUID().replace(/-/g, '').slice(0, 12);

function text(v, max) { const s = String(v ?? '').trim(); return s.length > max ? null : s; }

async function eq(a, b) {
  const enc = s => new TextEncoder().encode(String(s ?? ''));
  const x = enc(a), y = enc(b);
  if (x.length !== y.length) return false;
  let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i];
  return d === 0;
}

// Rate limit failed password attempts: 10 failures per 10 minutes per IP.
async function locked(env, ip) {
  const win = Math.floor(Date.now() / 600000);
  const key = `${ip}:${win}`;
  const row = await env.DB.prepare('SELECT failures FROM auth_attempts WHERE key=?').bind(key).first();
  return (row?.failures ?? 0) >= 10;
}
async function recordFailure(env, ip) {
  const now = Date.now(), win = Math.floor(now / 600000), key = `${ip}:${win}`;
  await env.DB.prepare('INSERT INTO auth_attempts(key,failures,expires_at) VALUES(?,1,?) ON CONFLICT(key) DO UPDATE SET failures=failures+1')
    .bind(key, now + 660000).run();
}

// Resolve a single access password into: 'officer' | 'guild' | 'pug'.
// Still accepts legacy x-officer-key / x-guild-key headers for compatibility.
async function resolveAccess(req, env, ip, bodyKey) {
  if (await locked(env, ip)) return { error: 'Too many wrong attempts. Try again in 10 minutes.', status: 429 };
  const candidates = [
    bodyKey,
    req.headers.get('x-access-key'),
    req.headers.get('x-officer-key'),
    req.headers.get('x-guild-key'),
  ].map(v => String(v ?? '').trim()).filter(Boolean);

  for (const given of candidates) {
    if (env.OFFICER_KEY && await eq(given, env.OFFICER_KEY)) return { ok: true, access: 'officer', membership: 'guild' };
    if (env.GUILD_KEY && await eq(given, env.GUILD_KEY)) return { ok: true, access: 'guild', membership: 'guild' };
    if (env.PUG_KEY && await eq(given, env.PUG_KEY)) return { ok: true, access: 'pug', membership: 'pug' };
  }
  await recordFailure(env, ip);
  return { error: 'Wrong password.', status: 401 };
}

// level: 'signup' (guild, pug, or officer) | 'guild' (alias for signup) | 'officer' (officer only)
async function auth(req, env, level, ip) {
  const res = await resolveAccess(req, env, ip);
  if (res.error) return res;
  if (level === 'officer' && res.access !== 'officer') {
    await recordFailure(env, ip);
    return { error: 'Raid leader password required.', status: 401 };
  }
  return res;
}

const cors = (env, extra = {}) => ({
  'access-control-allow-origin': `https://${env.SITE_HOST}`,
  'access-control-allow-headers': 'content-type, x-access-key, x-guild-key, x-officer-key',
  'access-control-allow-methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
  ...extra,
});

async function raidsVisible(env, view = 'upcoming') {
  const cutoff = Math.floor(Date.now() / 1000) - SHOW_AFTER_START_SEC;
  if (view === 'archive') {
    const { results } = await env.DB.prepare(`
      SELECT r.*,
        MIN(r.size, (SELECT COUNT(*) FROM signups s WHERE s.raid_id = r.id AND s.status IN ('Going','Late'))) AS seats
      FROM raids r WHERE r.cancelled = 1 OR r.starts_at < ? ORDER BY r.starts_at DESC, r.created_at DESC`).bind(cutoff).all();
    return (results ?? []).map(r => ({ ...r, finished: r.cancelled === 0 && r.starts_at < cutoff }));
  }
  const { results } = await env.DB.prepare(`
    SELECT r.*,
      MIN(r.size, (SELECT COUNT(*) FROM signups s WHERE s.raid_id = r.id AND s.status IN ('Going','Late'))) AS seats
    FROM raids r WHERE r.starts_at >= ? AND r.cancelled = 0 ORDER BY r.starts_at ASC, r.created_at ASC`).bind(cutoff).all();
  return (results ?? []).map(r => ({ ...r, finished: false }));
}

async function raidWith(env, raidId) {
  const raid = await env.DB.prepare('SELECT * FROM raids WHERE id=?').bind(raidId).first();
  if (!raid) return null;
  const { results } = await env.DB.prepare('SELECT * FROM signups WHERE raid_id=? ORDER BY id').bind(raidId).all();
  const rows = (results ?? []).map(r => ({ ...r, membership: r.membership === 'pug' ? 'pug' : 'guild' }));
  const seats = assignSeats(rows, raid.size);
  return { ...raid, readonly: raid.cancelled === 1 || Date.now() / 1000 > raid.starts_at + SHOW_AFTER_START_SEC,
    seats: seats.count, seated: seats.seated, bench: seats.bench, other: seats.other, total: rows.length };
}

function validateRaid(body) {
  const title = text(body.title, MAX_TITLE); if (!title) return { error: 'Title is required (80 characters max).' };
  const raidName = text(body.raid_name, 60) || 'Custom raid';
  const size = Number(body.size);
  if (!Number.isInteger(size) || size < 1 || size > 100) return { error: 'Raid size must be 1–100.' };
  const notes = text(body.notes, MAX_NOTES) === null ? null : String(body.notes ?? '').trim();
  if (notes === null) return { error: 'Notes are too long (2000 characters max).' };
  let startsAt;
  if (body.starts_at !== undefined && body.starts_at !== null && body.starts_at !== '') {
    const epoch = Number(body.starts_at);
    if (!Number.isInteger(epoch) || epoch < 1577836800 || epoch > 4102444800) {
      return { error: 'Pick a valid date and time.' };
    }
    startsAt = epoch;
  } else {
    const pref = body.dst_pref === 'est' ? 'est' : body.dst_pref === 'edt' ? 'edt' : 'auto';
    const t = easternWallToUtc(body.starts_local, pref);
    if (!t.ok) return { error: t.error, ambiguous: !!t.ambiguous };
    startsAt = t.epoch;
  }
  const dur = Number(body.duration_min ?? 180);
  if (!Number.isInteger(dur) || dur < 30 || dur > 600) return { error: 'Duration must be 30–600 minutes.' };
  return { v: { title, raid_name: raidName, size, notes, starts_at: startsAt, duration_min: dur } };
}

async function readBody(req) {
  try { const b = await req.json(); return b && typeof b === 'object' ? b : {}; } catch { return {}; }
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const ip = req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || 'local';
    const path = url.pathname;

    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env) });

    // ---- Discord share page (server-rendered, no HTTP redirect) ----
    if (path.startsWith('/r/')) return sharePage(env, path.slice(3).replace(/\/$/, ''), url);

    if (!path.startsWith('/api/')) return json({ error: 'Not found' }, 404, cors(env));

    try {
      if (req.method === 'GET' && path === '/api/config') return json({ worker: SHARE_BASE(env), site: SITE_BASE(env) }, 200, cors(env));
      if (req.method === 'POST' && path === '/api/auth/check') {
        const b = await readBody(req);
        const a = await resolveAccess(req, env, ip, b.password);
        if (a.error) return json(a, a.status, cors(env));
        return json({ ok: true, access: a.access, membership: a.membership }, 200, cors(env));
      }
      if (req.method === 'GET' && path === '/api/raids') {
        const view = url.searchParams.get('view') === 'archive' ? 'archive' : 'upcoming';
        return json({ raids: await raidsVisible(env, view), view }, 200, cors(env));
      }
      if (req.method === 'GET' && path.startsWith('/api/raids/')) {
        const r = await raidWith(env, path.split('/')[3]);
        return r ? json({ raid: r }, 200, cors(env)) : json({ error: 'Raid not found' }, 404, cors(env));
      }

      // ---- Officer / Raid leader: create raid ----
      if (req.method === 'POST' && path === '/api/raids') {
        const a = await auth(req, env, 'officer', ip); if (a.error) return json(a, a.status, cors(env));
        const v = validateRaid(await readBody(req)); if (v.error) return json(v, 400, cors(env));
        const rid = id();
        await env.DB.prepare('INSERT INTO raids(id,title,raid_name,size,notes,starts_at,duration_min,created_at) VALUES(?,?,?,?,?,?,?,?)')
          .bind(rid, v.v.title, v.v.raid_name, v.v.size, v.v.notes, v.v.starts_at, v.v.duration_min, Math.floor(Date.now() / 1000)).run();
        return json({ ok: true, raid: await raidWith(env, rid) }, 200, cors(env));
      }

      if (path.startsWith('/api/raids/') && req.method !== 'GET') {
        const parts = path.split('/');
        const raidId = parts[3], sub = parts[4];
        const raid = await env.DB.prepare('SELECT * FROM raids WHERE id=?').bind(raidId).first();
        if (!raid) return json({ error: 'Raid not found' }, 404, cors(env));

        // ---- Officer: edit / cancel ----
        if (!sub && (req.method === 'PATCH' || req.method === 'DELETE')) {
          const a = await auth(req, env, 'officer', ip); if (a.error) return json(a, a.status, cors(env));
          if (req.method === 'DELETE') {
            await env.DB.prepare('UPDATE raids SET cancelled=1, version=version+1 WHERE id=?').bind(raidId).run();
            return json({ ok: true, raid: await raidWith(env, raidId) }, 200, cors(env));
          }
          const body = await readBody(req);
          if (body.cancelled === 0 && Object.keys(body).length === 1) {
            await env.DB.prepare('UPDATE raids SET cancelled=0, version=version+1 WHERE id=?').bind(raidId).run();
            return json({ ok: true, raid: await raidWith(env, raidId) }, 200, cors(env));
          }
          const hasEpoch = body.starts_at !== undefined && body.starts_at !== null && body.starts_at !== '';
          const v = validateRaid({ title: body.title ?? raid.title, raid_name: body.raid_name ?? raid.raid_name,
            size: body.size ?? raid.size, notes: body.notes ?? raid.notes, duration_min: body.duration_min ?? raid.duration_min,
            ...(hasEpoch ? { starts_at: body.starts_at } : { starts_local: body.starts_local ? body.starts_local : utcToEastern(raid.starts_at).split(' ')[0], dst_pref: body.dst_pref }) });
          if (v.error) return json(v, 400, cors(env));
          const merged = { v: v.v };
          const startsAt = (hasEpoch || body.starts_local) ? merged.v.starts_at : raid.starts_at;
          const cardChanged = merged.v.title !== raid.title || startsAt !== raid.starts_at || merged.v.raid_name !== raid.raid_name;
          await env.DB.prepare('UPDATE raids SET title=?,raid_name=?,size=?,notes=?,starts_at=?,duration_min=?,version=version+? WHERE id=?')
            .bind(merged.v.title, merged.v.raid_name, merged.v.size, merged.v.notes, startsAt, merged.v.duration_min, cardChanged ? 1 : 0, raidId).run();
          return json({ ok: true, raid: await raidWith(env, raidId) }, 200, cors(env));
        }

        // ---- Officer: remove a signup ----
        if (sub === 'signups' && parts[5] && req.method === 'DELETE') {
          const a = await auth(req, env, 'officer', ip); if (a.error) return json(a, a.status, cors(env));
          await env.DB.prepare('DELETE FROM signups WHERE id=? AND raid_id=?').bind(Number(parts[5]), raidId).run();
          return json({ ok: true, raid: await raidWith(env, raidId) }, 200, cors(env));
        }

        // ---- Guild / PUG / Raid leader: upsert signup ----
        if (sub === 'signups' && req.method === 'PUT') {
          const a = await auth(req, env, 'signup', ip); if (a.error) return json(a, a.status, cors(env));
          const r = await raidWith(env, raidId);
          if (r.readonly) return json({ error: 'This raid is cancelled or has already started; signups are closed.' }, 409, cors(env));
          const b = await readBody(req);
          const name = text(b.name, MAX_NAME); if (!name) return json({ error: 'Character name is required (40 characters max).' }, 400, cors(env));
          const cls = text(b.class, 20); const spec = text(b.spec, 30);
          if (!CLASSES[cls] || !CLASSES[cls].includes(spec)) return json({ error: 'Pick a class and spec from the list.' }, 400, cors(env));
          const status = STATUSES.includes(b.status) ? b.status : null; if (!status) return json({ error: 'Pick a status.' }, 400, cors(env));
          const chosen = b.role === 'tank' ? 'tank' : null;
          const role = roleFor(cls, spec, chosen);
          const now = Date.now();
          const nameNorm = normalizeName(name);
          const existing = await env.DB.prepare('SELECT * FROM signups WHERE raid_id=? AND name_norm=?').bind(raidId, nameNorm).first();
          const seated = status === 'Going' || status === 'Late';
          // Editing keeps priority; (re)committing after Tentative/Out goes to the back.
          const committedAt = seated ? (existing?.committed_at ?? now) : null;
          const membership = a.access === 'officer' && existing?.membership ? existing.membership : a.membership;
          if (existing) {
            await env.DB.prepare('UPDATE signups SET name=?,class=?,spec=?,role=?,status=?,membership=?,committed_at=?,updated_at=? WHERE id=?')
              .bind(name, cls, spec, role, status, membership, committedAt, now, existing.id).run();
          } else {
            await env.DB.prepare('INSERT INTO signups(raid_id,name_norm,name,class,spec,role,status,membership,committed_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)')
              .bind(raidId, nameNorm, name, cls, spec, role, status, membership, committedAt, now).run();
          }
          return json({ ok: true, raid: await raidWith(env, raidId) }, 200, cors(env));
        }
      }
      return json({ error: 'Not found' }, 404, cors(env));
    } catch (e) {
      if (String(e?.message || '').includes('UNIQUE')) return json({ error: 'That character is already signed up for this raid.' }, 409, cors(env));
      return json({ error: 'Something went wrong. Please try again.' }, 500, cors(env));
    }
  },
};

function imageFor(env, raidName) {
  const file = ['Barrow Deeps', 'Hyjal Summit', "Onyxia's Lair"].includes(raidName)
    ? raidName.toLowerCase().replace(/[^a-z]+/g, '-') : 'infusion';
  return `${SITE_BASE(env)}/assets/${file}.jpg`;
}

async function sharePage(env, raidId, url) {
  const v = Number(url.searchParams.get('v')) || 1;
  const raid = await env.DB.prepare('SELECT * FROM raids WHERE id=?').bind(raidId).first();
  const site = SITE_BASE(env);
  const shareUrl = `${SHARE_BASE(env)}/r/${encodeURIComponent(raidId)}?v=${v}`;
  const page = (title, body, tags) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>${tags}<meta name="robots" content="noindex">
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0E1610;color:#E4F2E4;font:18px/1.5 system-ui,sans-serif}main{max-width:34rem;padding:2rem;text-align:center}h1{color:#6FDC5A;font-size:1.6rem;margin:0 0 .5rem}p{color:#9DB89F;margin:.3rem 0}a{color:#6FDC5A}</style></head>
<body><main><h1>Infusion</h1>${body}</main></body></html>`;
  if (!raid) return new Response(page('Raid not found', '<p>Raid not found. This raid may have been removed.</p>', ''), { headers: { 'content-type': 'text/html; charset=utf-8', 'x-robots-tag': 'noindex' } });
  const target = `${site}/?raid=${encodeURIComponent(raid.id)}&v=${v}`;
  const og = (p, c) => `<meta property="${p}" content="${esc(c)}">`;
  const when = formatEastern(raid.starts_at);
  const imgUrl = imageFor(env, raid.raid_name);
  const tags = `${og('og:type', 'website')}${og('og:site_name', 'Infusion')}${og('og:title', raid.cancelled ? `${raid.title} — Cancelled` : `${raid.title} · ${raid.raid_name}`)}
${og('og:description', raid.cancelled ? 'This raid was cancelled.' : `${when} · Tap to sign up`)}${og('og:image', imgUrl)}${og('og:image:secure_url', imgUrl)}${og('og:image:type', 'image/jpeg')}
${og('og:image:width', 1280)}${og('og:image:height', 720)}${og('og:url', shareUrl)}<meta name="twitter:card" content="summary_large_image"><meta name="twitter:image" content="${esc(imgUrl)}">
<link rel="canonical" href="${esc(target)}">`;
  const body = raid.cancelled
    ? `<p><strong>${esc(raid.title)}</strong> was cancelled.</p><p><a href="${esc(site)}">Open raid board</a></p>`
    : `<p>${esc(raid.title)}</p><p>${esc(when)}</p><p><a href="${esc(target)}">Open raid</a></p>
<meta http-equiv="refresh" content="0; url=${esc(target)}"><script>location.replace(${JSON.stringify(target)});</script>`;
  return new Response(page(raid.title, body, tags), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': `public, max-age=${raid.cancelled ? 300 : 60}` } });
}
