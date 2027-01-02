// All fixtures are synthetic. Keep the clock independent of the host timezone.
const at = (day, time) => "2027-01-" + day + "T" + time + ":00+09:00";
const now = at("02", "10:00"),
  start = at("03", "10:00"),
  end = at("03", "11:30");
const createdAt = at("01", "11:30"),
  cancelledAt = at("02", "10:03");
const expiresAt = at("02", "10:15");
export const serverTime = (id) =>
  ({
    R06: at("02", "10:01"),
    P05: at("02", "10:02"),
    P06: cancelledAt,
    R07: createdAt,
  })[id] ?? now;

const account = {
  id: "u1",
  loginId: "sample_01",
  email: null,
  verified: false,
  role: "MEMBER",
};
const password = "********";
const photo = {
  id: "img1",
  url: "https://129.203.154.9/media/00000000-0000-4000-8000-000000000001",
};
const place = {
  name: "강남점",
  region: "서울",
  address: "서울 강남구 테헤란로 일대 (역삼동)",
};
const reviewInput = {
  rating: 5,
  keywords: ["집중되는 칸막이"],
  body: "칸막이가 있어 집중하기 좋았습니다.",
};
const review = {
  id: "rv1",
  rating: reviewInput.rating,
  keywords: reviewInput.keywords,
  nickname: "예시회원",
  isDemo: false,
  body: reviewInput.body,
  createdAt,
};
const reviewSummary = {
  averageRating: 5,
  reviewCount: 1,
  demoCount: 0,
  ratingCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 1 },
  highlights: [{ keyword: review.keywords[0], count: 1 }],
};
const week = Array.from({ length: 7 }, (_, i) => ({
  weekday: i + 1,
  mode: "ALL_DAY",
  open: "00:00",
  close: "00:00",
  nextDay: true,
}));
const page = (...items) => ({ items, nextCursor: null });
const amount = 30000;
const topup = {
  id: "e1",
  at: now,
  kind: "TOPUP",
  delta: amount,
  balance: amount,
  bookingId: null,
  passId: null,
  branchId: null,
};
const slot = { start, end, branchId: "b1" };
const selection = { ...slot, seatId: "b1s1" };
const details = { ...selection, branchName: place.name, seatLabel: "A1" };
const charged = 8000;
const booking = {
  ...details,
  id: "r1",
  status: "SCHEDULED",
  passId: null,
  charged,
  refunded: 0,
  cancellable: true,
  cancelRefund: charged,
  cause: null,
  changedAt: now,
  endedAt: null,
  rev: "v1",
};
const memberBooking = { ...booking, reviewStatus: "UNAVAILABLE" };
const product = {
  id: "pr1",
  scope: "BRANCH",
  branchId: "b1",
  branchName: place.name,
  price: 150000,
};
const pass = {
  id: "p1",
  product,
  purchasedAt: now,
  position: 1,
  status: "WAITING",
  expectedStart: null,
  startsAt: null,
  expiresAt: null,
  cancelledAt: null,
  cancellable: true,
  rev: "v1",
};
const purchase = {
  id: "e2",
  at: now,
  kind: "BUY_PASS",
  delta: -product.price,
  balance: 50000,
  bookingId: null,
  passId: pass.id,
  branchId: product.branchId,
};
const refund = {
  ...purchase,
  id: "e3",
  at: cancelledAt,
  kind: "PASS_RETURN",
  delta: product.price,
  balance: purchase.balance + product.price,
};

