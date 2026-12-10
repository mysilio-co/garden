// Signing out, in one place the app and the tests share: the server revokes the session, and this browser
// forgets the person's handle and any mark that their server has no private gardens (it may offer them by the
// next sign-in, which then asks again). Notes kept in this browser stay.
import { forgetHandle } from './handles'
import { clearServerWithoutSpaces } from './scopes'

export async function signOutHere(session: { did: string; signOut: () => Promise<void> }): Promise<void> {
  try {
    await session.signOut() // revokes the tokens at the PDS and deletes the local session
  } finally {
    forgetHandle(session.did)
    clearServerWithoutSpaces()
  }
}
