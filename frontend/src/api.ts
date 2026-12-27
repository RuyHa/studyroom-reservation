import { operations, type Contract, type Pass, type Error as Issue } from './contract.ts'
import { day } from './model.ts'

export type Op = keyof Contract
export type Input<K extends Op> = Contract[K][1]
export type Result<K extends Op> = Contract[K][0]
export type Params = Record<string, string | number | undefined>
export function query(data: object) {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries(data))
    if (v !== undefined && v !== null && v !== '') q.set(k, String(v))
  return q.size ? '?' + q : ''
}
let offset = 0
let currentAccount: string | undefined
export function identify(id?: string) {
  currentAccount = id
}
// LAN previews over HTTP lack randomUUID. Use the same secure random source for v4.
export function requestUUID() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 15) | 64
  bytes[8] = (bytes[8] & 63) | 128
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join('-')
}
export const now = () => Date.now() + offset
export class Failure extends Error {
  info: Issue
  status: number
  until: number
  constructor(status: number, info: Issue) {
    super(info.code)
    this.status = status
    this.info = info
    this.until = Date.now() + (info.retryAfterSec || 0) * 1000
  }
  get uncertain() {
    return !this.status || this.status >= 500 || this.info.code === 'IN_PROGRESS'
  }
  get stop() {
    return ['KEY_REUSED', 'KEY_EXPIRED'].includes(this.info.code)
  }
}
export const problem = (message: string) =>
  new Failure(422, { message, code: 'LOCAL', requestId: '' })
export function errorOf(err: unknown) {
  return err instanceof Failure
    ? err
    : new Failure(0, { code: 'NETWORK', message: '', requestId: '' })
}
export async function api<K extends Op>(
  op: K,
  input: Input<K>,
  id = '',
  key?: string,
  signal?: AbortSignal,
): Promise<Result<K>> {
  const [method, pattern, needsKey] = operations[op]
  const path = pattern.replace(/\{\w+\}/, () => encodeURIComponent(id))
  const headers: Record<string, string> = { Accept: 'application/json' }
  if (needsKey) {
    if (!key) throw problem('요청을 다시 확인해 주세요.')
    headers['Idempotency-Key'] = key
  }
  let body
  if (op === 'G03') {
    body = new FormData()
    body.append('file', (input as Input<'G03'>).file)
  } else if (method !== 'GET' && input) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(input)
  }
  const owner = currentAccount
  const timeout = AbortSignal.timeout(20000)
  const response = await fetch('/api/v1' + path + (method === 'GET' && input ? query(input) : ''), {
    method,
    headers,
    body,
    credentials: 'include',
    cache: 'no-store',
    signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
  })
  const time = Date.parse(response.headers.get('X-Server-Time') || '')
  if (Number.isFinite(time)) offset = time - Date.now()
  if (!response.ok) {
    const info: Issue = await response.json().catch(() => ({ code: 'NETWORK' }))
    info.requestId ||= response.headers.get('X-Request-Id') || ''
    if (
      !signal?.aborted &&
      owner === currentAccount &&
      op !== 'H05' &&
      (info.code === 'FORBIDDEN' || info.code === 'SESSION_REQUIRED')
    )
      window.dispatchEvent(new Event('signed-out'))
    throw new Failure(response.status, info)
  }
  if (!op.startsWith('B') && (!op.startsWith('H') || op === 'H06'))
    window.dispatchEvent(new Event('activity'))
  return response.status === 204 ? undefined : response.json()
}

export async function collect<K extends Op>(
  op: K,
  input: Input<K>,
  id = '',
  signal?: AbortSignal,
): Promise<Result<K>> {
  const read = (cursor?: string) => api(op, { ...input, cursor } as Input<K>, id, undefined, signal)
  const result = await read()
  if (!result || !('nextCursor' in result)) return result
  while (result.nextCursor) {
    const page = await read(result.nextCursor)
    if (!page || !('nextCursor' in page)) break
    ;(result.items as unknown[]).push(...page.items)
    result.nextCursor = page.nextCursor
  }
  return result
}

// P04 returns purchase history in pages. Stop as soon as the requested purchases are found.
export async function findPasses(ids: string[], signal: AbortSignal) {
  const wanted = new Set(ids)
  const found = new Map<string, Pass>()
  let cursor: string | undefined
  while (wanted.size) {
    const page = await api('P04', { limit: 100, cursor }, '', undefined, signal)
    for (const pass of page.items) {
      if (wanted.delete(pass.id)) found.set(pass.id, pass)
    }
    if (!page.nextCursor) break
    cursor = page.nextCursor
  }
  return found
}

export function intent<K extends Op>(op: K, input: Input<K>, id = '') {
  const key = requestUUID(),
    created = now(),
    owner = currentAccount
  let sent = false
  return async () => {
    if (!owner || owner !== currentAccount)
      throw problem('세션이 바뀌었습니다. 내역을 확인해 주세요.')
    if (now() >= created + day)
      throw new Failure(409, { code: 'KEY_EXPIRED', message: '', requestId: '' })
    if (sent) {
      const active = await api('H06', undefined)
      if (active.id !== owner || currentAccount !== owner) {
        window.dispatchEvent(new Event('signed-out'))
        throw problem('계정이 변경되어 재확인을 중단했습니다.')
      }
    }
    sent = true
    return api(op, input, id, key)
  }
}
