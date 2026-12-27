import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
const host = 'http://127.0.0.1:5173'
const dt = '2030-01-08T09:00:00+09:00'
const later = '2030-01-08T09:15:00+09:00'
const booking = {
  id: 'r1',
  branchId: 'b1',
  branchName: '점검 지점',
  seatLabel: 'S1',
  start: '2030-01-09T09:00:00+09:00',
  end: '2030-01-09T10:00:00+09:00',
  charged: 0,
  refunded: 0,
  passId: 'pass',
  cancelRefund: 0,
  status: 'SCHEDULED',
  cancellable: true,
  rev: 'v',
}
const pass = {
  id: 'pass',
  position: 1,
  status: 'WAITING',
  cancellable: true,
  product: { scope: 'ALL', price: 200000 },
  purchasedAt: dt,
}
let role = 'MEMBER',
  version = 0,
  denied = false,
  active = false,
  free = true,
  kind = 'BOOKING'
const records = []
const fail = (code, requestId = 'request') => ({ code, requestId, message: 'ignored' })
const problem = { error: 'none' }
async function simulate(r) {
  const req = r.request()
  const path = new URL(req.url()).pathname.slice('/api/v1'.length)
  const send = (json, status = 200) => r.fulfill({ status, json, headers: { 'X-Server-Time': dt } })
  const payload = req.postDataJSON()
  const key = req.headers()['idempotency-key']
  records.push({ path, payload, key })
  if (path === '/session') return send({ role, id: 'mock', verified: true })
  if (denied) return send(fail('FORBIDDEN'), 403)
  if (path === '/me/passes')
    return send({
      items: [
        pass,
        {
          ...pass,
          id: 'p3',
          position: 2,
          cancellable: false,
          product: { scope: 'BRANCH', branchName: '대기점', price: 150000 },
        },
      ],
      nextCursor: null,
    })
  if (path === '/me/passes/pass/cancel-preview')
    return send({
      previewId: 'p' + ++version,
      passId: 'pass',
      allowed: true,
      refund: 200000,
      cancelIds: ['r1'],
      indirectCancelIds: ['r2'],
      remainingOrder: ['p3'],
      expiresAt: later,
    })
  if (path === '/me/passes/pass/cancel') return send(fail('STALE'), 409)
  if (path === '/me/reservations/r1/cancel')
    return send({ ...fail('PASS_CONFLICT'), affectedIds: ['r2'] }, 409)
  if (path === '/me/reservations/r1') return send(booking)
  if (path === '/me/reservations/r2') return send({ ...booking, id: 'r2', seatLabel: 'S2' })
  if (path === '/me/wallet') return send({ balance: 0, options: [10000], items: [] })
  if (path === '/me/topups') {
    const n = records.filter((x) => x.path === path).length
    if (n === 1) return send({ ...fail('IN_PROGRESS'), retryAfterSec: 1 }, 409)
    if (n === 2) return send(fail('UNAVAILABLE'), 503)
    return send(fail('KEY_EXPIRED'), 409)
  }
  if (path === '/admin/branches/b1')
    return send({
      id: 'b1',
      name: '점검 지점',
      published: true,
      openNow: true,
      seats: [{ id: 's', label: 'S' }],
      closedDates: [],
      stops: [],
    })
  if (path === '/admin/branches/b1/closures/preview')
    return send({
      previewId: 'x',
      allowed: false,
      activeIds: [],
      cancelIds: [],
      blockedIds: ['r1'],
      pointIds: [],
      passIds: [],
      expiresAt: later,
      refund: 0,
    })
  if (path === '/admin/reservations/r1')
    return send({ ...booking, status: active ? 'IN_USE' : 'SCHEDULED', history: [] })
  if (path === '/admin/reservations/r1/refunds')
    return send({ bookingId: 'r1', charged: 0, refunded: 0, remaining: 0, items: [] })
  if (path === '/admin/reservations/r1/candidates')
    return send({
      rev: 'v',
      items: [{ seatId: 's2', label: 'S2', availability: free ? 'FREE' : 'TAKEN' }],
    })
  if (path === '/admin/reservations/r1/move') return send(fail('SEAT_CONFLICT'), 409)
  if (path === '/admin/reservations/r1/end') return send(fail('ALTERNATIVE_EXISTS'), 409)
  if (path === '/admin/mail-failures')
    return send({
      items: ['BOOKING', 'VERIFY', 'RESET'].map((kind) => ({
        id: kind,
        kind,
        failedAt: dt,
        attempts: 4,
        resendable: kind === 'BOOKING',
        rev: 'v',
      })),
    })
  if (path === '/admin/mail-failures/BOOKING/resend') return send({ accepted: true }, 202)
  problem.error = 'unexpected operation'
  return send(fail('NOT_FOUND'), 404)
}
try {
  const p = await browser.newPage({ viewport: { width: 390, height: 850 } })
  p.setDefaultTimeout(4500)
  await p.route('**/api/**', simulate)
  const click = (name) => p.getByRole('button', { name, exact: true }).click()
  const button = (name) => p.getByRole('button', { name, exact: true })
  const see = (text) => p.getByText(text, { exact: false }).first().waitFor()
  await p.goto(host + '/#passes')
  await click('구매 취소')
  await see('추가 취소')
  await see('대기점 월간 무제한')
  assert.equal(await p.locator('dialog li').count(), 1)
  const submit = button('구매 및 대상 예약 취소 확정')
  assert(await submit.isDisabled())
  await p.getByRole('checkbox').check()
  await submit.click()
  await click('영향 다시 조회')
  await see('추가 취소')
  assert(await submit.isDisabled())
  assert.deepEqual(records.find((x) => x.path === '/me/passes/pass/cancel').payload, {
    previewId: 'p1',
    confirmedIndirectIds: ['r2'],
  })
  await p.keyboard.press('Escape')
  await p.goto(host + '/#booking/r1')
  await click('예약 취소')
  await click('취소 확정')
  await see('영향 예약 1 확인')
  assert.equal(await p.locator('a[href="#booking/r2"]').count(), 1)
  assert(p.url().endsWith('#booking/r1'))
  console.log('PASS_CONFLICT, indirect consent, STALE reset: OK')
  await p.goto(host + '/#topup')
  await click('10,000P')
  await click('10,000P 충전하기')
  const retry = button('동일 요청 결과 확인')
  await retry.waitFor()
  assert(await retry.isDisabled())
  await retry.click()
  await retry.click()
  await see('확인 기한')
  assert(await button('10,000P 충전하기').isDisabled())
  assert.equal(await retry.count(), 0)
  const credits = records.filter((r) => r.path === '/me/topups')
  assert.equal(credits.length, 3)
  assert.equal(new Set(credits.map((c) => c.key)).size, 1)
  assert(credits.every((c) => c.payload.amount === 10000))
  console.log('IN_PROGRESS, 503, same key, KEY_EXPIRED: OK')
  role = 'ADMIN'
  await p.goto(host + '/admin#office/b1/closures')
  await p.locator('input[type=date]').fill('2030-01-10')
  await click('영향 미리보기')
  await see('연쇄 영향')
  assert(await button('휴무 설정').isDisabled())
  assert.deepEqual(records.find((x) => x.path.endsWith('/closures/preview')).payload, {
    date: '2030-01-10',
  })
  await p.keyboard.press('Escape')
  await p.goto(host + '/admin#mail')
  await button('재발송 접수').waitFor()
  assert.equal(await button('재발송 접수').count(), 1)
  await click('재발송 접수')
  await see('재발송을 접수했습니다.')
  assert.deepEqual(
    records.filter((r) => r.path.endsWith('resend')).map((x) => x.payload),
    [{ rev: 'v' }],
  )
  active = true
  await p.goto(host + '/admin#order/r1')
  await click('S2 · 가능')
  await click('이동 확인')
  assert(await button('이동 확정').isDisabled())
  await p.locator('dialog input[required]').fill('이동 검증')
  await p.locator('dialog input[type=checkbox]').check()
  await click('이동 확정')
  await see('다른 예약과 겹쳐요')
  assert.deepEqual(records.find((x) => x.path.endsWith('/move')).payload, {
    rev: 'v',
    reason: '이동 검증',
    seatId: 's2',
    consulted: true,
  })
  await p.keyboard.press('Escape')
  free = false
  await p.reload()
  await see('대체 좌석이 없습니다.')
  assert.equal(await button('고장으로 예약 종료').count(), 0)
  await p.getByRole('checkbox').check()
  await click('고장으로 예약 종료')
  await p.locator('dialog input[required]').fill('고장 검증')
  await p.locator('dialog input[type=checkbox]').check()
  await click('예약 종료 확정')
  await see('이동 가능한 좌석을')
  assert.deepEqual(records.find((x) => x.path.endsWith('/end')).payload, {
    rev: 'v',
    reason: '고장 검증',
    faultConfirmed: true,
  })
  await p.goto(host + '/admin#order/r1/closure')
  await see('임시 휴무는 이용권 예약이')
  assert.equal(await button('고장으로 예약 종료').count(), 0)
  console.log('M04 consent, conflict, M07 fault, no closure override: OK')
  denied = true
  await p.goto(host + '/admin#orders')
  await see('관리자 로그인')
  assert.equal(problem.error, 'none')
  console.log('blockedIds, N02 booking-only, permission reset: OK')
} finally {
  await browser.close()
}
