import { test } from 'node:test'
import assert from 'node:assert/strict'
import { untilNotBusy } from '@/lib/tangled'

async function asking(statuses: number[]) {
  const waits: number[] = []
  let asks = 0
  const answer = await untilNotBusy(async () => new Response(null, { status: statuses[Math.min(asks++, statuses.length - 1)] }), async (ms) => { waits.push(ms) })
  return { status: answer.status, asks, waits }
}

test('a busy server is asked again until it answers, waiting longer each time', async () => {
  assert.deepEqual(await asking([429, 503, 200]), { status: 200, asks: 3, waits: [1000, 2000] })
})

test('a server that stays busy is asked five times, and its last answer is kept', async () => {
  assert.deepEqual(await asking([429]), { status: 429, asks: 5, waits: [1000, 2000, 4000, 8000] })
})

test('any other answer is taken at once, and no answer is not asked again', async () => {
  for (const status of [200, 400, 401, 403, 404, 500, 502]) assert.deepEqual(await asking([status]), { status, asks: 1, waits: [] })
  let asks = 0
  await assert.rejects(untilNotBusy(async () => { asks++; throw new TypeError('offline') }, async () => {}), /offline/)
  assert.equal(asks, 1)
})
