async function transactions() {
  const options = [10000, 30000, 50000, 100000]
  const points = n => n.toLocaleString('ko-KR') + 'P'
  const member = { id:'first', email:mail, role:'MEMBER', verified:true }
  const product = { id:'all', scope:'ALL', price:200000 }
  const branch = { id:'b1', name:'점검 지점', closedDates:[],
    week:Array.from({length:7},(_,i)=>({weekday:i+1, mode:'ALL_DAY', open:'00:00', close:'00:00', nextDay:true})) }
  const seat = {id:'one', label:'A1', availability:'FREE', features:[], matches:true, x:.5, y:.5}
  const entries = [], calls = [], cache = new Map()
  const record = (kind,delta) => {
    balance += delta
    entries.unshift({kind,delta,balance,id:String(entries.length+1),at:dt})
  }
  let account=member, balance=5000, loginMode, logins=0, logouts=0
  let reject, lost, gate, deadline, quote, booking, pass, quotes=0, wallets=0, products=0
  const count = op => calls.filter(c=>c.op===op).length
  fixture = async ({path, data, req, res, reply, params}) => {
    const list = items => reply({items,nextCursor:null})
    if(path==='/session'){
      if(req.method==='DELETE'){ logouts++; account=null; return reply(undefined,204) }
      if(loginMode==='offline')return res.destroy()
      return account ? reply(account) : bad(reply,'SESSION_REQUIRED',401)
    }
    if(path==='/sessions'){
      logins++
      if(loginMode==='offline')return res.destroy()
      if(loginMode==='invalid')return bad(reply,'BAD_CREDENTIALS',401)
      await gate
      account={...member,email:data.email,id:logouts?'second':'first'}
      return reply({account})
    }
    if(path==='/branches')return reply({items:[],regions:[],nextCursor:null})
    if(!account)return bad(reply,'SESSION_REQUIRED',401)
    if(path==='/me/wallet'){
      wallets++
      return reply({balance,items:entries,options,nextCursor:null})
    }
    if(path==='/me/reservations')return list(booking && (params.get('tab')==='OPEN')===(booking.status==='SCHEDULED')?[booking]:[])
    if(path==='/me/reservations/r1')return reply(booking)
    if(path==='/pass-products/all'){ products++; return reply(product) }
    if(path==='/me/passes' && req.method==='GET')return list(pass?[pass]:[])
    if(path==='/branches/b1')return reply(branch)
    if(path==='/branches/b1/availability')return reply({seats:[seat],memberConflict:false})
    if(path==='/reservation-quotes'){
      const expiresAt = deadline==='start'?'2030-01-08T09:35:00+09:00':'2030-01-08T09:17:00+09:00'
      quote={...data,quoteId:'q'+ ++quotes,branchName:branch.name,seatLabel:seat.label,expiresAt,
        price:{balance,normal:5000,due:5000,missing:Math.max(5000-balance,0)}}
      return reply(quote,200,deadline?new Date(Date.parse(deadline==='start'?data.start:expiresAt)-1800).toISOString():dt)
    }
    const op={'/me/topups':'W02','/reservations':'R03','/me/reservations/r1/cancel':'R06','/me/passes':'P03'}[path]
    const key=req.headers['idempotency-key']
    if(!op||!key||req.method!=='POST')return bad(reply,'BAD_REQUEST',400)
    calls.push({op,key,body:JSON.stringify(data)})
    await gate
    if(reject)return bad(reply,reject,['INVALID_AMOUNT','OUTSIDE_WINDOW'].includes(reject)?422:409)
    if(!cache.has(key)){
      let result
      if(op==='W02' && options.includes(data.amount)){
        record('TOPUP',data.amount)
        result={balance,entry:entries[0]}
      } else if(op==='R03' && data.quoteId===quote.quoteId && balance>=5000){
        record('BOOK',-5000)
        result=booking={...quote,id:'r1',status:'SCHEDULED',charged:5000,refunded:0,passId:null,
          cancellable:true,cancelRefund:5000,rev:'v1',reviewStatus:'UNAVAILABLE'}
      } else if(op==='R06' && booking.cancellable && data.rev===booking.rev){
        record('BOOK_RETURN',5000)
        result=booking={...booking,status:'CANCELLED',cancellable:false,refunded:5000,cause:'USER',rev:'v2'}
      } else if(op==='P03' && data.productId===product.id && data.expectedPrice===product.price && balance>=product.price){
        record('BUY_PASS',-product.price)
        pass={id:'p1',product,purchasedAt:dt,position:1,status:'WAITING',cancellable:true}
        result={balance,pass}
      } else return bad(reply,'BAD_REQUEST',400)
      cache.set(key,result)
    }
    if(lost)return res.destroy()
    reply(cache.get(key),op==='R06'?200:201)
  }
  step='UX-01 baseline'
  if(suite==='before'){
    await visit('topup','.amounts button')
    await click('10,000P')
    await waitText('15,000P')
    check(await has('충전 확인') && !await has('즉시 반영') && calls.length===0,'baseline')
    console.log(step,'static label, preview only, 0 POST')
    return
  }
  const multi = async name => {
    // Keep the request pending while exercising two synchronous activations.
    const start = calls.length
    const {promise,resolve}=Promise.withResolvers()
    gate=promise
    try {
      await see('role:button[name="'+name+'"]')
      await p.evaluate(label=>{
        const el=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===label && !b.disabled)
        el.click()
        el.click()
      },name)
      await waitText('처리 중입니다')
      check(await p.evaluate(label=>[...document.querySelectorAll('button')].some(
        b=>b.disabled && (b.textContent.trim()===label || b.getAttribute('aria-busy')==='true')),name),'busy')
      if(name!=='로그인') check(calls.length===start+1,'multiple while busy')
    } finally { resolve(); gate=undefined }
  }
  const retry = async (name,op,done) => {
    const n=calls.length, rows=entries.length
    lost=true
    await multi(name)
    await waitText('동일 요청 결과 확인')
    check(entries.length===rows+1 && calls.length===n+1 && calls[n].op===op,'first apply')
    lost=false
    await click('동일 요청 결과 확인')
    await waitText(done)
    const [first,replay]=calls.slice(n)
    check(calls.length===n+2 && first.key===replay.key && first.body===replay.body && first.op===replay.op &&
      !calls.slice(0,n).some(c=>c.key===first.key) && entries.length===rows+1,'replay')
    console.log(step,op,'2 attempts, same key/body, 1 entry')
  }
  step='A02 empty and malformed'
  account=null
  await visit('login','input[type=email]')
  const invalid=()=>p.evaluate(()=>!!document.querySelector('form input:invalid')?.validationMessage)
  await click('로그인')
  check(await invalid() && logins===0,'empty')
  await p.fill('input[type=email]','bad')
  await p.fill('input[type=password]',crypto.randomUUID())
  await click('로그인')
  check(await invalid() && logins===0,'format')
  step='A02 invalid credentials'
  await p.fill('input[type=email]','unknown-'+mail)
  loginMode='invalid'
  await click('로그인')
  await waitText('이메일 또는 비밀번호를 확인해 주세요')
  check(logins===1,'unknown')
  await p.fill('input[type=email]',mail)
  await click('로그인')
  await waitText('이메일 또는 비밀번호를 확인해 주세요')
  check(logins===2,'401 count')
  step='A02 network'
  loginMode='offline'
  await click('로그인')
  await waitText('연결 상태를 확인해 주세요')
  check(logins===3,'offline count '+logins)
  step='A02 delayed success'
  loginMode='ok'
  await multi('로그인')
  await see('nav a[href="#me"]')
  check(logins===4 && account.id==='first','login count')
  console.log('A02 empty, malformed 0, unknown and credentials 401, offline, delayed success 1 each')
  step='A07 logout'
  await p.click('nav a[href="#me"]')
  await waitText('5,000P')
  await p.click('a[href="#wallet"]')
  await waitText('거래 내역')
  await p.click('nav a[href="#me"]')
  await waitText('5,000P')
  await click('로그아웃')
  await see('nav a[href="#login"]')
  await p.evaluate(()=>history.back())
  await see('input[type=email]')
  check(await p.evaluate(()=>location.hash==='#wallet') && !await has('5,000P') && !await has(mail),'back')
  await p.reload()
  await see('input[type=email]')
  check(logouts===1 && !account && !await has(mail) && !await has('5,000P'),'reload')
  balance=7000
  await p.fill('input[type=email]','next-'+mail)
  await p.fill('input[type=password]',crypto.randomUUID())
  await click('로그인')
  await waitText('7,000P')
  check(account.id==='second' && !await has('5,000P'),'other account')
  console.log('A07 logout once, back, reload, second account isolated')
  const topup = async (amount,all=false) => {
    await see('.topup > .primary')
    const n=count('W02')
    check(await p.evaluate(()=>{
      const button=document.querySelector('.topup > .primary')
      return button.disabled && button.innerText==='충전하기' && document.querySelector('.topup').innerText.includes('잔액에 즉시 반영')
    }),'unselected or notice')
    for(const a of all ? [...options,amount] : [amount]){
      await click(points(a))
      await see('role:button[name="'+points(a)+' 충전하기"]')
      check(await p.evaluate(preview=>{
        const b=document.querySelector('.topup > .primary')
        const box=document.querySelector('.topup')
        return !b.disabled && box.querySelector('[aria-live] strong').innerText===preview &&
          b.clientWidth>=b.scrollWidth && box.clientWidth>=box.scrollWidth && document.documentElement.scrollWidth<=innerWidth
      },points(balance+a)),'preview/overflow')
      check(n===count('W02'),'auto topup')
    }
  }
  const ledger = async () => {
    await see('.transaction')
    check(await p.evaluate(expected=>{
      const rows=[...document.querySelectorAll('.transaction')]
      return document.querySelector('.balance h2').innerText===expected[0][1] && expected.length===rows.length &&
        rows.every((row,i)=>row.querySelector('strong').innerText===expected[i][0] && row.innerText.includes('거래 후 '+expected[i][1]))
    },entries.map(e=>[(e.delta>0?'+':'')+points(e.delta),points(e.balance)])),'wallet or ledger')
  }
  step='UX-01 E02 dedicated'
  balance=5000
  await visit('topup','.amounts button')
  await topup(10000,true)
  reject='INVALID_AMOUNT'
  await click('10,000P 충전하기')
  await waitText('금액을 확인해 주세요')
  check(count('W02')===1 && !entries.length && balance===5000,'rejection')
  reject=null
  await click('10,000P 충전하기')
  await ledger()
  check(count('W02')===2 && balance===15000 && entries.length===1 && calls[0].key!==calls[1].key,'retry')
  await p.reload()
  await ledger()
  check(count('W02')===2,'reload topup')
  console.log(step,'four selections, 422 then 201, 1 credit, reload')
  step='UX-01 E02 wallet close'
  await p.cdp('Emulation.setDeviceMetricsOverride',{width:320,height:640,deviceScaleFactor:1,mobile:true})
  await p.snapshot({scope:'full_page'})
  await click('포인트 충전')
  await topup(30000,true)
  await click('닫기')
  await ledger()
  check(count('W02')===2 && balance===15000,'dismiss')
  console.log(step,'320px, 0 writes')
  step='E03 delayed'
  await click('포인트 충전')
  await topup(10000)
  await retry('10,000P 충전하기','W02','충전 완료 · 잔액 25,000P')
  await ledger()
  check(balance===25000,'replay balance')
  step='E03 pending and expired'
  await click('포인트 충전')
  await topup(50000)
  reject='IN_PROGRESS'
  await click('50,000P 충전하기')
  await waitText('동일 요청 결과 확인')
  check(await p.evaluate(()=>[...document.querySelectorAll('.topup .amounts button,.topup > .primary')].every(b=>b.disabled)),'unlocked pending')
  reject='KEY_EXPIRED'
  await click('동일 요청 결과 확인')
  await waitText('요청 확인 기한이 지났습니다')
  check(calls.at(-1).key===calls.at(-2).key && !await has('동일 요청 결과 확인') &&
    await p.evaluate(()=>document.querySelector('.topup > .primary').disabled),'expired')
  await click('닫기')
  await ledger()
  check(balance===25000 && entries.length===2,'expired credit')
  console.log(step,'locked, 0 credits')
  await p.cdp('Emulation.clearDeviceMetricsOverride')
  await p.snapshot({scope:'full_page'})
  const pick = async () => {
    await visit('reserve/b1','.tile')
    await p.click('.tile')
    await see('.tile[aria-pressed=true]')
    await click('예약 확인')
    await waitText('예약 확정 기한')
  }
  for(const first of ['quote','start']){
    step='C14 '+first
    deadline=first
    await pick()
    const end=(first==='start'?quote.start:quote.expiresAt).slice(0,19).replace('T',' ')
    check(await has(end+(first==='start'?'까지 (예약 시작 시각)':' 전까지 (견적 만료)')),'deadline')
    await see('role:button[name="예약 확정"]')
    await waitText(first==='start'?'선택한 시작 시각이 지났습니다':'견적이 만료되었습니다')
    check(!await p.evaluate(()=>[...document.querySelectorAll('button')].some(b=>b.innerText==='예약 확정')) && !count('R03'),'expired')
    console.log(step,end,'CTA removed, 0 R03')
  }
  deadline=null
  for(const code of ['STALE','OUTSIDE_WINDOW']){
    step='C14 race '+code
    reject=code
    const n=count('R03')
    await pick()
    await multi('예약 확정')
    await waitText(code==='STALE'?'정보가 변경되었거나 만료':'현재부터 정확히 7일 뒤')
    check(await has('좌석·시간 다시 선택') && !booking && count('R03')===n+1 && balance===25000,'late refusal')
    console.log(step,'1 declined, no charge')
  }
  for(const code of ['SEAT_CONFLICT','SEAT_STOPPED']){
    step='C15 '+code
    const n=count('R03')
    reject=code
    await pick()
    await multi('예약 확정')
    await waitText('포인트는 차감되지 않았어요')
    check(await has(code==='SEAT_CONFLICT'?'다른 예약과 겹쳐요':'중지된 좌석이에요'),'conflict message')
    seat.availability=code==='SEAT_CONFLICT'?'TAKEN':'STOPPED'
    await click('좌석·시간 다시 선택')
    await see('.tile')
    check(await p.evaluate(()=>[...document.querySelectorAll('button')].some(b=>b.innerText==='예약 확인' && b.disabled)) &&
      count('R03')===n+1 && !booking && balance===25000,'conflict')
    console.log(step,'1 declined, no charge, reselect')
    seat.availability='FREE'
  }
  reject=null
  step='UX-01 E02 reservation shortage'
  balance=0
  entries.length=0
  await pick()
  const oldQuote=quotes, oldRequests=count('R03')
  await click('포인트 충전')
  await topup(10000)
  await click('10,000P 충전하기')
  await see('role:button[name="예약 확정"]')
  check(quotes===oldQuote+1 && count('R03')===oldRequests && balance===10000 && quote.price.balance===10000 && entries.length===1,'requote')
  console.log(step,'1 W02, 1 new quote, 0 automatic R03')
  step='C16 confirm'
  await retry('예약 확정','R03','현재 잔액 5,000P')
  check(await has('예약이 완료됐어요') && await has('점검 지점 · A1') && await has('5,000P 사용'),'complete')
  await p.reload()
  await waitText('현재 잔액 5,000P')
  await p.click('a[href="#history"].button')
  await see('a[href="#booking/r1"]')
  check(await has('점검 지점 · A1') && await has('5,000P 사용') && count('R03')===oldRequests+2,'history')
  await p.click('a[href="#booking/r1"]')
  await waitText('현재 잔액 5,000P')
  check(balance===5000 && await has('점검 지점 · A1') && await has('예약 상세'),'single')
  step='D06 cancel'
  await click('예약 취소')
  await waitText('반환 예정 5,000P')
  await retry('취소 확정','R06','완료·취소')
  await see('a[href="#booking/r1"]')
  await p.reload()
  await see('a[href="#booking/r1"]')
  await p.click('a[href="#booking/r1"]')
  await waitText('현재 잔액 10,000P')
  check(balance===10000 && await has('5,000P 반환 완료') && !await has('예약 취소') && count('R06')===2,'refund')
  await p.click('a[href="#wallet"]')
  await ledger()
  check(entries.map(e=>e.kind).join(',')==='BOOK_RETURN,BOOK,TOPUP','ledger')
  console.log('C16 D06 list, detail, reload, ledger and balance match')
  step='UX-01 E06 pass shortage'
  await visit('product/all','#buy-pass')
  await click('구매하기')
  await waitText('부족 190,000P')
  await click('포인트 충전')
  await topup(100000)
  await click('100,000P 충전하기')
  await see('#buy-pass')
  check(balance===110000 && !count('P03'),'still short')
  await click('구매하기')
  await waitText('부족 90,000P')
  await click('포인트 충전')
  await topup(100000)
  const before=[wallets,products,count('W02')]
  await click('100,000P 충전하기')
  await see('#buy-pass')
  check(wallets===before[0]+1 && products===before[1]+1 && count('W02')===before[2]+1 &&
    balance===210000 && !count('P03') && !await has('포인트로 구매'),'review price')
  await click('구매하기')
  await waitText('구매 후 10,000P')
  await click('닫기')
  await see('#buy-pass')
  check(!count('P03') && balance===210000,'cancel intent')
  console.log(step,'W01 and P02 refreshed, 0 automatic or dismissed P03')
  step='E07 pass purchase'
  await click('구매하기')
  await waitText('구매 후 10,000P')
  await retry('포인트로 구매','P03','1순위 · 대기')
  await p.reload()
  await see('a[href="#passes/p1"]')
  check(await p.evaluate(()=>document.querySelectorAll('.pass-title').length===1) &&
    balance===10000 && count('P03')===2,'pass count')
  await visit('wallet','.transaction')
  await ledger()
  check(entries[0].kind==='BUY_PASS' && entries[0].delta===-200000 && await has('이용권 구매'),'purchase')
  console.log('E06 E07 pass and purchase ledger match, no additional debits after reload')
}
