import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  confirmationDeadline,
  tradingStatus,
  slots,
  date,
  kst,
  midnight,
  range,
  day,
  half,
  fee,
  sessionEnd,
} from '../src/model.ts'
import { query, identify, intent, api, findPasses } from '../src/api.ts'
import { operations } from '../src/contract.ts'

const week = range(7).map((i) => ({
  weekday: i + 1,
  open: '00:00',
  close: '00:00',
  mode: 'ALL_DAY',
  nextDay: true,
}))
const branch = { week, closedDates: [] }
const today = '2026-12-26'
const t = midnight(today)
test('KST half hours include day seven boundary and exclude the next second', () => {
  const edge = t + 7 * day + 6 * half
  assert.equal(slots(branch, date(edge), t + 6 * half).at(-1).start, edge)
  assert.equal(slots(branch, date(edge), t + 6 * half - 1).at(-1).start, edge - half)
  assert.equal(slots(branch, today, t + 1)[0].start, t + half)
  const slot = slots(branch, today, t).at(-1)
  assert.equal(slot.ends[0] - slot.start, 2 * half)
  assert.equal(slot.ends.at(-1) - slot.start, 24 * half)
  assert.equal(kst(slot.ends[0]), '2026-12-27T00:30:00+09:00')
  assert.deepEqual([60, 90, 120].map(fee), [5000, 8000, 10000])
})
test('previous day spillover survives weekly closure and is clipped at exceptional midnight', () => {
  const mixed = structuredClone(branch)
  mixed.week[5] = { weekday: 6, mode: 'HOURS', open: '08:00', close: '02:00', nextDay: true }
  mixed.week[6] = { weekday: 7, mode: 'CLOSED', open: null, close: null, nextDay: false }
  const sunday = date(t + day)
  assert.equal(slots(mixed, sunday, t).length, 3)
  assert.equal(slots(mixed, today, t)[0].ends.at(-1), t + day + 4 * half)
  mixed.closedDates.push(sunday)
  assert.equal(slots(mixed, sunday, t).length, 0)
  assert.equal(slots(mixed, today, t).at(-1).ends.at(-1), t + day)
  assert.equal(
    slots({ ...branch, closedDates: [sunday] }, today, t).at(-1).start,
    t + day - 2 * half,
  )
})
test('opening, closing, previous-night service and holiday labels use Seoul time', () => {
  assert.equal(tradingStatus(false, '08:00', t + 16 * half - 1), '영업 전 · 08:00 시작')
  assert.equal(tradingStatus(true, '08:00', t + 16 * half), '영업 중')
  assert.equal(tradingStatus(false, '08:00', t + 46 * half), '영업 종료')
  assert.equal(tradingStatus(true, null, t), '영업 중')
  assert.equal(tradingStatus(false, null, t), '오늘 휴무')
})
test('confirmation may reach start, but cannot reach quote expiry', () => {
  const start = kst(t + half)
  assert.equal(
    confirmationDeadline(start, kst(t + half + 1000)),
    today + ' 00:30:00까지 (예약 시작 시각)',
  )
  assert.equal(confirmationDeadline(start, start), today + ' 00:30:00 전까지 (견적 만료)')
  assert.equal(confirmationDeadline(start, kst(t + 900000)), today + ' 00:15:00 전까지 (견적 만료)')
})
test('session expires at the earlier of 30 idle minutes and 24 absolute hours', () => {
  assert.equal(sessionEnd(t, t), t + half)
  assert.equal(sessionEnd(t, t + day - 1), t + day)
})
test('53 operations, 17 idempotent mutations, positive offset escaped', () => {
  assert.equal(Object.keys(operations).length, 53)
  assert.equal(Object.values(operations).filter((o) => o[2]).length, 17)
  assert.equal(
    query({ start: kst(t), feature: undefined, q: '' }),
    '?start=2026-12-26T00%3A00%3A00%2B09%3A00',
  )
})
test('purchase lookup follows cursors and stops when every requested pass is found', async (t) => {
  globalThis.window = new EventTarget()
  const paths = []
  t.mock.method(globalThis, 'fetch', async (path) => {
    paths.push(path)
    const id = paths.length === 1 ? 'first' : 'next'
    return Response.json({ items: [{ id }], nextCursor: id })
  })
  const signal = new AbortController().signal
  assert.equal((await findPasses([], signal)).size, 0)
  assert.deepEqual([...(await findPasses(['next', 'first'], signal)).keys()], ['first', 'next'])
  assert.equal(paths.length, 2)
  assert.match(paths[1], /cursor=first/)
})
test('same photo and key for retry, no replay across account or expiry', async (t) => {
  const events = []
  globalThis.window = new EventTarget()
  const file = new File(['test'], 'test.png', { type: 'image/png' })
  let owner = 'a'
  identify(owner)
  t.mock.method(globalThis, 'fetch', async (path, init) => {
    assert.equal(init.credentials, 'include')
    if (path.endsWith('/session')) return Response.json({ id: owner })
    assert.equal(init.body.get('file'), file)
    assert(!('Content-Type' in init.headers))
    events.push(init.headers['Idempotency-Key'])
    return events.length === 1
      ? Response.json({ code: 'IN_PROGRESS', retryAfterSec: 1 }, { status: 409 })
      : Response.json({ id: 'photo' }, { status: 201 })
  })
  const upload = intent('G03', { file }, 'office')
  await assert.rejects(upload(), (e) => e.uncertain && e.info.retryAfterSec === 1)
  await upload()
  assert.equal(events[0], events[1])
  owner = 'b'
  await assert.rejects(upload())
  identify(owner)
  await assert.rejects(upload())
  const other = intent('G03', { file }, 'office')
  await other()
  assert.notEqual(events[2], events[1])
  const future = Date.now() + day
  t.mock.method(Date, 'now', () => future)
  await assert.rejects(other(), (e) => e.stop && e.info.code === 'KEY_EXPIRED')
  assert.equal(events.length, 3)
  await assert.rejects(api('G03', { file }, 'office'))
})
