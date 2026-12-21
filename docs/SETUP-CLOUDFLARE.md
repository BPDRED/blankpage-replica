# Put it on Cloudflare (prepared, not connected yet)

Nothing here has been run on your account. These are the steps, in order, for when you're ready. Everything fits in Cloudflare's free plan for one person.

You'll need: a Cloudflare account, the domain you want (your own, or a new one bought in Cloudflare), and `npx wrangler login` once on your computer.

## 1. Database and file storage

```sh
cd apps/api
npx wrangler d1 create blankpage
# copy the database_id it prints into apps/api/wrangler.toml
npx wrangler r2 bucket create blankpage-files
npm run db:migrate:remote
```

## 2. Sync server (Worker)

Set the sync token, then deploy:

```sh
npx wrangler secret put SYNC_TOKEN        # paste a long random string (16+ characters), keep it safe
# Add your web address to ALLOWED_ORIGINS in wrangler.toml, e.g. "https://notes.example.com"
npx wrangler deploy
```

Every app sends this token. Without it the API answers nothing (share links aside).

Serve it on the same domain as the web app, so the browser sign-in covers both: Worker → Settings → Domains & Routes → Add route, three times:

- `notes.example.com/api/*`
- `notes.example.com/s/*` (public share links)
- `notes.example.com/@*` (share links with your handle)

The nightly backup (D1 → R2, kept 30 days) runs automatically from the cron in `wrangler.toml`.

## 3. Web app (Cloudflare Pages, from GitHub)

Cloudflare dashboard → Workers & Pages → Create → Pages → Connect to Git → pick `BPDRED/blankpage-replica`.

| Setting | Value |
|---|---|
| Production branch | `main` |
| Build command | `npm ci && npm run build` |
| Build output directory | `apps/web/dist` |
| Environment variable | `NODE_VERSION` = `22` |

Every other branch gets its own preview address automatically.

Then Custom domains → add `notes.example.com` (or your choice).

## 4. Lock the web app to you (Cloudflare Access)

Zero Trust → Access → Applications → Add → Self-hosted:

1. Application domain: `notes.example.com`. Policy: Allow → Emails → your email. Login method: one-time PIN (a code by email).
2. Add a second application with a **Bypass → Everyone** policy for the paths that must not ask for a sign-in: `notes.example.com/api/*` (the apps use the token there), `notes.example.com/s/*` and `notes.example.com/@*` (share links).

## 5. Point the apps at it

In each app, **⚙ Sync and data**:

- Address: `https://notes.example.com`
- Token: your `SYNC_TOKEN`

Do it once per device; the token stays on that device.

The first sync uploads everything each device already has. Nothing is deleted.
