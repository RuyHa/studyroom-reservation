import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
const base = 'http://127.0.0.1:5173'
const browser = await chromium.launch({
  executablePath:'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless:true,
})
const options = ['조용한 공간','편리한 콘센트','쾌적한 채광','편리한 운영시간']
const original = '가상 지점 후기를 원문 그대로\n' + '길게'.repeat(480)
const dt = '2030-01-08T09:00:00+09:00'
const booking = {
  id:'one', status:'COMPLETED', branchName:'강남점',branchId:'b1',seatLabel:'A1',
  start:dt,end:'2030-01-08T10:00:00+09:00', charged:5000, refunded:0,
}
function summary(n) {
  return {
    averageRating:n ? 4.5 : null, reviewCount:n,
    ratingCounts:{ 1:0,2:0,3:0,4:Math.floor(n/2),5:Math.ceil(n/2) },
    highlights:n ? options.map((keyword,i) => ({ keyword,count:n-i })) : [],
  }
}
const reviews = Array.from({length:12},(_,i) => ({
  id:'r'+i,rating:i%2?4:5,keywords:options.slice(0,2),nickname:'이용자 '+(i+1),
  body:i===3 ? original : '편안하게 공부했어요.', createdAt:dt,
}))
async function run(width) {
  const p = await browser.newPage({ viewport:{width,height:900}, reducedMotion:'reduce',serviceWorkers:'block' })
  p.setDefaultTimeout(4000)
  let written, failPage = true, fail = 0, empty = false, role = 'MEMBER'
  const posts = [], cursors = [], errors = []
  const items = () => empty ? [] : written ? [written,...reviews] : reviews
  const rows = () => [
    {...booking,reviewStatus:written ? 'WRITTEN' : 'AVAILABLE'},
    {...booking,id:'two',reviewStatus:'WRITTEN'},
    {...booking,id:'three',reviewStatus:'UNAVAILABLE',status:'ENDED'},
    {...booking,id:'four',reviewStatus:'UNAVAILABLE',status:'CANCELLED'},
  ]
  const branch = () => ({
    id:'b1',name:'강남점',region:'서울',address:'서울 강남 예시로 1 (가상 지점)',
    openNow:true, week:[], closedDates:[], facilities:[],photos:[],lat:37.5,lng:127.03,
    guide:'가상 독서실입니다. 컴퓨터는 제공하지 않습니다.', policy:'시작 전 취소 시 포인트 전액 반환',
    reviewKeywords:options, reviewSummary:summary(items().length),recentReviews:items().slice(0,3),
  })
  const pending = Promise.withResolvers()
  p.on('pageerror',e => errors.push(e.name))
  await p.route('**/*',async r => {
    const req = r.request()
    const {origin,pathname,searchParams} = new URL(req.url())
    if (origin !== base) return r.abort()
    if (!pathname.startsWith('/api/') && req.method()==='GET') return r.continue()
    const path=pathname.slice('/api/v1'.length)
    const send=(json,status=200)=>r.fulfill({json,status})
    if(path==='/session')return send({id:'fixture',role,verified:true})
    if(path==='/branches')return send({items:[branch()],regions:['서울']})
    if(path==='/branches/b1')return send(branch())
    if(path==='/admin/branches/b1')return send({...branch(),published:false,seats:[],stops:[],rev:'test'})
    if(path==='/branches/b1/reviews'){
      const cursor=searchParams.get('cursor')
      cursors.push([cursor,searchParams.get('limit')])
      if(failPage){failPage=false;return send({code:'UNAVAILABLE'},503)}
      if(!cursor)return send({items:items().slice(0,10),nextCursor:'next'})
      return send({items:items().slice(9),nextCursor:null})
    }
    if(path==='/me/reservations')return send({items:rows()})
    if(path==='/me/wallet')return send({balance:10000,items:[],options:[10000]})
    if(path==='/me/reservations/one/review'){
      const data=req.postDataJSON()
      posts.push({body:data,key:req.headers()['idempotency-key']})
      if(fail){
        const code = {409:'REVIEW_ALREADY_EXISTS',422:'INVALID_REVIEW',404:'NOT_FOUND',
          401:'SESSION_REQUIRED',403:'FORBIDDEN',503:'UNAVAILABLE'}[fail]
        return send({code},fail)
      }
      await pending.promise
      written={...data,id:'fresh',nickname:'새 별명',createdAt:dt}
      return send({review:written,reviewSummary:summary(items().length)},201)
    }
    if(path.startsWith('/me/reservations/'))return send(rows().find(b=>path.endsWith('/'+b.id)))
    errors.push('unhandled route')
    return r.abort()
  })
  const go=path=>p.goto(base+'/#'+path)
  const button=name=>p.getByRole('button',{name,exact:true})
  const link=name=>p.getByRole('link',{name,exact:true})
  async function check(name) {
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),name)
    if (process.env.PREVIEW===String(width)) await p.screenshot({path:'dist/'+name+width+'.jpg',quality:75})
  }
  await go('branch/b1')
  await button('후기 더보기').waitFor()
  assert(!/가상|예시로|데모/.test(await p.locator('body').innerText()))
  await p.locator('.review-jump').press('Enter')
  assert(await p.locator('#review-title').evaluate(el=>el===document.activeElement))
  await p.locator('.reviews').evaluate(el=>el.scrollIntoView())
  assert.equal(await p.locator('.rating-stats li').count(),5)
  assert.equal(await p.locator('.reviews-overview ol li').count(),3)
  assert.equal(await p.locator('.review').count(),3)
  await check('reviews')
  await button('후기 더보기').click()
  await button('후기 다시 불러오기').press('Enter')
  await p.locator('.review').nth(9).waitFor()
  assert.equal(await p.locator('.review').count(),10)
  assert.equal(await p.locator('.review p').nth(3).textContent(),original)
  await check('long')
  await button('후기 더보기').click()
  await p.locator('.review').nth(11).waitFor()
  assert.equal(await p.locator('.review').count(),12)
  assert.equal(await button('후기 더보기').count(),0)
  assert.deepEqual(cursors,[[null,'10'],[null,'10'],['next','10']])
  empty=true
  await go('home')
  await p.getByText('후기 0개').waitFor()
  await p.locator('.branch').click()
  await p.getByText(/아직 등록된 후기가/).waitFor()
  empty=false
  for(const id of ['two','three','four']){
    await go('review/'+id)
    await p.locator('.notice').waitFor()
    assert.equal(await p.locator('textarea').count(),0)
  }
  await go('history/past')
  await link('후기 쓰기').waitFor()
  assert.equal(await link('후기 쓰기').count(),1)
  await p.locator('a[href="#booking/one"]').click()
  await link('후기 쓰기').click()
  const publish=button('후기 등록')
  await publish.click()
  const radios=p.getByRole('radio')
  await p.locator('#score-error').waitFor()
  assert(await radios.first().evaluate(el=>el===document.activeElement))
  await p.keyboard.press('Space')
  for(let i=0;i<4;i++) await p.keyboard.press('ArrowRight')
  assert(await radios.last().isChecked())
  await p.locator('.score label').nth(2).click()
  assert(await radios.nth(2).isChecked())
  await p.locator('.score label').last().click()
  for(const k of options.slice(0,3))await button(k).press('Space')
  assert(await button(options[3]).isDisabled())
  await button(options[1]).click()
  const text=p.locator('textarea')
  await text.fill('   ')
  await publish.click()
  await text.fill('가'.repeat(1001))
  await publish.click()
  assert.equal(posts.length,0)
  assert(await p.locator('.score label,.choices button').evaluateAll(els=>els.every(el=>{
    const rect=el.getBoundingClientRect();return rect.width>=48&&rect.height>=48
  })))
  await text.fill('  편한 책상이 좋았어요.  ')
  await p.evaluate(()=>scrollTo(0,0))
  await check('write')
  fail=422
  await publish.click()
  await p.getByText(/후기 내용을 확인/).waitFor()
  fail=503
  await publish.click()
  const retry=button('동일 요청 결과 확인')
  await retry.waitFor()
  assert(await publish.isDisabled())
  fail=0
  await retry.click()
  await p.locator('button[aria-busy=true]').waitFor()
  await p.evaluate(()=>document.querySelector('form').requestSubmit())
  pending.resolve()
  await p.locator('.review').getByText('편한 책상이 좋았어요.').waitFor()
  assert.equal(posts.length,3)
  assert(posts[2].key&&posts[2].key===posts[1].key&&posts[0].key!==posts[1].key)
  assert.deepEqual(posts[2].body,{rating:5,keywords:[options[0],options[2]],body:'편한 책상이 좋았어요.'})
  assert.equal(await p.locator('.review').count(),3)
  assert.equal(await p.locator('.review-jump').getByText('후기 13개').count(),1)
  await p.goBack()
  await link('후기 작성 완료 · 지점 후기 보기 ›').waitFor()
  assert.equal(await link('후기 쓰기').count(),0)
  await p.goBack()
  await p.locator('article').first().waitFor()
  assert.equal(await link('후기 쓰기').count(),0)
  await go('home')
  await p.getByText('후기 13개').waitFor()
  written=undefined
  for(const status of [409,404,401,403]){
    fail=status
    await go('review/one')
    await p.locator('.score label').first().click()
    await text.fill('후기')
    await publish.click()
    if(status===401||status===403)await p.locator('input[type=email]').waitFor()
    else await link('예약 상태 다시 확인 ›').waitFor()
    assert.equal(await publish.count(),0)
    await p.goto(base)
    await p.reload()
  }
  role='ADMIN'
  await p.goto(base+'/admin#office/b1')
  await p.locator('[name=address]').waitFor()
  assert.equal(await p.locator('[name=address]').inputValue(),'서울')
  assert.equal(await p.locator('[name=guide]').inputValue(),'컴퓨터는 제공하지 않습니다.')
  assert.deepEqual(errors,[])
  await p.context().close()
  console.log(width,'review flow OK')
}
try {
  for (const width of [320,375,1280])await run(width)
} finally {
  await browser.close()
}
