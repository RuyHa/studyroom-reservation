import { Action, Card, TextInput, Type } from './design'
import {
  Fragment,
  lazy,
  Suspense,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createRoot } from 'react-dom/client'
import type { ReportHistory } from './report-nav'
import type { Account } from './contract'
import { api, errorOf, identify, now } from './api'
import { sessionEnd } from './model'
import { admin, go, Loading, notify, Problem, useAction, useClock, useLoad } from './ui'
import { Discover, Detail } from './discover'
import { Reservation, History, Single } from './reservation'
import { Member } from './member'
import './style.css'

const WriteReview = lazy(() => import('./write-review'))
const Admin = lazy(() => import('./admin'))
const authRoutes = ['login', 'signup', 'forgot', 'verify', 'resend', 'reset']
// Strip a one-time link before rendering, including same-tab fragment changes.
let token: string | null = null
function consumeLocation() {
  const url = new URL(location.href)
  const fragment = new URLSearchParams(url.hash.slice(1))
  const incoming =
    url.searchParams.get('token') ||
    fragment.get('token') ||
    new URLSearchParams(url.hash.split('?')[1]).get('token')
  if (incoming) {
    const reset =
      /reset/i.test(url.pathname + url.hash.split('?')[0]) ||
      url.searchParams.get('purpose') === 'RESET'
    token = incoming
    history.replaceState(null, '', reset ? '/#reset' : '/#verify')
  } else token = null
}
consumeLocation()

