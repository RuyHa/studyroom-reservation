import { chromium } from 'playwright-core'
import { local } from './chrome.mjs'
import assert from 'node:assert/strict'
const base = 'http://127.0.0.1:5173/'
const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
async function layout(page) {
  await page.locator('h1').waitFor()
  await page.locator('.loading').first().waitFor({ state: 'hidden' })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert.equal(
    await page.evaluate(
      () =>
        [...document.querySelectorAll('input,select,textarea')].filter(
          (e) => !e.labels.length && !e.hasAttribute('aria-label'),
        ).length,
    ),
    0,
  )
}
try {
  for (const allowed of [false, true]) {
    const context = await browser.newContext({
      viewport: { width: 320, height: 740 },
      reducedMotion: 'reduce',
      geolocation: { latitude: 37.52, longitude: 127.02 },
      permissions: allowed ? ['geolocation'] : [],
    })
    const p = await context.newPage()
    p.setDefaultTimeout(7000)
    const results = p.waitForResponse(r => {
      const url = new URL(r.url())
      return url.pathname === '/api/v1/branches' && url.searchParams.has('lat') === allowed
    })
    await p.goto(base)
    await results
    await p.getByRole('heading', { name: '지점 찾기', level: 1 }).waitFor()
    await p.locator('.branch').first().waitFor()
    await layout(p)
    await p.keyboard.press('Tab')
    assert.equal(await p.evaluate(() => document.activeElement.className), 'skip')
    await p.keyboard.press('Enter')
    assert(await p.evaluate(() => document.activeElement.tagName === 'MAIN'))
    await p.getByRole('button', { name: '포인트 충전', exact: true }).click()
    await p.locator('.benefits a[href="#topup"]').waitFor()
    await p.locator('input[type=search]').fill('검색결과없는지점명')
    await p.keyboard.press('Enter')
    await p.getByText('검색 초기화').click()
    await p.locator('a[href="#branch/b1"]').click()
    await p.getByText('예약하기', { exact: true }).click()
    await p.locator('input[type=email]').waitFor()
    assert(p.url().endsWith('#reserve/b1'))
    await layout(p)
    await p.getByText('가입한 이메일 주소와 비밀번호로 로그인해 주세요.').waitFor()
    assert.equal(await p.getByRole('button', { name: /네이버|애플|구글/ }).count(), 0)
    await p.locator('a[href="#signup"]').click()
    await p.locator('input[name=terms]').waitFor()
    await layout(p)
    assert(!(await p.evaluate(() => document.querySelector('form').checkValidity())))
    await context.close()
  }
  console.log('320px guest, location both ways, search, keyboard and auth entry OK')
} finally {
  await browser.close()
}

for (const width of [320, 768, 1440]) {
  await local(width, 'MEMBER', async (p) => {
    for (const hash of [
      'me',
      'history',
      'history/past',
      'wallet',
      'products',
      'product/all',
      'passes',
      'branch/b1',
      'reserve/b1',
    ]) {
      await p.goto(base + '#' + hash)
      await p.waitForFunction((hash) => location.hash === '#' + hash, hash)
      await layout(p)
    }
    await p.goto(base + '#wallet')
    const trigger = p.getByRole('button', { name: '포인트 충전' })
    await trigger.click()
    await p.locator('dialog button.primary').waitFor()
    assert(await p.evaluate(() => !!document.activeElement.closest('dialog')))
    assert(await p.locator('dialog button.primary').isDisabled())
    await p.keyboard.press('Escape')
    await p.locator('dialog').waitFor({ state: 'detached' })
    assert(await trigger.evaluate((el) => el === document.activeElement))
    console.log(width, 'member layout and dialog focus OK')
  })
}
