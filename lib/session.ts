import { forgetHandle } from './handles'
import { clearServerWithoutSpaces } from './scopes'
import { forgetAsked } from './sign-in'

export async function endSession(session: { did: string; signOut: () => Promise<void> }): Promise<void> {
  try {
    await session.signOut()
  } finally {
    forgetHandle(session.did)
    clearServerWithoutSpaces()
    forgetAsked(session.did)
  }
}
