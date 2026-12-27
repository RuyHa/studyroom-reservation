import { Action, Status } from './design'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import type { Booking, Entry, Pass } from './contract'
import { api, errorOf, Failure, intent, now, type Op, type Input, type Result } from './api'
import {
  status,
  causes,
  points,
  interval,
  stamp,
  kinds,
  passStates,
  passTitle,
  passScope,
} from './model'

export const admin = location.pathname.startsWith('/admin')
export function go(path: string, replace = false) {
  if (replace) history.replaceState(null, '', '#' + path)
  else history.pushState(null, '', '#' + path)
  window.dispatchEvent(new Event('navigate'))
}
export function notify(message: string) {
  window.dispatchEvent(new CustomEvent('notice', { detail: message }))
}
export function useClock(ms = 1000) {
  const [time, tick] = useState(now)
  useEffect(() => {
    const timer = setInterval(() => tick(now()), ms)
    return () => clearInterval(timer)
  }, [ms])
  return time
}

const errors: Record<string, string> = {
  INVALID_REVIEW: '별점, 장점 선택과 후기 내용을 확인해 주세요.',
  REVIEW_NOT_ELIGIBLE: '이 예약은 후기를 작성할 수 없습니다. 예약 상태를 확인해 주세요.',
  REVIEW_ALREADY_EXISTS: '이미 후기를 작성한 예약입니다.',
  UNSUPPORTED_MEDIA: '지원하지 않는 전송 형식입니다.',
  INTERNAL_ERROR: '서버에서 처리 중 문제가 발생했습니다.',
  UNAVAILABLE: '일시적으로 이용할 수 없습니다.',
  BAD_CREDENTIALS: '이메일 또는 비밀번호를 확인해 주세요.',
  EMAIL_UNVERIFIED: '이메일 인증이 필요해요. 인증 메일을 다시 요청해 주세요.',
  LINK_INVALID: '만료되었거나 이미 사용한 링크예요. 새 링크를 요청해 주세요.',
  FORBIDDEN: '접근 권한이 없습니다.',
  SESSION_REQUIRED: '다시 로그인해 주세요.',
  RATE_LIMITED: '요청 횟수를 초과했습니다.',
  VALIDATION_ERROR: '입력을 확인해 주세요.',
  CONSENT_REQUIRED: '두 항목에 모두 동의해 주세요.',
  WEAK_PASSWORD: '비밀번호는 8~64자로 입력해 주세요.',
  INVALID_INPUT: '입력 항목을 확인해 주세요.',
  NOT_FOUND: '대상을 찾을 수 없습니다. 목록을 다시 확인해 주세요.',
  INVALID_TIME: '시작과 종료 시각을 확인해 주세요.',
  OUTSIDE_WINDOW: '현재부터 정확히 7일 뒤까지 시작할 수 있어요.',
  TOO_LONG: '24시간 지점은 12시간까지 이용할 수 있어요.',
  CLOSED: '영업시간 또는 임시 휴무를 확인해 주세요.',
  SEAT_CONFLICT: '다른 예약과 겹쳐요. 좌석을 다시 선택해 주세요.',
  MEMBER_CONFLICT: '내 예약과 겹치는 시간이에요.',
  SEAT_STOPPED: '중지된 좌석이에요. 다른 좌석을 선택해 주세요.',
  PASS_CONFLICT: '다른 예약의 이용권 적용에 영향이 있어 전체 처리를 보류했어요.',
  STALE: '정보가 변경되었거나 만료되었습니다. 새로 조회하고 다시 확인해 주세요.',
  NOT_CANCELLABLE: '이미 시작되었거나 취소할 수 없는 상태입니다.',
  INSUFFICIENT_POINTS: '잔액이 부족해요.',
  EXISTING_BOOKINGS: '예약 또는 유효한 좌석 중지와 겹쳐 변경할 수 없습니다.',
  INVALID_HOURS: '영업시간과 전후 요일의 겹치는 구간을 확인해 주세요.',
  INVALID_BRANCH: '지점 정보와 공개 요건을 확인해 주세요.',
  FILE_TOO_LARGE: '사진은 최대 5,000,000바이트입니다.',
  INVALID_PHOTO: '사진 형식과 등록 상태를 확인해 주세요.',
  DUPLICATE_LABEL: '좌석 이름이 중복됩니다.',
  INVALID_LAYOUT: '좌석 좌표와 중복을 확인해 주세요.',
  ALREADY_BLOCKED: '이미 등록된 중지 또는 휴무입니다.',
  ACTIVE_EXISTS: '이용 중인 예약을 먼저 처리해 주세요.',
  NOT_ACTIVE: '이용 중인 예약만 처리할 수 있습니다.',
  ALTERNATIVE_EXISTS: '이동 가능한 좌석을 확인해 주세요.',
  NOT_RESENDABLE: '재발송할 수 없는 알림입니다.',
  INVALID_AMOUNT: '금액을 확인해 주세요.',
  REFUND_LIMIT: '반환 한도를 초과합니다.',
  REASON_REQUIRED: '사유를 입력해 주세요.',
  CONSULT_REQUIRED: '회원과 먼저 협의해 주세요.',
  FAULT_REQUIRED: '실제 고장을 확인해 주세요.',
  INVALID_TARGET: '다른 좌석을 선택해 주세요.',
  WRONG_PAYMENT: '예약 결제 방식을 확인해 주세요.',
  IN_PROGRESS: '같은 요청을 처리 중입니다.',
  NETWORK: '연결 상태를 확인해 주세요.',
  KEY_EXPIRED: '요청 확인 기한이 지났습니다.',
  KEY_REUSED: '요청 내용이 일치하지 않습니다.',
}
const locations: Record<string, string> = {
  rating: '별점',
  keywords: '장점',
  body: '후기 내용',
  email: '이메일',
  password: '비밀번호',
  terms: '이용약관 동의',
  privacy: '개인정보 동의',
  target: '로그인 권한',
  token: '인증 링크',
  region: '지역',
  address: '주소',
  name: '지점명',
  lat: '위도',
  lng: '경도',
  guide: '안내',
  policy: '정책',
  seats: '좌석',
  label: '좌석 이름',
  features: '좌석 특성',
  x: '가로 좌표',
  y: '세로 좌표',
  week: '영업시간',
  published: '공개 요건',
  file: '사진',
  photoIds: '사진 연결',
  amount: '금액',
  reason: '사유',
  from: '시작일',
  to: '종료일',
  start: '시작 시각',
  end: '종료 시각',
  date: '날짜',
  cursor: '목록 페이지',
  seatId: '선택 좌석',
  branchId: '지점',
  rev: '변경 버전',
  consulted: '회원 협의',
  faultConfirmed: '고장 확인',
  confirmedIndirectIds: '추가 취소 대상',
}
function describe(field: string) {
  return (
    field
      .split('.')
      .filter((t, i, all) => t !== 'body' || i !== 0 || all.length === 1)
      .map((t) => locations[t] || (/^\d+$/.test(t) ? Number(t) + 1 + '번째' : ''))
      .filter(Boolean)
      .join(' · ') || '입력값'
  )
}
export function Reference({ label, value }: { label: string; value: string }) {
  const [result, set] = useState('')
  return (
    <details className="reference">
      <summary>고객지원 문의용 {label}</summary>
      <div className="actions">
        <code style={{ userSelect: 'all' }}>{value}</code>
        <Action
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value)
              set('복사했습니다.')
            } catch {
              set('번호를 직접 선택해 복사해 주세요.')
            }
          }}
        >
          번호 복사
        </Action>
        <small role="status">{result}</small>
      </div>
    </details>
  )
}
export function Problem({ error: e, retry }: { error: Failure; retry?: () => void }) {
  const { code, fields, shortage, affectedIds, requestId } = e.info
  useClock()
  const wait = Math.ceil((e.until - Date.now()) / 1000)
  return (
    <div className="problem" role="alert">
      {code === 'LOCAL'
        ? e.info.message
        : errors[code] || '처리를 완료하지 못했습니다. 요청 정보를 확인해 주세요.'}
      {fields?.map(({ field, reason }, i) => (
        <div key={i}>
          {describe(field)} · {errors[reason] || '입력 형식과 범위를 확인하세요.'}
        </div>
      ))}
      {shortage && (
        <p>
          필요 {points(shortage.required)} · 보유 {points(shortage.balance)} · 부족{' '}
          {points(shortage.missing)}
        </p>
      )}
      {affectedIds?.map((id, i) => (
        <a key={id} href={'#booking/' + id}>
          영향 예약 {i + 1} 확인 ›{' '}
        </a>
      ))}
      {requestId && <Reference key={requestId} label="요청 번호" value={requestId} />}
      {wait > 0 ? (
        <span>{wait}초 뒤 다시 시도하세요.</span>
      ) : (
        retry && (
          <Action onClick={retry} type="button">
            다시 시도
          </Action>
        )
      )}
    </div>
  )
}

