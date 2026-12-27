import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
})
const base = 'http://127.0.0.1:5173'
const seats = Array.from({ length: 12 }, (_, i) => ({
  id: 'seat' + i,
  label: 'ABC'[Math.floor(i / 4)] + (1 + i % 4),
  x: 0.14 + (i % 4) * 0.24,
  y: 0.2 + Math.floor(i / 4) * 0.3,
  availability: i === 1 ? 'STOPPED' : i === 2 ? 'TAKEN' : 'FREE',
  features: [['LAPTOP','PARTITION'],['PARTITION'],['GROUP'],[],['LAPTOP']][i % 5],
  matches: i !== 3,
}))
const branch = { id: 'b1', region: '서울', name: '강남점', published: true, openNow: true }
const time = '2030-01-08T09:02:00+09:00'
async function check(p, name, width, target) {
  if (target) await p.locator(target).first().waitFor()
  const report = await p.evaluate(() => {
    const issues = []
    if (document.documentElement.scrollWidth > innerWidth) issues.push('page overflow')
    const controls = document.querySelectorAll('a, button, select, input, textarea, summary')
    for (const el of controls) {
      if (!el.checkVisibility()) continue
      const target = el.matches('[type=checkbox],[type=radio]') ? el.closest('label') : el
      const { width, height } = target.getBoundingClientRect()
      if (width < 48 || height < 48) issues.push([el.tagName,el.className,width,height])
    }
    const tiles = [...document.querySelectorAll('.tile')].map(el => el.getBoundingClientRect())
    if (tiles.some((a,i) => tiles.slice(i+1).some(b =>
      a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom))) issues.push('seat overlap')
    const panel = document.querySelector('.panel')
    if (panel && getComputedStyle(panel).paddingLeft !== '16px') issues.push('card padding')
    const body = getComputedStyle(document.body)
    if (body.fontSize !== '16px' || body.lineHeight !== '24px') issues.push('typography')
    return issues
  })
  assert.deepEqual(report, [], width + ' ' + name + ' ' + JSON.stringify(report))
  if (process.env.PREVIEW === String(width)) {
    await p.screenshot({ path: 'dist/' + name + width + '.jpg', quality: 72 })
  }
}
try {
  for (const width of [320, 375, 768, 1280]) {
    const p = await browser.newPage({ viewport: { width, height: 900 }, reducedMotion: 'reduce', serviceWorkers: 'block' })
    p.setDefaultTimeout(5500)
    const unexpected = []
    const pending = Promise.withResolvers()
    let session = null
    let conflict = false
    let loginAttempts = 0
    let quoteCount = 0
    let booking
    const loadingOrders = Promise.withResolvers()
    p.on('pageerror', e => unexpected.push(e.name))
    await p.route('**/*', async r => {
      const req = r.request()
      const { origin, pathname } = new URL(req.url())
      if (origin !== base) return r.abort()
      const get = req.method() === 'GET'
      if (get && !pathname.startsWith('/api/')) return r.continue()
      if (get && /^\/api\/v1\/branches(\/b1)?$/.test(pathname)) {
        const response = await r.fetch()
        return r.fulfill({ response, headers: { ...response.headers(), 'x-server-time':time } })
      }
      const send = (json, status = 200) => r.fulfill({ json, status, headers: { 'X-Server-Time': time } })
      const path = pathname.slice('/api/v1'.length)
      if (get && path === '/session') return session ? send(session) : send({ code:'SESSION_REQUIRED' },401)
      if (!get && path === '/sessions') {
        if (++loginAttempts === 1) {
          await pending.promise
          return send({ code:'BAD_CREDENTIALS', requestId:'mock' },401)
        }
        const { target: role, email } = req.postDataJSON()
        session = { id:'fixture', role, email, verified:true }
        return send({ account:session })
      }
      if (get && path === '/branches/b1/availability') return send({ seats, memberConflict:conflict })
      if (!get && path === '/reservation-quotes') {
        quoteCount++
        booking = { ...req.postDataJSON(), id:'test', branchName:branch.name, seatLabel:'A1', charged:5000,
          refunded:0, cancelRefund:5000, status:'SCHEDULED', cancellable:true, rev:'test' }
        return send({ ...booking, quoteId:'quote', expiresAt:quoteCount !== 2 ? '2030-01-08T09:17:00+09:00' : time,
          price:{ normal:5000, due:5000, balance:10000, missing:0 } })
      }
      if (!get && path === '/reservations') {
        assert.deepEqual(req.postDataJSON(), { quoteId:'quote' })
        return send(booking,201)
      }
      if (get && path === '/me/reservations/test') return send(booking)
      if (get && path === '/me/reservations') return send({ items:[booking] })
      if (get && path === '/me/wallet') return send({ balance:5000, options:[10000], items:[] })
      if (get && path === '/admin/branches') return send({ items:[branch, { ...branch, id:'b2', name:'홍대점', published:false, openNow:false }] })
      if (get && path === '/admin/branches/b1') return send({ ...branch, seats, rev:'test' })
      if (get && path === '/admin/reservations') {
        await loadingOrders.promise
        return send({ items:[] })
      }
      unexpected.push('unhandled request')
      return r.abort()
    })
    const go = path => p.goto(base + '/' + path)
    const login = async () => {
      await p.locator('input[type=email]').fill('sample@example.invalid')
      await p.locator('input[type=password]').fill('invalid-for-live')
      await p.locator('input[type=password]').press('Enter')
    }
    await go('#signup')
    await p.locator('input[type=email]').fill('sample@example.invalid')
    await p.locator('[name=password]').fill('mismatch-one')
    await p.locator('[name=again]').fill('mismatch-two')
    await p.locator('[name=terms]').check()
    await p.locator('[name=privacy]').check()
    await p.locator('form button[type=submit]').click()
    const invalid = p.locator('[name=again][aria-invalid=true]')
    await invalid.waitFor()
    assert(await invalid.evaluate(el => document.getElementById(el.getAttribute('aria-describedby')).role === 'alert'))
    await check(p,'signup',width,'.field-error')
    await go('#home')
    await p.locator('.branch img').first().evaluate(img => img.decode())
    await check(p,'home',width,'.branch')
    const search = p.getByRole('searchbox')
    assert(await search.evaluate(el => el.labels.length > 0))
    await p.evaluate(() => { document.documentElement.style.fontSize = '200%' })
    assert(await search.evaluate(el => el.getBoundingClientRect().width >= 48 &&
      document.documentElement.scrollWidth <= innerWidth))
    await p.evaluate(() => { document.documentElement.style.fontSize = '' })
    await p.locator('a[href="#branch/b1"]').click()
    await p.locator('.gallery img').evaluate(img => img.decode())
    await check(p,'detail',width,'.branch-location')
    if (width <= 375) {
      const dock = p.locator('.booking-action')
      assert(await dock.evaluate(el => getComputedStyle(el).position === 'fixed' &&
        el.getBoundingClientRect().bottom <= innerHeight))
    }
    await p.locator('a[href="#reserve/b1"]').click()
    await check(p,'login',width,'input[type=email]')
    await login()
    await p.locator('button[aria-busy=true]:disabled').waitFor()
    pending.resolve()
    await check(p,'error',width,'[role="alert"]')
    assert(await p.locator('.reference:not([open])').count())
    await login()
    const first = p.locator('.tile').first()
    await first.waitFor()
    assert(await p.locator('.tile:disabled').count() === 3)
    await first.press('Space')
    assert.equal(await first.getAttribute('aria-pressed'), 'true')
    assert(await first.evaluate(el => el.matches(':focus-visible') &&
      getComputedStyle(el).outline === '2px solid rgb(19, 122, 75)' &&
      getComputedStyle(el).backgroundColor === 'rgb(234, 246, 239)'))
    const tree = await p.locator('.floor').ariaSnapshot()
    assert.match(tree,/A1.*선택됨.*pressed/)
    assert.match(tree,/A2.*중지.*disabled/)
    assert.match(tree,/A3.*예약 불가.*disabled/)
    assert.match(tree,/A4.*필터 불일치.*disabled/)
    await first.evaluate(el => el.closest('.panel').scrollIntoView())
    await check(p,'seats',width,'.tile')
    await p.getByRole('button',{name:'예약 확인'}).click()
    await check(p,'confirm',width,'.notice')
    assert.equal(quoteCount,1)
    const confirm = p.getByRole('button',{ name:'예약 확정', exact:true })
    await confirm.waitFor()
    assert(await confirm.isEnabled())
    await p.getByRole('button',{name:'좌석·시간 다시 선택'}).click()
    await first.click()
    await p.getByRole('button',{name:'예약 확인'}).click()
    await p.getByText('견적이 만료되었습니다.').waitFor()
    assert.equal(await confirm.count(),0)
    conflict = true
    await p.getByRole('button',{name:'좌석·시간 다시 선택'}).click()
    await check(p,'conflict',width,'.tile:disabled')
    assert.equal(await p.locator('.tile:disabled').count(), seats.length)
    conflict = false
    await p.getByRole('button',{name:'새로고침',exact:true}).click()
    await first.click()
    await p.getByRole('button',{name:'예약 확인'}).click()
    await confirm.click()
    await check(p,'complete',width,'a.button[href="#history"]')
    await p.locator('a.button[href="#history"]').click()
    await check(p,'history',width,'a[href="#booking/test"]')
    await p.locator('a[href="#booking/test"]').click()
    const cancel = p.getByRole('button',{name:'예약 취소',exact:true})
    await cancel.press('Enter')
    await check(p,'dialog',width,'dialog')
    assert(await p.evaluate(() => !!document.activeElement.closest('dialog')))
    await p.keyboard.press('Escape')
    await p.waitForFunction(() => document.activeElement.id === 'cancel-booking')
    session = null
    await go('admin')
    await login()
    await check(p,'admin',width,'a[href="#office/b1"]')
    await go('admin#orders')
    await check(p,'orders-loading',width,'.loading')
    loadingOrders.resolve()
    await check(p,'orders',width,'.empty')
    await go('admin#office/b1/layout')
    await check(p,'layout',width,'.tile')
    await p.locator('select').first().selectOption('4')
    assert.equal(await p.locator('.tile').nth(4).getAttribute('aria-pressed'),'true')
    await go('admin#new')
    await check(p,'new',width,'input[name=name]')
    assert.deepEqual(unexpected, [])
    await p.context().close()
    console.log(width, 'member and admin layout, touch, keyboard, error and quote OK')
  }
} finally {
  await browser.close()
}
