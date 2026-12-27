import { Action, Picker, TextInput } from './design'
import { useMemo, useState } from 'react'
import type { AdminCard, AdminEntry, MailFailure } from './contract'
import { collect, now } from './api'
import { date, day, kinds, points, stamp, status } from './model'
import {
  BookingInfo,
  Empty,
  notify,
  Options,
  Transaction,
  useAction,
  useLoad,
  usePage,
  useQuery,
} from './ui'

import { headings, ReportLink, ReturnLink, scope, useReportNav, type Filters } from './report-nav'
import { Member } from './member-report'
import { PointsReport, StatsReport } from './comparisons'
import './reports.css'

function usePosition() {
  const { visit, remember } = useReportNav()
  return {
    initial: visit?.paging,
    save: (paging?: NonNullable<typeof visit>['paging']) => remember({ paging }),
  }
}

function SelectedMember({ id, clear }: { id: string; clear?: () => void }) {
  const { data, state } = useQuery('S05', {}, id)
  return (
    <div className="actions">
      {state}
      {data && <strong>선택 회원 · {data.email}</strong>}
      {clear && <Action onClick={clear}>선택 해제</Action>}
    </div>
  )
}

export function Reports({ page, id, tab }: { page: string; id: string; tab: string }) {
  const { visit, navigate } = useReportNav()
  const period = page === 'stats' || page === 'points'
  const memberId = id && id !== '_' ? id : undefined
  const params = new URLSearchParams(tab)
  const filters: Filters = {
    ...Object.fromEntries(
      ['status', 'group', 'kind', 'unit', 'unassigned'].map((k) => [k, params.get(k) || undefined]),
    ),
    q: visit?.q,
    email: visit?.email,
    from: params.get('from') || (period ? date(now() - 6 * day) : undefined),
    to: params.get('to') || (period ? date(now()) : undefined),
    branchId: params.get('branchId') || undefined,
    memberId,
  }
  const [error, warn] = useState('')
  const [email, type] = useState('')
  const [selected, choose] = useState(memberId)
  const offices = useLoad('offices', (s) => collect('G01', { limit: 100 }, '', s))
  const search = page === 'points' || page === 'transactions'
  const showMember = page === 'member'
  if (showMember && !memberId)
    return (
      <>
        <h1>회원 상세</h1>
        <a href="#members">회원 목록에서 회원을 선택하세요 ›</a>
      </>
    )
  return (
    <>
      <div className="split">
        <h1>{headings[page]}</h1>
        <ReturnLink
          fallback={
            showMember && (
              <ReportLink page="members" filters={scope(filters)}>
                ‹ 회원 목록
              </ReportLink>
            )
          }
        />
      </div>
      <form
        className="panel stack filters"
        onSubmit={(e) => {
          e.preventDefault()
          const form = new FormData(e.currentTarget)
          const data = Object.fromEntries(
            [...form].map(([k, v]) => [k, String(v).trim() || undefined]),
          ) as Filters
          if (data.branchId === '_unassigned') {
            data.branchId = undefined
            data.unassigned = '1'
          }
          if (!!data.from !== !!data.to) return warn('시작일과 종료일을 함께 지정하세요.')
          if (data.from && data.to) {
            const boundary = new Date(data.from)
            boundary.setUTCFullYear(boundary.getUTCFullYear() + 1)
            if (data.from > data.to || new Date(data.to) >= boundary)
              return warn('시작일 이후 최대 1년 이내로 기간을 지정하세요.')
          }
          if (search && email && !selected) return warn('검색 결과에서 회원을 선택하세요.')
          warn('')
          navigate(page, showMember || page === 'orders' ? memberId : selected, data, true)
        }}
      >
        <div className="fields">
          <label>
            시작일
            <TextInput name="from" type="date" required={period} defaultValue={filters.from} />
          </label>
          <label>
            종료일
            <TextInput name="to" type="date" required={period} defaultValue={filters.to} />
          </label>
          <label>
            지점
            <Picker
              name="branchId"
              key={offices.data ? 'loaded' : 'loading'}
              defaultValue={filters.unassigned ? '_unassigned' : filters.branchId}
              disabled={!offices.data}
            >
              <option value="">전체 지점</option>
              {page === 'transactions' && <option value="_unassigned">미귀속만</option>}
              {offices.data?.items.map((b) => (
                <option value={b.id} key={b.id}>
                  {b.name}
                </option>
              ))}
            </Picker>
          </label>
          {page === 'orders' && (
            <>
              <label>
                상태
                <Picker name="status" defaultValue={filters.status}>
                  <option value="">전체 상태</option>
                  <Options items={status} />
                </Picker>
              </label>
              <label>
                회원·좌석
                <TextInput
                  name="q"
                  type="search"
                  defaultValue={filters.q}
                  placeholder="이메일 또는 좌석명"
                />
              </label>
            </>
          )}
          {page === 'stats' && (
            <label>
              상세 단위
              <Picker name="unit" defaultValue={filters.unit}>
                <option value="DAY">일</option>
                <option value="WEEK">주 (월요일 시작)</option>
                <option value="MONTH">월</option>
              </Picker>
            </label>
          )}
          {page === 'points' && (
            <label>
              집계 기준
              <Picker name="group" defaultValue={filters.group}>
                <option value="BRANCH">지점별</option>
                <option value="MEMBER">회원별</option>
              </Picker>
            </label>
          )}
          {page === 'members' && (
            <label>
              이메일
              <TextInput
                name="email"
                type="search"
                defaultValue={filters.email}
                placeholder="이메일 일부 또는 전체"
              />
            </label>
          )}
          {page === 'transactions' && (
            <label>
              거래 유형
              <Picker name="kind" defaultValue={filters.kind}>
                <option value="">전체</option>
                <Options items={kinds} />
              </Picker>
            </label>
          )}
          {search && (
            <label>
              회원 검색
              <TextInput
                type="search"
                placeholder="이메일 입력"
                value={email}
                onChange={(e) => {
                  type(e.target.value)
                  choose(undefined)
                }}
              />
            </label>
          )}
          <Action
            variant="primary"
            type="submit"
            disabled={!offices.data || (search && !!email && !selected)}
          >
            조회
          </Action>
        </div>
        {offices.state}
        {search && email.trim() && (
          <Lookup email={email.trim()} choose={choose} selected={selected} />
        )}
        {(search || page === 'orders') && selected && !email && (
          <SelectedMember id={selected} clear={search ? () => choose(undefined) : undefined} />
        )}
        {error && (
          <p role="alert" className="problem">
            {error}
          </p>
        )}
        {filters.memberId && !showMember && !email && selected === memberId && (
          <div className="actions report-tools">
            <ReportLink page="member" id={filters.memberId} filters={scope(filters)}>
              회원 상세 ›
            </ReportLink>
            {page === 'orders' && (
              <ReportLink
                page="orders"
                filters={{ ...scope(filters), status: filters.status, q: filters.q }}
              >
                전체 회원 예약 ›
              </ReportLink>
            )}
          </div>
        )}
      </form>
      {search && (email || selected !== memberId) && (
        <p role="status" className="notice">
          {email && !selected ? '조회할 회원을 선택하세요.' : '변경한 조건으로 조회해 주세요.'}
        </p>
      )}
      {!error &&
        !(search && (email || selected !== memberId)) &&
        (page === 'orders' ? (
          <Orders filters={filters} />
        ) : page === 'stats' ? (
          <StatsReport filters={filters} />
        ) : page === 'points' ? (
          <PointsReport filters={filters} offices={offices.data?.items || []} />
        ) : page === 'transactions' ? (
          <Ledger filters={filters} offices={offices.data?.items || []} />
        ) : showMember ? (
          <Member filters={filters} />
        ) : (
          <Members filters={filters} />
        ))}
    </>
  )
}

