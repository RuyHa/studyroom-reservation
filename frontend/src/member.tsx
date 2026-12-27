import { Action, BookingAction, Picker } from './design'
import { useState, type ReactNode } from 'react'
import { Wallet, Topup, TopupPage } from './wallet'
import { api, collect, problem, findPasses } from './api'
import type { Account, Pass, PassState, Product } from './contract'
import { points, passTitle, passStates, passScope, stamp } from './model'
import {
  BookingInfo,
  Empty,
  go,
  Modal,
  notify,
  Options,
  PassInfo,
  Reference,
  useAction,
  useClock,
  useLoad,
  usePage,
  useQuery,
  useRefreshFocus,
} from './ui'

export function Member({
  page,
  id,
  user,
  exit,
}: {
  page: string
  id: string
  user: Account
  exit: ReactNode
}) {
  if (page === 'topup') return <TopupPage />
  if (page === 'wallet') return <Wallet />
  if (page === 'products') return <Products />
  if (page === 'product') return <ProductPage id={id} />
  if (page === 'passes') return id ? <PassDetail id={id} /> : <Passes />
  return <Profile user={user} exit={exit} />
}
function Profile({ user, exit }: { user: Account; exit: ReactNode }) {
  const wallet = useQuery('W01', { limit: 1 })
  const passes = useQuery('P04', { limit: 1 })
  const upcoming = useLoad('upcoming', async (signal) => {
    let cursor: string | undefined
    do {
      const result = await api('R04', { tab: 'OPEN', cursor }, '', undefined, signal)
      const next = result.items.find((b) => b.status === 'SCHEDULED')
      if (next) return next
      cursor = result.nextCursor || undefined
    } while (cursor)
    return null
  })
  const pass = passes.data?.items[0]
  return (
    <section className="narrow stack">
      <div className="split">
        <h1>마이페이지</h1>
        {exit}
      </div>
      <span>{user.email}</span>
      <div className="panel stack">
        <div className="split">
          <a href="#wallet">잔여 포인트 ›</a>
          <a className="button primary" href="#topup">
            포인트 충전
          </a>
        </div>
        {wallet.state}
        {wallet.data && <h2>{points(wallet.data.balance)}</h2>}
      </div>
      <div className="panel stack">
        <div className="split">
          <a href="#passes">내 이용권 ›</a>
          <a href="#products">구매하기 ›</a>
        </div>
        {passes.state ||
          (pass && pass.position ? (
            <a href={'#passes/' + pass.id}>
              <PassInfo p={pass} />
            </a>
          ) : (
            <span>사용 중이거나 대기 중인 이용권이 없습니다.</span>
          ))}
      </div>
      <div className="panel stack">
        <a href="#history">다가올 예약 · 내 예약 보기 ›</a>
        {upcoming.state ||
          (upcoming.data ? (
            <BookingInfo b={upcoming.data} />
          ) : (
            <span>예정된 예약이 없습니다.</span>
          ))}
      </div>
      <small>계정 삭제는 운영자에게 요청해 주세요. 진행 중인 거래를 확인한 뒤 처리합니다.</small>
    </section>
  )
}
function Products() {
  const [branchId, choose] = useState('')
  const branches = useLoad('branches', (s) => collect('B01', {}, '', s))
  const { data, state, pager } = usePage('P01', { branchId })
  return (
    <div className="stack narrow">
      <div className="split">
        <h1>이용권 구매</h1>
        <a href="#passes">내 이용권 ›</a>
      </div>
      <div className="notice stack tight">
        <strong>첫 이용 시작부터 한 달간 무제한</strong>
        <p>좌석은 따로 예약해 주세요. 여러 장을 사면 지점이 달라도 구매 순서대로 적용됩니다.</p>
      </div>
      {branches.state}
      <label>
        적용 지점
        <Picker aria-label="적용 지점" value={branchId} onChange={(e) => choose(e.target.value)}>
          <option value="">모든 상품</option>
          {branches.data?.items.map((b) => (
            <option value={b.id} key={b.id}>
              {b.name}
            </option>
          ))}
        </Picker>
      </label>
      {state}
      {data && !data.items.length && <Empty />}
      {data?.items.map((p) => (
        <a key={p.id} href={'#product/' + p.id} className="panel split product">
          <div className="stack tight">
            <strong className="pass-title">{passTitle(p)}</strong>
            <small>{passScope(p)} · 첫 이용부터 한 달</small>
          </div>
          <strong>{points(p.price)} ›</strong>
        </a>
      ))}
      {pager}
    </div>
  )
}
function ProductPage({ id }: { id: string }) {
  const { data: p, state, refresh } = useQuery('P02', undefined, id)
  const wallet = useQuery('W01', { limit: 1 })
  const [confirm, set] = useState(false)
  const [topup, charge] = useState(false)
  const restore = useRefreshFocus(!!p && !!wallet.data)
  const reload = () => {
    restore('buy-pass')
    refresh()
    wallet.refresh()
    set(false)
    charge(false)
  }
  return (
    <div className="narrow panel stack">
      <a href="#products">‹ 이용권 구매</a>
      {state}
      {p && (
        <>
          <h1>{passTitle(p)}</h1>
          <div className="split">
            <span className="badge">{passScope(p)}</span>
            <h2>{points(p.price)}</h2>
          </div>
          <div className="notice stack tight">
            <strong>첫 이용 시작부터 한 달간 유효</strong>
            <p>
              만료 전에 시작하는 예약은 종료까지 추가 차감이 없습니다. 좌석은 따로 예약해 주세요.
            </p>
            <strong>구매 순서대로 적용</strong>
            <p>
              앞선 이용권이 만료돼야 다음 이용권을 쓸 수 있어요. 지점이 달라도 순서를 건너뛸 수 없고
              자동 갱신되지 않습니다.
            </p>
          </div>
          <small>
            첫 이용 시작 전까지 구매를 취소하면 전액 반환되며, 연결된 예약도 함께 취소됩니다.
          </small>
          {wallet.state}
          {wallet.data && (
            <BookingAction>
              <Action id="buy-pass" variant="primary" large onClick={() => set(true)}>
                구매하기
              </Action>
            </BookingAction>
          )}
          {confirm && wallet.data && (
            <Buy
              p={p}
              balance={wallet.data.balance}
              close={reload}
              charge={() => {
                charge(true)
                set(false)
              }}
            />
          )}
          {topup && <Topup close={reload} done={reload} />}
        </>
      )}
    </div>
  )
}
function Buy({
  p,
  balance,
  close,
  charge,
}: {
  p: Product
  balance: number
  close: () => void
  charge: () => void
}) {
  const a = useAction()
  return (
    <Modal title="이용권 구매 확인" close={close} locked={a.busy}>
      <strong>
        {passTitle(p)} · {points(p.price)}
      </strong>
      <p className={balance < p.price ? 'warning-message' : 'notice'}>
        보유 {points(balance)} ·{' '}
        {balance >= p.price
          ? '구매 후 ' + points(balance - p.price)
          : '부족 ' + points(p.price - balance)}
      </p>
      <small>첫 이용 전까지만 취소할 수 있어요.</small>
      {a.feedback}
      {balance < p.price || a.error?.info.shortage ? (
        <button className="primary" onClick={charge}>
          포인트 충전
        </button>
      ) : (
        <button
          className="primary"
          disabled={a.blocked || !!a.error}
          onClick={() =>
            a.submit('P03', { productId: p.id, expectedPrice: p.price }, '', (r) => {
              notify('구매 완료 · 잔액 ' + points(r.balance))
              go('passes', true)
            })
          }
        >
          포인트로 구매
        </button>
      )}
    </Modal>
  )
}
function PassDetail({ id }: { id: string }) {
  const { data, state, refresh } = useLoad(id, (signal) => findPasses([id], signal))
  const pass = data?.get(id)
  const [cancel, set] = useState(false)
  const restore = useRefreshFocus(!!data)
  return (
    <section className="stack narrow">
      <a href="#passes">‹ 내 이용권 전체</a>
      <h1>이용권 상세</h1>
      {state}
      {data && !pass && <Empty>이용권을 찾을 수 없습니다.</Empty>}
      {pass && (
        <div className="panel stack">
          <PassInfo p={pass} />
          <Reference label="이용권 번호" value={pass.id} />
          <a href={'#history/' + (pass.position ? 'open/' : 'past/') + pass.id}>적용 예약 보기 ›</a>
          {pass.cancellable && (
            <button id="cancel-pass" className="danger" onClick={() => set(true)}>
              구매 취소
            </button>
          )}
          {cancel && (
            <PassCancel
              pass={pass}
              close={() => {
                restore('cancel-pass')
                set(false)
                refresh()
              }}
            />
          )}
        </div>
      )}
    </section>
  )
}
function Passes() {
  const [status, set] = useState<PassState>()
  const [cancel, choose] = useState<Pass>()
  const { data, state, pager, refresh } = usePage('P04', { status })
  const restore = useRefreshFocus(!!data)
  return (
    <div className="stack narrow">
      <div className="split">
        <h1>내 이용권</h1>
        <a href="#products">이용권 추가 ›</a>
      </div>
      <label>
        이용권 상태
        <Picker
          aria-label="이용권 상태"
          onChange={(e) => set((e.target.value || undefined) as PassState)}
        >
          <option value="">전체 상태</option>
          <Options items={passStates} />
        </Picker>
      </label>
      {state}
      {data && !data.items.length && <Empty />}
      {data?.items.map((p) => (
        <section className="panel stack" key={p.id}>
          <PassInfo p={p} />
          <div className="split">
            <a href={'#passes/' + p.id}>상세 보기 ›</a>
            <a href={'#history/' + (p.position ? 'open/' : 'past/') + p.id}>적용 예약 보기 ›</a>
            {p.cancellable && (
              <button id={'cancel-' + p.id} className="danger" onClick={() => choose(p)}>
                구매 취소
              </button>
            )}
          </div>
        </section>
      ))}
      {pager}
      {cancel && (
        <PassCancel
          pass={cancel}
          close={() => {
            restore('cancel-' + cancel.id)
            choose(undefined)
            refresh()
          }}
        />
      )}
      <a href="#home">지점 찾기 ›</a>
    </div>
  )
}
function PassCancel({ pass, close }: { pass: Pass; close: () => void }) {
  const { data, state, refresh } = useLoad(pass.id, async (signal) => {
    const preview = await api('P05', undefined, pass.id, undefined, signal)
    const ids = [...preview.cancelIds, ...preview.indirectCancelIds]
    const [bookings, remaining] = await Promise.all([
      Promise.all(ids.map((id) => api('R05', undefined, id, undefined, signal))),
      findPasses(preview.remainingOrder, signal),
    ])
    if (remaining.size !== preview.remainingOrder.length || bookings.some((b) => !b.cancellable))
      throw problem('취소 대상이 변경됐습니다. 다시 조회해 주세요.')
    return { preview, bookings, remaining }
  })
  const [agree, consent] = useState(false)
  const time = useClock()
  const a = useAction()
  const p = data?.preview
  return (
    <Modal title="이용권 구매 취소" close={close} locked={a.busy}>
      <PassInfo p={pass} />
      {state}
      {p && (
        <>
          <strong>구매 반환 예정 {points(p.refund)}</strong>
          <p>
            {p.cancelIds.length
              ? '이 이용권으로 예약한 ' + p.cancelIds.length + '건도 함께 취소됩니다.'
              : '이 이용권으로 예약한 내역이 없습니다.'}{' '}
            새 포인트 차감은 없습니다.
          </p>
          {!!p.indirectCancelIds.length && (
            <p className="problem">
              남은 이용권으로 이용할 수 없는 다른 예약 {p.indirectCancelIds.length}건도 추가
              취소됩니다. 아래 내역을 확인해 주세요.
            </p>
          )}
          {data.bookings.map((b) => (
            <div className="notice" key={b.id}>
              <small>
                {p.cancelIds.includes(b.id)
                  ? '이 이용권으로 예약'
                  : '추가 취소 · 남은 이용권 적용 불가'}
              </small>
              <BookingInfo b={b} />
              예약 반환액 {points(b.cancelRefund)}
            </div>
          ))}
          <p>
            확정하면 구매와 대상 예약이 함께 취소되고 구매 포인트가 돌아옵니다. 남은 이용권은 아래
            순서대로 적용됩니다.
          </p>
          <strong>취소 후 이용권 순서</strong>
          {p.remainingOrder.length ? (
            <ol>
              {p.remainingOrder.map((id) => {
                const next = data.remaining.get(id)!
                return (
                  <li key={id}>
                    {passTitle(next.product)} · {stamp(next.purchasedAt)} 구매
                  </li>
                )
              })}
            </ol>
          ) : (
            <span>남는 이용권이 없습니다.</span>
          )}
          <small>유효 기한 {p.expiresAt.slice(0, 19).replace('T', ' ')}</small>
          {!!p.indirectCancelIds.length && (
            <label>
              <input type="checkbox" checked={agree} onChange={(e) => consent(e.target.checked)} />{' '}
              위 추가 예약도 함께 취소하는 데 동의합니다.
            </label>
          )}
          {a.feedback}
          {time >= Date.parse(p.expiresAt) && (
            <p className="problem">
              취소 영향 확인 기한이 지났습니다. 다시 확인하고 동의해 주세요.
            </p>
          )}
          {!p.allowed && <p>변경이 보류되었습니다. 이용권과 예약 내역을 확인하세요.</p>}
          {time >= Date.parse(p.expiresAt) || a.error ? (
            <button
              disabled={a.blocked}
              onClick={() => {
                consent(false)
                a.clear()
                refresh()
              }}
            >
              영향 다시 조회
            </button>
          ) : (
            <button
              className="danger"
              disabled={a.blocked || !p.allowed || (!!p.indirectCancelIds.length && !agree)}
              onClick={() =>
                a.submit(
                  'P06',
                  { previewId: p.previewId, confirmedIndirectIds: p.indirectCancelIds },
                  pass.id,
                  (r) => {
                    const expected = [...p.cancelIds, ...p.indirectCancelIds]
                    const matches =
                      r.cancelledIds.length === expected.length &&
                      expected.every((id) => r.cancelledIds.includes(id)) &&
                      r.indirectCancelIds.length === p.indirectCancelIds.length &&
                      r.indirectCancelIds.every((id) => p.indirectCancelIds.includes(id)) &&
                      r.remainingOrder.join('/') === p.remainingOrder.join('/')
                    notify(
                      matches
                        ? '구매 취소 완료 · 예약 ' +
                            r.cancelledIds.length +
                            '건 취소 · 잔액 ' +
                            points(r.balance)
                        : '처리 내역이 예상과 다릅니다. 예약 및 이용권 내역을 확인하세요.',
                    )
                    close()
                  },
                )
              }
            >
              구매 및 대상 예약 취소 확정
            </button>
          )}
        </>
      )}
    </Modal>
  )
}
