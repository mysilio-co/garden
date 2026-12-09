# Mysilio Garden on AT Protocol (branch `atproto-mvp`)

The 2023 app is in `legacy/`, unchanged. This branch's app, at the root, is the start of Garden on AT Protocol: so far
only signing in.

- `app/`: Next.js (App Router) as a static export. Everything runs in the browser and talks to the person's own PDS.
- `lib/oauth.ts`: AT Protocol OAuth with `@atproto/oauth-client-browser`, asking only for the `atproto` scope (who the
  person is). Garden never sees a password. Signing out revokes the session at the PDS.
- `scripts/client-metadata.mjs` runs before each build and writes `public/oauth/client-metadata.json` for the
  deployment's address (`SITE_ORIGIN`, or Vercel's `VERCEL_BRANCH_URL`). A PDS fetches that file, so it must be
  reachable without a Vercel login. A build with neither variable is a local build and uses the loopback client.
- `app/tokens.css` holds the Mysilio Garden design system's tokens this app uses, with the 2023 app's values.

Build settings: `HANDLE_RESOLVER` (default `https://bsky.social`, which sees the handle and the visitor's address; a
PDS you run can take its place). `PLC_DIRECTORY` and `ALLOW_HTTP=1` are for a local test PDS only.

```sh
npm ci --ignore-scripts
npm run build      # static files in out/
```

Deploying: Vercel's settings for this app are kept in `vercel.json` and `package.json`, never changed in Vercel's
dashboard. `vercel.json` sets the framework preset to Other (`null`), the install and build commands, and `out/` as
the output directory; `package.json`'s `engines` sets Node 24. The file can't set the root directory, environment
variables or Deployment Protection. The root directory must stay the repository's top level, and protection must let
a PDS fetch `/oauth/client-metadata.json` without a Vercel login.

Licence: MIT (LICENSE). Fonts: Inter and Catamaran from Fontsource, the 2023 app's two faces, SIL Open Font License 1.1.
