import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  compareBranches,
  ledgerTotals,
  pointBranches,
  passBookings,
  usage,
} from '../src/report-model.ts'
import { collect } from '../src/api.ts'

test('지점 ID별 합계와 점유 분 가중치, 제공 0과 예약 0 구별', () => {
  const s = {
    branchId: 'A',
    branchName: '같은이름',
    from: '2026-12-27',
    to: '2026-12-27',
    bookings: 2,
    used: 1,
    cancelled: 1,
    usedMinutes: 30,
    availableMinutes: 60,
    utilization: 0.5,
  }
  const [a, b, c] = compareBranches([
    s,
    { ...s, branchId: 'B', usedMinutes: 0, availableMinutes: 0 },
    {
      ...s,
      from: '2026-12-26',
      to: '2026-12-26',
      usedMinutes: 60,
      availableMinutes: 300,
      utilization: 0.2,
    },
    { ...s, branchId: 'C', bookings: 0, used: 0, cancelled: 0, usedMinutes: 0 },
  ])
  assert.deepEqual(
    [a.bookings, a.used, a.cancelled, a.usedMinutes, a.availableMinutes, a.utilization],
    [4, 2, 2, 90, 360, 0.25],
  )
  assert.equal(a.periods[0].from, '2026-12-26')
  assert.equal(b.utilization, null)
  assert.equal(c.utilization, 0)
  assert.equal(s.usedMinutes, 30)
  assert.deepEqual(compareBranches([]), [])
})

test('순사용은 음수 허용, 충전과 이용권 비용·반환 분리, 미귀속 및 무거래 지점 보존', () => {
  const total = ledgerTotals(
    [
      ['TOPUP', 50000],
      ['BOOK', -5000],
      ['BOOK_RETURN', 8000],
      ['BUY_PASS', -10000],
      ['PASS_RETURN', 10000],
    ].map(([kind, delta]) => ({ kind, delta })),
  )
  assert.deepEqual(total, {
    net: -3000,
    booked: 5000,
    returned: 8000,
    topup: 50000,
    passBought: 10000,
    passReturned: 10000,
  })
  const { rows, unassigned } = pointBranches(
    [
      { branchId: 'A', net: -3000 },
      { branchId: null, topup: 50000 },
    ],
    [{ id: 'A' }, { id: 'B' }],
  )
  assert.deepEqual(
    rows.map((r) => r.net),
    [-3000, 0],
  )
  assert.equal(unassigned.topup, 50000)
})

test('같은 상품도 passId로 구분하고, 이용 중·조기 종료 포함, 취소·예정·포인트 제외', () => {
  const items = ['CANCELLED', 'SCHEDULED', 'ENDED', 'IN_USE', 'COMPLETED', 'SCHEDULED'].map(
    (status, i) => ({ status, passId: 'A', start: String(9 - i) }),
  )
  const links = passBookings([
    ...items,
    { passId: 'B', status: 'CANCELLED' },
    { passId: null, status: 'COMPLETED' },
  ])
  assert.equal(links.size, 2)
  assert.deepEqual(usage(links.get('A')), { used: 3, cancelled: 1, upcoming: [items[5], items[1]] })
  assert.equal(usage(links.get('B')).used, 0)
  assert.deepEqual(usage([]), { used: 0, upcoming: [], cancelled: 0 })
})

test('회원 예약·거래·이용권 및 지점은 마지막 커서까지 조건 유지, 중간 오류 시 부분합을 노출하지 않음', async (t) => {
  globalThis.window = new EventTarget()
  let fail = false
  t.mock.method(globalThis, 'fetch', async (url) => {
    const q = new URL(url, 'https://example.test').searchParams
    assert.equal(q.get('limit'), '100')
    if (url.includes('transactions') || url.includes('reservations'))
      assert.equal(q.get('memberId'), 'm')
    if (url.includes('passes')) assert(url.includes('/members/m/passes'))
    const n = Number(q.get('cursor'))
    if (fail && n === 1) return Response.json({ code: 'UNAVAILABLE' }, { status: 503 })
    return Response.json({ items: [n], nextCursor: n === 2 ? null : String(n + 1) })
  })
  for (const op of ['M01', 'S03', 'S06', 'G01']) {
    const page = await collect(
      op,
      { limit: 100, memberId: ['M01', 'S03'].includes(op) ? 'm' : undefined },
      'm',
    )
    assert.deepEqual(page.items, [0, 1, 2])
  }
  fail = true
  await assert.rejects(collect('M01', { memberId: 'm', limit: 100 }), /UNAVAILABLE/)
})
