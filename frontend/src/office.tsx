import { Action, Card, Picker, TextInput } from './design'
import { useEffect, useState } from 'react'
import type { Hours, Office, Photo, SeatInput } from './contract'
import { features, weekdays, availability, guideText, locationText } from './model'
import { go, notify, useAction, useQuery } from './ui'
import { Seats, featureList } from './seats'
import { Shutdown } from './shutdown'

import { regions } from './contract'
type Edit = { b: Office; refresh: () => void }
export function BranchAdmin({ id, tab = 'info' }: { id: string; tab: string }) {
  const { data: b, state, refresh } = useQuery('G05', undefined, id)
  return (
    <>
      <a href="#home">‹ 지점 관리</a>
      {state}
      {b && (
        <>
          <div className="split">
            <h1>{b.name}</h1>
            <span>
              {b.published ? '공개' : '비공개'} · {b.openNow ? '영업 중' : '영업 종료'} · 좌석{' '}
              {b.seats.length}개
            </span>
          </div>
          <nav className="actions">
            {Object.entries({
              info: '정보와 사진',
              hours: '영업시간',
              layout: '좌석 배치',
              stops: '좌석 중지',
              closures: '임시 휴무',
            }).map(([k, name]) => (
              <a
                key={k}
                aria-current={tab === k ? 'page' : undefined}
                className="button"
                href={'#office/' + id + '/' + k}
              >
                {name}
              </a>
            ))}
          </nav>
          <div key={b.rev} className="stack">
            {tab === 'info' ? (
              <Info b={b} refresh={refresh} />
            ) : tab === 'hours' ? (
              <Week b={b} refresh={refresh} />
            ) : tab === 'layout' ? (
              <Layout b={b} refresh={refresh} />
            ) : (
              <Shutdown b={b} closure={tab === 'closures'} refresh={refresh} />
            )}
            <button onClick={refresh}>편집 취소 · 최신 상태 불러오기</button>
          </div>
        </>
      )}
    </>
  )
}
export function Info({ b, refresh }: { b?: Office; refresh?: () => void }) {
  const address = b && locationText(b)
  const guide = b && guideText(b.guide)
  const [photos, set] = useState<Photo[]>(b?.photos || [])
  const [unavailable, missing] = useState<string[]>([])
  const [published, publish] = useState(!!b?.published)
  const [warning, warn] = useState('')
  const save = useAction(),
    upload = useAction()
  const ready = !!(photos.length && b?.seats.length && b.week.some((h) => h.mode !== 'CLOSED'))
  const invalid = save.error?.info.code === 'INVALID_PHOTO'
  useEffect(() => {
    if (invalid) {
      notify('유효하지 않은 사진입니다. 현재 연결 상태를 다시 불러옵니다.')
      refresh?.()
    }
  }, [invalid])
  function reorder(i: number, j: number) {
    const list = photos.slice()
    list.splice(j, 0, ...list.splice(i, 1))
    set(list)
  }
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault()
        const form = new FormData(e.currentTarget)
        const read = (k: string) => String(form.get(k) || '').trim()
        const region = regions.find((r) => r === read('region'))
        if (!region) return warn('지역을 선택하세요.')
        const data = {
          name: read('name'),
          region,
          address: b && read('address') === address ? b.address : read('address'),
          lat: +read('lat'),
          lng: +read('lng'),
          facilities: read('facilities')
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean),
          guide: b && read('guide') === guide ? b.guide : read('guide'),
          policy: read('policy'),
        }
        if (!data.name || !data.guide || !data.policy || !data.address)
          return warn('필수 항목에 공백만 입력할 수 없습니다.')
        if (!b)
          return save.submit('G02', data, '', (office) => {
            notify('비공개 지점을 만들었습니다.')
            go('office/' + office.id, true)
          })
        save.submit(
          'G04',
          { ...data, published, photoIds: photos.map((p) => p.id), rev: b.rev },
          b.id,
          () => {
            notify('지점 정보를 저장했습니다.')
            refresh?.()
          },
        )
      }}
    >
      <Card className="stack">
        {b ? (
          <h2>기본 정보</h2>
        ) : (
          <>
            <h1>지점 추가</h1>
            <p>비공개·전 요일 휴무로 만듭니다. 등록 후 사진, 영업시간과 좌석을 추가하세요.</p>
          </>
        )}
        <div className="fields">
          <label>
            지점명
            <TextInput name="name" defaultValue={b?.name} required />
          </label>
          <label>
            지역
            <Picker name="region" defaultValue={b?.region || ''} required>
              <option value="">시도 선택</option>
              {regions.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </Picker>
          </label>
        </div>
        <label>
          주소
          <TextInput name="address" defaultValue={address} required />
        </label>
        <div className="fields">
          <label>
            위도
            <TextInput
              type="number"
              min="-90"
              max="90"
              step="any"
              name="lat"
              required
              defaultValue={b?.lat}
            />
          </label>
          <label>
            경도
            <TextInput
              type="number"
              min="-180"
              max="180"
              step="any"
              name="lng"
              required
              defaultValue={b?.lng}
            />
          </label>
        </div>
        <label>
          시설 (선택, 쉼표로 구분)
          <TextInput name="facilities" defaultValue={b?.facilities.join(', ')} />
        </label>
        <div className="fields">
          <label>
            이용 안내
            <textarea name="guide" required defaultValue={guide} />
          </label>
          <label>
            예약 정책
            <textarea name="policy" required defaultValue={b?.policy} />
          </label>
        </div>
      </Card>
      {b && (
        <Card className="stack">
          <h2>사진 · {photos.length}/5</h2>
          <small>
            첫 번째 사진이 대표입니다. 저장하면 순서와 삭제가 반영됩니다. 연결 전 파일은 비공개이며
            24시간 뒤 정리됩니다.
          </small>
          {photos.map((p, i) => (
            <div key={p.id} className="split">
              {unavailable.includes(p.id) ? (
                <span className="problem">사진 확인 불가 · 연결 상태를 다시 조회하세요.</span>
              ) : (
                <img
                  className="office-photo"
                  src={new URL(p.url, location.origin).pathname}
                  alt={i + 1 + '번 사진'}
                  onError={() => missing((old) => [...old, p.id])}
                />
              )}

              <span>
                {i === 0 ? '대표' : i + 1 + '번'} ·{' '}
                {b.photos.some((f) => f.id === p.id) ? '연결됨' : '연결 확인 필요'}
              </span>
              <div className="actions">
                <button
                  type="button"
                  disabled={i === 0 || upload.blocked}
                  onClick={() => reorder(i, i - 1)}
                >
                  앞으로
                </button>
                <button
                  type="button"
                  disabled={i === photos.length - 1 || upload.blocked}
                  onClick={() => reorder(i, i + 1)}
                >
                  뒤로
                </button>
                <button
                  type="button"
                  className="danger"
                  disabled={upload.blocked}
                  onClick={() => set(photos.filter((f) => f.id !== p.id))}
                >
                  삭제
                </button>
              </div>
            </div>
          ))}
          <label>
            사진 추가
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              disabled={photos.length >= 5 || upload.blocked || save.blocked}
              onChange={(e) => {
                const file = e.target.files?.[0]
                e.target.value = ''
                if (!file) return
                if (
                  file.size > 5000000 ||
                  !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
                )
                  return warn(
                    'JPEG·PNG·WebP 사진만 파일당 최대 5,000,000바이트까지 등록할 수 있습니다.',
                  )
                warn('')
                upload.submit('G03', { file }, b.id, (photo) => {
                  set((list) => (list.some((p) => p.id === photo.id) ? list : [...list, photo]))
                  notify('업로드 이력을 확인했습니다. 사진을 확인하고 저장해 주세요.')
                })
              }}
            />
          </label>
          {upload.feedback}
          {upload.error && (
            <small>
              기존 사진은 유지됩니다. 업로드 결과가 불명확하면 운영자가 미연결 파일을 대조할 때까지
              재등록하지 마세요.
            </small>
          )}
          <label>
            <input
              type="checkbox"
              checked={published}
              onChange={(e) => publish(e.target.checked)}
            />{' '}
            공개
          </label>
          {!ready && (
            <p className="notice">
              공개하려면 대표 사진, 좌석, 영업일이 각각 하나 이상 필요합니다.
            </p>
          )}
        </Card>
      )}
      {warning && (
        <p role="alert" className="problem">
          {warning}
        </p>
      )}
      {save.feedback}
      <Action
        variant="primary"
        type="submit"
        large
        busy={save.busy}
        disabled={
          save.blocked ||
          upload.blocked ||
          (published && !ready) ||
          photos.some((p) => unavailable.includes(p.id))
        }
      >
        {b ? '지점 정보 저장' : '비공개 지점 만들기'}
      </Action>
    </form>
  )
}
function Week({ b, refresh }: Edit) {
  const [week, set] = useState(b.week)
  const a = useAction()
  function update(i: number, patch: Partial<Hours>) {
    set((w) => w.map((h, n) => (i === n ? { ...h, ...patch } : h)))
  }
  return (
    <form
      className="stack panel"
      onSubmit={(e) => {
        e.preventDefault()
        a.submit('G06', { rev: b.rev, week }, b.id, () => {
          notify('영업시간을 저장했습니다.')
          refresh()
        })
      }}
    >
      <h2>요일별 영업시간</h2>
      <p>
        자정을 넘기면 익일 종료를 선택하세요. 일반 영업은 24시간 미만으로, 인접 요일과 겹치지 않게
        설정하세요.
      </p>
      {week.map((h, i) => (
        <div key={h.weekday} className="fields line">
          <label>
            {weekdays[h.weekday - 1]}요일
            <Picker
              value={h.mode}
              onChange={(e) => {
                const mode = e.target.value as Hours['mode']
                update(i, {
                  mode,
                  ...(mode === 'CLOSED'
                    ? { open: null, close: null, nextDay: false }
                    : mode === 'ALL_DAY'
                      ? { open: '00:00', close: '00:00', nextDay: true }
                      : { open: '09:00', close: '22:00', nextDay: false }),
                })
              }}
            >
              <option value="CLOSED">휴무</option>
              <option value="HOURS">시간 지정</option>
              <option value="ALL_DAY">24시간</option>
            </Picker>
          </label>
          {h.mode === 'HOURS' && (
            <>
              <label>
                시작
                <TextInput
                  type="time"
                  required
                  value={h.open!}
                  onChange={(e) => update(i, { open: e.target.value })}
                />
              </label>
              <label>
                종료
                <TextInput
                  type="time"
                  required
                  value={h.close!}
                  onChange={(e) => update(i, { close: e.target.value })}
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={h.nextDay}
                  onChange={(e) => update(i, { nextDay: e.target.checked })}
                />{' '}
                익일 종료
              </label>
            </>
          )}
        </div>
      ))}
      {a.feedback}
      <button
        className="primary"
        disabled={a.blocked || (b.published && week.every((h) => h.mode === 'CLOSED'))}
      >
        영업시간 저장
      </button>
    </form>
  )
}
function Layout({ b, refresh }: Edit) {
  const [seats, set] = useState<SeatInput[]>(() => b.seats.map(({ availability, ...s }) => s))
  const [i, select] = useState(0)
  const a = useAction()
  const s = seats[i]
  const labels = seats.map((r) => r.label.trim().replace(/\s+/g, ' '))
  const invalid =
    labels.some((l) => !l) ||
    new Set(labels).size !== seats.length ||
    new Set(seats.map((t) => t.x + ',' + t.y)).size !== seats.length
  function update(index: number, patch: Partial<SeatInput>) {
    set((list) => list.map((r, n) => (n === index ? { ...r, ...patch } : r)))
  }
  const tiles = seats.map((r) => ({
    ...r,
    availability: b.seats.find((t) => t.id === r.id)?.availability,
  }))
  return (
    <div className="columns">
      <Card className="stack">
        <div className="split">
          <h2>좌석 배치</h2>
          <button
            onClick={() => {
              let k = 0
              while (
                seats.some(
                  (r) =>
                    r.x === +(0.1 + (k % 5) * 0.2).toFixed(2) &&
                    r.y === +(0.1 + Math.floor(k / 5) * 0.2).toFixed(2),
                ) &&
                k < 24
              )
                k++
              set([
                ...seats,
                {
                  label: '새 좌석 ' + (seats.length + 1),
                  features: [],
                  x: +(0.1 + (k % 5) * 0.2).toFixed(2),
                  y: +(0.1 + Math.floor(k / 5) * 0.2).toFixed(2),
                },
              ])
              select(seats.length)
            }}
          >
            + 좌석 추가
          </button>
        </div>
        <Seats items={tiles} index={i} select={select} move={(n, x, y) => update(n, { x, y })} />
        <small>
          현재 점유 상태를 표시합니다. 영업 여부와 미래 중지는 별도로 확인하세요. 드래그하거나
          좌표를 입력해 이동하세요.
        </small>
      </Card>
      <aside className="panel stack">
        {s && (
          <>
            <label>
              좌석 선택
              <Picker value={i} onChange={(e) => select(+e.target.value)}>
                {seats.map((r, n) => (
                  <option key={n} value={n}>
                    {r.label} ·{' '}
                    {tiles[n].availability ? availability[tiles[n].availability!] : '신규'}
                  </option>
                ))}
              </Picker>
            </label>
            <label>
              좌석명
              <TextInput value={s.label} onChange={(e) => update(i, { label: e.target.value })} />
            </label>
            <div className="fields">
              {(['x', 'y'] as const).map((axis) => (
                <label key={axis}>
                  {axis === 'x' ? '가로' : '세로'} (%)
                  <TextInput
                    type="number"
                    min="0"
                    max="100"
                    value={Math.round(s[axis] * 100)}
                    onChange={(e) =>
                      update(i, {
                        [axis]: Math.round(Math.max(0, Math.min(100, +e.target.value))) / 100,
                      })
                    }
                  />
                </label>
              ))}
            </div>
            {featureList.map((f) => (
              <label key={f}>
                <input
                  type="checkbox"
                  checked={s.features.includes(f)}
                  onChange={(e) =>
                    update(i, {
                      features: e.target.checked
                        ? [...s.features, f]
                        : s.features.filter((v) => v !== f),
                    })
                  }
                />{' '}
                {features[f]}
              </label>
            ))}
            <button
              className="danger"
              disabled={b.published && seats.length === 1}
              onClick={() => {
                set(seats.filter((_, n) => i !== n))
                select(Math.max(0, i - 1))
              }}
            >
              선택 좌석 삭제
            </button>
          </>
        )}
        {invalid && <p className="problem">빈 이름, 중복 이름 또는 겹치는 좌표를 수정하세요.</p>}
        {a.feedback}
        <button
          className="primary"
          disabled={invalid || a.blocked || (b.published && !seats.length)}
          onClick={() =>
            a.submit(
              'G07',
              { rev: b.rev, seats: seats.map((r) => ({ ...r, label: r.label.trim() })) },
              b.id,
              () => {
                notify('배치를 저장했습니다.')
                refresh()
              },
            )
          }
        >
          배치 저장
        </button>
        <a href={'#office/' + b.id + '/stops'}>좌석 중지 관리 ›</a>
      </aside>
    </div>
  )
}
