import { Action, BookingAction, Card, Icon, Picker, TextInput, Type } from './design'
import { useEffect, useState } from 'react'
import { Empty, usePage, useQuery } from './ui'
import { hours, weekdays, tradingStatus, date, weekday, guideText, locationText } from './model'
import { now } from './api'
import type { Photo } from './contract'
import { Rating, Reviews } from './reviews'
import { BranchLocation } from './branch-location'
import { Benefits } from './benefits'

function Image({ p, alt, lazy = false }: { p?: Photo | null; alt: string; lazy?: boolean }) {
  const [failed, set] = useState(false)
  return !p || failed ? (
    <span className="placeholder">{failed ? '사진을 불러오지 못했습니다' : '사진 준비 중'}</span>
  ) : (
    <img
      loading={lazy ? 'lazy' : 'eager'}
      src={new URL(p.url, location.origin).pathname}
      alt={alt}
      onError={() => set(true)}
    />
  )
}
function TradingState({
  open,
  opens,
  time,
}: {
  open: boolean
  opens?: string | null
  time: number
}) {
  return <span className={'flag' + (open ? ' open' : '')}>{tradingStatus(open, opens, time)}</span>
}
export function Discover() {
  const time = now()
  const [position, locate] = useState<{ lat: number; lng: number }>()
  const [region, filter] = useState('')
  const [q, search] = useState('')
  const [name, set] = useState('')
  const { data, state, pager } = usePage('B01', { region, q, ...position })
  const [regions, remember] = useState<string[]>([])
  useEffect(() => {
    if (data) remember(data.regions)
  }, [data])
  useEffect(() => {
    navigator.geolocation?.getCurrentPosition(
      (p) => locate({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => {},
      { timeout: 6000, maximumAge: 600000 },
    )
  }, [])
  return (
    <>
      <section className="stack discover">
        <h1 className="sr-only">지점 찾기</h1>
        <form
          className="searchbar"
          role="search"
          onSubmit={(e) => {
            e.preventDefault()
            search(name.trim())
          }}
        >
          <label className="region">
            <span className="sr-only">지역</span>
            <Picker aria-label="지역" value={region} onChange={(e) => filter(e.target.value)}>
              <option value="">전체 지역</option>
              {regions.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </Picker>
          </label>
          <label>
            <span className="sr-only">지점명</span>
            <TextInput
              aria-label="지점명"
              type="search"
              placeholder="지점명 검색"
              value={name}
              onChange={(e) => {
                set(e.target.value)
                if (!e.target.value) search('')
              }}
            />
          </label>
          <Action variant="primary" type="submit" aria-label="검색">
            <Icon size="small">
              <circle cx="10" cy="10" r="7" />
              <path d="m15 15 6 6" />
            </Icon>
            <span>검색</span>
          </Action>
        </form>
        <Benefits />
        {state}
        {data && !data.items.length && (
          <Empty>
            검색 결과가 없습니다.{' '}
            <button
              onClick={() => {
                filter('')
                set('')
                search('')
              }}
            >
              검색 초기화
            </button>
          </Empty>
        )}
        <div className="cards">
          {data?.items.map((b, i) => (
            <a className="branch" href={'#branch/' + b.id} key={b.id}>
              <div className="photo">
                <Image key={b.cover?.id} p={b.cover} alt={b.name + ' 내부'} lazy={i >= 4} />
              </div>
              <div className="body">
                <div className="split">
                  <div className="branch-summary">
                    <h2>{b.name}</h2>
                    <TradingState open={b.openNow} opens={b.todayOpen} time={time} />
                  </div>
                  <Rating summary={b.reviewSummary} />
                </div>
                <small className="address">
                  {locationText(b)}
                  {b.distanceM != null && <b>{(b.distanceM / 1000).toFixed(1)} km</b>}
                </small>
              </div>
            </a>
          ))}
        </div>
        {pager}
      </section>
    </>
  )
}
export function Detail({ id, focusReviews }: { id: string; focusReviews: boolean }) {
  const { data: b, state } = useQuery('B02', undefined, id)
  const [index, select] = useState(0)
  const t = now()
  const today = b?.week.find((h) => h.weekday === weekday(t) + 1)
  const closed = b?.closedDates.includes(date(t))
  const opens = closed ? null : today?.open
  return (
    <>
      <a className="back" href="#home">
        ‹ 지점 찾기
      </a>
      {state}
      {b && (
        <div className="columns detail">
          <div className="stack">
            <div className="photo gallery" aria-live="polite">
              <Image key={index} p={b.photos[index]} alt={b.name + ' 사진 ' + (index + 1)} />
            </div>
            {b.photos.length > 0 && (
              <div className="thumbs" role="group" aria-label="사진 선택">
                {b.photos.map((p, i) => (
                  <Action
                    aria-label={i + 1 + '번 사진 보기'}
                    key={p.id}
                    selected={index === i}
                    onClick={() => select(i)}
                  >
                    <Image p={p} alt={i + 1 + '번 사진 보기'} />
                  </Action>
                ))}
              </div>
            )}
          </div>
          <aside className="stack branch-info">
            <div className="split">
              <Type as="h1" scale="display">
                {b.name}
              </Type>
              <TradingState open={b.openNow} opens={opens} time={t} />
            </div>
            {b.reviewSummary && (
              <Action
                className="review-jump"
                onClick={() => document.getElementById('review-title')?.focus()}
              >
                <Rating summary={b.reviewSummary} />
                <span>후기 보기 ↓</span>
              </Action>
            )}
            <p>{locationText(b)}</p>
            {today && (
              <div className="split line">
                <span>오늘 영업시간</span>
                <strong>{closed ? '임시 휴무' : hours(today)}</strong>
              </div>
            )}
            <h2>예약 정책</h2>
            <p>{b.policy}</p>
            <BookingAction>
              <a className="button large primary" href={'#reserve/' + b.id}>
                예약하기
              </a>
            </BookingAction>
          </aside>
          <div className="stack facilities">
            <h2>시설과 이용 안내</h2>
            {b.facilities.length > 0 && <p>{b.facilities.join(' · ')}</p>}
            <p>{guideText(b.guide)}</p>
            <h2>위치</h2>
            <BranchLocation name={b.name} address={locationText(b)} lat={b.lat} lng={b.lng} />
          </div>
          <Card className="stack hours">
            <h2>요일별 영업시간</h2>
            <div>
              {b.week.map((h) => (
                <div className="split line" key={h.weekday}>
                  <span>{weekdays[h.weekday - 1]}요일</span>
                  {hours(h)}
                </div>
              ))}
            </div>
            {!!b.closedDates.length && <p>임시 휴무 · {b.closedDates.join(', ')}</p>}
          </Card>
        </div>
      )}
      {b?.reviewSummary && <Reviews key={id} branch={b} focus={focusReviews} />}
    </>
  )
}