type Sign = (user: Account | null) => void
type Offer = 'topup' | 'products'
function Auth({ route, sign, offer }: { route: string; sign: Sign; offer?: Offer }) {
  const act = useAction()
  const [page, set] = useState(route)
  const [email, change] = useState('')
  const [sent, accepted] = useState(false)
  const [warn, alert] = useState('')
  const [mismatch, setMismatch] = useState(false)
  const login = page === 'login',
    signup = page === 'signup',
    reset = page === 'reset',
    verify = page === 'verify'
  const sending = page === 'resend' || page === 'forgot'
  const returnPath = offer ? '/' + offer : ''
  const title =
    (
      {
        signup: '회원가입',
        reset: '새 비밀번호 설정',
        verify: '이메일 인증',
        forgot: '비밀번호 찾기',
        resend: '인증 메일 재발송',
      } as Record<string, string>
    )[page] || (admin ? '관리자 로그인' : '로그인')
  const check = useLoad(page, (s) =>
    reset && token
      ? api('H04', { purpose: 'RESET', token }, '', undefined, s)
      : Promise.resolve(null),
  )
  const time = useClock()
  const invalid =
    (verify || reset) &&
    (!token ||
      act.error?.status === 410 ||
      !!(check.data && Date.parse(check.data.expiresAt) <= time))
  const finish = (msg: string) => {
    token = null
    notify(msg)
    if (reset) sign(null)
    go(offer || 'login', true)
  }
  return (
    <Card className="auth stack">
      <Type as="h1" scale="display">
        {title}
      </Type>
      {login && offer && (
        <p className="notice">
          로그인하면 {offer === 'topup' ? '포인트 충전' : '이용권 구매'} 화면으로 이어집니다.
        </p>
      )}
      {sent && (
        <p className="notice" role="status">
          요청을 접수했어요. 대상 계정의 메일함에서 {page === 'forgot' ? '30분' : '24시간'} 이내에
          링크를 확인하세요.
        </p>
      )}
      {reset && check.state}
      {invalid ? (
        <p className="problem" role="alert">
          링크가 유효하지 않거나 만료되었어요.
        </p>
      ) : (
        (!reset || check.data) && (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              const data = new FormData(e.currentTarget)
              const password = String(data.get('password') || '')
              alert('')
              setMismatch(false)
              if ((signup || reset) && ([...password].length < 8 || [...password].length > 64))
                return alert('비밀번호는 8~64자로 입력하세요.')
              if ((signup || reset) && password !== data.get('again')) return setMismatch(true)
              if (login)
                act.run(
                  async () => {
                    const target = admin ? 'ADMIN' : 'MEMBER'
                    try {
                      const result = await api('H05', { email: email.trim(), password, target })
                      if (result.account.role !== target) throw new Error('role')
                    } catch (err) {
                      if (!errorOf(err).uncertain) throw err
                    }
                    return api('H06', undefined)
                  },
                  (u) => {
                    if (
                      u.role === (admin ? 'ADMIN' : 'MEMBER') &&
                      u.email.toLowerCase() === email.trim().toLowerCase()
                    )
                      sign(u)
                    else alert('계정과 접근 권한을 확인해 주세요.')
                  },
                )
              if (signup)
                act.run(
                  () =>
                    api('H01', {
                      email: email.trim(),
                      password,
                      terms: data.has('terms'),
                      privacy: data.has('privacy'),
                    }),
                  () => {
                    accepted(true)
                    set('resend')
                  },
                )
              if (sending)
                act.run(
                  () => api(page === 'forgot' ? 'H08' : 'H03', { email: email.trim() }),
                  () => {
                    accepted(true)
                    notify('요청을 접수했어요.')
                  },
                )
              if (verify)
                act.run(
                  () => api('H02', { token: token! }),
                  () => finish('인증을 완료했어요. 로그인해 주세요.'),
                )
              if (reset)
                act.run(
                  () => api('H09', { token: token!, password }),
                  () => finish('비밀번호를 변경했어요. 새 비밀번호로 로그인하세요.'),
                )
            }}
          >
            {!reset && !verify && (
              <label>
                이메일
                <TextInput
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => change(e.target.value)}
                  placeholder="name@example.com"
                />
              </label>
            )}
            {(login || signup || reset) && (
              <label>
                {reset ? '새 ' : ''}비밀번호
                <TextInput
                  type="password"
                  name="password"
                  onChange={() => setMismatch(false)}
                  autoComplete={login ? 'current-password' : 'new-password'}
                  required
                  minLength={login ? 1 : 8}
                />
              </label>
            )}
            {(signup || reset) && (
              <>
                <small>비밀번호는 8~64자로 입력하세요.</small>
                <label>
                  비밀번호 확인
                  <TextInput
                    type="password"
                    name="again"
                    error={mismatch ? '비밀번호 확인이 일치하지 않습니다.' : undefined}
                    onChange={() => setMismatch(false)}
                    required
                    autoComplete="new-password"
                    minLength={8}
                  />
                </label>
              </>
            )}
            {signup && (
              <>
                <details>
                  <summary>이용약관 및 개인정보 수집 안내</summary>
                  <p>
                    예약에는 포인트나 이용권을 사용합니다. 이용 시작 전까지 예약을 취소할 수
                    있습니다. 계정 인증과 예약 관리를 위해 이메일과 예약·거래 내역을 처리합니다.
                    삭제 요청은 운영자가 접수하며 필요한 거래·감사 기록은 비식별로 보관합니다.
                  </p>
                </details>
                <label>
                  <input type="checkbox" name="terms" required /> 이용약관 동의 (필수)
                </label>
                <label>
                  <input type="checkbox" name="privacy" required /> 개인정보 수집 동의 (필수)
                </label>
              </>
            )}
            {warn && (
              <div className="problem" role="alert">
                {warn}
              </div>
            )}
            <Action type="submit" large variant="primary" busy={act.busy} disabled={act.blocked}>
              {login
                ? '로그인'
                : signup
                  ? '인증 메일 받기'
                  : reset
                    ? '비밀번호 변경'
                    : verify
                      ? '인증 완료하기'
                      : page === 'forgot'
                        ? '재설정 메일 받기'
                        : '인증 메일 재발송'}
            </Action>
          </form>
        )
      )}
      {act.feedback}
      {!admin && (
        <>
          <div className="actions center">
            {!login && <a href={'#' + (offer || 'login')}>로그인으로</a>}
            {(login || reset) && (
              <a href={'#forgot' + returnPath}>{reset ? '새 링크 요청' : '비밀번호 찾기'}</a>
            )}
            {login && <a href={'#signup' + returnPath}>회원가입</a>}
            {(login || verify) && <a href={'#resend' + returnPath}>인증 메일 재요청</a>}
          </div>
          {login && <small>가입한 이메일 주소와 비밀번호로 로그인해 주세요.</small>}
        </>
      )}
    </Card>
  )
}
function App() {
  const [user, setUser] = useState<Account | null>()
  const reportHistory = useMemo<ReportHistory>(() => new Map(), [user?.id])
  const checking = useRef<AbortController>()
  const accountId = useRef<string>()
  function set(account: Account | null) {
    checking.current?.abort()
    if (accountId.current !== account?.id) {
      say('')
      accountId.current = account?.id
    }
    identify(account?.id)
    setUser(account)
  }
  const [failure, fail] = useState<ReturnType<typeof errorOf>>()
  const [message, say] = useState('')
  const [route, navigateTo] = useState(() => location.hash.slice(1) || 'home')
  const logout = useAction()
  const [page, id, tab] = route.split('/')
  const publicPage = !admin && ['home', 'branch'].includes(page)
  const auth = !admin && authRoutes.includes(page)
  const destination = auth ? id : page
  const offer =
    !admin && (destination === 'topup' || destination === 'products') ? destination : undefined
  const role = admin ? 'ADMIN' : 'MEMBER'
  const denied = user && user.role !== role
  function check() {
    checking.current?.abort()
    const ctrl = new AbortController()
    checking.current = ctrl
    fail(undefined)
    api('H06', undefined, '', undefined, ctrl.signal).then(
      (account) => {
        if (!ctrl.signal.aborted) set(account)
      },
      (e) => {
        if (ctrl.signal.aborted) return
        const err = errorOf(e)
        if (err.status === 401) set(null)
        else fail(err)
      },
    )
  }
  // The public views contain no account data. A late session response must not
  // tear down their search, photos or scroll position.
  const view = publicPage ? route : JSON.stringify([user?.id, route])
  const previous = useRef(view)
  useLayoutEffect(() => {
    if (previous.current === view) return
    previous.current = view
    window.scrollTo(0, 0)
    if (!document.querySelector('dialog[open]')) {
      document.querySelector('main')?.focus({ preventScroll: true })
    }
  }, [view])
  useEffect(() => {
    check()
    const restoration = history.scrollRestoration
    history.scrollRestoration = 'manual'
    const navigate = () => {
      consumeLocation()
      navigateTo(location.hash.slice(1) || 'home')
    }
    const out = () => set(null)
    const receive = (e: Event) => say((e as CustomEvent).detail)
    window.addEventListener('navigate', navigate)
    window.addEventListener('hashchange', navigate)
    window.addEventListener('signed-out', out)
    window.addEventListener('notice', receive)
    return () => {
      checking.current?.abort()
      history.scrollRestoration = restoration
      window.removeEventListener('navigate', navigate)
      window.removeEventListener('hashchange', navigate)
      window.removeEventListener('signed-out', out)
      window.removeEventListener('notice', receive)
    }
  }, [])
  useEffect(() => {
    if (!user) return
    const issued = Number(sessionStorage.getItem('study.issued')) || now()
    let timer: number
    const touch = () => {
      clearTimeout(timer)
      timer = window.setTimeout(
        () => {
          set(null)
          notify('세션이 만료되었습니다. 다시 로그인해 주세요.')
        },
        Math.max(0, sessionEnd(issued, now()) - now()),
      )
    }
    touch()
    const sync = () => {
      if (document.visibilityState === 'visible') check()
    }
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('activity', touch)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('activity', touch)
    }
  }, [user?.id])
  useEffect(() => {
    if (message) {
      const t = setTimeout(() => say(''), 4500)
      return () => clearTimeout(t)
    }
  }, [message])
  useEffect(() => {
    const root = document.querySelector('main')!
    const update = () => {
      const title = root.querySelector('h1')?.textContent || '불러오는 중'
      document.title = title + ' · 스터디룸' + (admin ? ' 관리자' : '')
    }
    update()
    const observer = new MutationObserver(update)
    observer.observe(root, { childList: true, subtree: true, characterData: true })
    return () => observer.disconnect()
  }, [])
  const sign: Sign = (account) => {
    set(account)
    if (account) sessionStorage.setItem('study.issued', String(now()))
    else sessionStorage.removeItem('study.issued')
    if (auth || !account) go(account && offer ? offer : 'home', true)
  }
  const exit = (
    <button
      disabled={logout.blocked}
      onClick={() =>
        logout.run(
          () => api('H07', undefined),
          () => sign(null),
        )
      }
    >
      로그아웃
    </button>
  )
  return (
    <>
      <a
        className="skip"
        href="#content"
        onClick={(e) => {
          e.preventDefault()
          document.querySelector('main')?.focus()
        }}
      >
        본문으로
      </a>
      <header>
        <div className="wrap split">
          <a href="#home" className="brand">
            <svg viewBox="0 0 32 32" width="32" aria-hidden="true">
              <rect width="32" height="32" rx="8" fill="var(--color-action)" />
              <path d="M6 9l9 3v13l-9-3zM17 12l9-5v14l-9 4z" fill="var(--color-surface)" />
              <path d="M11 6l5 2 6-3v3l-6 3-5-2z" fill="var(--palette-primary-weak2)" />
            </svg>
            스터디룸{admin ? ' 운영' : ''}
          </a>
          <nav>
            {admin ? (
              user && exit
            ) : (
              <>
                <a
                  href="#home"
                  aria-current={page === 'home' ? 'page' : undefined}
                  className={page === 'home' ? 'current' : ''}
                >
                  지점 찾기
                </a>
                <a href="#history" aria-current={page === 'history' ? 'page' : undefined}>
                  내 예약
                </a>
                <a href={user ? '#me' : '#' + (offer || 'login')}>
                  {user ? '마이페이지' : '로그인'}
                </a>
              </>
            )}
          </nav>
        </div>
      </header>
      <main className="wrap" id="content" tabIndex={-1}>
        {message && (
          <div className="toast" role="status">
            {message}
          </div>
        )}
        {logout.feedback}
        <div className="stack page">
          <Fragment key={view}>
            {failure ? (
              <Problem error={failure} retry={check} />
            ) : publicPage ? (
              page === 'branch' ? (
                <Detail id={id} focusReviews={tab === 'reviews'} />
              ) : (
                <Discover />
              )
            ) : user === undefined ? (
              <Loading />
            ) : denied ? (
              <section className="panel stack">
                <h1>접근 권한이 없습니다</h1>
                <p>현재 계정에서 로그아웃하고 다시 로그인하세요.</p>
                {exit}
              </section>
            ) : !user || (auth && page !== 'login') ? (
              <Auth route={auth ? page : 'login'} sign={sign} offer={offer} />
            ) : admin ? (
              <Suspense fallback={<Loading />}>
                <Admin reportHistory={reportHistory} page={page} id={id} tab={tab} />
              </Suspense>
            ) : page === 'reserve' ? (
              <Reservation id={id} />
            ) : page === 'review' ? (
              <Suspense fallback={<Loading />}>
                <WriteReview id={id} />
              </Suspense>
            ) : page === 'history' ? (
              <History tab={id} passId={tab} />
            ) : page === 'booking' || page === 'complete' ? (
              <Single id={id} complete={page === 'complete'} />
            ) : (
              <Member page={page} id={id} user={user} exit={exit} />
            )}
          </Fragment>
        </div>
      </main>
      <footer className="wrap">스터디룸 · 모든 시각은 한국 기준입니다.</footer>
    </>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
