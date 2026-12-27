import { useState } from 'react'
import type { AdminBooking, Candidate, Returns } from './contract'
import { ReportLink, ReturnLink, scope } from './report-nav'
import { availability, points, stamp } from './model'
import { BookingInfo, Empty, Modal, notify, useAction, useQuery } from './ui'

const names = {
  CREATE: '예약',
  CANCEL: '취소',
  MOVE: '좌석 이동',
  REFUND: '수동 반환',
  END: '이용 종료',
}
export function Order({ id, closure, tab }: { id: string; closure: boolean; tab: string }) {
  const filters = scope(Object.fromEntries(new URLSearchParams(tab)))
  const detail = useQuery('M02', undefined, id)
  const returns = useQuery('M06', undefined, id)
  const b = detail.data
  const [type, set] = useState('')
  function refresh() {
    detail.refresh()
    returns.refresh()
  }
  return (
    <>
      <div className="split">
        <ReturnLink fallback={<a href="#orders">‹ 예약 목록</a>} />
        <button onClick={refresh}>최신 상태 조회</button>
      </div>
      {detail.state}
      {b && (
        <>
          <div className="columns">
            <section className="panel stack">
              <h1>예약 상세</h1>
              <small>예약번호 {id}</small>
              <BookingInfo b={b} />
              {b.passId && <small>이용권 번호 {b.passId}</small>}
              <ReportLink page="member" id={b.memberId} filters={filters}>
                {b.email} ›
              </ReportLink>
              <ReportLink page="transactions" id={b.memberId} filters={filters}>
                회원 포인트 거래 내역 ›
              </ReportLink>
              {b.status === 'IN_USE' && (
                <>
                  {!closure && <Move b={b} refresh={refresh} />}
                  {closure && b.passId && <p>임시 휴무는 이용권 예약이 종료된 뒤 적용하세요.</p>}
                  {!b.passId && returns.data && returns.data.remaining > 0 && (
                    <Refund b={b} record={returns.data} refresh={refresh} />
                  )}
                </>
              )}
              <a href={'#office/' + b.branchId + (closure ? '/closures' : '/stops')}>
                운영 변경 영향 다시 확인 ›
              </a>
            </section>
            <section className="panel stack">
              <h2>반환 이력</h2>
              {returns.state}
              {returns.data && (
                <>
                  <div className="notice">
                    사용 {points(returns.data.charged)} · 누적 반환 {points(returns.data.refunded)}{' '}
                    · 산술 잔여 한도 {points(returns.data.remaining)}
                  </div>
                  {b.status === 'ENDED' && (
                    <small>
                      종료 후 추가 반환은 불가합니다. 정정은 별도 운영 확인이 필요합니다.
                    </small>
                  )}
                  {!returns.data.items.length && <Empty />}
                  {returns.data.items.map((r) => (
                    <div key={r.id}>
                      <strong>
                        {r.manual ? '수동' : '자동'} · {points(r.amount)}
                      </strong>
                      <small>
                        {stamp(r.at)} · {r.id}
                      </small>
                      {r.manual && (
                        <p>
                          사유 {r.reason} · {r.operatorName} ({r.operatorId})
                        </p>
                      )}
                    </div>
                  ))}
                </>
              )}
            </section>
          </div>
          <section className="panel stack">
            <div className="split">
              <h2>전체 처리 이력</h2>
              <label className="inline-filter">
                이력 유형
                <select aria-label="이력 유형" onChange={(e) => set(e.target.value)}>
                  <option value="">모든 유형</option>
                  {Object.entries(names).map(([key, title]) => (
                    <option value={key} key={key}>
                      {title}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            {b.history
              .filter((t) => !type || t.type === type)
              .map((t) => (
                <div className="line" key={t.id}>
                  <strong>{names[t.type]}</strong> {stamp(t.at)} · {t.actorId || '시스템'}
                  {t.fromSeatId && (
                    <p>
                      {t.fromSeatId} → {t.toSeatId}
                    </p>
                  )}
                  {t.reason && <small>{t.reason}</small>}
                </div>
              ))}
            {!b.history.some((t) => !type || t.type === type) && <Empty />}
          </section>
        </>
      )}
    </>
  )
}
type Detail = { b: AdminBooking; refresh: () => void }
function Refund({ b, record, refresh }: Detail & { record: Returns }) {
  const [amount, set] = useState('')
  const [reason, explain] = useState('')
  const [confirm, open] = useState(false)
  const a = useAction()
  return (
    <form
      className="line stack"
      onSubmit={(e) => {
        e.preventDefault()
        open(true)
      }}
    >
      <h2>수동 반환</h2>
      <label>
        반환액 (최대 {points(record.remaining)})
        <input
          type="number"
          value={amount}
          required
          min="1"
          max={record.remaining}
          step="1"
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <label>
        사유 · 관리자만 조회
        <input value={reason} required onChange={(e) => explain(e.target.value)} />
      </label>
      <button disabled={!reason.trim() || a.blocked}>반환 확인</button>
      {confirm && (
        <Modal title="수동 반환 확인" close={() => open(false)} locked={a.busy}>
          <BookingInfo b={b} />
          <p>
            이번 반환 {points(+amount)} · 누적 반환 {points(record.refunded + +amount)}
            <br />
            사유 {reason}
          </p>
          <p className="problem">일부 또는 전액 반환과 동시에 이용이 종료됩니다.</p>
          {a.feedback}
          <button
            type="button"
            className="danger"
            disabled={a.blocked || !!a.error}
            onClick={() =>
              a.submit('M05', { rev: b.rev, amount: +amount, reason: reason.trim() }, b.id, () => {
                notify('반환 및 종료 완료')
                refresh()
              })
            }
          >
            반환 확정
          </button>
        </Modal>
      )}
    </form>
  )
}
function Move({ b, refresh }: Detail) {
  const { state, data } = useQuery('M03', undefined, b.id)
  const [choice, choose] = useState<Candidate>()
  const [open, set] = useState(false)
  const [fault, confirm] = useState(false)
  const hasFree = data?.items.some((s) => s.availability === 'FREE')
  return (
    <section className="stack line">
      <h2>좌석 이동</h2>
      <small>지금부터 기존 예약 종료까지 같은 지점에서 이용할 수 있는 좌석입니다.</small>
      {state}
      {data &&
        (data.rev !== b.rev ? (
          <button onClick={refresh}>정보 변경 · 다시 조회</button>
        ) : (
          <>
            <div className="actions">
              {data.items.map((s) => (
                <button
                  key={s.seatId}
                  disabled={s.availability !== 'FREE'}
                  aria-pressed={choice === s}
                  onClick={() => choose(s)}
                >
                  {s.label} · {availability[s.availability]}
                </button>
              ))}
            </div>
            {hasFree ? (
              <button disabled={!choice} onClick={() => set(true)}>
                이동 확인
              </button>
            ) : (
              <>
                <p>대체 좌석이 없습니다. 중지를 보류하고 회원과 협의해 주세요.</p>
                {b.passId && (
                  <>
                    <label>
                      <input
                        type="checkbox"
                        checked={fault}
                        onChange={(e) => confirm(e.target.checked)}
                      />{' '}
                      실제 좌석 고장을 확인했습니다.
                    </label>
                    {fault && (
                      <button className="danger" onClick={() => set(true)}>
                        고장으로 예약 종료
                      </button>
                    )}
                  </>
                )}
              </>
            )}
            {open && (
              <MoveConfirm
                b={b}
                choice={choice}
                fault={fault}
                close={() => set(false)}
                refresh={refresh}
              />
            )}
          </>
        ))}
    </section>
  )
}
function MoveConfirm({
  b,
  choice,
  fault,
  close,
  refresh,
}: Detail & { choice?: Candidate; fault: boolean; close: () => void }) {
  const [reason, set] = useState('')
  const [agreed, consult] = useState(false)
  const a = useAction()
  const done = () => {
    notify(choice ? '좌석 이동 완료' : '이용권 예약 종료 완료')
    refresh()
  }
  return (
    <Modal title={choice ? '좌석 이동 확인' : '무대체 종료 확인'} close={close} locked={a.busy}>
      <BookingInfo b={b} />
      {choice ? (
        <h2>
          {b.seatLabel} → {choice.label}
        </h2>
      ) : (
        <p>
          실제 고장과 대체 좌석 없음을 다시 검증합니다. 이용권은 유지되며 포인트 보상 없이 예약을
          종료합니다.
        </p>
      )}
      <label>
        사유
        <input value={reason} onChange={(e) => set(e.target.value)} required />
      </label>
      <label>
        <input type="checkbox" checked={agreed} onChange={(e) => consult(e.target.checked)} />{' '}
        회원과 협의했습니다.
      </label>
      <small>확정 시 회원에게 안내합니다. 메일 전달 실패 여부는 별도로 확인하세요.</small>
      {a.feedback}
      <button
        className={choice ? 'primary' : 'danger'}
        disabled={!reason.trim() || !agreed || a.blocked || !!a.error}
        onClick={() => {
          const body = { rev: b.rev, reason: reason.trim() }
          if (choice)
            a.submit('M04', { ...body, seatId: choice.seatId, consulted: agreed }, b.id, done)
          else if (fault) a.submit('M07', { ...body, faultConfirmed: fault }, b.id, done)
        }}
      >
        {choice ? '이동 확정' : '예약 종료 확정'}
      </button>
    </Modal>
  )
}
