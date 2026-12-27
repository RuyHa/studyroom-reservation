import { useEffect, useRef, useState } from 'react'
import { Icon } from './design'
import pass from './assets/pass.webp'
import wallet from './assets/wallet.webp'

const slides = [
  {
    name: '이용권',
    title: '무제한 이용권',
    detail: '첫 이용부터 한 달',
    action: '이용권 보기',
    href: '#products',
    art: pass,
  },
  {
    name: '포인트 충전',
    title: '포인트 충전',
    detail: '예약에 필요한 만큼',
    action: '충전하기',
    href: '#topup',
    art: wallet,
  },
]
const reducedMotion = '(prefers-reduced-motion: reduce)'

export function Benefits() {
  const [index, select] = useState(0)
  const [paused, pause] = useState(() => matchMedia(reducedMotion).matches)
  const [hover, setHover] = useState(false)
  const start = useRef<{ x: number; y: number; id: number }>()
  const swiped = useRef(false)
  const current = slides[index]
  const next = 1 - index

  useEffect(() => {
    const media = matchMedia(reducedMotion)
    const stop = () => {
      if (media.matches) pause(true)
    }
    media.addEventListener('change', stop)
    return () => media.removeEventListener('change', stop)
  }, [])

  useEffect(() => {
    if (paused || hover) return
    const id = window.setInterval(() => {
      if (!document.hidden && !start.current) select((i) => 1 - i)
    }, 7000)
    return () => window.clearInterval(id)
  }, [paused, hover])

  function choose(i: number) {
    pause(true)
    select(i)
  }

  return (
    <section
      className={'benefits ' + (index === 0 ? 'pass-offer' : 'point-offer')}
      aria-label="이용권과 포인트"
      aria-roledescription="회전 배너"
      onKeyDown={(e) => {
        if (e.altKey || e.ctrlKey || e.metaKey || !['ArrowLeft', 'ArrowRight'].includes(e.key))
          return
        e.preventDefault()
        choose(next)
        if (e.target instanceof HTMLElement && e.target.closest('.offer-switch')) {
          e.currentTarget.querySelectorAll<HTMLButtonElement>('.offer-switch button')[next].focus()
        }
      }}
    >
      <a
        className="offer-link"
        href={current.href}
        draggable={false}
        onFocus={() => pause(true)}
        onPointerEnter={(e) => {
          if (e.pointerType === 'mouse') setHover(true)
        }}
        onPointerLeave={() => setHover(false)}
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return
          // Hold this destination through pointerup and the browser's synthesized click.
          pause(true)
          swiped.current = false
          start.current = { x: e.clientX, y: e.clientY, id: e.pointerId }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerUp={(e) => {
          const from = start.current
          if (!from || from.id !== e.pointerId) return
          start.current = undefined
          const distance = Math.abs(e.clientX - from.x)
          if (distance >= 32 && distance > Math.abs(e.clientY - from.y)) {
            swiped.current = true
            choose(next)
          }
        }}
        onLostPointerCapture={() => {
          start.current = undefined
        }}
        onClick={(e) => {
          if (swiped.current && e.detail !== 0) e.preventDefault()
          swiped.current = false
        }}
      >
        <span className="offer-copy" aria-live={paused ? 'polite' : 'off'} aria-atomic="true">
          <span>{current.detail}</span>
          <strong>{current.title}</strong>
          <span className="offer-action">
            {current.action}
            <Icon size="small">
              <path d="M4 12h16m-6-6 6 6-6 6" />
            </Icon>
          </span>
        </span>
        <span className="offer-art" aria-hidden="true">
          {slides.map((item, i) => (
            <img
              key={item.href}
              src={item.art}
              width="900"
              height="600"
              alt=""
              draggable={false}
              className={i === index ? 'shown' : ''}
            />
          ))}
        </span>
      </a>
      <div className="offer-controls">
        <div role="group" aria-label="배너 선택" className="offer-switch">
          {slides.map((item, i) => (
            <button
              key={item.href}
              type="button"
              aria-current={index === i ? 'true' : undefined}
              onFocus={() => pause(true)}
              onClick={() => choose(i)}
            >
              {item.name}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="offer-play"
          aria-label={paused ? '자동 전환 시작' : '자동 전환 정지'}
          onClick={() => pause(!paused)}
        >
          <Icon size="small" fill="currentColor" stroke="none">
            <path d={paused ? 'M6 3l14 9-14 9z' : 'M5 4h5v16H5zM14 4h5v16h-5z'} />
          </Icon>
        </button>
      </div>
    </section>
  )
}
