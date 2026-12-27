import { useMemo, type ReactNode } from 'react'
import { Picker } from './design'
import type { AdminCard, Stats, Totals } from './contract'
import { points } from './model'
import { Empty, useQuery } from './ui'
import { compareBranches, pointBranches } from './report-model'
import { ReportLink, scope, useReportSetting, type Filters } from './report-nav'

const number = (value: number) => value.toLocaleString('ko-KR', { maximumFractionDigits: 2 })
const rate = (value: number | null) =>
  value === null ? '산출 불가' : (value * 100).toFixed(2) + '%'

function Sort({
  value,
  change,
  choices,
}: {
  value: string
  change: (value: string) => void
  choices: Record<string, string>
}) {
  return (
    <label className="inline-filter">
      정렬
      <Picker value={value} onChange={(e) => change(e.target.value)}>
        {Object.entries(choices).map(([key, label]) => (
          <option key={key} value={key}>
            {label}
          </option>
        ))}
      </Picker>
    </label>
  )
}

function ExpandRow({
  label,
  open,
  toggle,
  children,
  detail,
  columns,
}: {
  label: string
  open: boolean
  toggle: () => void
  children: ReactNode
  detail: ReactNode
  columns: number
}) {
  return (
    <>
      <tr className={open ? 'expanded' : undefined}>
        <th scope="row">
          <button aria-expanded={open} onClick={toggle}>
            <span aria-hidden="true">{open ? '−' : '+'}</span>
            {label}
          </button>
        </th>
        {children}
      </tr>
      {open && (
        <tr>
          <td className="comparison-detail" colSpan={columns}>
            {detail}
          </td>
        </tr>
      )}
    </>
  )
}
function Details({ s }: { s: Stats }) {
  return (
    <div className="period-row">
      <strong>
        {s.from}
        {s.from !== s.to && ' – ' + s.to}
      </strong>
      <span>
        예약 {number(s.bookings)} · 이용 {number(s.used)} · 취소 {number(s.cancelled)}
      </span>
      <span>
        점유 {number(s.usedMinutes)}분 / 제공 {number(s.availableMinutes)}분
      </span>
      <strong>{rate(s.utilization)}</strong>
    </div>
  )
}

