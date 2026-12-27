import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = process.env.STUDYROOM_ORIGIN || 'http://127.0.0.1:5173'
assert.match(base, /^http:\/\/(?:127\.0\.0\.1|192\.168\.\d+\.\d+):5173$/)
const browser = await chromium.launch({ channel: 'chrome', args: ['--no-proxy-server'] })
try {
  const p = await browser.newPage({
    viewport: { width: 428, height: 840 },
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
    reducedMotion: 'no-preference',
  })
  const failures = []
  p.on('pageerror', (e) => failures.push(e.name))
  let account
  await p.route('**/*', (r) => {
    const req = r.request()
    const { origin, pathname } = new URL(req.url())
    if (origin !== base) return r.abort()
    if (req.method() === 'GET' && !pathname.startsWith('/api/')) return r.continue()
    if (pathname === '/api/v1/session')
      return account
        ? r.fulfill({ json: account })
        : r.fulfill({ status: 401, json: { code: 'SESSION_REQUIRED' } })
    if (pathname === '/api/v1/sessions') {
      account = { id: 'sample', email: 'sample@example.invalid', role: 'MEMBER', verified: true }
      return r.fulfill({ json: { account } })
    }
    if (pathname === '/api/v1/pass-products' || pathname === '/api/v1/branches')
      return r.fulfill({ json: { items: [], regions: [] } })
    failures.push('unexpected request')
    return r.abort()
  })
  p.setDefaultTimeout(4500)
  await p.clock.install()
  await p.goto(base)
  const link = p.locator('.offer-link')
  const button = (name) => p.getByRole('button', { name, exact: true })
  const expectOffer = async (href) => {
    await p.locator('.offer-link[href="' + href + '"]').waitFor()
    assert.equal(await link.getAttribute('href'), href)
    assert.equal(
      await p.locator('.offer-switch button[aria-current]').innerText(),
      href === '#products' ? '이용권' : '포인트 충전',
    )
    assert.equal(await p.locator('.offer-art .shown').count(), 1)
    assert.equal(await p.locator('.offer-art img:visible').count(), 1)
    const visible = await p.locator('.offer-art img:visible').getAttribute('src')
    assert(visible.includes(href === '#products' ? '/pass' : '/wallet'))
  }
  await expectOffer('#products')
  const images = await p.locator('.offer-art img').evaluateAll(async (imgs) => {
    await Promise.all(imgs.map((img) => img.decode()))
    return imgs.map(
      (img) =>
        img.naturalWidth === 900 &&
        img.naturalHeight === 600 &&
        img.src.startsWith(location.origin + '/'),
    )
  })
  assert.deepEqual(images, [true, true])
  await p.clock.fastForward(7050)
  await expectOffer('#topup')
  await button('자동 전환 정지').tap()
  await p.clock.fastForward(7100)
  await expectOffer('#topup')
  await button('자동 전환 시작').tap()
  await p.clock.fastForward(7100)
  await expectOffer('#products')
  await p.emulateMedia({ reducedMotion: 'reduce' })
  await button('자동 전환 시작').waitFor()
  await p.clock.fastForward(7100)
  await expectOffer('#products')
  const cdp = await p.context().newCDPSession(p)
  const rect = await link.boundingBox()
  const swipe = async (from, to) => {
    for (const [type, x] of [
      ['touchStart', from],
      ['touchMove', (from + to) / 2],
      ['touchMove', to],
      ['touchEnd', to],
    ]) {
      await cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: type === 'touchEnd' ? [] : [{ x, y: rect.y + 50 }],
      })
    }
  }
  await swipe(320, 80)
  await expectOffer('#topup')
  await swipe(80, 320)
  await expectOffer('#products')
  assert.equal(new URL(p.url()).hash, '')
  await button('이용권').press('ArrowRight')
  await expectOffer('#topup')
  await button('포인트 충전').press('ArrowLeft')
  await expectOffer('#products')
  await button('자동 전환 시작').tap()
  await p.clock.fastForward(6500)
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: 160, y: rect.y + 50 }],
  })
  await p.clock.fastForward(750)
  await expectOffer('#products')
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await p.getByText('로그인하면 이용권 구매 화면으로 이어집니다.').waitFor()
  await p.locator('input[type=email]').fill('sample@example.invalid')
  await p.locator('input[type=password]').fill('fixture-only')
  await p.locator('input[type=password]').press('Enter')
  await p.getByRole('heading', { name: '이용권 구매' }).waitFor()
  assert(p.url().endsWith('#products'))
  assert.deepEqual(failures, [])
  console.log(
    'Images, autoplay, pause, reduced motion, swipes, keys, held tap and mocked pass login OK',
  )
} finally {
  await browser.close()
}
