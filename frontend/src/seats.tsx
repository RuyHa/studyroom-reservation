import { Action, Icon, Picker } from './design'
import { useMemo, useRef, useState, type PointerEvent } from 'react'
import type { Availability, Feature, SeatInput } from './contract'
import { availability, features } from './model'

type Tile = SeatInput & { availability?: Availability; matches?: boolean }
export const featureList = Object.keys(features) as Feature[]
function SymbolIcon({ feature }: { feature: Feature }) {
  const paths = {
    LAPTOP: 'M4 5h16v11H4zM2 19h20',
    PARTITION: 'M3 20V4h18v16M12 4v16M3 15h18',
    GROUP: 'M7 8h10v8H7zM3 9v6m18-6v6M10 4h4m-4 16h4',
  }
  return (
    <Icon size="small">
      <path d={paths[feature]} />
    </Icon>
  )
}
// Enlarge the canvas for close neighbours without changing their normalized coordinates.
function mapSize(items: Tile[]) {
  let width = 12
  let height = 0
  for (const [i, a] of items.entries()) {
    for (let j = 0; j < i; j++) {
      const dx = Math.abs(a.x - items[j].x)
      const dy = Math.abs(a.y - items[j].y)
      if (dx > dy) width = Math.max(width, 4 / dx)
      else if (dy) height = Math.max(height, 4 / dy)
    }
  }
  const inset = items.some((s) => Math.min(s.x, 1 - s.x) * width < 1.5) ? 2 : 0.5
  return {
    minWidth: width + 2 * inset + 'rem',
    paddingInline: inset + 'rem',
    minHeight: height + 'rem',
  }
}

export function Seats({
  items,
  index,
  select,
  move,
  conflict,
}: {
  items: Tile[]
  index: number
  select: (i: number) => void
  move?: (i: number, x: number, y: number) => void
  conflict?: boolean
}) {
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<number>()
  const [fixedSize, freeze] = useState<ReturnType<typeof mapSize>>()
  const extent = useMemo(() => fixedSize ?? mapSize(items), [fixedSize, items])
  function position(e: PointerEvent) {
    const box = ref.current!.getBoundingClientRect()
    const snap = (v: number) => Math.round(100 * Math.max(0, Math.min(1, v))) / 100
    return [snap((e.clientX - box.left) / box.width), snap((e.clientY - box.top) / box.height)]
  }
  const tiles = items.map((s) => {
    const state = s.availability || 'FREE'
    const mismatch = s.matches === false
    const label = [
      s.label,
      conflict
        ? '선택 불가 · 내 예약 중복'
        : mismatch && state === 'FREE'
          ? ''
          : availability[state],
      conflict && state === 'STOPPED' ? '중지' : '',
      mismatch ? '필터 불일치 · 선택 불가' : '',
      ...s.features.map((f) => features[f]),
    ]
      .filter(Boolean)
      .join(' · ')
    return {
      ...s,
      state,
      mismatch,
      labelText: label,
      disabled: !move && (conflict || state !== 'FREE' || mismatch),
    }
  })
  return (
    <div className="stack">
      <small>
        {move
          ? '입구는 위쪽에 고정됩니다. 벽과 통로는 따로 그릴 수 없으니 통로만큼 좌석 사이에 간격을 두세요.'
          : '입구를 기준으로 좌석 위치를 확인하세요. 벽과 통로는 표시되지 않습니다.'}
      </small>
      <div className="floor" role="region" aria-label="좌석 배치도" tabIndex={0}>
        <div
          className="floor-plan"
          style={{ minWidth: extent.minWidth, paddingInline: extent.paddingInline }}
        >
          <div className="door">입구 ↓</div>
          <div className="gridmap" ref={ref} style={{ minHeight: extent.minHeight }}>
            {tiles.map((s, i) => {
              const { state, mismatch, labelText: label } = s
              return (
                <Action
                  key={s.id || 'new' + i}
                  type="button"
                  aria-label={label + (i === index ? ' · 선택됨' : '')}
                  title={label}
                  selected={i === index}
                  disabled={s.disabled}
                  style={{
                    left: s.x * 100 + '%',
                    top: s.y * 100 + '%',
                    touchAction: move ? 'none' : undefined,
                  }}
                  className={
                    'tile ' +
                    (conflict && state === 'FREE' ? 'TAKEN' : state) +
                    (mismatch ? ' miss' : '')
                  }
                  onClick={() => select(i)}
                  onPointerDown={(e) => {
                    if (move) {
                      freeze(extent)
                      drag.current = i
                      e.currentTarget.setPointerCapture(e.pointerId)
                      select(i)
                    }
                  }}
                  onPointerCancel={() => {
                    freeze(undefined)
                    drag.current = undefined
                  }}
                  onPointerMove={(e) => {
                    if (move && drag.current === i) {
                      const [x, y] = position(e)
                      move(i, x, y)
                    }
                  }}
                  onPointerUp={() => {
                    freeze(undefined)
                    drag.current = undefined
                  }}
                >
                  <b>{s.label}</b>
                  <span>
                    {i === index && !s.disabled
                      ? '✓선택됨'
                      : state === 'STOPPED'
                        ? '이용 중지'
                        : conflict || state === 'TAKEN'
                          ? '예약 불가'
                          : mismatch
                            ? '불일치'
                            : s.features.length
                              ? s.features.map((f) => <SymbolIcon key={f} feature={f} />)
                              : '가능'}
                  </span>
                </Action>
              )
            })}
          </div>
        </div>
      </div>
      {!move && !conflict && (
        <label>
          좌석 목록으로 선택
          <Picker value={index} onChange={(e) => select(+e.target.value)}>
            <option value={-1}>좌석 선택</option>
            {tiles.map((s, i) => (
              <option key={s.id} value={i} disabled={s.disabled}>
                {s.labelText}
              </option>
            ))}
          </Picker>
        </label>
      )}
      <div className="legend">
        {featureList.map((f) => (
          <span key={f}>
            <SymbolIcon feature={f} />
            {features[f]}
          </span>
        ))}
      </div>
      <small>
        {conflict ? '내 예약 중복으로 모든 좌석 선택 불가' : '흰색 좌석은 이용 가능 · ✓ 선택됨'}
        {!move ? ' · 불일치는 필터 제외' : ''}
        <br />
        컴퓨터는 제공하지 않아요. 단체 테이블도 한 자리씩 예약합니다.
      </small>
    </div>
  )
}
