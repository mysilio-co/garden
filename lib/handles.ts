const HANDLE_KEY = 'garden:handle:'
export function rememberHandle(did: string, handle: string) {
  try { localStorage.setItem(HANDLE_KEY + did, handle) } catch {}
}
export function knownHandle(did: string): string | null {
  try { return localStorage.getItem(HANDLE_KEY + did) } catch { return null }
}
export function forgetHandle(did: string) {
  try { localStorage.removeItem(HANDLE_KEY + did) } catch {}
}
