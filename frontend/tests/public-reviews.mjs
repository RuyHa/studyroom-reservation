import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'

const base = 'http://127.0.0.1:5173'
const read = async path => {
  const res = await fetch(base + '/api/v1/branches' + path)
  assert.equal(res.status, 200)
  return res.json()
}
const {items} = await read('?limit=100')
const branches = items.filter(b => /^b([1-9]|1[0-9]|20)$/.test(b.id))
assert.equal(branches.length, 20)
assert(branches.every(b => b.reviewSummary), 'B01 summaries unavailable')
const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless:true,
})
let total = 0
let pages = 0
let more = 0
try {
  const p = await browser.newPage({reducedMotion:'reduce',serviceWorkers:'block'})
  const errors = []
  p.on('pageerror', e => errors.push(e.name))
  p.setDefaultTimeout(5000)
  await p.route('**/*',r=>{
    const req=r.request()
    const {origin,pathname}=new URL(req.url())
    if (origin !== base || req.method()!=='GET')return r.abort()
    if(pathname==='/api/v1/session')return r.fulfill({status:401,json:{code:'SESSION_REQUIRED'}})
    if(pathname.startsWith('/api/')&&!pathname.startsWith('/api/v1/branches'))return r.abort()
    return r.continue()
  })
  for(const width of [375,1280]) {
    await p.setViewportSize({width,height:900})
    await p.goto(base)
    await p.locator('.branch .rating').nth(19).waitFor()
    for(const {id,reviewSummary:s} of branches){
      const el=p.locator('a[href="#branch/'+id+'"] .rating')
      assert((await el.innerText()).includes('후기 '+s.reviewCount.toLocaleString('ko-KR')+'개'))
      if(s.reviewCount) assert((await el.innerText()).includes(s.averageRating.toFixed(1)+'점'))
    }
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    if(process.env.PREVIEW===String(width))await p.screenshot({path:'dist/real'+width+'.jpg'})
  }
  for(const [i,card] of branches.entries()) {
    const path='/'+card.id
    const [branch,first]=await Promise.all([read(path),read(path+'/reviews?limit=10')])
    const {reviewSummary:s,reviewKeywords:options,recentReviews:recent}=branch
    if (card.id === 'b1') {
      assert.equal(s.averageRating,4.5)
      assert.equal(s.reviewCount,20)
      assert.equal(first.items.length,10)
      assert(first.nextCursor)
    }
    assert.deepEqual(card.reviewSummary,s)
    assert.equal(card.address,branch.address)
    assert.doesNotMatch([branch.address,branch.guide,branch.policy,...branch.facilities].join(' '),/데모|가상|모의|예시로/)
    const all=[...first.items]
    let cursor=first.nextCursor
    pages++
    const seen=new Set()
    while(cursor) {
      assert(!seen.has(cursor))
      seen.add(cursor)
      const r=await read(path+'/reviews?limit=10&cursor='+encodeURIComponent(cursor))
      all.push(...r.items)
      pages++
      cursor=r.nextCursor
    }
    if (card.id==='b1') assert.equal(seen.size,1)
    assert.equal(all.length,s.reviewCount)
    assert.equal(new Set(all.map(r=>r.id)).size,all.length)
    assert(recent.length===Math.min(3,all.length)&&recent.every((r,j)=>JSON.stringify(r)===JSON.stringify(all[j])))
    assert(all.every((r,j)=> Number.isInteger(r.rating)&&r.rating>=1&&r.rating<=5&&
      r.keywords.length<=3&&new Set(r.keywords).size===r.keywords.length&&
      (!j||Date.parse(all[j-1].createdAt)>=Date.parse(r.createdAt))))
    const sum=all.reduce((n,r)=>n+r.rating,0)
    assert.equal(all.length?Math.round(sum*10/all.length)/10:null,s.averageRating)
    const counts=Object.fromEntries([1,2,3,4,5].map(k=>[k,all.filter(r=>r.rating===k).length]))
    assert.deepEqual(counts,s.ratingCounts)
    const highlights=options.map(keyword=>({keyword,count:all.filter(r=>r.keywords.includes(keyword)).length}))
      .filter(h=>h.count).sort((a,b)=>b.count-a.count)
    assert.deepEqual(highlights,s.highlights)
    total+=all.length
    const width=[320,375,768,1280][i%4]
    await p.setViewportSize({width,height:900})
    await p.goto(base+'/#branch'+path)
    await p.locator('.review-jump').click()
    await p.locator('#review-title').waitFor()
    assert.equal(await p.locator('.review').count(),recent.length)
    if(all.length){
      assert.equal(await p.locator('.rating-stats li').count(),5)
      for (const [j,n] of Object.values(counts).reverse().entries()) {
        const el=p.locator('.rating-stats li').nth(j)
        assert((await el.textContent()).includes(n.toLocaleString('ko-KR')+'개'))
      }
      for(const [j,h] of highlights.slice(0,3).entries()){
        const el=p.locator('.reviews-overview ol li').nth(j)
        assert.equal(await el.textContent(),h.keyword+h.count.toLocaleString('ko-KR')+'회')
      }
    } else await p.locator('.reviews .empty').waitFor()
    assert(!/모의|가상|데모|예시로/.test(await p.locator('body').evaluate(el=>{
      const clone=el.cloneNode(true)
      clone.querySelectorAll('.review').forEach(r=>r.remove())
      return clone.textContent
    })))
    await p.locator('.reviews').evaluate(el=>el.scrollIntoView())
    if(process.env.PREVIEW===String(width)&&i<4) await p.screenshot({path:'dist/real-reviews'+width+'.jpg'})
    let count=recent.length
    while(count<all.length){
      await p.getByRole('button',{name:'후기 더보기'}).click()
      more++
      count=Math.min(all.length,count===3?10:count+10)
      await p.locator('.review').nth(count-1).waitFor()
      assert.equal(await p.locator('.review').count(),count)
    }
    assert.equal(await p.getByRole('button',{name:'후기 더보기'}).count(),0)
    const bodies=await p.locator('.review p').allTextContents()
    assert(bodies.every((body,j)=>body===all[j].body))
    assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
  }
  assert.equal(total,240)
  assert.deepEqual(errors,[])
  console.log(branches.length,'branches,',total,'reviews,',pages,'API pages,',more,'UI pages verified')
} finally {
  await browser.close()
}
