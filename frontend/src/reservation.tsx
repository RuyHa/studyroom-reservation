import { canReview } from './review-model'
import { Action, BookingAction, Card, Picker, Status } from './design'
import { useEffect, useState } from 'react'
import type { Booking, Branch, Feature, Selection, Slot } from './contract'
import {
  date,
  day,
  clock,
  hours,
  continuous,
  weekday,
  weekdays,
  range,
  slots,
  kst,
  points,
  features,
  interval,
  passTitle,
  fee,
  confirmationDeadline,
} from './model'
import { now, findPasses } from './api'
import {
  BookingInfo,
  Reference,
  PassInfo,
  useLoad,
  Empty,
  go,
  Modal,
  notify,
  Options,
  useAction,
  useClock,
  usePage,
  useQuery,
  useRefreshFocus,
} from './ui'
import { Seats } from './seats'
import { Topup } from './wallet'

const rule = (
  <small>
    시작 전까지 취소할 수 있으며, 사용 포인트를 전액 반환합니다. 시작 시각부터는 취소할 수 없어요.
  </small>
)
export function Reservation({ id }: { id: string }) {
  const { data, state } = useQuery('B02', undefined, id)
  return (
    <>
      <a className="back" href={'#branch/' + id}>
        ‹ 지점 상세
      </a>
      {state}
      {data && <Pick b={data} />}
    </>
  )
}
function Pick({ b }: { b: Branch }) {
  const time = useClock(15000)
  const [chosen, setDate] = useState(() => date(now()))
  const d = chosen < date(time) ? date(time) : chosen
  const [from, start] = useState<number>()
  const [to, end] = useState<number>()
  const [selection, confirm] = useState<Selection>()
  const [feature, filter] = useState<Feature>()
  const restore = useRefreshFocus(!selection)
  const possible = slots(b, d, time)
  const current = possible.find((s) => s.start === from) || possible[0]
  const until = to && current?.ends.includes(to) ? to : current?.ends[0]
  const days = range(8).map((i) => {
    const t = time + i * day
    const value = date(t)
    const disabled = !(value === d ? possible : slots(b, value, time)).length
    return { t, value, disabled }
  })
  const dayIndex = weekday(Date.parse(d + 'T00:00+09:00'))
  const previous = b.week.find((h) => h.weekday === ((dayIndex + 6) % 7) + 1)
  const today = b.week.find((h) => h.weekday === dayIndex + 1)!
  if (selection)
    return (
      <Confirm
        selection={selection}
        back={() => {
          restore('reserve-date')
          confirm(undefined)
        }}
      />
    )
  return (
    <>
      <h1>{b.name} 예약</h1>
      <div className="columns reverse">
        <Card className="stack schedule">
          <h2>
            <span className="step">1</span>날짜와 시간
          </h2>
          <label>
            날짜
            <Picker
              id="reserve-date"
              aria-label="날짜"
              value={d}
              onChange={(e) => {
                setDate(e.target.value)
                start(undefined)
                end(undefined)
              }}
            >
              {days.map(({ t, value, disabled }, i) => (
                <option key={value} value={value} disabled={disabled}>
                  {value} ({weekdays[weekday(t)]}) {i === 0 ? '오늘' : ''}
                  {disabled ? ' 예약 불가' : ''}
                </option>
              ))}
            </Picker>
          </label>
          <div className="hours-note">
            <strong className="date-summary">
              {d} ({weekdays[dayIndex]}) {d === date(time) ? '오늘' : ''}
            </strong>
            {b.closedDates.includes(d) ? (
              '임시 휴무'
            ) : continuous(b.week) ? (
              '24시간 영업 · 최대 12시간'
            ) : (
              <>
                영업 {hours(today)}
                {previous?.nextDay && previous.mode === 'HOURS'
                  ? ' · 전날 영업 ' + previous.close + '까지'
                  : ''}
              </>
            )}
          </div>
          {current && until ? (
            <>
              <div className="fields">
                <label>
                  시작
                  <Picker
                    id="start-time"
                    aria-label="시작"
                    value={current.start}
                    onChange={(e) => {
                      start(+e.target.value)
                      end(undefined)
                    }}
                  >
                    {possible.map((s) => (
                      <option key={s.start} value={s.start}>
                        {clock(s.start)}
                      </option>
                    ))}
                  </Picker>
                </label>
                <label>
                  종료
                  <Picker aria-label="종료" value={until} onChange={(e) => end(+e.target.value)}>
                    {current.ends.map((t) => (
                      <option key={t} value={t}>
                        {date(t) !== d ? '익일 ' : ''}
                        {clock(t)}
                      </option>
                    ))}
                  </Picker>
                </label>
              </div>
              <small>
                선택 가능 종료 · {date(current.boundary) !== d ? '익일 ' : ''}
                {clock(current.boundary)}까지
              </small>
              <div className="split">
                <span>{(until - current.start) / 60000}분 일반 요금</span>
                <strong>{points(fee((until - current.start) / 60000))}</strong>
              </div>
            </>
          ) : (
            <Empty>예약 가능한 시간이 없어요. 다른 날짜를 선택하세요.</Empty>
          )}
          <small>
            현재부터 정확히 7일 뒤까지 시작 가능
            <br />
            30분 단위 · 최소 1시간 · 1인 1석
            <br />
            1시간 5,000P · 추가 30분 3,000P
          </small>
          <a href="#history">내 예약 확인 ›</a>
        </Card>
        {current && until && (
          <MapStep
            key={[current.start, until].join()}
            id={b.id}
            slot={{ start: kst(current.start), end: kst(until) }}
            feature={feature}
            filter={filter}
            confirm={(s) => {
              confirm(s)
              window.scrollTo(0, 0)
            }}
          />
        )}
      </div>
    </>
  )
}
function MapStep({
  id,
  slot,
  feature,
  filter,
  confirm,
}: {
  id: string
  slot: Slot
  feature?: Feature
  filter: (f?: Feature) => void
  confirm: (s: Selection) => void
}) {
  const { data, state, refresh } = useQuery('R01', { ...slot, feature }, id)
  const [seatId, select] = useState<string>()
  const index =
    data && !data.memberConflict
      ? data.seats.findIndex((s) => s.id === seatId && s.matches && s.availability === 'FREE')
      : -1
  const seat = data?.seats[index]
  const available = data?.seats.filter((s) => s.matches && s.availability === 'FREE').length
  useEffect(() => {
    const recheck = () => {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', recheck)
    return () => document.removeEventListener('visibilitychange', recheck)
  }, [])
  return (
    <Card className="stack">
      <div className="split">
        <h2>
          <span className="step">2</span>좌석 선택
        </h2>
        <label className="inline-filter">
          좌석 종류
          <Picker
            aria-label="좌석 종류"
            value={feature || ''}
            onChange={(e) => {
              select(undefined)
              filter((e.target.value || undefined) as Feature)
            }}
          >
            <option value="">전체 좌석</option>
            <Options items={features} />
          </Picker>
        </label>
      </div>
      {state}
      {data && (
        <>
          {data.memberConflict && (
            <div className="problem stack tight" role="status">
              <p>내 예약과 겹칩니다. 이 시간에는 다른 좌석도 예약할 수 없어요.</p>
              {data.memberBookingIds?.length ? (
                data.memberBookingIds.map((bookingId, i, all) => (
                  <a key={bookingId} href={'#booking/' + bookingId}>
                    겹친 예약 보기{all.length > 1 ? ' ' + (i + 1) : ''} ›
                  </a>
                ))
              ) : (
                <a href="#history">내 예약 보기 ›</a>
              )}
              <Action onClick={() => document.getElementById('start-time')?.focus()}>
                시간 변경
              </Action>
            </div>
          )}
          {!data.memberConflict &&
            (available ? (
              <div className="split availability">
                <span>{interval(slot)}</span>
                <Status tone="success">예약 가능 {available}석</Status>
              </div>
            ) : (
              <Empty>조건에 맞는 빈 좌석이 없습니다. 시간이나 좌석 종류를 변경해 주세요.</Empty>
            ))}
          {seatId && !seat && !data.memberConflict && (
            <p role="alert" className="problem">
              좌석 상태가 바뀌었습니다. 다시 선택해 주세요.
            </p>
          )}
          <Seats
            items={data.seats}
            conflict={data.memberConflict}
            index={index}
            select={(i) => select(data.seats[i]?.id)}
          />
          <div className="split selection">
            <strong id="seat-hint" role="status">
              {seat
                ? seat.label +
                  ' · ' +
                  (seat.features.map((f) => features[f]).join(' · ') || '일반석')
                : data.memberConflict
                  ? '다른 시간을 선택해 주세요'
                  : '좌석을 선택해 주세요'}
            </strong>
            <Action
              onClick={() => {
                select(undefined)
                refresh()
              }}
            >
              새로고침
            </Action>
          </div>
          <BookingAction>
            <Action
              aria-describedby="seat-hint"
              variant="primary"
              large
              disabled={!seat || data.memberConflict}
              onClick={() => confirm({ ...slot, branchId: id, seatId: seat!.id })}
            >
              예약 확인
            </Action>
          </BookingAction>
        </>
      )}
    </Card>
  )
}
function Confirm({ selection, back }: { selection: Selection; back: () => void }) {
  const { state, data: q, refresh } = useQuery('R02', selection)
  const action = useAction()
  useEffect(() => {
    document.getElementById('confirm-title')?.focus()
  }, [])
  const [charge, set] = useState(false)
  const time = useClock()
  const expired = q && Date.parse(q.expiresAt) <= time
  const elapsed = Date.parse(selection.start) < time
  const short = q && (q.price.missing > 0 || action.error?.info.shortage)
  return (
    <Card className="narrow stack">
      <h1 id="confirm-title" tabIndex={-1}>
        예약 확인
      </h1>
      {state}
      {q && (
        <>
          <h2>
            {q.branchName} · {q.seatLabel}
          </h2>
          <span>{interval(q)}</span>
          <div className="notice stack tight">
            <div className="split">
              일반 요금 <span>{points(q.price.normal)}</span>
            </div>
            {q.price.passProduct && <strong>{passTitle(q.price.passProduct)} 자동 적용</strong>}
            <div className="split">
              보유 포인트 <span>{points(q.price.balance)}</span>
            </div>
            <div className="split">
              차감 예정 <strong>{points(q.price.due)}</strong>
            </div>
          </div>
          <strong>예약 확정 기한 · {confirmationDeadline(q.start, q.expiresAt)}</strong>
          <small>
            견적 유효 기한 · {q.expiresAt.slice(0, 19).replace('T', ' ')}
            <br />
            확정 전까지 다른 사람이 먼저 예약할 수 있습니다.
          </small>
          {expired && <p className="problem">견적이 만료되었습니다.</p>}
          {elapsed && (
            <p className="problem">선택한 시작 시각이 지났습니다. 시간을 다시 선택해 주세요.</p>
          )}
          {short && !expired && !elapsed && (
            <>
              <p className="warning-message">
                부족 포인트 {points(action.error?.info.shortage?.missing || q.price.missing)}
              </p>
              <Action variant="primary" onClick={() => set(true)}>
                포인트 충전
              </Action>
            </>
          )}
          {charge && (
            <Topup
              close={() => set(false)}
              done={() => {
                set(false)
                action.clear()
                refresh()
              }}
            />
          )}
          {rule}
          {!elapsed && !short && !expired && !action.error && (
            <BookingAction>
              <Action
                variant="primary"
                large
                busy={action.busy}
                disabled={action.blocked}
                onClick={() =>
                  action.submit('R03', { quoteId: q.quoteId }, '', (b) =>
                    go('complete/' + b.id, true),
                  )
                }
              >
                예약 확정
              </Action>
            </BookingAction>
          )}
        </>
      )}
      {action.feedback}
      {action.error &&
        ['SEAT_CONFLICT', 'MEMBER_CONFLICT', 'SEAT_STOPPED', 'CLOSED'].includes(
          action.error.info.code,
        ) && <p>예약이 확정되지 않았고, 포인트는 차감되지 않았어요.</p>}
      {!elapsed && (expired || action.error) && !action.blocked && (
        <Action
          onClick={() => {
            action.clear()
            refresh()
          }}
        >
          새 견적 조회
        </Action>
      )}
      <Action disabled={action.busy} onClick={back}>
        좌석·시간 다시 선택
      </Action>
      <a href="#history">내 예약 보기 ›</a>
    </Card>
  )
}
function AppliedPass({ id }: { id: string }) {
  const { data, state } = useLoad(id, (signal) => findPasses([id], signal))
  const pass = data?.get(id)
  return (
    <>
      <a href="#passes">‹ 내 이용권</a>
      {state}
      {pass && (
        <a className="panel" href={'#passes/' + id}>
          <PassInfo p={pass} />
        </a>
      )}
    </>
  )
}
export function History({ tab, passId }: { tab: string; passId?: string }) {
  const history = tab === 'past'
  const { data, state, pager } = usePage('R04', { tab: history ? 'HISTORY' : 'OPEN', passId })
  const suffix = passId ? '/' + passId : ''
  return (
    <div className="narrow stack">
      <div className="split">
        <h1>내 예약</h1>
        <a href="#home">지점 찾기 ›</a>
      </div>
      {passId && <AppliedPass id={passId} />}
      <nav className="tabs">
        <a
          aria-current={!history ? 'page' : undefined}
          className={history ? '' : 'current'}
          href={'#history/open' + suffix}
        >
          예정·이용 중
        </a>
        <a
          aria-current={history ? 'page' : undefined}
          className={history ? 'current' : ''}
          href={'#history/past' + suffix}
        >
          완료·취소
        </a>
      </nav>
      {state}
      {data && !data.items.length && (
        <Empty>
          예약 내역이 없습니다. <a href="#home">지점 찾기 ›</a>
        </Empty>
      )}
      {data?.items.map((b) => (
        <Card className="stack tight" as="article" key={b.id}>
          <a className="stack tight" href={'#booking/' + b.id}>
            <BookingInfo b={b} />
            <small>상세 보기 ›</small>
          </a>
          {canReview(b) && (
            <a className="button" href={'#review/' + b.id}>
              후기 쓰기
            </a>
          )}
          {b.reviewStatus === 'WRITTEN' && (
            <span>
              <Status tone="success">후기 작성 완료</Status>
            </span>
          )}
        </Card>
      ))}
      {pager}
    </div>
  )
}
function CurrentWallet() {
  const { data, state } = useQuery('W01', { limit: 1 })
  return state || <a href="#wallet">현재 잔액 {points(data!.balance)} ›</a>
}
export function Single({ id, complete }: { id: string; complete: boolean }) {
  const { data: b, state, refresh } = useQuery('R05', undefined, id)
  const restore = useRefreshFocus(!!b)
  const [open, set] = useState(false)
  const time = useClock()
  const ended =
    b &&
    ((b.status === 'SCHEDULED' && Date.parse(b.start) <= time) ||
      (b.status === 'IN_USE' && Date.parse(b.end) <= time))
  useEffect(() => {
    if (ended) {
      set(false)
      refresh()
    }
  }, [ended])
  return (
    <Card className="narrow stack">
      <h1>{complete && b?.status === 'SCHEDULED' ? '예약이 완료됐어요' : '예약 상세'}</h1>
      {state}
      {b && (
        <>
          <BookingInfo b={b} showRefund={b.status !== 'CANCELLED'} />
          {b.status === 'CANCELLED' && (
            <p className="notice">
              취소 완료 ·{' '}
              {b.passId
                ? '이용권으로 예약해 차감된 포인트가 없습니다.'
                : points(b.refunded) + ' 반환 완료'}
            </p>
          )}
          {b.cancellable && rule}
          {canReview(b) && (
            <a className="button primary" href={'#review/' + b.id}>
              후기 쓰기
            </a>
          )}
          {b.reviewStatus === 'WRITTEN' && (
            <a href={'#branch/' + b.branchId + '/reviews'}>후기 작성 완료 · 지점 후기 보기 ›</a>
          )}
          <Reference label="예약번호" value={b.id} />
          {b.passId ? <a href={'#passes/' + b.passId}>내 이용권 확인 ›</a> : <CurrentWallet />}
          <a href={'#branch/' + b.branchId}>지점 정보 ›</a>
          {b.cancellable && !complete && (
            <Action id="cancel-booking" variant="danger" onClick={() => set(true)}>
              예약 취소
            </Action>
          )}
          {open && (
            <Cancel
              b={b}
              close={() => {
                restore('cancel-booking')
                set(false)
                refresh()
              }}
            />
          )}
        </>
      )}
      <a className={b && canReview(b) ? 'button' : 'button primary'} href="#history">
        내 예약 보기
      </a>
    </Card>
  )
}
function Cancel({ b, close }: { b: Booking; close: () => void }) {
  const a = useAction()
  return (
    <Modal title="예약을 취소할까요?" close={close} locked={a.busy}>
      <BookingInfo b={b} />
      <p>{b.passId ? '이용권 예약 · 포인트 차감 없음' : '반환 예정 ' + points(b.cancelRefund)}</p>
      {a.feedback}
      <div className="actions">
        <Action disabled={a.busy} onClick={close}>
          돌아가기
        </Action>
        <Action
          variant="danger"
          disabled={a.blocked || !!a.error}
          onClick={() =>
            a.submit('R06', { rev: b.rev }, b.id, (res) => {
              notify(
                res.passId
                  ? '예약 취소 완료 · 포인트 차감 없음'
                  : '취소 완료 · ' + points(res.refunded) + ' 반환',
              )
              go('history/past', true)
            })
          }
        >
          취소 확정
        </Action>
      </div>
    </Modal>
  )
}
