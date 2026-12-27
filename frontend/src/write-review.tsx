import { useState } from 'react'
import type { MemberBooking } from './contract'
import { Action, Card } from './design'
import { interval } from './model'
import { canReview, reviewIssues } from './review-model'
import { Star } from './reviews'
import { go, notify, useAction, useQuery } from './ui'

export default function WriteReview({ id }: { id: string }) {
  const { data, state } = useQuery('R05', undefined, id)
  return (
    <Card className="stack narrow">
      <h1>후기 쓰기</h1>
      {state}
      {data && (canReview(data) ? <Editor booking={data} /> : (
        <p role="status" className="notice">
          {data.reviewStatus === 'WRITTEN' ? '이미 후기를 작성한 예약입니다.' : '이용을 완료한 예약만 후기를 남길 수 있어요.'}
        </p>
      ))}
      <a href="#history/past">완료·취소 내역 보기 ›</a>
    </Card>
  )
}

function Editor({ booking }: { booking: MemberBooking }) {
  const { data, state, refresh } = useQuery('B02', undefined, booking.branchId)
  const [rating, rate] = useState(0)
  const [keywords, choose] = useState<string[]>([])
  const [body, edit] = useState('')
  const [attempted, mark] = useState(false)
  const action = useAction()
  const options = data?.reviewKeywords || []
  const issues = reviewIssues({ rating, keywords, body }, options)
  const bodyError = issues.body && (attempted || issues.length > 1000)
  const code = action.error?.info.code
  const denied = code === 'REVIEW_ALREADY_EXISTS' || code === 'REVIEW_NOT_ELIGIBLE' ||
    [401,403,404].includes(action.error?.status || 0)
  const locked = action.blocked || denied
  return (
    <>
      <div>
        <strong>{booking.branchName} · {booking.seatLabel}</strong>
        <small>{interval(booking)}</small>
      </div>
      {state}
      {data && (
        <form className="stack" noValidate onSubmit={e => {
          e.preventDefault()
          if (locked) return
          mark(true)
          if (issues.rating || issues.keywords || issues.body) {
            e.currentTarget.querySelector<HTMLElement>(issues.rating ? 'input' : issues.keywords ? '.choices button' : 'textarea')?.focus()
            return
          }
          action.submit('R07', { rating, keywords, body: body.trim() }, booking.id, () => {
            notify('후기를 등록했습니다.')
            go('branch/' + booking.branchId + '/reviews', true)
          })
        }}>
          <fieldset disabled={locked} className="score">
            <legend>이용 경험은 어땠나요? (필수)</legend>
            <div>
              {[1,2,3,4,5].map(value => (
                <label key={value} className={value <= rating ? 'lit' : ''}>
                  <input className="sr-only" type="radio" name="rating" required
                    value={value} checked={rating === value} onChange={() => rate(value)}
                    aria-describedby={attempted && issues.rating ? 'score-error' : undefined} />
                  <Star filled={value <= rating} />
                  <span>{value}점</span>
                </label>
              ))}
            </div>
            {attempted && issues.rating && <small className="field-error" role="alert" id="score-error">별점 1~5점 중 하나를 선택해 주세요.</small>}
          </fieldset>
          <fieldset disabled={locked}>
            <legend>어떤 점이 좋았나요? (선택)</legend>
            <small role="status">최대 3개 · {keywords.length}개 선택</small>
            <div className="actions choices">
              {options.map(k => {
                const selected = keywords.includes(k)
                return (
                  <Action key={k} selected={selected} disabled={!selected && keywords.length >= 3}
                    onClick={() => choose(selected ? keywords.filter(v => v !== k) : [...keywords,k])}>
                    {k}
                  </Action>
                )
              })}
            </div>
          </fieldset>
          <label>
            이용 후기 (필수)
            <textarea
              required disabled={locked} value={body}
              placeholder="공부할 때 좋았던 점이나 아쉬웠던 점을 알려 주세요."
              aria-invalid={bodyError}
              aria-describedby={bodyError ? 'body-help body-error' : 'body-help'}
              onChange={e => edit(e.target.value)}
            />
            <small id="body-help">
              {issues.length.toLocaleString('ko-KR')} / 1,000자 · 앞뒤 공백 제외
            </small>
            {bodyError && (
              <small id="body-error" className="field-error" role="alert">후기는 1~1,000자로 작성해 주세요.</small>
            )}
          </label>
          <small>예약당 한 번만 등록할 수 있어요. 별명과 함께 공개되니 개인정보는 적지 마세요.</small>
          {action.feedback}
          {denied ? (
            <a href={'#booking/' + booking.id}>예약 상태 다시 확인 ›</a>
          ) : (
            <>
              {(action.error?.status === 422 || issues.keywords) && (
                <Action onClick={() => { choose([]); action.clear(); refresh() }}>장점 목록 다시 불러오기</Action>
              )}
              <Action large variant="primary" type="submit" busy={action.busy} disabled={locked}>후기 등록</Action>
            </>
          )}
        </form>
      )}
    </>
  )
}
