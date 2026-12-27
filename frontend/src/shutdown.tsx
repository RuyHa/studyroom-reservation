import { useState } from 'react'
import type { Office, StopInput } from './contract'
import { api, now } from './api'
import { date, interval, kst, points } from './model'
import { BookingInfo, Modal, notify, useAction, useClock, useLoad } from './ui'

type Event = StopInput | { date: string }
type Props = { b: Office; closure: boolean; refresh: () => void }
export function Shutdown({ b, closure, refresh }: Props) {
  const [input, set] = useState<Event>()
  const [warning, warn] = useState('')
  return (
    <section className="panel stack narrow">
      <h2>{closure ? '임시 휴무' : '좌석 중지'}</h2>
      {closure ? (
        <p>등록된 휴무 · {b.closedDates.join(', ') || '없음'}</p>
      ) : (
        b.stops.map((stop) => (
          <p key={stop.id}>
            {b.seats.find((s) => s.id === stop.seatId)?.label} · {interval(stop)} · {stop.reason}
          </p>
        ))
      )}
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          const form = new FormData(e.currentTarget)
          const read = (k: string) => String(form.get(k) || '').trim()
          if (closure) return set({ date: read('date') })
          const start = read('start') + ':00+09:00',
            end = read('end') + ':00+09:00'
          if (start >= end || Date.parse(end) <= now() || !read('reason'))
            return warn('사유와 기간을 확인하세요. 종료는 시작과 현재 시각보다 늦어야 합니다.')
          warn('')
          set({ seatId: read('seatId'), start, end, reason: read('reason') })
        }}
      >
        {closure ? (
          <label>
            휴무일 · 당일 00시부터 다음 날 00시까지
            <input type="date" min={date(now())} name="date" required />
          </label>
        ) : (
          <>
            <label>
              좌석
              <select name="seatId" required>
                {b.seats.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            <label>
              중지 시작
              <input
                type="datetime-local"
                required
                name="start"
                defaultValue={kst(now()).slice(0, 16)}
              />
            </label>
            <label>
              중지 종료
              <input
                type="datetime-local"
                required
                name="end"
                defaultValue={kst(now() + 3600000).slice(0, 16)}
              />
            </label>
            <label>
              중지 사유
              <input name="reason" required />
            </label>
          </>
        )}
        {warning && <p className="problem">{warning}</p>}
        <button className="primary">영향 미리보기</button>
      </form>
      {input && <Impact b={b} input={input} close={() => set(undefined)} refresh={refresh} />}
    </section>
  )
}
function Impact({
  b,
  input,
  close,
  refresh,
}: {
  b: Office
  input: Event
  close: () => void
  refresh: () => void
}) {
  const closure = 'date' in input
  const {
    data,
    state,
    refresh: reload,
  } = useLoad(JSON.stringify(input), async (signal) => {
    const impact = await (closure
      ? api('X03', input, b.id, undefined, signal)
      : api('X01', input, b.id, undefined, signal))
    const ids = [...new Set([...impact.cancelIds, ...impact.activeIds, ...impact.blockedIds])]
    const bookings = await Promise.all(
      ids.map((id) => api('M02', undefined, id, undefined, signal)),
    )
    return { impact, bookings }
  })
  const p = data?.impact
  const now = useClock()
  const a = useAction()
  return (
    <Modal title={closure ? '임시 휴무 확인' : '좌석 중지 확인'} close={close} locked={a.busy}>
      <strong>
        {b.name} ·{' '}
        {closure
          ? input.date + ' 00:00–24:00'
          : b.seats.find((s) => s.id === input.seatId)?.label +
            ' · ' +
            interval(input) +
            ' · ' +
            input.reason}
      </strong>
      {state}
      {p && (
        <>
          <p>
            시작 전 {p.cancelIds.length}건 취소 · 일반 {p.pointIds.length}건 전액 반환{' '}
            {points(p.refund)} · 이용권 {p.passIds.length}건 무차감 · 이메일 {p.cancelIds.length}건
            접수 예정
          </p>
          {!!p.activeIds.length && (
            <p className="problem">
              이용 중 {p.activeIds.length}건을 먼저 처리하세요.{' '}
              {closure
                ? '같은 지점 이동으로 해결할 수 없습니다. 고장 외 이용권 예약은 이용 종료까지 기다려 주세요.'
                : '회원과 상의 후 다른 좌석으로 이동할 수 있습니다.'}
            </p>
          )}
          {!!p.blockedIds.length && (
            <p className="problem">
              범위 밖 연쇄 영향 {p.blockedIds.length}건으로 변경 전체가 보류됩니다.
            </p>
          )}
          {data.bookings.map((r) => (
            <a
              key={r.id}
              className="notice stack"
              href={'#order/' + r.id + (closure ? '/closure' : '')}
            >
              {p.activeIds.includes(r.id)
                ? '이용 중'
                : p.blockedIds.includes(r.id)
                  ? '연쇄 보류'
                  : '자동 취소'}{' '}
              · {r.id} ›<BookingInfo b={r} />
            </a>
          ))}
          <small>유효 기한 {p.expiresAt.slice(0, 19).replace('T', ' ')}</small>
          {a.feedback}
          {now >= Date.parse(p.expiresAt) && <p>미리보기가 만료되었습니다.</p>}
          <button
            disabled={a.blocked}
            onClick={() => {
              a.clear()
              reload()
            }}
          >
            영향 다시 조회
          </button>
          <button
            className="danger"
            disabled={
              !p.allowed ||
              !!p.activeIds.length ||
              !!p.blockedIds.length ||
              a.blocked ||
              !!a.error ||
              now >= Date.parse(p.expiresAt)
            }
            onClick={() =>
              a.submit(closure ? 'X04' : 'X02', { previewId: p.previewId }, b.id, (r) => {
                notify(
                  '설정 완료 · ' +
                    r.cancelledIds.length +
                    '건 취소 · ' +
                    points(r.refunded) +
                    ' 반환 · 메일 ' +
                    r.mailCount +
                    '건 접수',
                )
                close()
                refresh()
              })
            }
          >
            {closure ? '휴무 설정' : '중지 확정'}
          </button>
        </>
      )}
    </Modal>
  )
}
