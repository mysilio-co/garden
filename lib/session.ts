import { forgetHandle } from './handles'
import { clearServerWithoutSpaces } from './scopes'

export async function endSession(session: { did: string; signOut: () => Promise<void> }): Promise<void> {
  try {
    await session.signOut()
  } finally {
    forgetHandle(session.did)
    clearServerWithoutSpaces()
  }
}