function Lookup({
  email,
  choose,
  selected,
}: {
  email: string
  choose: (id: string) => void
  selected?: string
}) {
  const { data, state, pager } = usePage('S04', { email })
  return (
    <>
      {state}
      {data && !data.items.length && <Empty>일치하는 회원이 없습니다.</Empty>}
      <div className="actions">
        {data?.items.map((m) => (
          <button
            key={m.memberId}
            type="button"
            aria-pressed={selected === m.memberId}
            onClick={() => choose(m.memberId)}
          >
            {m.email}
          </button>
        ))}
      </div>
      {pager}
    </>
  )
}
function Orders({ filters: f }: { filters: Filters }) {
  const { data, state, pager } = usePage(
    'M01',
    {
      ...scope(f),
      memberId: f.memberId,
      q: f.q,
      status: f.status,
    },
    '',
    usePosition(),
  )
  return (
    <>
      <small>
        예약 시작일 기준 · 예약을 선택하면 이동, 반환 및 처리 이력을 확인할 수 있습니다.
      </small>
      {state}
      {data && !data.items.length && <Empty>조건에 맞는 예약이 없습니다.</Empty>}
      {!!data?.items.length && (
        <div className="panel order-list">
          <div className="order-row" aria-hidden="true">
            <span>지점 · 좌석 / 이용 시간 / 상태</span>
            <span>회원 / 예약번호</span>
            <span>관리</span>
          </div>
          {data.items.map((b) => (
            <ReportLink className="order-row" key={b.id} page="order" id={b.id} filters={scope(f)}>
              <BookingInfo b={b} />
              <small>
                {b.email}
                <br />
                {b.id}
              </small>
              <span>예약 상세 ›</span>
            </ReportLink>
          ))}
        </div>
      )}
      {pager}
    </>
  )
}
type LedgerProps = { filters: Filters; offices: AdminCard[] }
function Ledger(props: LedgerProps) {
  const f = props.filters
  return (
    <>
      <div className="split">
        <small>거래 발생일 기준 · 지점을 지정하면 충전과 전 지점 이용권 거래가 제외됩니다.</small>
        {f.from && (
          <ReportLink page="points" id={f.memberId} filters={scope(f)}>
            포인트 사용량 ›
          </ReportLink>
        )}
      </div>
      {f.unassigned ? <Unassigned {...props} /> : <LedgerPage {...props} />}
    </>
  )
}
function LedgerPage({ filters: f, offices }: LedgerProps) {
  const { data, state, pager } = usePage(
    'S03',
    {
      ...scope(f),
      memberId: f.memberId,
      kind: f.kind,
    },
    '',
    usePosition(),
  )
  return (
    <>
      {state}
      {data && <Entries filters={f} offices={offices} entries={data.items} />}
      {pager}
    </>
  )
}