export const requests = {
  H01: {
    loginId: account.loginId,
    password,
    passwordConfirm: password,
    terms: true,
    privacy: true,
  },
  H05: { loginId: account.loginId, password, target: account.role },
  R02: selection,
  R03: { quoteId: "q1" },
  R06: { rev: booking.rev },
  R07: reviewInput,
  W02: { amount },
  P03: { productId: product.id, expectedPrice: product.price },
  P06: { previewId: "pc1", confirmedIndirectIds: [] },
};
export const responses = {
  B01: {
    ...page({
      id: "b1",
      ...place,
      cover: photo,
      openNow: true,
      distanceM: null,
      todayOpen: "00:00",
      reviewSummary,
    }),
    regions: [place.region],
  },
  B02: {
    ...place,
    lat: 37.5,
    lng: 127.03,
    facilities: ["Wi-Fi"],
    guide: "지정 좌석 이용",
    policy: "시작 전 취소 가능",
    id: "b1",
    photos: [photo],
    week,
    closedDates: [],
    openNow: true,
    reviewSummary,
    recentReviews: [review],
    reviewKeywords: ["집중되는 칸막이", "안정적인 Wi-Fi"],
  },
  B03: page(review),
  H01: { account },
  H05: { account },
  H06: account,
  R01: {
    ...slot,
    seats: [
      {
        id: selection.seatId,
        label: "A1",
        x: 0.25,
        y: 0.4,
        features: ["LAPTOP", "PARTITION"],
        availability: "FREE",
        matches: true,
      },
      {
        id: "b1s2",
        label: "A2",
        x: 0.55,
        y: 0.4,
        features: ["GROUP"],
        availability: "STOPPED",
        matches: false,
      },
    ],
    memberConflict: false,
    memberBookingIds: [],
  },
  R02: {
    ...details,
    price: {
      normal: charged,
      due: charged,
      passId: null,
      balance: amount,
      missing: 0,
      passProduct: null,
    },
    quoteId: requests.R03.quoteId,
    expiresAt,
  },
  R03: booking,
  R04: page(memberBooking),
  R05: memberBooking,
  R06: {
    ...booking,
    status: "CANCELLED",
    refunded: charged,
    cancellable: false,
    cancelRefund: 0,
    cause: "USER",
    changedAt: serverTime("R06"),
    rev: "v2",
  },
  R07: { review, reviewSummary },
  W01: {
    ...page(topup),
    balance: amount,
    options: [10000, 30000, 50000, 100000],
  },
  W02: { entry: topup, balance: amount },
  P01: page(product, {
    id: "pr2",
    scope: "ALL",
    branchId: null,
    branchName: null,
    price: 200000,
  }),
  P02: product,
  P03: { pass, balance: purchase.balance, entry: purchase },
  P04: page({ ...pass, expectedStart: start }),
  P05: {
    previewId: requests.P06.previewId,
    expiresAt: at("02", "10:17"),
    allowed: true,
    refund: product.price,
    cancelIds: ["r2"],
    passId: pass.id,
    remainingOrder: [],
    indirectCancelIds: [],
  },
  P06: {
    pass: {
      ...pass,
      position: null,
      status: "CANCELLED",
      cancelledAt,
      cancellable: false,
      rev: "v2",
    },
    cancelledIds: ["r2"],
    remainingOrder: [],
    balance: refund.balance,
    entry: refund,
    indirectCancelIds: [],
  },
};

export function parameterValue(id, p) {
  if (p.in === "header") return "sample-" + id + "-01";
  return {
    ...slot,
    bookingId: id === "R07" ? "r0" : booking.id,
    passId: pass.id,
    productId: product.id,
  }[p.name];
}

export function errorExample(status, code, id, requestId) {
  const messages = {
    400: "요청 값을 확인하세요.",
    401: "인증이 필요하거나 로그인 정보가 올바르지 않습니다.",
    403: "요청 권한을 확인하세요.",
    404: "대상을 찾을 수 없습니다.",
    409: "현재 상태에서 처리할 수 없습니다.",
    415: "요청 형식을 확인하세요.",
    422: "입력 조건을 확인하세요.",
    429: "잠시 후 다시 시도하세요.",
    500: "처리 중 오류가 발생했습니다.",
    503: "일시적으로 사용할 수 없습니다.",
  };
  const message = messages[status],
    result = { code, message, requestId };
  if (status === "429") result.retryAfterSec = 30;
  if (["400", "422"].includes(status)) {
    const field =
      {
        INVALID_TIME: id === "R01" ? "query.start" : "body.start",
        INVALID_REVIEW: "body.rating",
        INVALID_AMOUNT: "body.amount",
        INVALID_LOGIN_ID: "body.loginId",
      }[code] || "request";
    result.fields = [{ field, reason: message }];
  }
  return result;
}

// Supply examples on nested schemas too, including nullable anyOf branches.
export function temporalExamples(obj, key = "", sample) {
  if (!obj || typeof obj !== "object") return;
  if (obj.format === "date-time")
    obj.example =
      sample ??
      { start, end, createdAt, expectedStart: start, expiresAt, cancelledAt }[
        key
      ] ??
      now;
  if (obj.format === "date") obj.example = "2027-01-02";
  if (obj.pattern?.endsWith("[0-5]\\d$") && !obj.format) obj.example = "10:00";
  for (const [k, child] of Object.entries(obj)) {
    if (k === "example") continue;
    temporalExamples(
      child,
      k === "anyOf" || Array.isArray(obj) ? key : k,
      k === "schema" ? obj.example : undefined,
    );
  }
}
