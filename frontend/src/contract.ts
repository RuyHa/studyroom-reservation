export type Paging = { cursor?: string; limit?: number }
export type Page<T> = { items: T[]; nextCursor: string | null }
export type Period = { from: string; to: string }
export type Filter = { from?: string; to?: string }
export type Issue = { field: string; reason: string }
export type Shortage = { required: number; balance: number; missing: number }
export type Error = {
  code: string
  message: string
  requestId: string
  fields?: Issue[]
  shortage?: Shortage
  retryAfterSec?: number
  affectedIds?: string[]
}
export type Account = { id: string; email: string; verified: boolean; role: Role }
export type Role = 'MEMBER' | 'ADMIN'
export type Session = { account: Account }
export type Mail = { accepted: boolean }
export type Photo = { id: string; url: string }
export type Feature = 'LAPTOP' | 'PARTITION' | 'GROUP'
export type Hours = {
  weekday: number
  mode: DayMode
  open: string | null
  close: string | null
  nextDay: boolean
}
export type DayMode = 'CLOSED' | 'HOURS' | 'ALL_DAY'
export type Info = {
  name: string
  region: string
  address: string
  lat: number
  lng: number
  facilities: string[]
  guide: string
  policy: string
}
export const regions = ['서울','경기','인천','강원','충북','충남','대전','세종','전북','전남','광주','경북','경남','대구','울산','부산','제주'] as const
export type BranchInput = Info & { region: (typeof regions)[number] }
export type ReviewInput = { rating: number; keywords: string[]; body: string }
export type Review = ReviewInput & { id: string; nickname: string; createdAt: string }
export type ReviewSummary = {
  averageRating: number | null
  reviewCount: number
  ratingCounts: Record<'1' | '2' | '3' | '4' | '5', number>
  highlights: { keyword: string; count: number }[]
}
export type PublicBranch = Branch & {
  reviewSummary: ReviewSummary
  reviewKeywords: string[]
  recentReviews: Review[]
}
export type MemberBooking = Booking & { reviewStatus: 'AVAILABLE' | 'WRITTEN' | 'UNAVAILABLE' }
export type Card = {
  reviewSummary: ReviewSummary
  id: string
  name: string
  region: string
  address: string
  cover: Photo | null
  openNow: boolean
  distanceM: number | null
  todayOpen?: string | null
}
export type Branch = Info & {
  id: string
  photos: Photo[]
  week: Hours[]
  closedDates: string[]
  openNow: boolean
}
export type Seat = { id: string; label: string; x: number; y: number; features: Feature[] }
export type SeatInput = { id?: string; label: string; x: number; y: number; features: Feature[] }
export type Place = Seat & { availability: Availability; matches: boolean }
export type Availability = 'FREE' | 'TAKEN' | 'STOPPED'
export type Slot = { start: string; end: string }
export type Selection = Slot & { branchId: string; seatId: string }
export type MapView = Slot & { branchId: string; seats: Place[]; memberConflict: boolean; memberBookingIds?: string[] }
export type Price = {
  normal: number
  due: number
  passId: string | null
  passProduct: Product | null
  balance: number
  missing: number
}
export type Quote = Selection & {
  branchName: string
  seatLabel: string
  price: Price
  quoteId: string
  expiresAt: string
}
export type State = 'SCHEDULED' | 'IN_USE' | 'COMPLETED' | 'CANCELLED' | 'ENDED'
export type Cause = 'USER' | 'PASS_CANCEL' | 'CLOSURE' | 'STOP' | 'REFUND' | 'NO_ALTERNATIVE'
export type Booking = Selection & {
  id: string
  branchName: string
  seatLabel: string
  status: State
  passId: string | null
  charged: number
  refunded: number
  cancellable: boolean
  cancelRefund: number
  cause: Cause | null
  changedAt: string
  endedAt: string | null
  rev: string
}
export type Kind = 'TOPUP' | 'BOOK' | 'BOOK_RETURN' | 'BUY_PASS' | 'PASS_RETURN'
export type Entry = {
  id: string
  at: string
  kind: Kind
  delta: number
  balance: number
  bookingId: string | null
  passId: string | null
  branchId: string | null
}
type WalletEntry = Entry & {
  booking?: Pick<Booking, 'branchName' | 'seatLabel' | 'start' | 'end'>
  product?: Product
}
export type Wallet = Page<WalletEntry> & { balance: number; options: number[] }
export type Credit = { entry: Entry; balance: number }
export type Scope = 'BRANCH' | 'ALL'
export type Product = {
  id: string
  scope: Scope
  branchId: string | null
  branchName: string | null
  price: number
}
export type PassState = 'WAITING' | 'ACTIVE' | 'EXPIRED' | 'CANCELLED'
export type Pass = {
  id: string
  product: Product
  purchasedAt: string
  position: number | null
  status: PassState
  expectedStart: string | null
  startsAt: string | null
  expiresAt: string | null
  cancelledAt: string | null
  cancellable: boolean
  rev: string
}
export type Purchase = { pass: Pass; balance: number; entry: Entry }
export type Impact = {
  previewId: string
  expiresAt: string
  allowed: boolean
  refund: number
  cancelIds: string[]
}
export type PassImpact = Impact & {
  passId: string
  indirectCancelIds: string[]
  remainingOrder: string[]
}
export type PassResult = {
  pass: Pass
  indirectCancelIds: string[]
  cancelledIds: string[]
  remainingOrder: string[]
  balance: number
  entry: Entry
}
export type AdminCard = {
  id: string
  name: string
  region: string
  published: boolean
  openNow: boolean
  rev: string
}
export type Stop = Slot & { id: string; seatId: string; reason: string }
export type OfficeSeat = Seat & { availability: Availability }
export type Office = Branch & {
  published: boolean
  rev: string
  seats: OfficeSeat[]
  stops: Stop[]
}
export type StopInput = Slot & { seatId: string; reason: string }
export type OpsImpact = Impact & {
  blockedIds: string[]
  activeIds: string[]
  pointIds: string[]
  passIds: string[]
}
export type OpsResult = {
  id: string
  cancelledIds: string[]
  refunded: number
  mailCount: number
  rev: string
}
export type AdminBookingRow = Booking & { memberId: string; email: string }
export type AdminBooking = AdminBookingRow & { history: Action[] }
export type Action = {
  id: string
  at: string
  type: ActionType
  actorId: string | null
  fromSeatId: string | null
  toSeatId: string | null
  reason: string | null
}
export type ActionType = 'CREATE' | 'CANCEL' | 'MOVE' | 'REFUND' | 'END'
export type Candidate = { seatId: string; label: string; availability: Availability }
export type Return = {
  id: string
  at: string
  amount: number
  manual: boolean
  reason: string | null
  operatorId: string | null
  operatorName: string | null
}
export type Returns = {
  bookingId: string
  charged: number
  refunded: number
  remaining: number
  items: Return[]
}
export type RefundResult = { booking: AdminBooking; record: Return; remaining: number }
export type Stats = {
  branchId: string
  branchName: string
  from: string
  to: string
  bookings: number
  used: number
  cancelled: number
  usedMinutes: number
  availableMinutes: number
  utilization: number | null
}
export type Totals = {
  booked: number
  returned: number
  net: number
  topup: number
  passBought: number
  passReturned: number
}
export type Breakdown = Totals & { label: string; branchId: string | null; memberId: string | null }
export type Report = { total: Totals; groups: Breakdown[] }
export type AdminEntry = Entry & { memberId: string; email: string }
export type MemberRow = {
  memberId: string
  email: string
  bookings: number
  used: number
  spent: number
  returned: number
}
export type MemberDetail = MemberRow & { verified: boolean; balance: number; passCount: number }
export type Purpose = 'VERIFY' | 'RESET'
export type Tab = 'OPEN' | 'HISTORY'
export type Unit = 'DAY' | 'WEEK' | 'MONTH'
export type Group = 'BRANCH' | 'MEMBER'
export type MailKind = 'BOOKING' | 'VERIFY' | 'RESET'
export type MailFailure = {
  id: string
  kind: MailKind
  failedAt: string
  attempts: number
  rev: string
  resendable: boolean
}