export function useLoad<T>(key: string, load: (signal: AbortSignal) => Promise<T>) {
  const [revision, update] = useState(0)
  const token = key + '|' + revision
  const [result, set] = useState<{ token: string; data?: T; error?: Failure }>()
  useEffect(() => {
    const ctrl = new AbortController()
    load(ctrl.signal).then(
      (data) => {
        if (!ctrl.signal.aborted) set({ token, data })
      },
      (cause) => {
        if (!ctrl.signal.aborted) set({ token, error: errorOf(cause) })
      },
    )
    return () => ctrl.abort()
  }, [token])
  const current = result?.token === token ? result : undefined
  const refresh = () => update((v) => v + 1)
  return {
    data: current?.data,
    refresh,
    state: current?.error ? (
      <Problem error={current.error} retry={refresh} />
    ) : !current ? (
      <Loading />
    ) : null,
  }
}
export function useQuery<K extends Op>(op: K, input: Input<K>, id = '') {
  return useLoad(JSON.stringify([op, input, id]), (signal) => api(op, input, id, undefined, signal))
}
type PagePosition = { key: string; cursors: string[] }
export function usePage<K extends Op>(
  op: K,
  input: Input<K>,
  id = '',
  position?: {
    initial?: PagePosition
    save: (paging?: PagePosition) => void
  },
) {
  const key = JSON.stringify([op, input, id])
  const [page, set] = useState<PagePosition | undefined>(position?.initial)
  function setPage(next?: PagePosition) {
    set(next)
    position?.save(next)
  }
  const cursors = page?.key === key ? page.cursors : []
  const load = useQuery(op, { ...input, cursor: cursors.at(-1) } as Input<K>, id)
  const next = load.data && 'nextCursor' in load.data ? load.data.nextCursor : null
  const pager =
    cursors.length || next || (load.state && cursors.length) ? (
      <div className="actions center">
        <Action
          type="button"
          disabled={!cursors.length}
          onClick={() => setPage({ key, cursors: cursors.slice(0, -1) })}
        >
          이전
        </Action>
        <span>{cursors.length + 1} 페이지</span>
        <Action
          type="button"
          disabled={!next}
          onClick={() => next && setPage({ key, cursors: [...cursors, next] })}
        >
          다음
        </Action>
        {!!cursors.length && (
          <Action type="button" onClick={() => setPage(undefined)}>
            처음으로
          </Action>
        )}
      </div>
    ) : null
  return { ...load, pager }
}

