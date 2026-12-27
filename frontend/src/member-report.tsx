import { useMemo } from 'react'
import type { AdminBookingRow, Pass } from './contract'
import { collect } from './api'
import { Picker } from './design'
import { passStates, points, stamp } from './model'
import { BookingInfo, Empty, Options, PassInfo, useLoad, useQuery } from './ui'
import { Amounts } from './comparisons'
import { ReportLink, scope, useReportSetting, type Filters } from './report-nav'
import { ledgerTotals, passBookings, usage } from './report-model'

function Ticket({
  pass,
  bookings,
  filters,
  section,
}: {
  pass: Pass
  bookings?: AdminBookingRow[]
  filters: Filters
  section: string
}) {
  const key = section + pass.id
  const [expanded, set] = useReportSetting('expanded', '')
  const { used, upcoming, cancelled } = usage(bookings || [])
  const open = expanded === key
  return (
    <article className="panel stack ticket">
      <PassInfo p={pass} />
      {bookings && (
        <div className="line stack tight">
          <div className="split">
            <strong>
              사용 {used}건 · 예정 {upcoming.length}건 · 취소 {cancelled}건
            </strong>
            {!!bookings.length && (
              <button aria-expanded={open} onClick={() => set(open ? '' : key)}>
                {open ? '예약 접기' : '연결 예약 ' + bookings.length + '건'}
              </button>
            )}
          </div>
          {!bookings.length && <small>연결된 예약이 없습니다.</small>}
          {upcoming.length > 0 && (
            <small>
              다음 이용 · {stamp(upcoming[0].start)} · {upcoming[0].branchName}{' '}
              {upcoming[0].seatLabel}
            </small>
          )}
          {open && (
            <div className="rows">
              {[...upcoming, ...bookings.filter((b) => b.status !== 'SCHEDULED')].map((b) => (
                <ReportLink
                  page="order"
                  id={b.id}
                  filters={scope(filters)}
                  className="pass-order"
                  key={b.id}
                >
                  <BookingInfo b={b} />
                  <span>예약 상세 ›</span>
                </ReportLink>
              ))}
            </div>
          )}
        </div>
      )}
    </article>
  )
}

export function Member({ filters: f }: { filters: Filters }) {
  const id = f.memberId!
  const [passStatus, choose] = useReportSetting('passStatus', '')
  const { data: m, state } = useQuery('S05', scope(f), id)
  const ledger = useLoad('ledger', (signal) =>
    collect('S03', { ...scope(f), memberId: id, limit: 100 }, '', signal),
  )
  // A pass can predate the selected period. Load once for both holdings and purchase history.
  const passes = useLoad('passes', (signal) => collect('S06', { limit: 100 }, id, signal))
  const bookings = useLoad('passReservations', (signal) =>
    collect('M01', { memberId: id, limit: 100 }, '', signal),
  )
  const grouped = useMemo(() => bookings.data && passBookings(bookings.data.items), [bookings.data])
  const held = passes.data?.items
    .filter((p) => p.status === 'ACTIVE' || p.status === 'WAITING')
    .sort((a, b) => a.position! - b.position!)
  const history = passes.data?.items.filter((p) => {
    const day = p.purchasedAt.slice(0, 10)
    return (
      (!f.from || day >= f.from) &&
      (!f.to || day <= f.to) &&
      (!passStatus || p.status === passStatus)
    )
  })
  const ticket = (p: Pass, section: string) => (
    <Ticket
      key={p.id}
      pass={p}
      section={section}
      bookings={grouped ? grouped.get(p.id) || [] : undefined}
      filters={f}
    />
  )
  if (!m) return state
  return (
    <>
      <section className="panel stack">
        <h2>{m.email}</h2>
        <small>
          이메일 {m.verified ? '인증 완료' : '미인증'} · 현재 잔액 {points(m.balance)} · 보유 이용권{' '}
          {m.passCount}개
        </small>
        <div className="split line">
          <h3>
            {f.from ? '선택 기간' : '전체 기간'} · 예약 {m.bookings}건 · 이용 {m.used}건
          </h3>
          <ReportLink page="orders" id={id} filters={scope(f)}>
            예약 내역 ›
          </ReportLink>
        </div>
        <small>
          예약은 시작일, 포인트는 거래일 기준입니다. 지점 지정 시 미귀속 거래가 제외됩니다.
        </small>
        {ledger.state}
        {ledger.data ? (
          <Amounts t={ledgerTotals(ledger.data.items)} />
        ) : (
          <span>
            예약 사용 {points(m.spent)} · 예약 반환 {points(m.returned)}
          </span>
        )}
        <div className="actions report-tools">
          <ReportLink page="transactions" id={id} filters={scope(f)}>
            포인트 거래 내역 ›
          </ReportLink>
          <ReportLink page="transactions" id={id} filters={{ ...scope(f), kind: 'BOOK' }}>
            예약 사용 ›
          </ReportLink>
          <ReportLink page="transactions" id={id} filters={{ ...scope(f), kind: 'BOOK_RETURN' }}>
            예약 반환 ›
          </ReportLink>
          <ReportLink
            page="transactions"
            id={id}
            filters={{ from: f.from, to: f.to, kind: 'TOPUP' }}
          >
            충전 내역{f.branchId && ' (전체 지점)'} ›
          </ReportLink>
        </div>
      </section>
      <div className="stack tight">
        <h2>현재 보유 이용권 · {m.passCount}개</h2>
        <small>
          보유 현황과 연결 예약은 전체 기간·전 지점 기준입니다. 사용 건수에는 이용 중·정상 완료·조기
          종료가 포함됩니다.
        </small>
      </div>
      {passes.state}
      {bookings.state}
      {held && !held.length && <Empty>현재 보유한 이용권이 없습니다.</Empty>}
      {held?.map((p) => ticket(p, 'held'))}
      <div className="stack tight">
        <div className="split">
          <h2>이용권 구매 이력</h2>
          <label className="inline-filter">
            구매 상태
            <Picker value={passStatus} onChange={(e) => choose(e.target.value)}>
              <option value="">전체</option>
              <Options items={passStates} />
            </Picker>
          </label>
        </div>
        <small>선택한 기간의 구매일과 구매 상태 기준 · 지점 필터 제외</small>
      </div>
      {history && !history.length && <Empty>조건에 맞는 구매 이력이 없습니다.</Empty>}
      {history?.map((p) => ticket(p, 'history'))}
    </>
  )
}
