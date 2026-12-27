import { chromium } from 'playwright-core'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

export async function local(width, role, run) {
  const accounts = JSON.parse(readFileSync('../backend/.local/accounts.json', 'utf8'))
  const account = accounts[role === 'ADMIN' ? 2 : 1]
  assert.equal(account?.target, role)
  assert(account?.email.endsWith('@studyroom.test'))
  const browser = await chromium.launch({
    executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    headless: true,
  })
  try {
    const page = await browser.newPage({ viewport: { width, height: 900 } })
    page.setDefaultTimeout(6000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.name))
    await page.route('**/*', (route) =>
      new URL(route.request().url()).origin === 'http://127.0.0.1:5173'
        ? route.continue()
        : route.abort(),
    )
    await page.goto('http://127.0.0.1:5173/' + (role === 'ADMIN' ? 'admin' : '#login'))
    try {
      await page.locator('input[type=email]').fill(account.email)
      await page.locator('input[type=password]').fill(account.password)
      await page.getByRole('button', { name: '로그인', exact: true }).click()
      await page.getByText(role === 'ADMIN' ? '지점 추가' : '마이페이지', { exact: true }).waitFor()
    } catch {
      throw new Error('Local sign-in failed')
    }
    await run(page)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}