export function useAction() {
  const locked = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Failure>()
  const [retry, setRetry] = useState<() => void>()
  const [waiting, setWait] = useState(false)
  const mounted = useRef(true)
  useEffect(
    () => () => {
      mounted.current = false
    },
    [],
  )
  function run<T>(task: () => Promise<T>, done: (data: T) => void, protectedWrite = false) {
    if (locked.current || waiting) return
    locked.current = true
    setBusy(true)
    setError(undefined)
    setRetry(undefined)
    Promise.resolve()
      .then(task)
      .then(
        (data) => {
          if (mounted.current) done(data)
        },
        (cause) => {
          if (!mounted.current) return
          const e = errorOf(cause)
          setError(e)
          if (e.info.retryAfterSec) {
            setWait(true)
            setTimeout(() => setWait(false), e.info.retryAfterSec * 1000)
          }
          if (protectedWrite && (e.uncertain || e.status === 429))
            setRetry(() => () => run(task, done, true))
        },
      )
      .finally(() => {
        locked.current = false
        setBusy(false)
      })
  }
  function submit<K extends Op>(
    op: K,
    input: Input<K>,
    id: string,
    done: (value: Result<K>) => void,
  ) {
    if (!retry && !error?.stop) run(intent(op, input, id), done, true)
  }
  const blocked = busy || !!retry || waiting || !!error?.stop
  const feedback = busy ? (
    <Loading text="처리 중입니다. 잠시 기다려 주세요." />
  ) : error ? (
    <>
      <Problem error={error} />
      {(retry || error.stop) && (
        <div className="notice" role="status">
          처리 확인 중 · 새 요청을 보내지 마세요. 내역에서 확인되지 않으면 요청 번호로 운영자에게
          문의해 주세요.
          {retry && (
            <Action type="button" disabled={waiting} onClick={retry}>
              동일 요청 결과 확인
            </Action>
          )}
        </div>
      )}
    </>
  ) : null
  return { run, submit, clear: () => setError(undefined), blocked, busy, error, feedback }
}
export function Loading({ text }: { text?: string }) {
  // Brief reads reserve space without flashing a status panel. Writes announce immediately.
  const [slow, setSlow] = useState(false)
  useEffect(() => {
    if (text) return
    const timer = window.setTimeout(() => setSlow(true), 180)
    return () => clearTimeout(timer)
  }, [text])
  if (text)
    return (
      <p role="status" className="loading">
        {text}
      </p>
    )
  return (
    <div className="pending" role="status">
      {slow && <span className="loading">불러오는 중입니다.</span>}
    </div>
  )
}
export function Empty({ children = '표시할 내역이 없습니다.' }: { children?: ReactNode }) {
  return <div className="empty">{children}</div>
}
// A refresh can replace the original trigger while the dialog is closing.
// Restore the same control once it exists, unless the user has moved on.
export function useRefreshFocus(ready: boolean) {
  const pending = useRef<string>()
  useLayoutEffect(() => {
    if (!ready || !pending.current) return
    const target = document.getElementById(pending.current)
    pending.current = undefined
    if (document.activeElement === document.body) {
      ;(target ?? document.querySelector('main'))?.focus()
    }
  }, [ready])
  return (id: string) => {
    pending.current = id
  }
}

