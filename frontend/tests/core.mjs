import { local } from './chrome.mjs'
import assert from 'node:assert/strict'

await local(Number(process.env.WIDTH) || 1280, 'MEMBER', async (p) => {
  const click = (name) => p.getByRole('button', { name, exact: true }).click()
  const balance = () =>
    p.evaluate(async () => (await (await fetch('/api/v1/me/wallet')).json()).balance)
  const before = await balance()
  const keys = new Set()
  async function replay(res) {
    const req = res.request(),
      key = req.headers()['idempotency-key']
    assert.ok(key && !keys.has(key))
    keys.add(key)
    const same = await p.evaluate(
      async ({ url, key, body }) => {
        const r = await fetch(url, {
          method: 'POST',
          headers: { 'Idempotency-Key': key, 'Content-Type': 'application/json' },
          body,
        })
        return [r.status, (await r.json()).id]
      },
      { url: req.url(), key, body: req.postData() },
    )
    assert.deepEqual(same, [res.status(), (await res.json()).id])
  }
  await p.locator('a[href="#home"]').first().click()
  await p.locator('a[href="#branch/b1"]').click()
  await p.getByText('예약하기', { exact: true }).click()
  const days = p.getByLabel('날짜')
  await days.selectOption({ index: 3 })
  await p.getByLabel('시작', { exact: true }).selectOption({ index: 26 })
  const tile = p.locator('.tile:enabled').first()
  await tile.click()
  const bounds = await tile.boundingBox()
  assert(bounds.width >= 44 && bounds.height >= 44)
  await click('예약 확인')
  await p.getByText('예약 확정', { exact: true }).waitFor()
  await p.getByText('예약 확정 기한').waitFor()
  const response = p.waitForResponse((r) => r.url().endsWith('/api/v1/reservations'))
  await click('예약 확정')
  const booked = await (await response).json()
  assert.equal(booked.status, 'SCHEDULED')
  await replay(await response)
  assert.equal(await balance(), before - booked.charged)
  console.log('booking and replay verified')
  await p.getByText('내 예약 보기', { exact: true }).click()
  await p.locator('a[href="#booking/' + booked.id + '"]').click()
  await click('예약 취소')
  const cancel = p.waitForResponse((r) => r.url().endsWith('/cancel'))
  await click('취소 확정')
  const result = await (await cancel).json()
  assert.equal(result.status, 'CANCELLED')
  await replay(await cancel)
  assert.equal(await balance(), before)
  assert.equal(keys.size, 2)
  assert.equal(result.refunded, booked.charged)
  await p.locator('a[href="#booking/' + booked.id + '"]').click()
  await p.getByText('반환 완료').waitFor()
  const text = await p.locator('main').innerText()
  assert(!text.includes('시작 전까지 취소') && !text.includes(booked.id))
  await p.getByText('고객지원 문의용 예약번호').click()
  assert.equal(await p.locator('details code').innerText(), booked.id)
  console.log('cancellation, replay and wallet restoration verified')
})