export function StatsReport({ filters: f }: { filters: Filters }) {
  const { data, state } = useQuery('S01', {
    from: f.from!,
    to: f.to!,
    branchId: f.branchId,
    unit: f.unit || 'DAY',
  })
  const [sort, change] = useReportSetting('sort', 'bookings')
  const [expanded, toggle] = useReportSetting('expanded', '')
  const rows = useMemo(
    () =>
      compareBranches(data?.items || []).sort((a, b) => {
        const byName = a.branchName.localeCompare(b.branchName, 'ko')
        if (sort === 'name') return byName
        if (sort === 'rate') return (b.utilization ?? -1) - (a.utilization ?? -1) || byName
        if (sort === 'used') return b.used - a.used || byName
        return b.bookings - a.bookings || byName
      }),
    [data, sort],
  )
  return (
    <>
      <div className="split">
        <h2>기간 합계{data && ' · ' + rows.length + '개 지점'}</h2>
        <div className="actions report-tools">
          <ReportLink page="points" filters={scope(f)}>
            포인트 사용량 ›
          </ReportLink>
          <Sort
            value={sort}
            change={change}
            choices={{
              bookings: '예약 많은 순',
              rate: '이용률 높은 순',
              used: '이용 많은 순',
              name: '지점명 순',
            }}
          />
        </div>
      </div>
      <small>
        예약은 시작일 기준으로 취소 포함, 이용은 조기 종료 포함입니다. 이용률은 기간 전체 점유 분 ÷
        제공 분이며 휴무·중지는 제외합니다.
      </small>
      {state}
      {data && !rows.length && <Empty>선택한 기간의 지점 통계가 없습니다.</Empty>}
      {!!rows.length && (
        <table className="comparison stats-table" aria-label="지점별 기간 합계">
          <thead>
            <tr>
              <th scope="col">지점 · 상세</th>
              <th scope="col">예약</th>
              <th scope="col" className="wide">
                이용
              </th>
              <th scope="col" className="wide">
                취소
              </th>
              <th scope="col" className="wide">
                점유 / 제공 (분)
              </th>
              <th scope="col">이용률</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((s) => {
              const open = expanded === s.branchId
              const branch = { ...scope(f), branchId: s.branchId }
              return (
                <ExpandRow
                  key={s.branchId}
                  label={s.branchName}
                  open={open}
                  columns={6}
                  toggle={() => toggle(open ? '' : s.branchId)}
                  detail={
                    open && (
                      <div className="stack tight">
                        <div className="split">
                          <h3>
                            {s.branchName} ·{' '}
                            {{ DAY: '일별', WEEK: '주별', MONTH: '월별' }[f.unit || 'DAY']} 상세
                          </h3>
                          <div className="actions report-tools">
                            <ReportLink page="orders" filters={branch}>
                              예약 목록 ›
                            </ReportLink>
                            <ReportLink page="points" filters={branch}>
                              지점 포인트 ›
                            </ReportLink>
                          </div>
                        </div>
                        <div className="narrow">
                          <small>기간 합계</small>
                          <Details s={s} />
                        </div>
                        {s.periods.map((period) => (
                          <Details key={period.from} s={period} />
                        ))}
                      </div>
                    )
                  }
                >
                  <td>{number(s.bookings)}</td>
                  <td className="wide">{number(s.used)}</td>
                  <td className="wide">{number(s.cancelled)}</td>
                  <td className="wide">
                    {number(s.usedMinutes)} / {number(s.availableMinutes)}
                  </td>
                  <td>
                    <div className="rate">
                      {s.utilization !== null && (
                        <span aria-hidden="true">
                          <i style={{ width: s.utilization * 100 + '%' }} />
                        </span>
                      )}
                      {rate(s.utilization)}
                    </div>
                  </td>
                </ExpandRow>
              )
            })}
          </tbody>
        </table>
      )}
    </>
  )
}