export function Modal({
  title,
  close,
  children,
  locked = false,
}: {
  title: string
  close: () => void
  children: ReactNode
  locked?: boolean
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const origin = document.activeElement
    const d = ref.current!
    d.showModal()
    d.querySelector('h2')?.focus({ preventScroll: true })
    return () => {
      d.close()
      if (origin instanceof HTMLElement && origin.isConnected) origin.focus({ preventScroll: true })
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        if (!locked) close()
      }}
    >
      <div className="split">
        <h2 tabIndex={-1}>{title}</h2>
        <Action className="icon" disabled={locked} onClick={close} type="button" aria-label="닫기">
          ×
        </Action>
      </div>
      {children}
    </dialog>
  )
}
export function BookingInfo({ b, showRefund = true }: { b: Booking; showRefund?: boolean }) {
  return (
    <div className="stack tight booking-info">
      <div className="split">
        <strong>
          {b.branchName} · {b.seatLabel}
        </strong>
        <Status
          tone={
            b.status === 'IN_USE' || b.status === 'SCHEDULED'
              ? 'success'
              : b.status === 'CANCELLED'
                ? 'error'
                : b.status === 'ENDED'
                  ? 'warning'
                  : 'neutral'
          }
        >
          {status[b.status]}
        </Status>
      </div>
      <span>{interval(b)}</span>
      <small>
        {b.passId ? '이용권 적용 · 0P' : points(b.charged) + ' 사용'}
        {showRefund && b.refunded > 0 ? ' · ' + points(b.refunded) + ' 반환' : ''}
        {b.cause ? ' · ' + causes[b.cause] : ''}
        {b.endedAt ? ' · ' + stamp(b.endedAt) + ' 종료' : ''}
      </small>
    </div>
  )
}
export function Transaction({ e }: { e: Entry }) {
  return (
    <div className="split transaction">
      <div>
        {kinds[e.kind]}
        <small>{stamp(e.at)}</small>
        <Reference label="거래 번호" value={e.id} />
      </div>
      <div className="right">
        <strong className={e.delta > 0 ? 'credit' : ''}>
          {e.delta > 0 ? '+' : ''}
          {points(e.delta)}
        </strong>
        <small>거래 후 {points(e.balance)}</small>
      </div>
    </div>
  )
}
export function PassInfo({ p }: { p: Pass }) {
  return (
    <div className="stack tight">
      <div className="split">
        <span className="pass-mark">PASS</span>
        <Status
          tone={
            p.status === 'ACTIVE'
              ? 'success'
              : p.status === 'WAITING'
                ? 'warning'
                : p.status === 'CANCELLED'
                  ? 'error'
                  : 'neutral'
          }
        >
          {p.position ? p.position + '순위 · ' : ''}
          {passStates[p.status]}
        </Status>
      </div>
      <strong className="pass-title">{passTitle(p.product)}</strong>
      <span>
        {passScope(p.product)} · {points(p.product.price)}
      </span>
      <small>
        {stamp(p.purchasedAt)} 구매{admin ? ' · ' + p.id : ''}
      </small>
      {p.startsAt && (
        <span>
          시작 {stamp(p.startsAt)} · 만료 {stamp(p.expiresAt!)}
        </span>
      )}
      {p.cancelledAt && <span>취소 {stamp(p.cancelledAt)}</span>}
      {p.status === 'WAITING' && (
        <span>
          {p.expectedStart ? '첫 이용 예정 ' + stamp(p.expectedStart) : '첫 이용 전 · 만료일 미정'}{' '}
          · 첫 이용 시작부터 한 달간 유효
        </span>
      )}
    </div>
  )
}
export function Options({ items }: { items: Record<string, string> }) {
  return (
    <>
      {Object.entries(items).map(([k, v]) => (
        <option key={k} value={k}>
          {v}
        </option>
      ))}
    </>
  )
}
