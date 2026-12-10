// For tests of a publication's served site (`npm run test:site`, which builds the site mode first).
// fakePds stands in for the network: one HTTP server that answers as the PLC directory for one DID (whose
// PDS is itself) and as that PDS's getRecord and listRecords. Change its documents during a test, and read
// how many requests it has had. startSite runs the built site (`next start`) against it.
import http from 'node:http'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const DID = 'did:plc:sitesitesitesitesitesite'

export function fakePds({ publication, documents = [], pageSize = 0 }) {
  // pageSize > 0 makes listRecords answer in pages of that size, with a cursor, as a real PDS does past its limit.
  const state = { publication, documents: [...documents], requests: [], pageSize }
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x')
    state.requests.push(u.pathname)
    const send = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)) }
    if (u.pathname === `/${DID}`) return send(200, { id: DID, service: [{ id: '#atproto_pds', type: 'AtprotoPersonalDataServer', serviceEndpoint: state.url }] })
    if (u.pathname === '/xrpc/com.atproto.repo.getRecord' && u.searchParams.get('collection') === 'site.standard.publication')
      return state.publication ? send(200, state.publication) : send(400, { error: 'RecordNotFound' })
    if (u.pathname === '/xrpc/com.atproto.repo.listRecords' && u.searchParams.get('collection') === 'site.standard.document')
      {
        if (!state.pageSize) return send(200, { records: state.documents })
        const from = Number(u.searchParams.get('cursor') ?? 0)
        const records = state.documents.slice(from, from + state.pageSize)
        const next = from + state.pageSize
        return send(200, next < state.documents.length ? { records, cursor: String(next) } : { records })
      }
    send(404, { error: 'NotFound' })
  })
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    state.url = `http://127.0.0.1:${server.address().port}`
    resolve({ state, url: state.url, close: () => server.close() })
  }))
}

/** Starts the built site on a free port with the given publication, PLC directory and revalidate seconds. */
export async function startSite({ publication, plcDirectory, revalidate = 1 }) {
  const port = 20000 + Math.floor(Math.random() * 20000)
  const root = fileURLToPath(new URL('../../', import.meta.url))
  const child = spawn(process.execPath, [`${root}node_modules/next/dist/bin/next`, 'start', '-p', String(port), '-H', '127.0.0.1'], {
    cwd: root, env: { ...process.env, SITE_PUBLICATION: publication, PLC_DIRECTORY: plcDirectory, SITE_REVALIDATE: String(revalidate), NEXT_TELEMETRY_DISABLED: '1' }, stdio: ['ignore', 'pipe', 'pipe'],
  })
  const url = `http://127.0.0.1:${port}`
  for (let i = 0; i < 100; i++) {
    try { await fetch(`${url}/.well-known/site.standard.publication`); break } catch { await new Promise((r) => setTimeout(r, 100)) }
  }
  return { url, stop: () => child.kill() }
}
