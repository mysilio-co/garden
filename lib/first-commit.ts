import { listBranches, untilNotBusy, type Fetcher } from './tangled'
import { DEFAULT_BRANCH, RepositoryError, serviceToken, type Poster, type Signer } from './tangled-write'
import { HOSTED_KNOT, HOSTED_KNOT_AUDIENCE } from './scopes'

/** The starter's one commit, "Start", which holds its README.md, and the git pack of that commit. */
export const FIRST_COMMIT = '6b2184c19d95603a9937cf2de0ad51f47a5feb9b'
const FIRST_PACK = 'UEFDSwAAAAIAAAADmAt4nKWMOQ7CQAwA+32FeyTk7BEnEuITeYHXNrBFEmkxvJ/0KZlqNMV4N4MZxXKSBxXhGhNhLKYYVQemMWNlyXWsOAX++GvvwE/b/H1tvCl/2yEKt3O7w0AzlRQnRLjgQZB9XZu7/bEIi3P38AMWcjl2pQJ4nDM0MDAzMVEIcnV08XXVy01hWHKyv0r5SRPzIduNh4WUZRXMWH8IAwDVrAwqsQN4nHNUKC5JLCrJzEtXKMjPzCtRSMsvUkhUKE9NKs4sSVXITUxJVSjPLMlQcE8sSknN0+MCALvzEU9vNY9YPfENelcicreEdsePc0i9ow=='
const NO_COMMIT = '0'.repeat(40)
const REF = `refs/heads/${DEFAULT_BRANCH}`

/** A git push that makes `main` at the first commit. Its old value is "none", so the knot refuses it when `main` exists. */
export function firstPush(): Uint8Array<ArrayBuffer> {
  const command = `${NO_COMMIT} ${FIRST_COMMIT} ${REF}\0 report-status atomic object-format=sha1`
  const line = `${(command.length + 4).toString(16).padStart(4, '0')}${command}0000`
  return Uint8Array.from(line + atob(FIRST_PACK), (c) => c.charCodeAt(0))
}

const postPublicly: Poster = (url, init) => untilNotBusy(() => fetch(url, { ...init, credentials: 'omit', referrerPolicy: 'no-referrer' }))

/** Gives a repository with no branches its first commit, by the signed-in person's own token. Answers whether it did. */
export async function startIfEmpty(signer: Signer, repoDid: string, fetcher: Fetcher, post: Poster = postPublicly, knot = HOSTED_KNOT, audience = HOSTED_KNOT_AUDIENCE): Promise<boolean> {
  const isEmpty = async () => { const { names, total } = await listBranches(knot, repoDid, fetcher); return !names.length && !total }
  if (!(await isEmpty())) return false
  const host = new URL(knot).host
  const token = await serviceToken(signer, audience, 'org.tangled.git.receivePack')
  let response: Response
  try {
    response = await post(`${knot}/${repoDid}/git-receive-pack`, {
      method: 'POST', headers: { 'content-type': 'application/x-git-receive-pack-request', authorization: `Bearer ${token}` }, body: firstPush(),
    })
  } catch {
    throw new RepositoryError(`No answer from ${host}.`)
  }
  const report = await response.text()
  if (response.ok && report.includes('unpack ok\n') && report.includes(`ok ${REF}\n`)) return true
  if (!(await isEmpty())) return false
  throw new RepositoryError(`${host} answered ${response.status}${response.ok ? `: ${/ng \S+ ([^\n]+)/.exec(report)?.[1] ?? 'no commit made'}` : ''}.`)
}
