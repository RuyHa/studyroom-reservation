import { createContext, useContext, useState, type ReactNode } from 'react'
import type { Filter, Group, Kind, State, Unit } from './contract'
import { query, requestUUID } from './api'
import { go } from './ui'

export type Filters = Filter & {
  branchId?: string
  memberId?: string
  email?: string
  q?: string
  group?: Group
  unit?: Unit
  status?: State
  kind?: Kind
  unassigned?: string
}
export const scope = ({ from, to, branchId }: Filters) => ({ from, to, branchId })
export const headings: Record<string, string> = {
  orders: '예약·반환',
  order: '예약 상세',
  stats: '지점별 통계',
  points: '포인트 사용량',
  transactions: '포인트 거래 내역',
  members: '회원 조회',
  member: '회원 상세',
}

// The root remounts every route. Keep search text and opaque cursors only in this account's
// in-memory history. The URL itself contains only shareable report parameters.
type Visit = {
  back?: string
  q?: string
  email?: string
  passStatus?: string
  sort?: string
  expanded?: string
  paging?: { key: string; cursors: string[] }
}
export type ReportHistory = Map<string, Visit>
export const HistoryContext = createContext<ReportHistory | null>(null)

function href(page: string, id: string | undefined, filters: Filters, view?: string) {
  const { q, email, memberId, ...params } = filters
  return '#' + page + '/' + (id || '_') + '/' + query({ ...params, view })
}

export function useReportNav() {
  const history = useContext(HistoryContext)!
  const hash = location.hash
  const visit = history.get(hash)
  function remember(change: Visit) {
    history.set(hash, { ...history.get(hash), ...change })
  }
  function navigate(page: string, id: string | undefined, filters: Filters, submit = false) {
    const dest = href(page, id, filters, requestUUID())
    const previous = history.get(hash)
    history.set(dest, {
      back: submit ? previous?.back : hash,
      passStatus: submit ? previous?.passStatus : undefined,
      q: filters.q,
      email: filters.email,
      sort: submit ? previous?.sort : undefined,
    })
    go(dest.slice(1))
  }
  return { visit, remember, navigate }
}

export function ReportLink({
  page,
  id,
  filters,
  children,
  className,
}: {
  page: string
  id?: string
  filters: Filters
  children: ReactNode
  className?: string
}) {
  const { navigate } = useReportNav()
  return (
    <a
      className={className}
      href={href(page, id, filters)}
      onClick={(e) => {
        if (e.button || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
        e.preventDefault()
        navigate(page, id, filters)
      }}
    >
      {children}
    </a>
  )
}

export function ReturnLink({ fallback }: { fallback?: ReactNode }) {
  const back = useReportNav().visit?.back
  if (!back) return fallback || null
  const page = back.slice(1).split('/')[0]
  return <a href={back}>‹ {page === 'orders' ? '예약 목록' : headings[page]} 돌아가기</a>
}

export function useReportSetting(key: 'sort' | 'expanded' | 'passStatus', initial: string) {
  const { visit, remember } = useReportNav()
  const [value, set] = useState(visit?.[key] ?? initial)
  return [
    value,
    (next: string) => {
      set(next)
      remember({ [key]: next })
    },
  ] as const
}
