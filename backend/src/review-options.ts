import { type Data, stable } from "./common.js";

// Local portfolio descriptions, keyed by the initial branch identity. No edits
// to the admin record, photo manifest or the historical branch configuration.
const profiles: [string, string, number, number, string, string, string][] = [
  [
    "강남",
    "서울",
    37.5,
    127.03,
    "서울 강남구 테헤란로 일대 (역삼동)",
    "도심 전망 창가 테이블",
    "탁 트인 전망",
  ],
  [
    "홍대",
    "서울",
    37.55,
    126.92,
    "서울 마포구 와우산로 일대 (상수동)",
    "개별 독서등",
    "편한 독서등",
  ],
  [
    "동탄",
    "경기",
    37.2,
    127.1,
    "경기 화성시 동탄중앙로 일대 (반송동)",
    "원형 스터디 테이블",
    "아늑한 분위기",
  ],
  [
    "인천",
    "인천",
    37.45,
    126.7,
    "인천 남동구 구월로 일대 (구월동)",
    "창가 테이블",
    "시원한 창가",
  ],
  [
    "강릉",
    "강원",
    37.75,
    128.89,
    "강원 강릉시 경강로 일대",
    "숲이 보이는 긴 테이블",
    "나무가 보이는 창",
  ],
  [
    "청주",
    "충북",
    36.64,
    127.49,
    "충북 청주시 상당구 상당로 일대",
    "개별 선반 조명",
    "따뜻한 조명",
  ],
  [
    "천안",
    "충남",
    36.8,
    127.15,
    "충남 천안시 동남구 대흥로 일대",
    "높은 칸막이와 독서등",
    "깊은 개인석",
  ],
  [
    "대전",
    "대전",
    36.35,
    127.38,
    "대전 서구 둔산로 일대 (둔산동)",
    "원형 창가 테이블",
    "환한 자연광",
  ],
  [
    "세종",
    "세종",
    36.48,
    127.29,
    "세종 한누리대로 일대 (나성동)",
    "아치창 옆 공동 테이블",
    "쾌적한 채광",
  ],
  [
    "전주",
    "전북",
    35.82,
    127.15,
    "전북 전주시 완산구 팔달로 일대",
    "목재 격자창과 긴 테이블",
    "차분한 한옥 분위기",
  ],
  [
    "순천",
    "전남",
    34.95,
    127.49,
    "전남 순천시 중앙로 일대",
    "정원 쪽 통창 테이블",
    "초록빛 정원 전망",
  ],
  [
    "광주",
    "광주",
    35.16,
    126.85,
    "광주 서구 상무중앙로 일대",
    "원형 테이블과 개별 조명",
    "따스한 실내 색감",
  ],
  [
    "경주",
    "경북",
    35.85,
    129.22,
    "경북 경주시 중앙로 일대",
    "격자창 옆 공동 테이블",
    "고즈넉한 공간",
  ],
  [
    "창원",
    "경남",
    35.23,
    128.68,
    "경남 창원시 성산구 중앙대로 일대",
    "각도 조절 독서등",
    "쓰기 편한 조명",
  ],
  [
    "대구",
    "대구",
    35.87,
    128.6,
    "대구 중구 국채보상로 일대",
    "중정 쪽 창가 좌석",
    "뜰이 보이는 창",
  ],
  [
    "울산",
    "울산",
    35.54,
    129.31,
    "울산 남구 삼산로 일대",
    "상단 채광창과 책상 조명",
    "은은한 채광",
  ],
  [
    "부산",
    "부산",
    35.18,
    129.08,
    "부산 연제구 중앙대로 일대 (연산동)",
    "통창 옆 긴 테이블",
    "개방감 있는 창가",
  ],
  [
    "제주",
    "제주",
    33.5,
    126.53,
    "제주 제주시 중앙로 일대 (이도동)",
    "목재 개인석과 독서등",
    "포근한 나무 책상",
  ],
  [
    "수원",
    "경기",
    37.26,
    127.02,
    "경기 수원시 권선구 권선로 일대",
    "아치형 공간과 원형 테이블",
    "여유로운 공간",
  ],
  [
    "잠실",
    "서울",
    37.51,
    127.1,
    "서울 송파구 올림픽로 일대 (잠실동)",
    "반투명 칸막이와 독서등",
    "눈이 편한 조명",
  ],
];
export const localReviews = () =>
  process.env.LOCAL_HTTP === "1" &&
  ["development", "test"].includes(process.env.NODE_ENV ?? "");
function profile(b: Data) {
  const p = profiles[Number(b.id.slice(1)) - 1];
  if (
    localReviews() &&
    p &&
    b.name === p[0] + "점" &&
    b.region === p[1] &&
    b.lat === p[2] &&
    b.lng === p[3]
  )
    return p;
}
export function publicInfo(b: Data) {
  const p = profile(b);
  if (!p) return b;
  const initial =
    b.address ===
    p[1] + " " + p[0] + " 예시로 " + b.id.slice(1) + " (가상 지점)";
  return {
    ...b,
    address: initial ? p[4] : b.address,
    facilities:
      stable(b.facilities) === stable(["Wi-Fi", "콘센트", "정수기"])
        ? [...b.facilities, p[5]]
        : b.facilities,
    guide:
      b.guide === "가상 독서실입니다. 컴퓨터는 제공하지 않습니다."
        ? "예약한 좌석을 이용해 주세요. 노트북은 사용 가능 좌석에서만 이용할 수 있으며 컴퓨터는 제공하지 않습니다."
        : b.guide,
  };
}
export function reviewKeywords(b: Data) {
  const has = (feature: string) =>
    b.seats.some((s: Data) => s.features.includes(feature));
  return [
    profile(b)?.[6] ?? "편안한 분위기",
    has("PARTITION") && "집중되는 칸막이",
    has("GROUP") && "함께 공부하기 좋아요",
    b.facilities.includes("콘센트") && "편리한 콘센트",
    b.facilities.includes("Wi-Fi") && "안정적인 Wi-Fi",
    b.week.every((d: Data) => d.mode === "ALL_DAY")
      ? "24시간 이용"
      : b.week.some((d: Data) => d.nextDay)
        ? "늦은 시간 이용"
        : "편리한 운영시간",
    "깔끔한 책상",
    has("LAPTOP") && "노트북 쓰기 좋아요",
  ].filter((x): x is string => !!x);
}
