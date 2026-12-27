// A clean browser, public static files and branch GETs only. All session and write calls are intercepted.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
const base = process.env.STUDYROOM_ORIGIN || 'http://127.0.0.1:5173'
assert.match(base, /^http:\/\/(?:127\.0\.0\.1|192\.168\.\d+\.\d+):5173$/)
const browser = await chromium.launch({ channel: 'chrome', args: ['--no-proxy-server'] })
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
async function check(width, height) {
  const mobile = width < 640
  const p = await browser.newPage({
    viewport: { width, height },
    isMobile: mobile,
    hasTouch: mobile,
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
  })
  p.setDefaultTimeout(5500)
  const errors = []
  p.on('pageerror', (e) => errors.push(e.name))
  let account,
    delay = 0,
    fail = false,
    branches = 0,
    wallets = 0,
    writes = 0
  const member = { id: 'a', email: 'sample@example.invalid', role: 'MEMBER', verified: true }
  const time = '2030-01-08T09:02:00+09:00'
  await p.route('**/*', async (r) => {
    const req = r.request(),
      { origin, pathname } = new URL(req.url())
    if (origin !== base) return r.abort()
    const get = req.method() === 'GET'
    if (get && !pathname.startsWith('/api/')) return r.continue()
    const path = pathname.slice('/api/v1'.length)
    const send = (json, status = 200) =>
      r.fulfill({ json, status, headers: { 'X-Server-Time': time } })
    if (get && path === '/branches') {
      branches++
      return r.continue()
    }
    if (get && path === '/session') {
      const user = account
      await pause(90)
      return user ? send(user) : send({ code: 'SESSION_REQUIRED' }, 401)
    }
    if (path === '/sessions') {
      account = member
      return send({ account })
    }
    if (get && path === '/me/wallet') {
      wallets++
      const balance = account.id === 'a' ? 5000 : 9000
      await pause(delay)
      return fail
        ? send({ code: 'UNAVAILABLE' }, 503)
        : send({ balance, items: [], options: [10000, 30000, 50000, 100000] })
    }
    if (path === '/me/topups') {
      writes++
      if (
        !/^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/.test(
          req.headers()['idempotency-key'],
        )
      )
        errors.push('uuid')
      await pause(100)
      return send({ balance: 15000 }, 201)
    }
    if (path === '/me/reservations' || path === '/me/passes') return send({ items: [] })
    if (path === '/pass-products/all') return send({ id: 'all', scope: 'ALL', price: 100000 })
    if (path === '/branches/b1')
      return send({
        id: 'b1',
        name: '점검 지점',
        week: Array.from({ length: 7 }, (_, i) => ({
          weekday: i + 1,
          mode: 'ALL_DAY',
          open: '00:00',
          close: '00:00',
          nextDay: true,
        })),
        closedDates: [],
      })
    if (path === '/branches/b1/availability')
      return send({
        seats: [
          {
            id: 'one',
            label: 'A1',
            availability: 'FREE',
            features: [],
            matches: true,
            x: 0.5,
            y: 0.5,
          },
        ],
      })
    if (path === '/reservation-quotes')
      return send({
        ...req.postDataJSON(),
        seatLabel: 'A1',
        branchName: '점검 지점',
        expiresAt: '2030-01-08T09:17:00+09:00',
        price: { balance: 5000, normal: 10000, due: 10000, missing: 5000 },
      })
    errors.push('unexpected API call')
    return r.abort()
  })
  const go = (hash) => p.goto(base + '/#' + hash)
  const button = (name) => p.getByRole('button', { name, exact: true })
  const shot = async (name) => {
    if (process.env.CAPTURES)
      await p.screenshot({ path: process.env.CAPTURES + '/' + name + '-' + width + '.png' })
  }
  const fits = async () =>
    assert(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const checkForm = async () => {
    await p.locator('.amounts button').nth(3).waitFor()
    await fits()
    assert.equal(await p.locator('.amounts button').count(), 4)
    assert(await button('충전하기').isDisabled())
    await button('10,000P').click()
    assert(await button('10,000P 충전하기').isEnabled())
    const balances = await p
      .locator('.topup .split strong')
      .evaluateAll((nodes) =>
        nodes.map((node) => [node.textContent, node.getBoundingClientRect().right]),
      )
    assert.deepEqual(
      balances.map(([amount]) => amount),
      ['5,000P', '15,000P'],
    )
    assert.equal(balances[0][1], balances[1][1])
    assert(
      await button('10,000P 충전하기').evaluate((el) => {
        const r = el.getBoundingClientRect()
        return (
          r.height >= 48 &&
          r.top >= 0 &&
          r.bottom <= innerHeight &&
          el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        )
      }),
    )
  }
  await go('home')
  await p
    .locator('.branch img')
    .first()
    .evaluate((img) => img.decode())
  await fits()
  const layout = await p.evaluate(() => {
    const rects = (css) => [...document.querySelectorAll(css)].map((e) => e.getBoundingClientRect())
    return {
      controls: rects('.searchbar .field,.searchbar button').map((r) => [r.y, r.height]),
      labels: rects('.searchbar label').map((r) => r.y),
      header: rects('header a').map((r) => r.y + r.height / 2),
    }
  })
  assert.equal(layout.controls.length, 3)
  assert(
    layout.controls.every(([y, h]) => y === layout.controls[0][0] && h >= 48),
    JSON.stringify(layout),
  )
  assert.equal(new Set(layout.labels).size, 1)
  assert.equal(new Set(layout.header).size, 1)
  const branch = p.locator('.branch').first()
  assert.equal(await branch.locator('.photo .flag').count(), 0)
  assert.equal(await branch.locator('.branch-summary .flag').count(), 1)
  assert(
    await branch.evaluate((el) => {
      const photo = el.querySelector('.photo').getBoundingClientRect()
      const name = el.querySelector('h2').getBoundingClientRect()
      return (
        name.top >= photo.bottom + 16 &&
        name.left === photo.left &&
        getComputedStyle(el).fontVariantNumeric.includes('tabular-nums')
      )
    }),
  )
  await shot('home')
  assert.equal(await p.locator('.search-heading').count(), 0)
  assert.equal(await p.locator('.discover > h1.sr-only').count(), 1)
  assert.equal(
    await p.getByRole('searchbox', { name: '지점명' }).getAttribute('placeholder'),
    '지점명 검색',
  )
  assert.equal(await p.getByRole('combobox', { name: '지역' }).inputValue(), '')
  const bannerFits = () =>
    p.locator('.benefits').evaluate((el) => {
      const box = (selector) => el.querySelector(selector).getBoundingClientRect()
      const btns = [...el.querySelectorAll('button')].map((e) => e.getBoundingClientRect())
      return (
        box('.offer-copy').right <= box('.offer-art').left + 1 &&
        box('.offer-copy').bottom <= box('.offer-switch').top + 1 &&
        box('.offer-switch').right <= box('.offer-play').left &&
        btns.every((r) => r.width >= 48 && r.height >= 48)
      )
    })
  assert(await bannerFits())
  await p.locator('.benefits a[href="#products"]').waitFor()
  await button('포인트 충전').click()
  assert(await bannerFits())
  await p.locator('.benefits a[href="#topup"]').click()
  await p.getByText('로그인하면 포인트 충전 화면으로 이어집니다.').waitFor()
  await p.locator('a[href^="#forgot"]').click()
  await p.getByText('로그인으로', { exact: true }).click()
  await p.getByText('로그인하면 포인트 충전 화면으로 이어집니다.').waitFor()
  await p.locator('input[type=email]').fill(member.email)
  await p.locator('input[type=password]').fill('fixture-only')
  await p.locator('input[type=password]').press('Enter')
  await checkForm()
  assert.equal(wallets, 1)
  assert(p.url().endsWith('#topup'))
  await shot('topup')
  await p.evaluate(() => history.go(-3))
  await p.locator('.branch').first().waitFor()
  await p.reload()
  await p.locator('header a[href="#me"]').waitFor()
  await p.locator('.branch').first().waitFor()
  assert.equal(branches, 3)
  await p.evaluate(() => {
    window.flashes = 0
    const observer = new MutationObserver(() => {
      if (document.querySelector('.loading')) window.flashes++
    })
    observer.observe(document.querySelector('main'), { subtree: true, childList: true })
    window.stopTracking = () => observer.disconnect()
  })
  delay = 40
  for (const route of ['me', 'history', 'me', 'history']) {
    await go(route)
    await p.locator(route === 'me' ? 'main a[href="#wallet"]' : '.tabs').waitFor()
    await p.locator('.pending').first().waitFor({ state: 'detached' })
  }
  assert.equal(
    await p.evaluate(() => {
      window.stopTracking()
      return window.flashes
    }),
    0,
  )
  delay = 0
  await go('home')
  await button('포인트 충전').click()
  await p.locator('.benefits a[href="#topup"]').click()
  await checkForm()
  await go('me')
  await p.locator('main a[href="#topup"]').click()
  await checkForm()
  await p.locator('main a[href="#wallet"]').click()
  await button('포인트 충전').click()
  await checkForm()
  await shot('wallet')
  await p.setViewportSize({ width, height: 320 })
  await button('10,000P 충전하기').scrollIntoViewIfNeeded()
  assert(
    await button('10,000P 충전하기').evaluate((el) => {
      const r = el.getBoundingClientRect()
      return r.bottom <= innerHeight && el.contains(document.elementFromPoint(r.x + 10, r.y + 10))
    }),
  )
  await p.keyboard.press('Escape')
  await p.locator('dialog').waitFor({ state: 'detached' })
  await p.setViewportSize({ width, height })
  await go('product/all')
  await button('구매하기').click()
  await button('포인트 충전').click()
  await checkForm()
  await p.keyboard.press('Escape')
  await go('reserve/b1')
  await p.locator('#reserve-date').waitFor()
  assert(await p.locator('.date-summary').isHidden())
  assert(
    await p
      .locator('.schedule select')
      .evaluateAll(
        (fields) =>
          fields.length === 3 &&
          fields.every(
            (field) =>
              field.offsetHeight >= 48 &&
              getComputedStyle(field).appearance === 'none' &&
              getComputedStyle(field).backgroundImage !== 'none',
          ),
      ),
  )
  if (width === 320) {
    await p.evaluate(() => {
      document.documentElement.style.fontSize = '200%'
    })
    assert(await p.locator('.date-summary').isVisible())
    await p.evaluate(() => {
      document.documentElement.style.fontSize = ''
    })
  }
  await p.locator('.tile').first().click()
  await button('예약 확인').click()
  await button('포인트 충전').click()
  await checkForm()
  await p.keyboard.press('Escape')
  delay = 450
  fail = true
  await go('topup')
  await p.locator('.loading').first().waitFor()
  await button('다시 시도').waitFor()
  fail = false
  delay = 0
  await button('다시 시도').click()
  await checkForm()
  account = { ...member, id: 'b' }
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await p.getByText('현재 잔액 9,000P', { exact: true }).waitFor()
  assert(await button('충전하기').isDisabled())
  await button('10,000P').click()
  await button('10,000P 충전하기').evaluate((e) => {
    e.click()
    e.click()
  })
  await p.waitForURL('**/#wallet')
  assert.equal(writes, 1)
  assert.deepEqual(errors, [])
  await p.context().close()
  console.log(
    width,
    'search, header, direct/banner/login/back/profile, wallet scroll, shortages, retry, account switch and duplicate submit OK',
  )
}
try {
  for (const [width, height] of [
    [320, 568],
    [375, 667],
    [428, 802],
    [1280, 850],
  ])
    await check(width, height)
} finally {
  await browser.close()
}
