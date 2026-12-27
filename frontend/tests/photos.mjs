import { chromium } from 'playwright-core'
import assert from 'node:assert/strict'
const base = 'http://127.0.0.1:5173'
const get = async (path) => (await fetch(base + '/api/v1/branches' + path)).json()
const [list, b] = await Promise.all([get(''), get('/b1')])
assert.equal(list.items.find((x) => x.id === 'b1').cover.id, b.photos[0].id)
const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
})
try {
  const p = await browser.newPage()
  p.setDefaultTimeout(8000)
  let count = 0
  p.on('response', (r) => {
    if (r.url().includes('/media/') && count++ < 2)
      console.log(r.url(), r.status(), r.headers()['content-type'])
  })
  const decoded = async (selector, expected) => {
    const el = p.locator(selector)
    await el.first().waitFor()
    const images = await el.evaluateAll(async (nodes) =>
      Promise.all(
        nodes.map(async (img) => {
          img.loading = 'eager'
          await img.decode()
          return [img.src, img.naturalWidth, img.naturalHeight]
        }),
      ),
    )
    assert.deepEqual(
      images.map(([src]) => new URL(src).pathname),
      expected.map((photo) => new URL(photo.url).pathname),
    )
    assert(images.every(([, w, h]) => w > 0 && h > 0))
    console.log(selector, images.length, images[0].slice(1))
  }
  await p.goto(base)
  await decoded(
    '.branch img',
    list.items.map((x) => x.cover),
  )
  count = 0
  await p.locator('a[href="#branch/b1"]').click()
  await decoded('.thumbs img', b.photos)
  await decoded('.gallery img', [b.photos[0]])
  for (let i = 1; i < b.photos.length; i++) {
    const btn = p.locator('.thumbs button').nth(i)
    if (i === 1) await btn.click()
    else await btn.press(i === 2 ? 'Enter' : 'Space')
    await decoded('.gallery img', [b.photos[i]])
  }
} finally {
  await browser.close()
}
