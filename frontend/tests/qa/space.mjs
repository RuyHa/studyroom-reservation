// Execute through ego-browser nodejs in a dedicated Space. See QA-followup.md.
// The shell supplies buildRoot, spaceName, suite. No proxy, browser profile changes or live API.
const { createServer } = await import('node:http')
const { readFile } = await import('node:fs/promises')
const task = await useTaskSpace(spaceName)
const p = task.page('p1')
const mime = { css: 'text/css', js: 'text/javascript', webp: 'image/webp' }
const dt = '2030-01-08T09:02:00+09:00'
let fixture, step, seq = 0
const check = (ok, name) => {
  if (!ok) throw Object.assign(Error(), {checkName: name})
}
const server = createServer(async (req, res) => {
  const u = new URL(req.url, origin)
  const reply = (json, status = 200, time = dt) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'X-Server-Time': time })
    res.end(JSON.stringify(json))
  }
  res.setHeader('Connection', 'close') // fresh sockets avoid transport-level replays
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('Permissions-Policy', 'geolocation=()')
  res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'")
  if (req.headers.host !== new URL(origin).host || (req.headers.origin && req.headers.origin !== origin)) return reply({},403)
  try {
    if (req.method === 'GET' && (u.pathname === '/' || /^\/assets\/[\w-]+\.(css|js|webp)$/.test(u.pathname))) {
      const file = u.pathname === '/' ? '/index.html' : u.pathname
      res.setHeader('Content-Type', mime[file.split('.').pop()] || 'text/html;charset=utf-8')
      res.end(await readFile(buildRoot + file))
      return
    }
    if (!u.pathname.startsWith('/api/v1/')) return reply({},404)
    const chunks = []
    for await (const c of req) chunks.push(c)
    const data = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {}
    const path = u.pathname.slice(7)
    await fixture({ path, data, reply, req, res, params: u.searchParams })
  } catch {
    reply({ code: 'UNEXPECTED' }, 500)
  }
})
await new Promise(resolve => server.listen(0, '::1', resolve))
const origin = 'http://[::1]:' + server.address().port
const see = async selector => {
  await p.waitForSelector(selector, { timeout: 4000 })
  await p.snapshot({ scope: 'full_page' }) // never print form values
}
const visit = async (hash, selector) => {
  await p.goto(origin + '/?case=' + ++seq + '#' + hash)
  await see(selector)
}
const waitText = async str => {
  await p.waitForFunction(t => document.body.innerText.includes(t), str, { timeout: 4000 })
  await p.snapshot({scope:'full_page'})
}
const has = str => p.evaluate(t => document.body.innerText.includes(t), str)
const click = name => p.click('role:button[name="' + name + '"]')
const mail = 'qa-' + crypto.randomUUID().slice(0, 8) + '@example.invalid'
const bad = (reply, code, status = 409) => reply({code, requestId:'check'}, status)
const checkAuth = async () => {
  for (const signup of [true, false]) {
    const op = signup ? 'H01' : 'H09'
    async function attempt(name, input, variant = '') {
      step = op + ' ' + name + ' ' + [...input].length + ' ' + variant
      const mismatch = variant === 'different'
      const valid = [8,64].includes([...input].length) && ['', 'weak','duplicate'].includes(variant)
      const sent = []
      let linkChecked = false
      const token = crypto.randomUUID()
      fixture = ({ path, data, reply }) => {
        if (path === '/session') return bad(reply,'SESSION_REQUIRED',401)
        if (path === '/account-links/check' && data.purpose === 'RESET' && data.token === token) {
          linkChecked = true
          return reply({expiresAt:'2030-01-08T09:32:00+09:00'})
        }
        if (path !== (signup ? '/accounts' : '/password-resets/confirm')) return bad(reply,'NOT_FOUND',404)
        sent.push(data.password === input && !('again' in data) &&
          (signup ? data.email === mail && data.terms && data.privacy : data.token === token))
        if (variant === 'weak') return reply({code:'WEAK_PASSWORD',fields:[{field:'body.password',reason:'WEAK_PASSWORD'}]},422)
        reply(signup ? {accepted:true} : undefined, signup ? 202 : 204)
      }
      await visit(signup ? 'signup' : 'reset?token=' + token, 'input[name=again]')
      if (signup) {
        await p.fill('input[type=email]',variant === 'malformed' ? 'bad' : mail)
        for (const box of ['terms','privacy']) if (variant !== box) await p.click('input[name='+box+']')
      } else check(linkChecked, 'H04')
      await p.fill('input[name=password]', input)
      await p.fill('input[name=again]', mismatch ? input + 'a' : input)
      const measure = () => p.evaluate(([raw, diff]) => {
        const a = document.querySelector('[name=password]')
        const b = document.querySelector('[name=again]')
        return {
          kept: a.value === raw && b.value === (diff ? raw + 'a' : raw),
          native: a.validity.valid && b.validity.valid,
          hint: document.body.innerText.includes('8~64'),
          rangeError: [...document.querySelectorAll('[role=alert]')].some(el=>el.innerText.includes('8~64')),
          invalid: !!document.querySelector('input:invalid')?.validationMessage,
        }
      }, [input,mismatch])
      const before = await measure()
      check(before.kept && before.hint, 'input or hint')
      await p.click('form button[type=submit]')
      if (valid && variant !== 'weak') {
        await waitText(signup ? '요청을 접수했어요' : '비밀번호를 변경했어요')
      } else {
        if (variant === 'weak') await waitText('비밀번호 · 비밀번호는 8~64')
        else if (mismatch) await waitText('확인이 일치하지')
        else if (!before.native || variant) {
          check((await measure()).invalid,'missing native message')
        } else await see('[role=alert]')
        check((await measure()).kept,'changed on rejection')
        if (!variant && before.native) check((await measure()).rangeError,'missing range')
      }
      check(sent.length === Number(valid) && sent.every(Boolean), 'request mismatch')
      console.log(step, 'UTF16',input.length,'native',before.native,'sent',sent.length,'OK')
    }
    for (const [name, units] of [['ASCII',[97]],['Hangul',[44032]],['astral',[0x1f331]],['decomposed',[101,769]]]) {
      for (const n of [7,8,64,65]) {
        const raw = Array.from({length:n}, (_,i)=>String.fromCodePoint(units[i % units.length])).join('')
        await attempt(name, raw)
      }
    }
    for (const variant of ['different','weak',...(signup?['terms','privacy','malformed','duplicate']:[])]) {
      await attempt('extra',crypto.randomUUID().slice(0,8),variant)
    }
  }
}
