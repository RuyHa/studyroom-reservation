// npm run build -- --outDir "$tmp/build" && node tests/admin-reports.mjs "$tmp/build"
// Chrome receives only files from that build and synthetic GET responses. No server or account.
import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
import { join } from 'node:path'
const root = process.argv[2]
assert(root, 'Pass the isolated Vite build directory')
const origin = 'http://127.0.0.1'
const today = '2030-01-08T09:00:00+09:00'
const offices = Array.from({ length: 20 }, (_, i) => ({
  id: 'b' + i,
  name: ['강남점', '성수점', '광교중앙역 스터디룸 2호점'][i] || '스터디룸 ' + i + '호점',
}))
const member = {
  memberId: 'u1',
  email: 'member-long-address@studyroom.test',
  bookings: 5,
  used: 3,
  spent: 5000,
  returned: 8000,
  balance: 42000,
  verified: true,
  passCount: 2,
}
const totals = {
  booked: 5000,
  returned: 8000,
  net: -3000,
  passBought: 10000,
  passReturned: 0,
  topup: 50000,
}
const entries = [
  ['BOOK', -5000],
  ['BOOK_RETURN', 8000],
  ['TOPUP', 50000],
  ['BUY_PASS', -10000],
].map(([kind, delta], i) => ({
  id: 'e' + i,
  at: today,
  kind,
  delta,
  balance: 42000,
  bookingId: i < 2 ? 'r2' : null,
  passId: i === 3 ? 'p1' : null,
  branchId: i < 2 ? 'b0' : null,
  email: member.email,
  memberId: 'u1',
}))
const bookings = ['SCHEDULED', 'IN_USE', 'COMPLETED', 'CANCELLED', 'ENDED', 'COMPLETED'].map(
  (status, i) => ({
    id: 'r' + i,
    branchId: 'b0',
    branchName: '강남점',
    seatLabel: 'A' + i,
    start: i === 0 ? '2030-01-09T10:00:00+09:00' : today,
    end: '2030-01-09T11:00:00+09:00',
    charged: i === 5 ? 5000 : 0,
    refunded: 0,
    passId: i === 5 ? null : 'p1',
    status,
    memberId: 'u1',
    email: member.email,
    rev: 'v',
    history: [],
  }),
)
const passes = ['ACTIVE', 'WAITING', 'EXPIRED'].map((status, i) => ({
  id: 'p' + (i + 1),
  purchasedAt: i === 0 ? '2030-01-01T09:00:00+09:00' : today,
  startsAt: i === 0 ? today : null,
  expiresAt: i === 0 ? '2030-02-08T09:00:00+09:00' : null,
  product: { scope: 'ALL', price: 10000 },
  position: i === 2 ? null : i + 1,
  status,
}))
const stats = offices.flatMap((b, i) =>
  Array.from({ length: 7 }, (_, j) => ({
    branchId: b.id,
    branchName: b.name,
    from: '2030-01-0' + (2 + j),
    to: '2030-01-0' + (2 + j),
    bookings: i === 0 ? 20 : i,
    used: i === 0 ? 10 : 0,
    cancelled: 0,
    usedMinutes: i === 0 ? 30 : i === 1 ? 60 : 0,
    availableMinutes: i === 2 ? 0 : j === 0 ? 60 : 340,
    utilization:
      i === 0
        ? 30 / (j === 0 ? 60 : 340)
        : i === 1
          ? 60 / (j === 0 ? 60 : 340)
          : i === 2
            ? null
            : 0,
  })),
)
const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
async function verify(width) {
  const mobile = width < 600
  const p = await browser.newPage({
    viewport: { width, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
    serviceWorkers: 'block',
  })
  p.setDefaultTimeout(5000)
  const errors = [],
    calls = []
  p.on('pageerror', (e) => {
    errors.push(e.message)
    console.error(e)
  })
  let failStats = true
  await p.route('**/*', async (r) => {
    const url = new URL(r.request().url()),
      path = url.pathname,
      q = Object.fromEntries(url.searchParams)
    if (url.origin !== origin || r.request().method() !== 'GET') {
      errors.push('unexpected request')
      return r.abort()
    }
    if (path === '/admin' || path.startsWith('/assets/'))
      return r.fulfill({ path: join(root, path === '/admin' ? 'index.html' : path) })
    const send = (json, status = 200) =>
      r.fulfill({ json, status, headers: { 'X-Server-Time': today } })
    const page = (items, n = 2) => {
      const start = Number(q.cursor || 0)
      return send({
        items: items.slice(start, start + n),
        nextCursor: start + n < items.length ? String(start + n) : null,
      })
    }
    const op = path.slice('/api/v1'.length)
    calls.push({ op, ...q })
    switch (op) {
      case '/session':
        return send({ role: 'ADMIN', id: 'mock' })
      case '/admin/branches':
        return page(offices, 12)
      case '/admin/stats/branches':
        if (failStats) {
          failStats = false
          return send({ code: 'INTERNAL_ERROR', requestId: 'mock' }, 500)
        }
        return send({ items: stats.filter((s) => !q.branchId || s.branchId === q.branchId) })
      case '/admin/stats/points':
        return send({
          total: totals,
          groups:
            q.group === 'MEMBER'
              ? [{ ...totals, label: member.email, memberId: 'u1', branchId: null }]
              : [
                  {
                    ...totals,
                    passBought: 0,
                    topup: 0,
                    label: '강남점',
                    branchId: 'b0',
                    memberId: null,
                  },
                  {
                    ...totals,
                    net: 0,
                    booked: 0,
                    returned: 0,
                    label: '미귀속',
                    branchId: null,
                    memberId: null,
                  },
                ],
        })
      case '/admin/transactions':
        return page(
          entries.filter(
            (e) => (!q.kind || q.kind === e.kind) && (!q.branchId || e.branchId === q.branchId),
          ),
        )
      case '/admin/members':
        return page([member].filter((m) => !q.email || m.email.includes(q.email)))
      case '/admin/members/u1':
        return send(member)
      case '/admin/members/u1/passes':
        return page(passes, 1)
      case '/admin/reservations':
        return page(bookings.filter((b) => !q.status || b.status === q.status))
      case '/admin/reservations/r2':
        return send(bookings[2])
      case '/admin/reservations/r2/refunds':
        return send({ bookingId: 'r2', charged: 0, refunded: 0, remaining: 0, items: [] })
      default:
        errors.push(op)
        return r.abort()
    }
  })
  const see = (text) => p.getByText(text, { exact: false }).first().waitFor()
  const button = (name) => p.getByRole('button', { name, exact: true }).first()
  const click = (name) => button(name).click()
  const link = (name) => p.getByRole('link', { name, exact: true }).first().click()
  const field = (key) => p.locator('[name=' + key + ']')
  const check = async (name) => {
    await p.locator('.pending,.loading').first().waitFor({ state: 'hidden' })
    assert.deepEqual(errors, [])
    assert.equal(await p.locator('[role=alert]').count(), 0, name)
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), width, name)
    const small = await p
      .locator('main :is(a,button,select,input,summary)')
      .evaluateAll((els) =>
        els
          .filter(
            (el) => el.getClientRects().length && (el.offsetWidth < 48 || el.offsetHeight < 48),
          )
          .map((el) => el.textContent),
      )
    assert.deepEqual(small, [], name)
    const wrapped = await p
      .locator('.comparison thead th:visible')
      .evaluateAll((els) => els.filter((el) => el.offsetHeight > 60).map((el) => el.textContent))
    assert.deepEqual(wrapped, [], name + ' wrapped headers')
    if (process.env.SHOTS)
      await p.screenshot({
        path: join(process.env.SHOTS, name + '-' + width + '.png'),
        fullPage: ['member', 'points'].includes(name),
      })
  }
  await p.goto(origin + '/admin#stats')
  await click('다시 시도')
  await see('10.00%')
  await see('산출 불가')
  assert.equal(await p.locator('.comparison tbody tr').count(), 20)
  assert.equal(await field('branchId').locator('option').count(), 21)
  await check('stats')
  await p.getByLabel('정렬').selectOption('rate')
  assert.match(await p.locator('tbody tr').first().innerText(), /성수점/)
  await p.getByRole('button', { name: '강남점' }).focus()
  await p.keyboard.press('Enter')
  assert.equal(await p.locator('.period-row:visible').count(), mobile ? 8 : 7)
  await check('expanded')
  await link('지점 포인트 ›')
  await see('기간 합계')
  assert.equal(await field('from').inputValue(), '2030-01-02')
  assert.equal(await field('branchId').inputValue(), 'b0')
  await link('‹ 지점별 통계 돌아가기')
  await see('일별 상세')
  assert.equal(await p.getByLabel('정렬').inputValue(), 'rate')
  await link('포인트 사용량 ›')
  await see('미귀속 · 합계에 포함')
  await see('-3,000P')
  await p.getByRole('button', { name: '강남점' }).click()
  await check('points')
  await link('미귀속 거래 ›')
  await see('이용권 번호 p1')
  assert.equal(await p.locator('.ledger > div').count(), 2)
  await check('unassigned')
  await link('‹ 포인트 사용량 돌아가기')
  await field('group').selectOption('MEMBER')
  await click('조회')
  await p.getByRole('button', { name: member.email }).waitFor()
  const prior = calls.filter((c) => c.op === '/admin/stats/points').length
  await p.getByPlaceholder('이메일 입력').fill('nomatch')
  await see('일치하는 회원이 없습니다.')
  assert(await button('조회').isDisabled())
  assert.equal(calls.filter((c) => c.op === '/admin/stats/points').length, prior)
  await p.getByPlaceholder('이메일 입력').fill('member-')
  await click(member.email)
  await click('조회')
  await see('선택 회원')
  assert(
    calls.some(
      (c) => c.op === '/admin/stats/points' && c.group === 'MEMBER' && c.memberId === 'u1',
    ),
  )
  await link('회원 조회')
  await field('email').fill('nomatch')
  await click('조회')
  await see('검색 결과가 없습니다.')
  await field('email').fill('member-long')
  await field('from').fill('2030-01-02')
  await field('to').fill('2030-01-09')
  await click('조회')
  await p.locator('a[href^="#member/"]').first().click()
  await see('사용 3건 · 예정 1건 · 취소 1건')
  await see('다음 이용')
  await see('50,000P')
  await p.locator('.ticket .badge').filter({ hasText: '만료' }).waitFor()
  assert.equal(await p.locator('.ticket').count(), 4)
  await p.getByLabel('구매 상태').selectOption('EXPIRED')
  assert.equal(await p.locator('.ticket').count(), 3)
  await click('연결 예약 5건')
  assert.equal(await p.locator('.pass-order').count(), 5)
  await check('member')
  await p.locator('.ticket a[href^="#order/r2"]').click()
  await see('이용권 번호 p1')
  await check('detail')
  await link('‹ 회원 상세 돌아가기')
  await see('예약 접기')
  assert.equal(await p.getByLabel('구매 상태').inputValue(), 'EXPIRED')
  await link('예약 내역 ›')
  await see('선택 회원')
  await p.locator('.order-row .booking-info').first().waitFor()
  assert(
    calls.some(
      (c) =>
        c.op === '/admin/reservations' &&
        c.memberId === 'u1' &&
        c.from === '2030-01-02' &&
        c.to === '2030-01-09',
    ),
  )
  await p.goBack()
  await see('예약 접기')
  await link('충전 내역 ›')
  await p.locator('.ledger .transaction').waitFor()
  assert.equal(await field('kind').inputValue(), 'TOPUP')
  assert.equal(await field('branchId').inputValue(), '')
  assert(
    calls.some((c) => c.op === '/admin/transactions' && c.memberId === 'u1' && c.kind === 'TOPUP'),
  )
  await link('‹ 회원 상세 돌아가기')
  await link('포인트 거래 내역 ›')
  await see('관련 예약')
  await click('다음')
  await see('이용권 번호 p1')
  await check('ledger')
  await link('‹ 회원 상세 돌아가기')
  await link('‹ 회원 조회 돌아가기')
  assert.equal(await field('email').inputValue(), 'member-long')
  assert.equal(await field('from').inputValue(), '2030-01-02')
  assert(!p.url().includes('member-long'))
  await link('예약·반환')
  await field('q').fill(member.email)
  for (const [value, label] of Object.entries({
    SCHEDULED: '예정',
    IN_USE: '이용 중',
    CANCELLED: '취소',
    ENDED: '조기 종료',
    COMPLETED: '정상 완료',
  })) {
    await field('status').selectOption(value)
    await click('조회')
    await p.locator('.booking-info .badge').filter({ hasText: label }).first().waitFor()
    assert(
      calls.some(
        (c) => c.op === '/admin/reservations' && c.status === value && c.q === member.email,
      ),
    )
  }
  await check('orders')
  await field('status').selectOption('')
  await click('조회')
  await click('다음')
  await p.locator('a[href^="#order/r2"]').click()
  await link('‹ 예약 목록 돌아가기')
  await see('2 페이지')
  await p.locator('a[href^="#order/r2"]').waitFor()
  assert.equal(await field('q').inputValue(), member.email)
  await check('returned')
  await p.close()
  console.log(width, 'OK', calls.length, 'mock GETs')
}
try {
  for (const width of [1280, 375, 428]) await verify(width)
} finally {
  await browser.close()
}
