import { Action, Card, Status, TextInput, Type } from './design'
import { Reports, Mail } from './reports'
import { HistoryContext, type ReportHistory } from './report-nav'
import { Order } from './order'
import { BranchAdmin, Info } from './office'
import { useState } from 'react'
import { usePage, Empty } from './ui'

export default function Admin({
  page,
  id,
  tab,
  reportHistory,
}: {
  page: string
  id: string
  tab: string
  reportHistory: ReportHistory
}) {
  const current =
    (
      {
        office: 'home',
        new: 'home',
        order: 'orders',
        member: 'members',
        transactions: 'points',
      } as Record<string, string>
    )[page] || page
  return (
    <HistoryContext.Provider value={reportHistory}>
      <nav className="tabs admin-menu" aria-label="관리자 메뉴">
        {Object.entries({
          home: '지점 관리',
          orders: '예약·반환',
          stats: '지점 통계',
          points: '포인트 사용량',
          members: '회원 조회',
          mail: '메일 실패',
        }).map(([k, v]) => (
          <a
            key={k}
            aria-current={current === k ? 'page' : undefined}
            className={current === k ? 'current' : ''}
            href={'#' + k}
          >
            {v}
          </a>
        ))}
      </nav>
      {page === 'office' ? (
        <BranchAdmin id={id} tab={tab} />
      ) : page === 'new' ? (
        <Info />
      ) : page === 'order' ? (
        <Order tab={tab} id={id} closure={tab === 'closure'} />
      ) : page === 'mail' ? (
        <Mail />
      ) : ['orders', 'stats', 'points', 'members', 'member', 'transactions'].includes(page) ? (
        <Reports page={page} id={id} tab={tab} />
      ) : (
        <Offices />
      )}
    </HistoryContext.Provider>
  )
}
function Offices() {
  const [q, set] = useState('')
  const { data, state, pager } = usePage('G01', { q })
  return (
    <>
      <div className="split">
        <Type as="h1" scale="display">
          지점 관리
        </Type>
        <a className="button" href="#new">
          지점 추가
        </a>
      </div>
      <form
        className="office-search"
        role="search"
        onSubmit={(e) => {
          e.preventDefault()
          set(String(new FormData(e.currentTarget).get('q')).trim())
        }}
      >
        <label>
          지점명
          <TextInput type="search" name="q" placeholder="지점명 검색" />
        </label>
        <Action variant="primary" type="submit">
          검색
        </Action>
      </form>
      {state}
      {data && !data.items.length && <Empty>검색 결과가 없습니다.</Empty>}
      {!!data?.items.length && (
        <Card as="div" className="rows offices">
          {data?.items.map((b) => (
            <a href={'#office/' + b.id} key={b.id} className="split">
              <strong>{b.name}</strong>
              <span className="actions">
                {b.region}
                <Status tone={b.published ? 'success' : 'neutral'}>
                  {b.published ? '공개' : '비공개'}
                </Status>
                {b.openNow ? '영업 중' : '영업 종료'} ›
              </span>
            </a>
          ))}
        </Card>
      )}
      {pager}
    </>
  )
}
