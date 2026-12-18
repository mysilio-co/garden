/** Makes the certificate and every key the servers need, new at each start, in /shared. Nothing here is a fixed secret. */
import { execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import { base58btc } from 'multiformats/bases/base58'

const DIR = '/shared'
const openssl = (...args) => execFileSync('openssl', args, { cwd: DIR, stdio: ['ignore', 'ignore', 'inherit'] })
const secp256k1 = () => {
  const key = crypto.createECDH('secp256k1')
  key.generateKeys()
  return base58btc.encode(Buffer.concat([Buffer.from([0x81, 0x26]), Buffer.from(key.getPrivateKey('hex').padStart(64, '0'), 'hex')]))
}

openssl('req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-days', '30', '-subj', '/CN=Garden test root',
  '-keyout', 'root.key', '-out', 'root.crt', '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign')
openssl('req', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-subj', '/CN=garden-test.internal', '-keyout', 'site.key', '-out', 'site.csr')
fs.writeFileSync(`${DIR}/site.ext`, 'subjectAltName=DNS:garden-test.internal,DNS:*.garden-test.internal\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n')
openssl('x509', '-req', '-in', 'site.csr', '-CA', 'root.crt', '-CAkey', 'root.key', '-CAcreateserial', '-days', '30', '-extfile', 'site.ext', '-out', 'site.crt')
const certificate = new crypto.X509Certificate(fs.readFileSync(`${DIR}/site.crt`))
fs.writeFileSync(`${DIR}/browser-pin`, crypto.createHash('sha256').update(certificate.publicKey.export({ type: 'spki', format: 'der' })).digest('base64'))

execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'agents.test', '-f', `${DIR}/agents_ssh`])
fs.writeFileSync(`${DIR}/password`, crypto.randomBytes(9).toString('base64url'))
fs.writeFileSync(`${DIR}/env`, Object.entries({
  KNOT_MASTER_KEY: crypto.randomBytes(32).toString('base64'),
  KNOTMIRROR_SERVICE_PRIVATE_KEY: secp256k1(),
  BOBBIN_PRIVATE_SYNC_PRIVATE_KEY: secp256k1(),
}).map(([k, v]) => `export ${k}='${v}'\n`).join(''))
console.log('certificate and keys made')