export interface Contract {
  H01: [Mail, { email: string; password: string; terms: boolean; privacy: boolean }]
  H02: [void, { token: string }]
  H03: [Mail, { email: string }]
  H04: [{ expiresAt: string }, { token: string; purpose: Purpose }]
  H05: [Session, { email: string; password: string; target: Role }]
  H06: [Account, undefined]
  H07: [void, undefined]
  H08: [Mail, { email: string }]
  H09: [void, { token: string; password: string }]
  B01: [
    Page<Card> & { regions: string[] },
    Paging & { region?: string; q?: string; lat?: number; lng?: number },
  ]
  B02: [PublicBranch, undefined]
  B03: [Page<Review>, Paging]
  R01: [MapView, Slot & { feature?: Feature }]
  R02: [Quote, Selection]
  R03: [Booking, { quoteId: string }]
  R04: [Page<MemberBooking>, Paging & { tab?: Tab; passId?: string }]
  R05: [MemberBooking, undefined]
  R06: [Booking, { rev: string }]
  R07: [{ review: Review; reviewSummary: ReviewSummary }, ReviewInput]
  W01: [Wallet, Paging & { kind?: Kind }]
  W02: [Credit, { amount: number }]
  P01: [Page<Product>, Paging & { branchId?: string }]
  P02: [Product, undefined]
  P03: [Purchase, { productId: string; expectedPrice: number }]
  P04: [Page<Pass>, Paging & { status?: PassState }]
  P05: [PassImpact, undefined]
  P06: [PassResult, { previewId: string; confirmedIndirectIds: string[] }]
  G01: [Page<AdminCard>, Paging & { q?: string }]
  G02: [Office, BranchInput]
  G03: [Photo, { file: File }]
  G04: [Office, BranchInput & { rev: string; photoIds: string[]; published: boolean }]
  G05: [Office, undefined]
  G06: [Office, { rev: string; week: Hours[] }]
  G07: [Office, { rev: string; seats: SeatInput[] }]
  X01: [OpsImpact, StopInput]
  X02: [OpsResult, { previewId: string }]
  X03: [OpsImpact, { date: string }]
  X04: [OpsResult, { previewId: string }]
  M01: [
    Page<AdminBookingRow>,
    Paging & Filter & { branchId?: string; status?: State; q?: string; memberId?: string },
  ]
  M02: [AdminBooking, undefined]
  M03: [{ rev: string; items: Candidate[] }, undefined]
  M04: [AdminBooking, { rev: string; seatId: string; reason: string; consulted: boolean }]
  M05: [RefundResult, { rev: string; amount: number; reason: string }]
  M06: [Returns, undefined]
  M07: [AdminBooking, { rev: string; reason: string; faultConfirmed: boolean }]
  S01: [{ items: Stats[] }, Period & { unit: Unit; branchId?: string }]
  S02: [Report, Period & { group: Group; branchId?: string; memberId?: string }]
  S03: [Page<AdminEntry>, Paging & Filter & { branchId?: string; memberId?: string; kind?: Kind }]
  S04: [Page<MemberRow>, Paging & Filter & { email?: string; branchId?: string }]
  S05: [MemberDetail, Filter & { branchId?: string }]
  S06: [Page<Pass>, Paging & Filter & { status?: PassState }]
  N01: [Page<MailFailure>, Paging]
  N02: [Mail, { rev: string }]
}

