import { useEffect, useRef, useState } from 'react'
import type { PublicBranch, Review, ReviewSummary } from './contract'
import { Action, Card, Icon, Status } from './design'
import { api } from './api'
import { date } from './model'
import { Empty, useAction } from './ui'
import { mergeReviews } from './review-model'

export function Star({ filled = true }: { filled?: boolean }) {
  return (
    <Icon size="small" className="star" fill={filled ? 'currentColor' : 'none'}>
      <path d="m12 2 3 6.4 7 1-5.1 5 .99 7L12 18l-6.1 3.4 1-7-5-5 7-1z" />
    </Icon>
  )
}

export function Rating({ summary }: { summary: ReviewSummary }) {
  if (!summary) return null
  return (
    <span className="rating">
      <Star filled={!!summary.reviewCount} />
      {summary.averageRating !== null && <strong>{summary.averageRating.toFixed(1)}점</strong>}
      <span>후기 {summary.reviewCount.toLocaleString('ko-KR')}개</span>
    </span>
  )
}

function Distribution({ summary: s }: { summary: ReviewSummary }) {
  return (
    <div className="rating-stats">
      <div className="rating-total">
        <span><Star /> {s.averageRating?.toFixed(1)}</span>
        <small>5점 만점 · 후기 {s.reviewCount.toLocaleString('ko-KR')}개</small>
      </div>
      <ul aria-label="별점 분포">
        {(['5', '4', '3', '2', '1'] as const).map(score => (
          <li key={score}>
            {score}점
            <span aria-hidden="true">
              <i style={{ width: 100 * s.ratingCounts[score] / s.reviewCount + '%' }} />
            </span>
            {s.ratingCounts[score].toLocaleString('ko-KR')}개
          </li>
        ))}
      </ul>
    </div>
  )
}

function Entry({ review }: { review: Review }) {
  return (
    <article tabIndex={-1} className="review stack tight">
      <div className="split">
        <strong>{review.nickname}</strong>
        <span className="rating">
          <Star /> {review.rating}점
          <time dateTime={review.createdAt}>{date(Date.parse(review.createdAt))}</time>
        </span>
      </div>
      <p dir="auto">{review.body}</p>
      {review.keywords.length > 0 && (
        <div className="actions">
          {review.keywords.map(k => <Status key={k}>{k}</Status>)}
        </div>
      )}
    </article>
  )
}

export function Reviews({ branch, focus }: { branch: PublicBranch; focus: boolean }) {
  const { reviewSummary: summary, recentReviews } = branch
  const [page, setPage] = useState<{ items: Review[]; nextCursor: string | null }>()
  const [message, announce] = useState('')
  const title = useRef<HTMLHeadingElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const nextFocus = useRef(-1)
  const action = useAction()
  const items = page?.items ?? recentReviews
  useEffect(() => {
    if (focus) title.current?.focus()
  }, [focus])
  useEffect(() => {
    if (!page) return
    const item = list.current?.children[nextFocus.current]
    if (item instanceof HTMLElement) item.focus()
    else title.current?.focus()
  }, [page])
  const more = page ? !!page.nextCursor : summary.reviewCount > items.length
  function load() {
    const cursor = page?.nextCursor ?? undefined
    action.run(() => api('B03', { limit: 10, cursor }, branch.id), result => {
      const merged = mergeReviews(items, result.items, cursor)
      const old = new Set(items.map(r => r.id))
      nextFocus.current = merged.findIndex(r => !old.has(r.id))
      setPage({ ...result, items: merged })
      announce(`후기 ${merged.length}개를 표시했습니다.`)
    })
  }
  return (
    <Card className="stack reviews" aria-labelledby="review-title">
      <div className="split">
        <h2 id="review-title" tabIndex={-1} ref={title}>이용 후기</h2>
        <a href="#history/past">내 예약에서 후기 쓰기 ›</a>
      </div>
      {summary.reviewCount === 0 ? (
        <Empty>아직 등록된 후기가 없어요. 이용을 마친 뒤 첫 후기를 남겨 주세요.</Empty>
      ) : (
        <>
          <div className="reviews-overview">
            <Distribution summary={summary} />
            <div className="stack tight">
              <h3>많이 선택한 장점</h3>
              {summary.highlights.length ? (
                <ol>
                  {summary.highlights.slice(0, 3).map(h => (
                    <li key={h.keyword}><span>{h.keyword}</span><strong>{h.count.toLocaleString('ko-KR')}회</strong></li>
                  ))}
                </ol>
              ) : <small>아직 선택된 장점이 없어요.</small>}
            </div>
          </div>
          <h3>최근 후기</h3>
          <div className="review-list" ref={list}>
            {items.map(review => <Entry key={review.id} review={review} />)}
          </div>
          <span role="status" className="sr-only">{message}</span>
          {action.feedback}
          {more && (
            <Action busy={action.busy} disabled={action.blocked} onClick={load}>
              {action.error ? '후기 다시 불러오기' : '후기 더보기'}
            </Action>
          )}
        </>
      )}
    </Card>
  )
}
