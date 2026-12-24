#!/usr/bin/env python3
"""End-to-end UI check: desktop + 375px roster of 40, XSS as text, timezone labels, screenshots."""
import json, os, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright

PORT = 8791
BASE = f'http://127.0.0.1:{PORT}'
os.makedirs('tests/screenshots', exist_ok=True)
srv = subprocess.Popen(['node', 'dev/server.mjs', str(PORT)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)

def req(method, path, body=None, headers=None):
    data = json.dumps(body).encode() if body is not None else None
    r = urllib.request.Request(BASE + path, data=data, method=method, headers={'content-type': 'application/json', **(headers or {})})
    return json.loads(urllib.request.urlopen(r).read())

try:
    for _ in range(40):
        try: urllib.request.urlopen(BASE + '/api/raids'); break
        except Exception: time.sleep(0.1)
    off, guild = {'x-officer-key': 'officer-pw'}, {'x-guild-key': 'guild-pw'}
    raid = req('POST', '/api/raids', {
        'title': 'Onyxia test <b>not html</b>', 'raid_name': "Onyxia's Lair", 'size': 40,
        'starts_local': '2026-12-26T20:00', 'notes': 'Bring flasks. <script>window.__xss=1</script>'
    }, off)['raid']
    rid = raid['id']
    # Seed 42 players (40 seated, 2 bench) plus 3 tentative/out
    classes = [('Warrior', 'Protection'), ('Druid', 'Feral Combat'), ('Paladin', 'Protection'),
               ('Priest', 'Holy'), ('Priest', 'Discipline'), ('Druid', 'Restoration'), ('Shaman', 'Restoration'), ('Paladin', 'Holy'),
               ('Rogue', 'Combat'), ('Rogue', 'Assassination'), ('Hunter', 'Survival'), ('Warrior', 'Fury'),
               ('Mage', 'Frost'), ('Mage', 'Fire'), ('Warlock', 'Affliction'), ('Warlock', 'Destruction'), ('Hunter', 'Marksmanship'), ('Priest', 'Shadow'), ('Shaman', 'Elemental'), ('Druid', 'Balance')]
    for i in range(42):
        cls, spec = classes[i % len(classes)]
        body = {'name': 'P1 <img src=x onerror=window.__xss=2>' if i == 0 else f'Player{i+1:02d}',
                'class': cls, 'spec': spec, 'status': 'Late' if i in (3, 19) else 'Going', 'role': 'tank' if i == 1 else 'melee'}
        req('PUT', f'/api/raids/{rid}/signups', body, guild)
    for n, st in [('MaybeOne', 'Tentative'), ('MaybeTwo', 'Tentative'), ('SkipMe', 'Out')]:
        req('PUT', f'/api/raids/{rid}/signups', {'name': n, 'class': 'Mage', 'spec': 'Arcane', 'status': st}, guild)

    with sync_playwright() as p:
        b = p.chromium.launch(args=['--no-sandbox', '--disable-dev-shm-usage'])
        for label, vp, tz in [('desktop', {'width': 1280, 'height': 900}, 'America/New_York'), ('mobile-375', {'width': 375, 'height': 812}, 'America/Los_Angeles')]:
            ctx = b.new_context(viewport=vp, timezone_id=tz)
            page = ctx.new_page()
            errs = []
            page.on('pageerror', lambda e: errs.append(str(e)))
            page.goto(f'{BASE}/?raid={rid}', wait_until='networkidle')
            page.wait_for_selector('#roster .prow')
            assert page.evaluate('() => window.__xss === undefined'), 'XSS executed!'
            assert '<script>' in page.text_content('#r-notes'), 'HTML in notes should show verbatim as text'
            assert '<b>not html</b>' in page.text_content('#r-title'), 'HTML in title should show verbatim as text'
            overflow = page.evaluate('() => document.documentElement.scrollWidth - window.innerWidth')
            when = page.text_content('#r-local') + ' ' + page.text_content('#r-zone')
            print(f'{label}: rows={page.locator(".prow").count()} overflow={overflow}px tz={tz} when="{when}" errs={errs}')
            assert overflow <= 1, f'horizontal overflow on {label}: {overflow}px'
            assert not errs, f'page errors on {label}: {errs}'
            if tz == 'America/Los_Angeles':
                assert '5:00' in when or '5:00 PM' in when, f'expected Pacific 5 PM, got {when}'
            else:
                assert '8:00' in when, f'expected Eastern 8 PM, got {when}'
            page.screenshot(path=f'tests/screenshots/raid-{label}.png', full_page=True)
            ctx.close()
        ctx = b.new_context(viewport={'width': 1280, 'height': 720}, timezone_id='America/New_York')
        page = ctx.new_page(); page.goto(BASE + '/', wait_until='networkidle'); page.wait_for_selector('.raid-card')
        page.screenshot(path='tests/screenshots/list-desktop.png', full_page=True); ctx.close()
        b.close()
    print('UI_CHECKS_OK')
finally:
    srv.terminate()
    try: srv.wait(timeout=5)
    except Exception: srv.kill()
