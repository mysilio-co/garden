// Lets Node's own test runner load the app's TypeScript as the app imports it: `@/lib/x` and
// extensionless relative paths resolve to the .ts file. Node 24 strips the types itself.
import { register } from 'node:module'

register('./resolve.mjs', import.meta.url)
