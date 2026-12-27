import { Action, Picker } from './design'
import { useState } from 'react'
import { Empty, go, Modal, notify, Options, Transaction, useAction, usePage, useQuery } from './ui'
import { kinds, points, passTitle, interval } from './model'
import type { Kind } from './contract'

export function TopupPage() {
  return <Topup done={() => go('wallet', true)} />
}

export function Topup({ close, done }: { close?: () => void; done: () => void }) {
  const { data, state } = useQuery('W01', { limit: 1 })
  const [amount, set] = useState(0)
  const a = useAction()
  const content = (
    <div className="topup stack">
      <p>충전한 포인트는 잔액에 즉시 반영됩니다. 별도 결제는 없습니다.</p>
      {state}
      {data && (
        <>
          <div className="split">
            현재 잔액 <strong>{points(data.balance)}</strong>
          </div>
          <div className="amounts" role="group" aria-label="충전 금액">
            {data.options.map((p) => (
              <Action key={p} disabled={a.blocked} selected={p === amount} onClick={() => set(p)}>
                {points(p)}
              </Action>
            ))}
          </div>
          <p aria-live="polite">
            {amount ? (
              <span className="split">
                {points(amount)} 충전 후 <strong>{points(data.balance + amount)}</strong>
              </span>
            ) : (
              '선택한 금액을 더한 잔액이 여기에 표시됩니다.'
            )}
          </p>
          <Action
            variant="primary"
            busy={a.busy}
            disabled={!amount || a.blocked}
            onClick={() =>
              a.submit('W02', { amount }, '', (res) => {
                notify('충전 완료 · 잔액 ' + points(res.balance))
                done()
              })
            }
          >
            {amount ? points(amount) + ' 충전하기' : '충전하기'}
          </Action>
        </>
      )}
      {a.feedback}
    </div>
  )
  return close ? (
    <Modal title="포인트 충전" close={close} locked={a.busy}>
      {content}
    </Modal>
  ) : (
    <section className="stack narrow">
      <div className="split">
        <h1>포인트 충전</h1>
        <a href="#wallet">지갑 보기 ›</a>
      </div>
      {content}
    </section>
  )
}
export function Wallet() {
  const [kind, set] = useState<Kind>()
  const [open, toggle] = useState(false)
  const { data, state, pager, refresh } = usePage('W01', { kind })
  return (
    <section className="stack narrow">
      <a href="#me">‹ 마이페이지</a>
      <h1>포인트</h1>
      <div className="panel split balance">
        <div>
          <small>잔여 포인트</small>
          <h2>{data ? points(data.balance) : '—'}</h2>
        </div>
        <Action variant="primary" onClick={() => toggle(true)}>
          포인트 충전
        </Action>
      </div>
      {open && (
        <Topup
          close={() => toggle(false)}
          done={() => {
            toggle(false)
            refresh()
          }}
        />
      )}
      <div className="split">
        <h2>거래 내역</h2>
        <label className="inline-filter">
          거래 유형
          <Picker
            aria-label="거래 유형"
            value={kind || ''}
            onChange={(e) => set((e.target.value || undefined) as Kind)}
          >
            <option value="">모든 유형</option>
            <Options items={kinds} />
          </Picker>
        </label>
      </div>
      {state}
      {data &&
        (!data.items.length ? (
          <Empty>해당 거래 내역이 없습니다.</Empty>
        ) : (
          <div className="panel rows">
            {data.items.map((t) => (
              <div key={t.id}>
                <Transaction e={t} />
                {t.bookingId ? (
                  <a href={'#booking/' + t.bookingId}>
                    {t.booking
                      ? t.booking.branchName +
                        ' · ' +
                        t.booking.seatLabel +
                        ' · ' +
                        interval(t.booking)
                      : '관련 예약'}{' '}
                    ›
                  </a>
                ) : t.passId ? (
                  <a href={'#passes/' + t.passId}>
                    {t.product ? passTitle(t.product) : '해당 이용권'} ›
                  </a>
                ) : null}
              </div>
            ))}
          </div>
        ))}
      {pager}
    </section>
  )
}
