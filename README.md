# Mysilio Garden on AT Protocol (branch `atproto-mvp`)

The 2023 app is in `legacy/`, unchanged. This branch's app, at the root, is the start of Garden on AT Protocol: so far
only signing in.

- `app/`: Next.js (App Router) as a static export. Everything runs in the browser and talks to the person's own PDS.
- `lib/oauth.ts`: AT Protocol OAuth with `@atproto/oauth-client-browser`, asking only for the `atproto` scope (who the
  person is). Garden never sees a password. Signing out revokes the session at the PDS.
- `scripts/client-metadata.mjs` runs before each build and writes `public/oauth/client-metadata.json` for the
  deployment's address (`SITE_ORIGIN`, or Vercel's `VERCEL_BRANCH_URL`). A PDS fetches that file, so it must be
  reachable without a Vercel login. A build with neither variable is a local build and uses the loopback client.
- `app/Garden.tsx`, `app/NoteEditor.tsx`: once signed in, the garden. Notes are kept in the browser (IndexedDB) for
  now, keyed by the signed-in DID; nothing is written to the account. The editor is Tiptap, mapped to Leaflet's blocks
  and text facets both ways (`lib/leaflet.ts`); a block it doesn't know is shown as plain text and saved exactly as
  read. `[[` links a note by its AT address, as Leaflet's `atMention` facet, and each note lists what links to it.
- Publish (`lib/publish.ts`): on the person's click, after a dialog naming what goes public, the note is written to
  their own PDS as a `site.standard.document` with its Leaflet content, under the note's own record key, so links to
  it from other notes resolve once both are published. Signing in asks only for `atproto`; the first Publish asks the
  server once more for `repo:site.standard.document`, and nothing else. Unpublish deletes the record.
- `app/tokens.css` holds the Mysilio Garden design system's tokens this app uses, with the 2023 app's values.

Build settings: `HANDLE_RESOLVER` (default `https://bsky.social`, which sees the handle and the visitor's address; a
PDS you run can take its place). `PLC_DIRECTORY` and `ALLOW_HTTP=1` are for a local test PDS only.
`HOSTED_KNOT`, `HOSTED_SPINDLE`, `TANGLED_API` (addresses) and `SITE_STARTER` (a repository's DID) are for local Tangled
servers only; unset, Garden uses Tangled's own.

```sh
npm ci --ignore-scripts
npm run build      # static files in out/
```

## Tests

Every bug or issue found in Garden gets a test that would have caught it, written with the fix and committed with it.
The test fails on the code before the fix and passes after. A comment above each test says what went wrong and which
commit fixed it.

- `npm test` runs the unit tests in `tests/unit/` (Node's own test runner; `tests/register.mjs` lets it load the
  app's TypeScript) and `scripts/roundtrip.mjs`, which sends Leaflet content through the editor and back for every
  mapped block and facet. Pass `pub.leaflet.content` JSON files to `scripts/roundtrip.mjs` to check them too.
- `npm run build` runs `npm test` first, so a failing test stops every build, Vercel's included.
- `npm run test:browser` builds a test-only page (`app/harness/page.harness.tsx`, Garden signed in to a made-up
  server, built only with `GARDEN_HARNESS=1` into `out-harness/`) and runs `tests/browser/` in Chromium through
  `playwright-core`. Install the browser once with `npx playwright-core install chromium`, or point `CHROMIUM` at one.
  Vercel's build doesn't run these; run them before every push.
- `tests/containers/` runs Garden against Tangled's own servers in Podman, with nothing public. Its README has the commands.
- `npm run test:site` builds a publication's site (`SITE_PUBLICATION`) and runs `tests/site/` against a stand-in PDS; its rig test runs only when `RIG_PLC`, `RIG_PUBLICATION` and `TEST_PASSWORD` are set.
- `.github/workflows/test.yml` runs all three on every push and pull request.

Pushing: push this branch only when the work is ready for review: complete for what was asked, built locally with
the same commands Vercel runs (`npm ci --ignore-scripts`, then `npm run build`, which runs the tests first), the
browser tests passing, and checked by someone other than its author on that local build. Work in progress stays
local. Once work is pushed for review, its deploy's status on GitHub may be checked, never more often than once a
minute.

No telemetry: every Next.js script in package.json sets `NEXT_TELEMETRY_DISABLED=1`, so builds, dev and start
send nothing to Next.js, and `.npmrc` turns off npm's update checks, funding notices and audits.

Node: Garden is built and tested on one Node version, 24: package.json's `engines` (`24.x`) for Vercel, and the
workflow's `node-version: 24`. vercel.json has no Node field.

Deploying: Vercel's settings for this app are kept in `vercel.json` and `package.json`, never changed in Vercel's
dashboard. `vercel.json` sets the framework preset to Other (`null`), the install and build commands, and `out/` as
the output directory; `package.json`'s `engines` sets the Node version. The file can't set the root directory, environment
variables or Deployment Protection. The root directory must stay the repository's top level, and protection must let
a PDS fetch `/oauth/client-metadata.json` without a Vercel login.

Licence: MIT (LICENSE). Fonts: Inter and Catamaran from Fontsource, the 2023 app's two faces, SIL Open Font License 1.1.