export const operations = {
  H01: ['POST', '/accounts', false, 202],
  H02: ['POST', '/email-verifications/confirm', false, 204],
  H03: ['POST', '/email-verifications', false, 202],
  H04: ['POST', '/account-links/check', false, 200],
  H05: ['POST', '/sessions', false, 200],
  H06: ['GET', '/session', false, 200],
  H07: ['DELETE', '/session', false, 204],
  H08: ['POST', '/password-resets', false, 202],
  H09: ['POST', '/password-resets/confirm', false, 204],
  B01: ['GET', '/branches', false, 200],
  B02: ['GET', '/branches/{branchId}', false, 200],
  B03: ['GET', '/branches/{branchId}/reviews', false, 200],
  R01: ['GET', '/branches/{branchId}/availability', false, 200],
  R02: ['POST', '/reservation-quotes', false, 200],
  R03: ['POST', '/reservations', true, 201],
  R04: ['GET', '/me/reservations', false, 200],
  R05: ['GET', '/me/reservations/{bookingId}', false, 200],
  R06: ['POST', '/me/reservations/{bookingId}/cancel', true, 200],
  R07: ['POST', '/me/reservations/{bookingId}/review', true, 201],
  W01: ['GET', '/me/wallet', false, 200],
  W02: ['POST', '/me/topups', true, 201],
  P01: ['GET', '/pass-products', false, 200],
  P02: ['GET', '/pass-products/{productId}', false, 200],
  P03: ['POST', '/me/passes', true, 201],
  P04: ['GET', '/me/passes', false, 200],
  P05: ['POST', '/me/passes/{passId}/cancel-preview', false, 200],
  P06: ['POST', '/me/passes/{passId}/cancel', true, 200],
  G01: ['GET', '/admin/branches', false, 200],
  G02: ['POST', '/admin/branches', true, 201],
  G03: ['POST', '/admin/branches/{branchId}/photos', true, 201],
  G04: ['PUT', '/admin/branches/{branchId}/info', true, 200],
  G05: ['GET', '/admin/branches/{branchId}', false, 200],
  G06: ['PUT', '/admin/branches/{branchId}/hours', true, 200],
  G07: ['PUT', '/admin/branches/{branchId}/layout', true, 200],
  X01: ['POST', '/admin/branches/{branchId}/stops/preview', false, 200],
  X02: ['POST', '/admin/branches/{branchId}/stops', true, 201],
  X03: ['POST', '/admin/branches/{branchId}/closures/preview', false, 200],
  X04: ['POST', '/admin/branches/{branchId}/closures', true, 201],
  M01: ['GET', '/admin/reservations', false, 200],
  M02: ['GET', '/admin/reservations/{bookingId}', false, 200],
  M03: ['GET', '/admin/reservations/{bookingId}/candidates', false, 200],
  M04: ['POST', '/admin/reservations/{bookingId}/move', true, 200],
  M05: ['POST', '/admin/reservations/{bookingId}/refunds', true, 201],
  M06: ['GET', '/admin/reservations/{bookingId}/refunds', false, 200],
  M07: ['POST', '/admin/reservations/{bookingId}/end', true, 200],
  S01: ['GET', '/admin/stats/branches', false, 200],
  S02: ['GET', '/admin/stats/points', false, 200],
  S03: ['GET', '/admin/transactions', false, 200],
  S04: ['GET', '/admin/members', false, 200],
  S05: ['GET', '/admin/members/{memberId}', false, 200],
  S06: ['GET', '/admin/members/{memberId}/passes', false, 200],
  N01: ['GET', '/admin/mail-failures', false, 200],
  N02: ['POST', '/admin/mail-failures/{failureId}/resend', true, 202],
} as const
