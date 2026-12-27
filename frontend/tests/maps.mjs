import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const origin = 'http://127.0.0.1:5173'
const endpoint = origin + '/api/v1/branches'
const get = async (suffix) => {
  const response = await fetch(endpoint + suffix)
  assert.equal(response.status, 200)
  return response.json()
}
const { items } = await get('?limit=100')
const fixtures = items.filter(
  (card) => /^b([1-9]|1[0-9]|20)$/.test(card.id),
)
assert.equal(fixtures.length, 20)
const branches = await Promise.all(fixtures.map(({ id }) => get('/' + id)))
const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
})

// Check the rendered frame, not just the HTTP response. The pin's tip is at the map centre.
async function checkMap(page, frame, position) {
  const google = page.frameLocator('.branch-location iframe')
  await google.locator('img[src*="/maps/vt?"]').first().waitFor({ state: 'attached' })
  const tile = google.locator('img[src*="/maps/vt?"]').first()
  await tile.evaluate((el) => el.decode())
  const content = await (await frame.elementHandle()).contentFrame()
  assert(new URL(content.url()).searchParams.get('pb')?.includes('!1s' + position + '!'))
  assert.equal(
    await content.evaluate(() => document.featurePolicy.allowsFeature('geolocation')),
    false,
  )
  let rendered = false
  for (let i = 0; i < 8 && !rendered; i++) {
    const image = await frame.screenshot({ type: 'png' })
    rendered = await page.evaluate(async (png) => {
      const img = new Image()
      img.src = 'data:image/png;base64,' + png
      await img.decode()
      const canvas = document.createElement('canvas')
      const w = (canvas.width = img.width)
      const h = (canvas.height = img.height)
      const ctx = canvas.getContext('2d')
      ctx.drawImage(img, 0, 0)
      const { data } = ctx.getImageData(0, 0, w, h)
      let red = 0
      const colours = new Set()
      for (let y = 4; y < h - 25; y++) {
        for (let x = 4; x < w - 4; x++) {
          const offset = 4 * (y * w + x),
            r = data[offset],
            g = data[offset + 1],
            b = data[offset + 2]
          if (Math.abs(x - w / 2) < 15 && y >= h / 2 - 39 && y < h / 2 + 5) {
            if (r > 165 && r - g > 85 && r - b > 80) red++
          } else if (x % 3 === 0 && y % 3 === 0) colours.add((r << 16) + (g << 8) + b)
        }
      }
      return red > 260 && colours.size > 180
    }, image.toString('base64'))
    if (!rendered) await page.waitForTimeout(300)
  }
  assert(rendered, 'Map detail or red pin is missing')
}

async function checkLayout(page, b) {
  const box = page.locator('.branch-location')
  const map = box.locator('iframe')
  const position = b.lat + ',' + b.lng
  await box.getByText(b.address, { exact: true }).waitFor()
  assert(!/가상|데모|예시로/.test(await box.innerText()))
  await map.scrollIntoViewIfNeeded()
  const link = box.getByRole('link', { name: /Google 지도에서 보기/ })
  assert.equal(
    await link.getAttribute('href'),
    'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(position),
  )
  assert.equal(await link.getAttribute('rel'), 'noopener noreferrer')
  assert.equal(await link.getAttribute('target'), '_blank')
  assert.equal(await link.getAttribute('referrerpolicy'), 'no-referrer')
  assert.equal(await map.getAttribute('loading'), 'lazy')
  assert.equal(await map.getAttribute('referrerpolicy'), 'no-referrer')
  assert(await map.evaluate((el) => el.credentialless))
  assert((await map.getAttribute('title')).includes(b.name))
  const url = new URL(await map.getAttribute('src'))
  assert.equal(url.origin + url.pathname, 'https://www.google.com/maps')
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    q: position,
    hl: 'ko',
    z: '16',
    output: 'embed',
  })
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  assert(await link.isVisible())
  return map
}

try {
  const page = await browser.newPage({ permissions: [], locale: 'ko-KR' })
  page.setDefaultTimeout(12000)
  let leaked = false
  page.on('request', (r) => {
    if (r.resourceType() !== 'document' || new URL(r.url()).origin === origin) return
    const h = r.headers()
    if (h.authorization || h.cookie || h.referer) leaked = true
  })
  for (const [n, b] of branches.entries()) {
    const card = fixtures[n]
    assert(
      Number.isFinite(b.lat) &&
        Number.isFinite(b.lng) &&
        Math.abs(b.lat) <= 90 &&
        Math.abs(b.lng) <= 180,
    )
    assert(b.lat >= 33 && b.lat <= 39 && b.lng >= 124 && b.lng <= 132)
    assert(
      b.region === card.region &&
        b.address === card.address &&
        b.address.startsWith(b.region + ' '),
    )
    const width = [1280, 375, 320, 768][n % 4]
    await page.setViewportSize({ width, height: 840 })
    await page.goto(origin + '/#branch/' + b.id, { waitUntil: 'domcontentloaded' })
    const frame = await checkLayout(page, b)
    await checkMap(page, frame, b.lat + ',' + b.lng)
    assert(!leaked)
    console.log(b.id, width, 'tile, pin, coordinates, link and permissions verified')
  }
  const blocked = 'https://www.google.com/maps**'
  await page.route(blocked, (r) => r.abort())
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 840 })
    const b = branches[0]
    const blockedFrame = page.waitForEvent(
      'requestfailed',
      (r) => r.resourceType() === 'document' && r.url().startsWith('https://www.google.com/maps?'),
    )
    await page.goto(origin + '/#branch/' + b.id, { waitUntil: 'domcontentloaded' })
    const map = await checkLayout(page, b)
    await blockedFrame
    const link = page.getByRole('link', { name: /Google 지도에서 보기/ })
    await link.focus()
    assert(await link.evaluate((el) => el === document.activeElement))
    await page.keyboard.press('Tab')
    const refresh = page.getByRole('button', { name: '지도 새로고침' })
    assert(await refresh.evaluate((el) => el === document.activeElement))
    assert(await page.locator('a[href="#reserve/' + b.id + '"]').isVisible())
    await page.unroute(blocked)
    await page.keyboard.press('Enter')
    await checkMap(page, map, b.lat + ',' + b.lng)
    console.log(width, 'blocked iframe fallback and keyboard retry verified')
    await page.route(blocked, (r) => r.abort())
    await page.goto(origin + '/#login')
    await page.locator('input[type=email]').waitFor()
  }
} finally {
  await browser.close()
}
