# 홈 이용권·포인트 배너

[배너 컴포넌트](../src/benefits.tsx)와 [스타일](../src/benefits.css)은 [공통 색상](tokens.json)의 passSurface와 pointSurface를 단색으로 사용한다. 제목과 링크 문구는 HTML로 표시한다. 이미지에는 별도 문구가 없으므로 장식 이미지로 처리한다.

| 슬라이드 | 로컬 이미지 | 목적지 |
| --- | --- | --- |
| 첫 이용부터 한 달 · 무제한 이용권 | [src/assets/pass.webp](../src/assets/pass.webp) | `#products` |
| 예약에 필요한 만큼 · 포인트 충전 | [src/assets/wallet.webp](../src/assets/wallet.webp) | `#topup` |

두 이미지는 내장 imagegen 도구로 각각 새로 생성했다. 원본은 투명 배경의 1536×1024 PNG이며 기존 cwebp로 알파 채널을 보존해 900×600 WebP로 저장했다. 품질 88, 알파 품질 90, 압축 방식 6을 사용했다. 이용권은 74,712바이트, 지갑은 62,486바이트다. 프로젝트에는 최적화된 파일만 사용한다.

기본 자동 전환 간격은 7초다. 동작 줄이기 설정에서는 정지 상태로 시작한다. 항목 이름을 누르거나 좌우 방향키를 쓰거나 가로로 밀면 선택이 고정된다. 재생 버튼으로 다시 시작할 수 있다. 링크 본문을 누르면 선택된 목적지로 들어간다. 이름 버튼의 터치 높이는 48px이고 현재 항목에는 2px 밑줄을 표시한다.

## 이용권 생성 프롬프트

Use case: stylized-concept. Create ONE premium, refined 3D editorial product illustration, a transparent cutout for the right-hand artwork of a Korean study-space booking app carousel. Wide landscape 3:2 canvas. This file is only the artwork layer. Center a compact, boldly readable sculpture using about 88% of the width and 84% of the height, with a little clear padding on all sides. Entire object visible. Three-quarter perspective, seen a little from above, gentle diagonal movement. Elegant tactile art direction, soft sculpted bevels, precise edge highlights, subtle fine material texture and realistic ambient occlusion. Softbox light from upper left and delicate cool rim light. A faint soft translucent contact shadow directly beneath the floating objects. No background, no ground plane, no UI, no frame, no words, no letters, no numbers, no logo, no currency signs, no extra decorations. Subject: two thick premium study membership tickets stacked in a slightly offset fan, the front pass in luminous frosted periwinkle lavender, with a sharply defined semicircular notch on each short edge, a vertical row of neat fine perforations and a single embossed four-point pearly star. The rear pass is pearly cool silver with a soft lilac edge. A saturated deep violet folded satin bookmark ribbon with a V cut hangs over one corner. The ticket faces are simple and beautiful, facing the viewer, tilted upward to the right. Clear sophisticated silhouette.

## 포인트 생성 프롬프트

Use case: stylized-concept. Create ONE premium, refined 3D editorial product illustration, a transparent cutout for the right-hand artwork of a Korean study-space booking app carousel. Wide landscape 3:2 canvas. This file is only the artwork layer. Center a compact, boldly readable sculpture using about 88% of the width and 84% of the height, with a little clear padding on all sides. Entire object visible. Three-quarter perspective, seen a little from above, gentle diagonal movement. Elegant tactile art direction, soft sculpted bevels, precise edge highlights, subtle fine material texture and realistic ambient occlusion. Softbox light from upper left and delicate cool rim light. A faint soft translucent contact shadow directly beneath the floating objects. No background, no ground plane, no UI, no frame, no words, no letters, no numbers, no logo, no currency signs, no extra decorations. Subject: an elegant small plump folded apricot peach leather wallet with a rounded snap tab and a brushed brass stud, meticulous edge stitching, cream lining, a single ivory card peeking out of the top. Two thick gleaming golden reward coins hover above the wallet at different heights, each has a single embossed four-point star and milled rims. Clear readable front face, slight playful tilt. Refined warm honey, soft peach and ivory palette with richer caramel edge accents.

## 검증

프론트 루트에서 `node tests/benefits.mjs`로 이미지 디코딩, 시간 경과와 정지, 동작 줄이기, 양방향 스와이프, 키보드, 누르는 도중 전환 방지 및 이용권 로그인 복귀를 확인한다. `node tests/mobile.mjs`는 네 가지 화면 폭에서 정렬과 충전 흐름을 점검한다. 두 테스트는 인증과 쓰기를 모의 처리한다. 기본 주소는 루프백이며 기존 Wi-Fi 버전은 환경 변수 `STUDYROOM_ORIGIN`에 해당 사설 주소를 지정해 확인한다.