export function Amounts({ t }: { t: Totals }) {
  return (
    <dl className="amounts">
      <div>
        <dt>예약 순사용</dt>
        <dd>{points(t.net)}</dd>
      </div>
      <div>
        <dt>예약 사용</dt>
        <dd>{points(t.booked)}</dd>
      </div>
      <div>
        <dt>예약 반환</dt>
        <dd>{points(t.returned)}</dd>
      </div>
      <div>
        <dt>포인트 충전</dt>
        <dd>{points(t.topup)}</dd>
      </div>
      <div>
        <dt>이용권 구매</dt>
        <dd>{points(t.passBought)}</dd>
      </div>
      <div>
        <dt>이용권 반환</dt>
        <dd>{points(t.passReturned)}</dd>
      </div>
    </dl>
  )
}
export function PointsReport({ filters: f, offices }: { filters: Filters; offices: AdminCard[] }) {
  const { data, state } = useQuery('S02', {
    from: f.from!,
    to: f.to!,
    branchId: f.branchId,
    memberId: f.memberId,
    group: f.group || 'BRANCH',
  })
  const byMember = f.group === 'MEMBER'
  const [sort, change] = useReportSetting('sort', 'net')
  const [expanded, toggle] = useReportSetting('expanded', '')
  const { rows, unassigned } = useMemo(() => {
    const groups = data?.groups || []
    const result = byMember
      ? { rows: [...groups], unassigned: undefined }
      : pointBranches(groups, f.branchId ? offices.filter((b) => b.id === f.branchId) : offices)
    result.rows.sort((a, b) => {
      const name = a.label.localeCompare(b.label, 'ko')
      if (sort === 'name') return name
      if (sort === 'booked' || sort === 'returned' || sort === 'passBought')
        return b[sort] - a[sort] || name
      return b.net - a.net || name
    })
    return result
  }, [data, offices, byMember, f.branchId, sort])
  return (
    <>
      <div className="split">
        <small>
          거래 발생일 기준 · 예약 순사용은 예약 사용에서 반환을 뺀 값으로 음수가 될 수 있습니다.
          <br />
          충전·이용권 비용은 별도입니다. 지점 지정 시 충전과 전 지점 이용권 등 미귀속 거래는
          제외됩니다.
        </small>
        <div className="actions report-tools">
          <ReportLink page="stats" filters={scope(f)}>
            지점 통계 ›
          </ReportLink>
          <ReportLink page="transactions" id={f.memberId} filters={scope(f)}>
            거래 내역 ›
          </ReportLink>
        </div>
      </div>
      {state}
      {data && (
        <>
          <section className="panel stack">
            <h2>기간 합계</h2>
            <Amounts t={data.total} />
          </section>
          {unassigned && (
            <section className="panel stack tight">
              <div className="split">
                <h2>미귀속 · 합계에 포함</h2>
                <ReportLink
                  page="transactions"
                  id={f.memberId}
                  filters={{ ...scope(f), unassigned: '1' }}
                >
                  미귀속 거래 ›
                </ReportLink>
              </div>
              <Amounts t={unassigned} />
            </section>
          )}
          {!data.groups.length ? (
            <Empty>조건에 맞는 거래가 없습니다.</Empty>
          ) : (
            !!rows.length && (
              <>
                <div className="split">
                  <h2>{byMember ? '회원별' : '지점별'} 비교</h2>
                  <Sort
                    value={sort}
                    change={change}
                    choices={{
                      net: '순사용 많은 순',
                      booked: '예약 사용 많은 순',
                      returned: '예약 반환 많은 순',
                      passBought: '이용권 구매 많은 순',
                      name: byMember ? '이메일 순' : '지점명 순',
                    }}
                  />
                </div>
                <table className="comparison point-table" aria-label="포인트 사용량 비교">
                  <thead>
                    <tr>
                      <th scope="col">{byMember ? '회원' : '지점'} · 상세</th>
                      <th className="wide" scope="col">
                        예약 사용
                      </th>
                      <th className="wide" scope="col">
                        예약 반환
                      </th>
                      <th scope="col">예약 순사용</th>
                      <th className="wide" scope="col">
                        이용권 구매
                      </th>
                      <th className="wide" scope="col">
                        이용권 반환
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((g) => {
                      const key = (g.memberId || g.branchId)!
                      const open = expanded === key
                      const filters = { ...scope(f), branchId: g.branchId || f.branchId }
                      return (
                        <ExpandRow
                          label={g.label}
                          key={key}
                          open={open}
                          toggle={() => toggle(open ? '' : key)}
                          columns={6}
                          detail={
                            open && (
                              <div className="stack tight">
                                <Amounts t={g} />
                                <div className="actions report-tools">
                                  <ReportLink
                                    page="transactions"
                                    id={g.memberId || f.memberId}
                                    filters={filters}
                                  >
                                    거래 내역 ›
                                  </ReportLink>
                                  {g.memberId ? (
                                    <ReportLink page="member" id={g.memberId} filters={filters}>
                                      회원 상세 ›
                                    </ReportLink>
                                  ) : (
                                    <ReportLink page="stats" filters={filters}>
                                      지점 통계 ›
                                    </ReportLink>
                                  )}
                                </div>
                              </div>
                            )
                          }
                        >
                          <td className="wide">{points(g.booked)}</td>
                          <td className="wide">{points(g.returned)}</td>
                          <td>
                            <strong>{points(g.net)}</strong>
                          </td>
                          <td className="wide">{points(g.passBought)}</td>
                          <td className="wide">{points(g.passReturned)}</td>
                        </ExpandRow>
                      )
                    })}
                  </tbody>
                </table>
              </>
            )
          )}
        </>
      )}
    </>
  )
}
