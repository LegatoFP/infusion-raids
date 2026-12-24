# Infusion Raid Board

Simple web-only raid signup board for Infusion (WoW Forever). No Discord bot, no user accounts, no custom domain.

- **Front end:** static HTML/CSS/JS on GitHub Pages (`index.html`, `styles.css`, `app.js`, `config.js`, `assets/`).
- **API & Discord share cards:** Cloudflare Worker (`worker/`) backed by a Cloudflare D1 database (Free tier).

## Layout & rules

- **Raid board (Layout A):** Tanks, Healers, Melee, Ranged columns on desktop; stacked on phones with jump links. Fill meter is the only decorative element.
- **Public read:** Anyone with a link can view upcoming raids, notes, and rosters.
- **Access:** Shared guild password adds or edits any signup. Shared officer password creates, edits, and cancels raids, removes signups, and can also sign up. Passwords live only in Worker secrets (`GUILD_KEY`, `OFFICER_KEY`) and in-tab memory — never in URLs or `localStorage`. Wrong attempts are rate-limited server side (10 failures per 10 minutes per IP).
- **Seats:** `Going` and `Late` reserve a seat, first committed first seated, no role quotas. `Tentative` and `Out` are shown separately and do not count. Editing a spec keeps priority; leaving (`Tentative`/`Out`) and recommitting puts the character at the back. Overflow goes to the bench and promotes automatically. One entry per normalized character name per raid.
- **Times:** Entered in `America/New_York`, stored as UTC epoch seconds, shown in each viewer's local time with zone label. Nonexistent spring-forward times are rejected; repeated fall-back times require an explicit EDT or EST choice. Raids stay listed until 4 hours after start, then become read-only.
- **Discord share links:** `/r/<raid-id>?v=<version>` returns server-rendered HTML with Open Graph tags (no HTTP redirect) plus a visible **Open raid** link. No roster counts on the card. Version bumps when title, raid name, or start time changes. Cancelled raids show "Cancelled"; unknown IDs show "Raid not found".

## Local development & tests

Requires Node 24+ (for `node:sqlite`) and Python 3 (for artwork and optional Playwright UI tests).

```bash
npm test                     # Worker, DST, seat priority, auth, rate-limit, XSS escaping, share-card tests
npm run dev                  # Local preview at http://127.0.0.1:8787 (guild-pw / officer-pw)
npm run art                  # Regenerate 1200x630 PNGs in assets/ (Pillow)
python3 tests/ui_check.py    # Optional Playwright desktop + 375px + Eastern/Pacific + XSS check
```

## First-time deployment (neutral guild accounts)

Commit with a neutral identity:

```bash
git config user.name "Infusion Raid Board"
git config user.email "infusionraids@users.noreply.github.com"
```

### 1. Cloudflare Worker + D1 (Free tier)

```bash
npx wrangler login
npx wrangler d1 create infusion-raids
cp wrangler.toml.example wrangler.toml
# Fill in database_id and WORKER_HOST in wrangler.toml (do not commit wrangler.toml).

npx wrangler d1 execute infusion-raids --remote --file=worker/schema.sql
npx wrangler secret put GUILD_KEY
npx wrangler secret put OFFICER_KEY
npx wrangler deploy
```

### 2. GitHub Pages

1. Create the public repo `infusionraids/infusionraids.github.io` (or fallback org name if taken).
2. Update `config.js` with the deployed `https://infusion-raids.<subdomain>.workers.dev` URL.
3. Update `SITE_HOST` in `wrangler.toml` if using a fallback org name, and re-run `npx wrangler deploy`.
4. Push `main` and enable GitHub Pages from `main` / root.

## Changing passwords

```bash
npx wrangler secret put GUILD_KEY
npx wrangler secret put OFFICER_KEY
```

Password rotation takes effect immediately on the Worker; users simply re-enter the new password in their tab.

## Making changes & rolling back

- **Schema changes:** only add non-destructive migrations (`ALTER TABLE ... ADD COLUMN` / new tables). Never drop or wipe `signups`.
- **Front-end changes:** edit root static files, run `npm test`, push to `main`. Roll back by `git revert <commit> && git push`.
- **Worker changes:** edit `worker/`, run `npm test`, run `npx wrangler deploy`. Roll back by checking out the previous Worker version or using `npx wrangler rollback` (never roll back by deleting signups).
- **Secrets check:** never commit `wrangler.toml`, `.dev.vars`, tokens, or passwords.
