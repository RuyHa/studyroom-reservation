import { local } from './chrome.mjs'
import assert from 'node:assert/strict'
const admin = 'http://127.0.0.1:5173/admin'
const width = Number(process.env.WIDTH) || 1280
const routes = {
  home: '지점 관리',
  orders: '예약·반환',
  stats: '지점별 통계',
  points: '포인트 사용량',
  members: '회원 조회',
  mail: '메일 발송 실패',
}
async function assertLayout(p) {
  await p.locator('.loading').first().waitFor({ state: 'hidden' })
  const problems = await p.locator('.problem').allTextContents()
  assert(problems.every((text) => text.startsWith('내 예약과 겹칩니다.')))
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
}
await local(width, 'ADMIN', async (p) => {
  async function check(k) {
    await p.getByRole('heading', { name: routes[k], level: 1, exact: true }).waitFor()
    await p.locator('.tabs .current[href="#' + k + '"]').waitFor()
    await assertLayout(p)
  }
  for (const k in routes) {
    await p.locator('.tabs a[href="#' + k + '"]').click()
    await check(k)
    await p.goto(admin + '#new')
    await p.getByRole('heading', { name: '지점 추가', level: 1 }).waitFor()
    await p.goto(admin + '#' + k)
    await check(k)
    await p.reload()
    await check(k)
    console.log(k, await p.title())
  }
  await p.locator('.tabs a[href="#members"]').click()
  await check('members')
  await p.locator('.tabs a[href="#mail"]').click()
  await check('mail')
  await p.goBack()
  await check('members')
  await p.goForward()
  await check('mail')
  await p.goto(admin + '#orders')
  await p.locator('a[href^="#order/"]').first().click()
  await p.getByRole('heading', { name: '예약 상세' }).waitFor()
  await assertLayout(p)
  await p.goto(admin + '#home')
  await p.locator('a[href="#office/b1"]').click()
  for (const tab of ['info', 'hours', 'layout', 'stops', 'closures']) {
    await p
      .locator('a[href="#office/b1/' + tab + '"]')
      .first()
      .click()
    await p.locator('form,.floor').first().waitFor()
    await assertLayout(p)
    console.log('office', tab)
  }
  for (const [path, title] of [
    ['new', '지점 추가'],
    ['transactions', '포인트 거래 내역'],
    ['members', '회원 조회'],
  ]) {
    await p.goto(admin + '#' + path)
    await p.getByRole('heading', { name: title, level: 1 }).waitFor()
    await assertLayout(p)
  }
  await p.locator('a[href^="#member/"]').first().click()
  await p.getByRole('heading', { name: '회원 상세' }).waitFor()
  await assertLayout(p)
})
await local(width, 'MEMBER', async (p) => {
  const title = async (t) => {
    await p.waitForFunction((v) => document.title === v, t + ' · 스터디룸')
    await assertLayout(p)
    console.log(await p.title())
  }
  await p.locator('a[href="#branch/b1"]').click()
  await title('강남점')
  await p.reload()
  await title('강남점')
  await p.getByText('예약하기', { exact: true }).click()
  await title('강남점 예약')
  await p.reload()
  await title('강남점 예약')
  await p.getByLabel('날짜').selectOption({ index: 4 })
  await p.getByLabel('시작', { exact: true }).selectOption({ index: 32 })
  await p.locator('.tile:enabled').first().click()
  await p.getByRole('button', { name: '예약 확인' }).click()
  await title('예약 확인')
  await p.getByText('좌석·시간 다시 선택').click()
  await title('강남점 예약')
  await p.locator('.tile:enabled').first().click()
  await p.getByRole('button', { name: '예약 확인' }).click()
  await title('예약 확인')
})
