import type { Branch, Hours, Product, Slot } from './contract'

export const day = 86400000
export const idle = 30 * 60000
export const sessionEnd = (issued: number, last: number) => Math.min(issued + day, last + idle)
export const points = (p: number) => p.toLocaleString('ko-KR') + 'P'
export const passScope = (p: Product) =>
  p.scope === 'ALL' ? '전 지점 이용 가능' : p.branchName + ' 전용'
export const passTitle = (p: Product) => (p.branchName || '전 지점') + ' 월간 무제한'
export const kst = (t: number) => new Date(t + 9 * 3600000).toISOString().slice(0, 19) + '+09:00'
export const date = (t: number) => kst(t).slice(0, 10)
export const clock = (t: number) => kst(t).slice(11, 16)
export const midnight = (d: string) => Date.parse(d + 'T00:00:00+09:00')
export const stamp = (s: string) => s.slice(0, 16).replace('T', ' ')
export function tradingStatus(openNow: boolean, opens: string | null | undefined, t: number) {
  if (openNow) return '영업 중'
  if (opens === null) return '오늘 휴무'
  if (opens === undefined) return '현재 영업하지 않음'
  return clock(t) < opens ? '영업 전 · ' + opens + ' 시작' : '영업 종료'
}
export function confirmationDeadline(start: string, expiresAt: string) {
  const first = Date.parse(start) < Date.parse(expiresAt)
  return (
    (first ? start : expiresAt).slice(0, 19).replace('T', ' ') +
    (first ? '까지 (예약 시작 시각)' : ' 전까지 (견적 만료)')
  )
}
export const interval = (s: Slot) =>
  stamp(s.start) +
  ' – ' +
  (s.start.slice(0, 10) === s.end.slice(0, 10) ? s.end.slice(11, 16) : stamp(s.end))
export const weekdays = ['월', '화', '수', '목', '금', '토', '일']
export const weekday = (t: number) => (new Date(t + 9 * 3600000).getUTCDay() + 6) % 7
export const continuous = (week: Hours[]) =>
  week.length === 7 && week.every((h) => h.mode === 'ALL_DAY')
export const hours = (h: Hours) =>
  h.mode === 'CLOSED'
    ? '휴무'
    : h.mode === 'ALL_DAY'
      ? '24시간'
      : h.open + ' – ' + (h.nextDay ? '익일 ' : '') + h.close
export const features = { LAPTOP: '노트북', PARTITION: '칸막이', GROUP: '단체 테이블' }
export const status = {
  SCHEDULED: '예정',
  IN_USE: '이용 중',
  COMPLETED: '정상 완료',
  CANCELLED: '취소',
  ENDED: '조기 종료',
}
export const availability = { FREE: '가능', TAKEN: '예약 불가', STOPPED: '중지' }
export const kinds = {
  TOPUP: '포인트 충전',
  BOOK: '예약 사용',
  BOOK_RETURN: '예약 반환',
  BUY_PASS: '이용권 구매',
  PASS_RETURN: '이용권 반환',
}
export const passStates = { WAITING: '대기', ACTIVE: '사용 중', EXPIRED: '만료', CANCELLED: '취소' }
export const causes = {
  USER: '본인 취소',
  PASS_CANCEL: '이용권 구매 취소',
  CLOSURE: '지점 임시 휴무',
  STOP: '좌석 중지',
  REFUND: '관리자 반환',
  NO_ALTERNATIVE: '대체 좌석 없음',
}
export const fee = (min: number) => 5000 * Math.floor(min / 60) + (min % 60 ? 3000 : 0)
export const half = 1800000
export const range = (n: number) => Array.from({ length: n }, (_, i) => i)

// Seoul has no daylight saving. Expand the previous trading day as well.
export function slots(b: Pick<Branch, 'week' | 'closedDates'>, d: string, now: number) {
  const at = midnight(d)
  if (b.closedDates.includes(d)) return []
  const all = continuous(b.week)
  const close = b.closedDates.includes(date(at + day)) ? at + day : Infinity
  const spans = [at - day, at].flatMap((base) => {
    const h = b.week.find((w) => w.weekday === weekday(base) + 1)
    if (!h || h.mode === 'CLOSED' || b.closedDates.includes(date(base))) return []
    const time = (s: string | null) => Date.parse(date(base) + 'T' + s + ':00+09:00')
    return [{ from: time(h.open), until: time(h.close) + (h.nextDay ? day : 0) }]
  })
  return range(48).flatMap((i) => {
    const start = at + i * half
    if (start < now || start > now + 7 * day) return []
    const span = spans.find((s) => s.from <= start && s.until > start)
    if (!span) return []
    const boundary = Math.min(close, all ? start + 24 * half : span.until)
    const ends = range(Math.floor((boundary - start) / half) - 1).map((i) => start + (i + 2) * half)
    return ends.length ? [{ start, ends, boundary }] : []
  })
}
export function mapLinks(lat: number, lng: number) {
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return null
  }
  const position = encodeURIComponent(lat + ',' + lng)
  return {
    embed: 'https://www.google.com/maps?q=' + position + '&hl=ko&z=16&output=embed',
    google: 'https://www.google.com/maps/search/?api=1&query=' + position,
  }
}

// Limit presentation fallbacks to legacy fixture fields. Never apply them to reviews.
export function locationText({ address, region }: { address: string; region: string }) {
  return !address.trim() || /예시로\s*\d+|가상 지점/.test(address) ? region : address
}
export function guideText(guide: string) {
  return guide.replace(/^가상 독서실입니다\.\s*/, '') || '예약한 좌석을 이용해 주세요.'
}