// S03 with no branch includes every branch, so a single cursor would miss unassigned entries.
function Unassigned({ filters: f, offices }: LedgerProps) {
  const { data, state } = useLoad('unassigned', (signal) =>
    collect(
      'S03',
      { from: f.from, to: f.to, memberId: f.memberId, kind: f.kind, limit: 100 },
      '',
      signal,
    ),
  )
  return (
    <>
      {state}
      {data && (
        <Entries
          filters={f}
          offices={offices}
          entries={data.items.filter((e) => e.branchId === null)}
        />
      )}
    </>
  )
}

function Entries({ filters: f, offices, entries }: LedgerProps & { entries: AdminEntry[] }) {
  const names = useMemo(() => new Map(offices.map((b) => [b.id, b.name])), [offices])
  if (!entries.length) return <Empty>조건에 맞는 거래가 없습니다.</Empty>
  return (
    <div className="panel rows ledger">
      {entries.map((e) => (
        <div key={e.id}>
          <div className="split">
            <ReportLink page="member" id={e.memberId} filters={scope(f)}>
              {e.email} ›
            </ReportLink>
            <small>{e.branchId ? names.get(e.branchId) || e.branchId : '미귀속'}</small>
          </div>
          <Transaction e={e} />
          {e.passId && <small>이용권 번호 {e.passId}</small>}
          {e.bookingId && (
            <ReportLink page="order" id={e.bookingId} filters={scope(f)}>
              관련 예약 ›
            </ReportLink>
          )}
        </div>
      ))}
    </div>
  )
}
function Members({ filters: f }: { filters: Filters }) {
  const { data, state, pager } = usePage('S04', { ...scope(f), email: f.email }, '', usePosition())
  return (
    <>
      {state}
      <small>이메일 일부로도 검색할 수 있습니다. 예약은 시작일, 포인트는 거래일 기준입니다.</small>
      {data && !data.items.length && <Empty>검색 결과가 없습니다.</Empty>}
      {data && !!data.items.length && (
        <div className="panel rows">
          {data.items.map((m) => (
            <ReportLink
              key={m.memberId}
              className="split"
              page="member"
              id={m.memberId}
              filters={scope(f)}
            >
              {m.email} ›
              <small>
                예약 {m.bookings} · 이용 {m.used} · 사용 {points(m.spent)} · 반환{' '}
                {points(m.returned)}
              </small>
            </ReportLink>
          ))}
        </div>
      )}
      {pager}
    </>
  )
}
export function Mail() {
  const { data, state, pager, refresh } = usePage('N01', {})
  return (
    <>
      <h1>메일 발송 실패</h1>
      <p>최종 실패한 예약 알림만 다시 접수할 수 있습니다. 계정 링크는 본인이 재요청해야 합니다.</p>
      {state}
      {data && !data.items.length && <Empty>최종 실패한 메일이 없습니다.</Empty>}
      {data?.items.map((m) => (
        <MailRow m={m} key={m.id} refresh={refresh} />
      ))}
      {pager}
    </>
  )
}
function MailRow({ m, refresh }: { m: MailFailure; refresh: () => void }) {
  const a = useAction()
  return (
    <section className="panel stack">
      <div className="split">
        <div>
          <strong>
            {{ BOOKING: '예약 알림', VERIFY: '이메일 인증', RESET: '비밀번호 재설정' }[m.kind]}
          </strong>
          <small>
            {stamp(m.failedAt)} · {m.attempts}회 시도 · {m.id}
          </small>
        </div>
        {m.kind === 'BOOKING' && m.resendable && (
          <button
            disabled={a.blocked}
            onClick={() =>
              a.submit('N02', { rev: m.rev }, m.id, () => {
                notify('재발송을 접수했습니다. 전달 결과는 별도로 확인하세요.')
                refresh()
              })
            }
          >
            재발송 접수
          </button>
        )}
      </div>
      {a.feedback}
    </section>
  )
}
