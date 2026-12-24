(() => {
  const API = window.INFUSION.api.replace(/\/$/, '');
  const $ = (s, r = document) => r.querySelector(s);
  const CLASSES = {
    Druid: ['#FF7D0A', ['Balance', 'Feral Combat', 'Restoration']],
    Hunter: ['#ABD473', ['Beast Mastery', 'Marksmanship', 'Survival']],
    Mage: ['#69CCF0', ['Arcane', 'Fire', 'Frost']],
    Paladin: ['#F58CBA', ['Holy', 'Protection', 'Retribution']],
    Priest: ['#FFFFFF', ['Discipline', 'Holy', 'Shadow']],
    Rogue: ['#FFF569', ['Assassination', 'Combat', 'Subtlety']],
    Shaman: ['#0070DE', ['Elemental', 'Enhancement', 'Restoration']],
    Warlock: ['#9482C9', ['Affliction', 'Demonology', 'Destruction']],
    Warrior: ['#C79C6E', ['Arms', 'Fury', 'Protection']],
  };
  const RAIDS = [['Barrow Deeps', 10], ['Hyjal Summit', 20], ["Onyxia's Lair", 40], ['Custom raid', 20]];
  const STATUSES = ['Going', 'Late', 'Tentative', 'Out'];
  const ACCESS_LABELS = { officer: 'Raid Leader', guild: 'Guild', pug: 'PUG' };
  const STORAGE_KEY = 'infusion_access_key';
  const SPEC_ICON = (cls, spec, role) => {
    if (cls === 'Druid' && spec === 'Feral Combat') return role === 'tank' ? 'assets/icons/druid-feral-tank.jpg' : 'assets/icons/druid-feral.jpg';
    const slug = `${cls}-${spec}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return `assets/icons/${slug}.jpg`;
  };
  const ROLE_ICON = { tank: 'assets/icons/role-tank.jpg', healer: 'assets/icons/role-healer.jpg', melee: 'assets/icons/role-melee.jpg', ranged: 'assets/icons/role-ranged.jpg' };

  const mem = { key: '', access: '', config: null, raid: null, openedNew: false, listView: 'upcoming' };
  const h = () => ({ 'content-type': 'application/json', ...(mem.key ? { 'x-access-key': mem.key } : {}) });
  const isOfficer = () => mem.access === 'officer';

  const el = (tag, attrs = {}, text) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) if (v !== undefined && v !== null) e.setAttribute(k, v);
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const fmtLocal = (s) => new Date(s * 1000).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  const fmtET = (s) => new Date(s * 1000).toLocaleString('en-US', { timeZone: 'America/New_York', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  const fmtWhenOnce = (s) => {
    const local = fmtLocal(s);
    const diff = s - Math.floor(Date.now() / 1000);
    let rel = '';
    if (diff > 0 && diff < 3600) rel = `in ${Math.max(1, Math.round(diff / 60))} min`;
    else if (diff >= 3600 && diff < 86400) rel = `in ${Math.round(diff / 3600)}h`;
    else if (diff >= 86400) rel = `in ${Math.round(diff / 86400)} day${Math.round(diff / 86400) === 1 ? '' : 's'}`;
    else if (diff < 0) rel = 'started';
    const userTz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
    const sameZone = userTz === 'America/New_York';
    const base = sameZone ? local : `${local} (${fmtET(s)})`;
    return rel ? `${base} · ${rel}` : base;
  };

  async function api(path, opts = {}) {
    const res = await fetch(API + path, { ...opts, headers: { ...h(), ...(opts.headers || {}) } });
    let body = {}; try { body = await res.json(); } catch { /* empty */ }
    if (!res.ok) { const e = new Error(body.error || `Request failed (${res.status})`); e.status = res.status; e.body = body; throw e; }
    return body;
  }
  function showErr(node, msg) {
    if (!node) return;
    if (!msg) { node.hidden = true; node.textContent = ''; return; }
    node.hidden = false; node.textContent = msg; node.classList.remove('shake'); void node.offsetWidth; node.classList.add('shake');
  }
  function showShareMsg(msg) {
    const n = $('#share-msg'); if (!n) return;
    n.textContent = msg; n.hidden = !msg;
    if (msg) setTimeout(() => { if (n.textContent === msg) n.hidden = true; }, 3500);
  }
  function saveSessionKey(key) {
    try { if (key) sessionStorage.setItem(STORAGE_KEY, key); else sessionStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
  }
  function loadSessionKey() {
    try { return sessionStorage.getItem(STORAGE_KEY) || ''; } catch { return ''; }
  }

  function showGate(msg = '') {
    $('#site-header').hidden = true;
    $('#app').hidden = true;
    $('#gate').hidden = false;
    showErr($('#gate-err'), msg);
    $('#gate-key').focus();
  }
  function showApp() {
    $('#gate').hidden = true;
    $('#site-header').hidden = false;
    $('#app').hidden = false;
    const s = $('#pw-state');
    s.textContent = ACCESS_LABELS[mem.access] || mem.access;
    s.className = 'pw-state is-' + mem.access;
    s.hidden = !mem.access;
    if ($('#new-raid')) $('#new-raid').hidden = !isOfficer();
  }

  async function unlockWith(key, silent = false) {
    const res = await api('/api/auth/check', { method: 'POST', body: JSON.stringify({ password: key }) });
    mem.key = key;
    mem.access = res.access;
    saveSessionKey(key);
    if (!silent) {
      $('#gate-key').value = '';
      showErr($('#gate-err'), '');
    }
    showApp();
    await render();
    if (wantNew && isOfficer() && !mem.openedNew) {
      mem.openedNew = true;
      openRaidDialog(null);
    }
  }

  // ---- Routing ----
  const params = new URLSearchParams(location.search);
  const raidId = params.get('raid');
  const wantNew = params.get('new') === '1';
  document.body.dataset.view = raidId ? 'raid' : 'list';

  // ---- Site password gate ----
  $('#pw-toggle').addEventListener('click', () => {
    const inp = $('#gate-key');
    const btn = $('#pw-toggle');
    const show = inp.type === 'password';
    inp.type = show ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(show));
    btn.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    btn.title = show ? 'Hide password' : 'Show password';
    btn.querySelector('.ico-eye').hidden = show;
    btn.querySelector('.ico-eye-off').hidden = !show;
    inp.focus();
  });
  $('#gate-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const key = $('#gate-key').value.trim();
    if (!key) { showErr($('#gate-err'), 'Enter a password.'); return; }
    $('#gate-submit').disabled = true;
    try {
      await unlockWith(key);
    } catch (err) {
      showErr($('#gate-err'), err.message || 'Wrong password.');
    } finally {
      $('#gate-submit').disabled = false;
    }
  });
  $('#pw-logout').addEventListener('click', () => {
    mem.key = ''; mem.access = ''; mem.openedNew = false;
    saveSessionKey('');
    showGate();
  });

  async function loadConfig() {
    if (!mem.config) { try { mem.config = await api('/api/config'); } catch { mem.config = { worker: location.origin + API }; } }
    return mem.config;
  }

  async function render() {
    const app = $('#app'); app.innerHTML = '';
    if (raidId) {
      app.appendChild($('#tpl-raid').content.cloneNode(true));
      try { const { raid } = await api('/api/raids/' + encodeURIComponent(raidId)); mem.raid = raid; renderRaid(raid); }
      catch (e) { app.innerHTML = ''; app.appendChild(el('section', { class: 'card empty' }, e.status === 404 ? 'Raid not found. It may have been removed.' : e.message)); }
    } else {
      app.appendChild($('#tpl-list').content.cloneNode(true));
      document.querySelectorAll('.tab').forEach(btn => {
        btn.classList.toggle('is-active', btn.dataset.view === mem.listView);
      });
      let raids = [];
      try { ({ raids } = await api('/api/raids?view=' + encodeURIComponent(mem.listView))); }
      catch (e) { $('#raids').appendChild(el('div', { class: 'card empty' }, 'Could not load raids: ' + e.message)); }
      renderList(raids);
    }
    showApp();
  }

  function meterEl(seats, size) {
    const m = el('div', { class: 'meter' });
    const bar = el('div', { class: 'meter-bar' });
    bar.appendChild(el('div', { class: 'meter-fill', style: `width:${Math.min(100, seats / size * 100)}%` }));
    m.appendChild(bar);
    m.appendChild(el('div', { class: 'meter-num' }, `${seats} / ${size}`));
    return m;
  }

  const RAID_ART = new Map([
    ['Barrow Deeps', 'barrow-deeps'],
    ['Hyjal Summit', 'hyjal-summit'],
    ["Onyxia's Lair", 'onyxia-s-lair'],
  ]);
  const artSrcFor = (name) => 'assets/' + (RAID_ART.get(name) || 'infusion') + '.webp';
  function addRaidArt(container, name, compact = false) {
    container.querySelectorAll('.encounter-frame').forEach(n => n.remove());
    container.prepend(el('img', {
      class: compact ? 'encounter-frame' : 'encounter-frame detail-frame',
      src: artSrcFor(name),
      width: 1280,
      height: 720,
      alt: name || 'Custom raid',
      decoding: 'async',
    }));
  }

  function renderList(raids) {
    const box = $('#raids'); box.innerHTML = '';
    if (!raids.length) {
      box.appendChild(el('div', { class: 'card empty' }, mem.listView === 'archive' ? 'No past or cancelled raids yet.' : 'No upcoming raids. Check back soon.'));
      return;
    }
    for (const r of raids) {
      const a = el('a', { class: 'card raid-card' + (r.cancelled ? ' is-cancelled' : r.finished ? ' is-finished' : ''), href: `./?raid=${encodeURIComponent(r.id)}` });
      const t = el('div');
      const eye = el('div', { class: 'eye-row' });
      eye.appendChild(el('p', { class: 'eyebrow' }, r.raid_name));
      if (r.cancelled) eye.appendChild(el('span', { class: 'pill-state is-cancelled' }, 'Cancelled'));
      else if (r.finished) eye.appendChild(el('span', { class: 'pill-state is-finished' }, 'Finished'));
      t.appendChild(eye);
      t.appendChild(el('h2', { style: 'margin:0' }, r.title));
      t.appendChild(el('p', { class: 'when muted' }, fmtWhenOnce(r.starts_at)));
      addRaidArt(a, r.raid_name, true);
      a.appendChild(t);
      a.appendChild(meterEl(r.seats, r.size));
      if (r.notes && r.notes.trim()) {
        const det = el('details', { class: 'card-notes' });
        const sum = el('summary', {}, 'Notes & loot rules');
        sum.addEventListener('click', (ev) => { ev.stopPropagation(); });
        det.addEventListener('click', (ev) => { ev.stopPropagation(); });
        det.appendChild(sum);
        det.appendChild(el('p', { class: 'card-notes-body' }, r.notes));
        a.appendChild(det);
      }
      box.appendChild(a);
    }
  }

  function fillSelect(sel, items, keep) {
    const prev = keep ?? sel.value; sel.innerHTML = '';
    for (const [v, label] of items.map(i => Array.isArray(i) ? i : [i, i])) sel.appendChild(el('option', { value: v }, label));
    if ([...sel.options].some(o => o.value === prev)) sel.value = prev;
  }

  // ---- Raid-Helper style quick roster overview ----
  function renderQuickRoster(r) {
    const qr = $('#quick-roster'); qr.innerHTML = '';
    const orderNum = new Map();
    [...r.seated, ...r.bench, ...r.other].forEach((p, idx) => orderNum.set(p.id, idx + 1));

    const groups = [
      ['Tank', r.seated.filter(p => p.role === 'tank'), ROLE_ICON.tank],
      ['Healer', r.seated.filter(p => p.role === 'healer'), ROLE_ICON.healer],
      ['Melee', r.seated.filter(p => p.role === 'melee'), ROLE_ICON.melee],
      ['Ranged', r.seated.filter(p => p.role === 'ranged'), ROLE_ICON.ranged],
    ];

    let any = false;
    for (const [label, rows, roleIcon] of groups) {
      if (!rows.length) continue;
      any = true;
      const g = el('div', { class: 'qr-group' });
      const gl = el('div', { class: 'qr-label' });
      gl.appendChild(el('img', { class: 'role-ico', src: roleIcon, width: 16, height: 16, alt: '' }));
      gl.appendChild(document.createTextNode(`${label} (${rows.length})`));
      g.appendChild(gl);
      const chips = el('div', { class: 'qr-list' });
      for (const p of rows) {
        const color = CLASSES[p.class]?.[0] || 'var(--muted)';
        const isPug = p.membership === 'pug';
        const chip = el('span', { class: 'qr-chip' + (isPug ? ' is-pug' : '') });
        chip.appendChild(el('img', { class: 'spec-ico', src: SPEC_ICON(p.class, p.spec, p.role), width: 18, height: 18, alt: `${p.spec} ${p.class}`, title: `${p.spec} ${p.class}` }));
        chip.appendChild(el('span', { class: 'qr-num' }, String(orderNum.get(p.id) || '')));
        const nm = el('span', { class: 'qr-name' }, p.name); nm.style.color = color;
        chip.appendChild(nm);
        if (p.status === 'Late') chip.appendChild(el('span', { class: 'qr-note' }, 'Late'));
        if (isPug) chip.appendChild(el('span', { class: 'tag-pug' }, 'PUG'));
        chips.appendChild(chip);
      }
      g.appendChild(chips);
      qr.appendChild(g);
    }

    if (r.bench.length) {
      any = true;
      const b = el('div', { class: 'qr-extra muted' });
      b.appendChild(el('strong', {}, `Bench (${r.bench.length}): `));
      b.appendChild(document.createTextNode(r.bench.map(p => p.name + (p.membership === 'pug' ? ' [PUG]' : '')).join(', ')));
      qr.appendChild(b);
    }
    const tent = r.other.filter(p => p.status === 'Tentative');
    const out = r.other.filter(p => p.status === 'Out');
    if (tent.length) {
      any = true;
      const b = el('div', { class: 'qr-extra muted' });
      b.appendChild(el('strong', {}, `Tentative (${tent.length}): `));
      b.appendChild(document.createTextNode(tent.map(p => p.name + (p.membership === 'pug' ? ' [PUG]' : '')).join(', ')));
      qr.appendChild(b);
    }
    if (out.length) {
      any = true;
      const b = el('div', { class: 'qr-extra muted' });
      b.appendChild(el('strong', {}, `Out (${out.length}): `));
      b.appendChild(document.createTextNode(out.map(p => p.name + (p.membership === 'pug' ? ' [PUG]' : '')).join(', ')));
      qr.appendChild(b);
    }
    if (!any) qr.appendChild(el('div', { class: 'qr-extra muted' }, 'No signups yet.'));

    const extraCount = r.bench.length + tent.length;
    $('#r-quick-count').textContent = `${r.seats}/${r.size}` + (extraCount ? ` (+${extraCount})` : '');
  }

  function renderRaid(r) {
    mem.raid = r;
    $('#r-raid-name').textContent = r.raid_name;
    $('#r-title').textContent = r.title;
    $('#r-when').textContent = fmtWhenOnce(r.starts_at);
    $('#r-size').textContent = ` / ${r.size}`;
    $('#r-seats').textContent = r.seats;
    $('#r-fill').style.width = Math.min(100, r.seats / r.size * 100) + '%';

    const flag = $('#r-flags');
    if (r.cancelled) { flag.textContent = 'This raid was cancelled.'; flag.style.color = 'var(--danger)'; flag.hidden = false; }
    else if (r.readonly) { flag.textContent = 'This raid has started. The roster is read-only.'; flag.style.color = ''; flag.hidden = false; }
    else flag.hidden = true;

    // Raid-Helper style top overview
    renderQuickRoster(r);

    // Notes & loot rules
    const notesEl = $('#r-notes');
    if (r.notes && r.notes.trim()) {
      notesEl.textContent = r.notes;
      notesEl.classList.remove('muted');
      $('#notes-card').hidden = false;
    } else if (isOfficer()) {
      notesEl.textContent = 'No notes yet. Tap Edit to add loot rules, consumables, or pull instructions.';
      notesEl.classList.add('muted');
      $('#notes-card').hidden = false;
    } else {
      $('#notes-card').hidden = true;
    }
    $('#edit-notes').hidden = !isOfficer();
    $('#edit-raid').hidden = !isOfficer();
    $('#cancel-raid').hidden = !isOfficer() || !!r.cancelled;
    $('#restore-raid').hidden = !isOfficer() || !r.cancelled;

    // Signup box
    $('#signup-box').hidden = !!r.readonly;
    if (!r.readonly) {
      $('#signup-h').textContent = mem.access === 'pug' ? 'Sign up (PUG)' : 'Sign up';
      $('#signup-save').textContent = mem.access === 'pug' ? 'Sign up as PUG' : 'Sign up';
    }

    // Banner image below signup for clean mobile above-the-fold
    const artWrap = $('#raid-art-wrap');
    artWrap.innerHTML = '';
    addRaidArt(artWrap, r.raid_name, false);

    // Detailed roster
    const roster = $('#roster'); roster.innerHTML = ''; const jump = $('#jump'); jump.innerHTML = '';
    let any = false;
    const mk = (cls, name, rows, id) => {
      const sec = $('#tpl-group').content.cloneNode(true); const s = sec.querySelector('.group'); s.id = id;
      if (cls) s.classList.add(cls);
      s.querySelector('.g-name').textContent = name; s.querySelector('.count').textContent = rows.length;
      const ul = s.querySelector('.g-list');
      for (const p of rows) ul.appendChild(rowEl(p));
      jump.appendChild(el('a', { href: '#' + id, class: 'jump-link', hidden: rows.length ? null : '' }, `${name} ${rows.length}`));
      roster.appendChild(sec); any = any || rows.length > 0;
    };
    mk('', 'Tanks', r.seated.filter(p => p.role === 'tank'), 'g-tank');
    mk('', 'Healers', r.seated.filter(p => p.role === 'healer'), 'g-healer');
    mk('', 'Melee', r.seated.filter(p => p.role === 'melee'), 'g-melee');
    mk('', 'Ranged', r.seated.filter(p => p.role === 'ranged'), 'g-ranged');
    mk('bench', 'Bench', r.bench, 'g-bench');
    mk('other', 'Tentative & Out', r.other, 'g-other');
    $('#roster-empty').hidden = any;

    fillSelect($('#s-class'), Object.keys(CLASSES).map(c => [c, c]));
    const syncSpec = () => {
      fillSelect($('#s-spec'), CLASSES[$('#s-class').value][1]);
      $('#s-role-wrap').hidden = $('#s-spec').value !== 'Feral Combat';
    };
    $('#s-class').onchange = syncSpec;
    $('#s-spec').onchange = () => { $('#s-role-wrap').hidden = $('#s-spec').value !== 'Feral Combat'; };
    syncSpec();
    fillSelect($('#s-status'), STATUSES.map(s => [s, s]));
  }

  function rowEl(p) {
    const li = $('#tpl-row').content.cloneNode(true); const row = li.querySelector('.prow');
    const color = CLASSES[p.class]?.[0] || 'var(--muted)';
    const isPug = p.membership === 'pug';
    if (isPug) row.classList.add('is-pug');
    if (isOfficer()) row.classList.add('officer-mode');
    const ico = row.querySelector('.spec-ico-lg');
    ico.src = SPEC_ICON(p.class, p.spec, p.role);
    ico.alt = `${p.spec} ${p.class}`;
    ico.title = `${p.spec} ${p.class}`;
    row.querySelector('.p-name').textContent = p.name;
    row.querySelector('.p-name').style.color = color;
    row.querySelector('.tag-pug').hidden = !isPug;
    const sub = row.querySelector('.p-sub');
    sub.textContent = `${p.spec} ${p.class}` + (p.role === 'tank' && p.spec === 'Feral Combat' ? ' · Tank' : '') + (isPug ? ' · Non-guild' : '');
    const st = row.querySelector('.status'); st.textContent = p.status; st.className = 'status status-' + p.status.toLowerCase();
    const rm = row.querySelector('[data-remove]'); rm.hidden = !isOfficer();
    rm.addEventListener('click', async () => {
      if (!isOfficer()) return;
      if (!confirm(`Remove ${p.name} from this raid?`)) return;
      try { const { raid } = await api(`/api/raids/${r0()}/signups/${p.id}`, { method: 'DELETE' }); renderRaid(raid); }
      catch (e) { showErr($('#signup-err'), e.message); }
    });
    return li;
  }
  const r0 = () => mem.raid.id;

  // ---- Copy helper with iOS Safari fallback ----
  async function copyText(str) {
    if (navigator.clipboard && window.isSecureContext) {
      try { await navigator.clipboard.writeText(str); return true; } catch { /* fallback */ }
    }
    const ta = el('textarea', { readonly: '' });
    ta.value = str;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    ta.remove();
    return ok;
  }

  // ---- Signup submit ----
  document.addEventListener('submit', async (e) => {
    if (e.target.id !== 'signup-form') return;
    e.preventDefault();
    const f = e.target;
    const body = { name: f.name.value.trim(), class: f.class.value, spec: f.spec.value, status: f.status.value, role: f.role.value };
    $('#signup-save').disabled = true;
    try {
      const { raid } = await api(`/api/raids/${r0()}/signups`, { method: 'PUT', body: JSON.stringify(body) });
      f.name.value = '';
      renderRaid(raid);
      showErr($('#signup-err'), '');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      if (err.status === 401) { saveSessionKey(''); mem.key = ''; mem.access = ''; showGate('Session expired. Enter your password again.'); }
      else showErr($('#signup-err'), err.message);
    } finally {
      $('#signup-save').disabled = false;
    }
  });

  // ---- Actions ----
  document.addEventListener('click', async (e) => {
    const t = e.target.closest('button'); if (!t) return;
    if (t.classList.contains('tab') && t.dataset.view) {
      mem.listView = t.dataset.view;
      render();
      return;
    }
    if (t.id === 'new-raid') { if (isOfficer()) openRaidDialog(null); }
    if (t.id === 'edit-raid') { if (isOfficer()) openRaidDialog(mem.raid); }
    if (t.id === 'edit-notes') { if (isOfficer()) openRaidDialog(mem.raid, true); }
    if (t.id === 'cancel-raid') {
      if (!isOfficer()) return;
      if (!confirm('Cancel this raid? Signups are kept and moved to Past & cancelled.')) return;
      try { const { raid } = await api(`/api/raids/${r0()}`, { method: 'DELETE' }); renderRaid(raid); }
      catch (err) { showErr($('#signup-err'), err.message); }
    }
    if (t.id === 'restore-raid') {
      if (!isOfficer()) return;
      try { const { raid } = await api(`/api/raids/${r0()}`, { method: 'PATCH', body: JSON.stringify({ cancelled: 0 }) }); renderRaid(raid); }
      catch (err) { showErr($('#signup-err'), err.message); }
    }
    if (t.id === 'copy-discord') {
      const c = await loadConfig(); const r = mem.raid;
      const shareUrl = `${c.worker}/r/${r.id}?v=${r.version}`;
      const text = [
        `⚔️ **${r.raid_name}** — ${r.title}`,
        `📅 <t:${r.starts_at}:F> (<t:${r.starts_at}:R>)`,
        `👥 **${r.seats}/${r.size}** signed up`,
        shareUrl,
      ].join('\n');
      const ok = await copyText(text);
      if (ok) {
        t.textContent = 'Copied!';
        showShareMsg('Paste into Discord — shows the formatted post, live countdown & thumbnail.');
        setTimeout(() => { t.textContent = 'Copy Discord link'; }, 2000);
      } else {
        window.prompt('Copy this for Discord:', text);
      }
    }
  });

  const pad2 = (n) => String(n).padStart(2, '0');
  const localParts = (d) => ({
    date: `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
    time: `${pad2(d.getHours())}:${pad2(d.getMinutes())}`,
  });

  function openRaidDialog(r, focusNotes = false) {
    const f = $('#raid-form'); f.reset(); showErr($('#raid-err'), '');
    fillSelect($('#raid-select'), RAIDS.map(([n]) => [n, n]));
    $('#raid-form-title').textContent = r ? 'Edit raid' : 'New raid';
    $('#raid-save').textContent = r ? 'Save changes' : 'Create raid';
    const sel = $('#raid-select'), custom = $('#custom-name'), wrap = $('#custom-wrap'), preview = $('#raid-preview');
    const def = r ? RAIDS.find(x => x[0] === r.raid_name) : RAIDS[0];
    sel.value = def ? def[0] : 'Custom raid';
    custom.value = r && !def ? r.raid_name : '';
    const sync = () => {
      wrap.hidden = sel.value !== 'Custom raid';
      custom.required = !wrap.hidden;
      preview.src = artSrcFor(sel.value);
      preview.alt = sel.value;
    };
    sel.onchange = () => { sync(); f.elements.size.value = RAIDS.find(x => x[0] === sel.value)[1]; };
    sync();
    if (r) {
      f.elements.title.value = r.title;
      f.elements.size.value = r.size;
      f.notes.value = r.notes;
      f.duration_min.value = r.duration_min;
      const lp = localParts(new Date(r.starts_at * 1000));
      f.elements.date.value = lp.date;
      f.elements.time.value = lp.time;
      f.dataset.id = r.id;
    } else {
      delete f.dataset.id;
      f.elements.size.value = def[1];
      const tomorrow = new Date();
      tomorrow.setDate(tomorrow.getDate() + 1);
      f.elements.date.value = localParts(tomorrow).date;
      f.elements.time.value = '20:00';
    }
    $('#raid-dialog').showModal();
    if (focusNotes) f.notes.focus(); else f.elements.title.focus();
  }

  $('#raid-form').addEventListener('submit', async (e) => {
    if (e.submitter?.value === 'cancel') return;
    e.preventDefault(); const f = e.target;
    if (!isOfficer()) return;
    const dStr = f.elements.date.value;
    const tStr = f.elements.time.value;
    if (!dStr || !tStr) { showErr($('#raid-err'), 'Pick a date and start time.'); return; }
    const [yy, mm, dd] = dStr.split('-').map(Number);
    const [hh, mi] = tStr.split(':').map(Number);
    const starts_at = Math.floor(new Date(yy, mm - 1, dd, hh, mi, 0).getTime() / 1000);
    if (!Number.isFinite(starts_at)) { showErr($('#raid-err'), 'Pick a valid date and time.'); return; }
    const body = {
      title: f.elements.title.value,
      raid_name: $('#raid-select').value === 'Custom raid' ? $('#custom-name').value.trim() : $('#raid-select').value,
      size: Number(f.size.value),
      notes: f.notes.value,
      duration_min: Number(f.duration_min.value),
      starts_at,
    };
    try {
      const { raid } = f.dataset.id
        ? await api(`/api/raids/${f.dataset.id}`, { method: 'PATCH', body: JSON.stringify(body) })
        : await api('/api/raids', { method: 'POST', body: JSON.stringify(body) });
      $('#raid-dialog').close();
      if (raidId) renderRaid(raid); else render();
    } catch (err) {
      showErr($('#raid-err'), err.message);
      e.preventDefault();
    }
  });

  // ---- Boot: auto-unlock saved tab key, else show gate ----
  const saved = loadSessionKey();
  if (saved) {
    unlockWith(saved, true).catch(() => { saveSessionKey(''); showGate(); });
  } else {
    showGate();
  }
})();
