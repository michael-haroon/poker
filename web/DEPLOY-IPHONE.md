# Getting the trainer onto the iPhone

The app is a static export (`out/`) with a service worker, hosted on Cloudflare
Pages with Cloudflare Access in front, so only your email can open it. After the
first online launch from the home screen it runs with no network.

The order below matters: the login gate goes up **before** anything is uploaded,
so there is never a moment when the trainer is public. `pnpm deploy:pages`
refuses to upload unless the gate is already answering.

## One-time setup

1. **Pages project, empty.** Pick an unguessable name (it becomes
   `<name>.pages.dev`), then create it without deploying anything:

   ```bash
   pnpm dlx wrangler@4 login
   pnpm dlx wrangler@4 pages project create <name> --production-branch main
   ```

2. **Access in front of it.** In the Cloudflare dashboard go to Zero Trust (the
   free plan covers this), then Access → Applications → Add an application →
   Self-hosted. Add two public hostnames:
   - `<name>.pages.dev`
   - `*.<name>.pages.dev` (preview deployments get their own hostnames)

   Policy: Action **Allow**, Include **Emails** → your address only. Login
   method: One-time PIN. Set the session duration to something long, such as 1 month,
   so the phone rarely asks; the app works offline regardless.

3. **Check the gate and upload.** From `web/`:

   ```bash
   CF_PAGES_PROJECT=<name> pnpm deploy:pages
   ```

   It checks both hostnames redirect to your Access login, builds, runs the
   offline checks, asks before uploading, and checks the gate again after.

## On the iPhone

1. In Safari open `https://<name>.pages.dev/odds/` and sign in with the emailed
   code.
2. Share → **Add to Home Screen**. It is called Reads and opens on the price drill.
3. Open it from the icon once while online. If it asks you to sign in again,
   do so there: the home-screen app keeps its own cookies and storage, separate
   from Safari.
4. That launch caches the whole app. From then on it opens with no signal.

Progress (the drill's tally and filters, the trainer's history) lives in the
home-screen app's own storage on the phone. It is not synced anywhere, and it
is separate from anything you did in a Safari tab. iOS does not apply Safari's
seven-day storage limit to home-screen apps.

## Updating

Run `CF_PAGES_PROJECT=<name> pnpm deploy:pages` again. The next time the app
opens online it loads the new version; offline, it keeps using the last one it
cached. If the Access session has expired, an online launch shows the sign-in
page first.

## Checking locally

```bash
pnpm build
```

```bash
pnpm check:offline
```

`pnpm start` serves `out/` on http://localhost:3100 the way Pages will.
