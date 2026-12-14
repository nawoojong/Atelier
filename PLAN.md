# Project Specification: Urban Sketch & Watercolor Atelier Web App

## 1. 프로젝트 개요 (Project Overview)
본 프로젝트는 어반스케치(펜 드로잉 및 투명 수채화) 입문자부터 숙련자, 교육자까지 사용할 수 있는 **올인원 스케치 & 수채화 시각 번역 웹 애플리케이션**이다.
단순히 사진을 그림처럼 꾸며주는 가짜 필터 앱이 아니라, **카메라 렌즈의 왜곡과 과도한 암부 대비를 '수채화 화가의 맑은 시선과 설계도'로 변환**해 주는 고성능 시각 보조 도구를 목표로 한다.

### 핵심 해결 과제 (Core Value Proposition)
1. **원근 왜곡 해결:** 스마트폰 광각 렌즈로 인해 뒤로 넘어가는 건물(3점 투시 키스톤 왜곡)을 어반스케치에 적합한 반듯한 수직선(1·2점 투시)으로 보정하고 눈높이선/소실점을 시각화한다.
2. **투명 수채화 시선 번역:** 사진 특유의 시커먼 암부를 수채화의 투명한 그림자 톤으로 끌어올리고, 수채화 채색 공식인 **물 농도 3단계(Tea → Milk → Honey)** 및 **하이라이트 여백 마스크**로 분해한다.
3. **깔끔한 구조선 추출:** 자잘한 노이즈 질감을 제거하고 실제 펜으로 그은 듯한 핵심 구조 외곽선만 추출한다.
4. **고성능 & 미니멀 UX:** OpenCV.js(Web Worker)와 WebGL2/Canvas 하이브리드 파이프라인을 통해 모바일과 태블릿에서도 60fps의 끊김 없는 조작감을 제공한다.

---

## 2. 권장 기술 스택 및 아키텍처 (Tech Stack & Architecture)

> **AI 에이전트 지침:** 별도의 프레임워크 지정이 없다면 아래의 모던 웹 표준 스택을 기본으로 프로젝트를 초기화할 것.

* **Frontend Framework:** React 18+ (또는 Next.js App Router / Vite + React) + TypeScript
* **Styling & UI:** Tailwind CSS + Lucide Icons (미니멀한 화실 테마, 다크/라이트 뉴트럴 그레이 배경)
* **State Management:** Zustand (전역 파이프라인 상태, 파라미터, 뷰포트 상태 관리)
* **Vision & Rendering Engine (Hybrid Pipeline):**
  * **OpenCV.js (WASM inside Web Worker):** 형태 단순화, 외곽선/컨투어 추출, 원근 변환(`warpPerspective`), `CIE Lab` 색공간 분석, K-Means 팔레트 추출, 인페인팅(`inpaint`) 등 무거운 컴퓨터 비전 연산 전담.
  * **WebGL2 / HTML5 Canvas 2D:** 실시간 뷰포트 Pan/Zoom, 원본-결과물 Split View 블렌딩, 그리드/투시선 벡터 오버레이, 브러시 마스킹 인터랙션 전담.
* **PWA Support:** Service Worker 기반 `.wasm` 및 정적 에셋 로컬 캐싱 (야외 스케치 시 오프라인 동작 지원).

### 2.1 디렉토리 구조 (Recommended Directory Structure)
```text
src/
├── app/ (or pages/)          # 진입점 및 레이아웃
├── components/
│   ├── canvas/               # HybridViewport, SplitSlider, VectorOverlay(그리드/소실점/브러시)
│   ├── panels/               # 4단계 워크플로우 컨트롤 패널 (Frame, Line, Color, Review)
│   └── common/               # 슬라이더, 토글, 모달, 프리셋 버튼
├── workers/
│   ├── opencv.worker.ts      # OpenCV.js 로드 및 메시지 핸들러
│   ├── memoryGuard.ts        # cv.Mat 자동 해제(RAII 패턴) 래퍼 유틸리티
│   └── pipelines/            # 기능별 OpenCV 알고리즘 모듈
│       ├── perspective.ts    # 수직 보정 및 소실점 검출
│       ├── lineArt.ts        # 노이즈 억제 및 벡터형 펜 라인 추출
│       ├── watercolor.ts     # 수채화 시선 보정, Tea-Milk-Honey 3단계 분리, 여백 마스크
│       ├── palette.ts        # K-Means 색상 추출 및 실제 수채화 물감 매칭
│       └── inpaint.ts        # 불필요 요소(전깃줄/차량 등) 생략 브러시 처리
├── store/
│   └── useAtelierStore.ts    # 이미지 버퍼, 현재 탭, 필터 파라미터 상태 관리
├── constants/
│   ├── paperRatios.ts        # 실제 스케치북 비율 프리셋
│   └── watercolorPigments.ts # 실제 수채화 물감 RGB/Lab 데이터셋
└── utils/
    ├── imageProxy.ts         # Preview(1080px) / Export(원본 해상도) 리사이징 유틸
    └── homography.ts         # 내 그림 vs 원본 사진 정렬 유틸
```

---

## 3. 필수 성능 및 메모리 관리 규칙 (Critical Engineering Constraints)

AI 에이전트는 코드 작성 시 아래 4가지 성능 원칙을 **절대적으로 준수**해야 한다.

1. **Main Thread Blocking 금지:**
   * 모든 `cv.*` 연산은 반드시 `opencv.worker.ts` 내부에서만 실행한다.
   * 메인 스레드와 Worker 간 이미지 데이터 전송 시 복사 오버헤드를 막기 위해 `ImageBitmap` 또는 `ArrayBuffer`의 **Transferable Objects** 기능을 사용한다.
2. **OpenCV WASM 메모리 누수 방지 (`withMatScope` 패턴 강제):**
   * OpenCV.js의 `cv.Mat`, `cv.MatVector` 등은 JS 가비지 컬렉터가 해제하지 못하므로 누수 시 모바일 브라우저가 즉시 크래시된다.
   * 반드시 아래와 같은 스코프 기반 메모리 관리 래퍼를 먼저 구현하고 모든 파이프라인에 적용한다.
   ```typescript
   // memoryGuard.ts 예시 패턴
   export function withMatScope<T>(fn: (track: <M extends { delete(): void }>(mat: M) => M) => T): T {
     const allocated: Array<{ delete(): void }> = [];
     const track = <M extends { delete(): void }>(mat: M): M => {
       allocated.push(mat);
       return mat;
     };
     try {
       return fn(track);
     } finally {
       for (let i = allocated.length - 1; i >= 0; i--) {
         try { allocated[i].delete(); } catch (e) { /* ignore already deleted */ }
       }
     }
   }
   ```
3. **이중 해상도 파이프라인 (Dual-Resolution Proxy):**
   * 사용자가 슬라이더를 조작할 때는 긴 변 기준 최대 `1080px`의 `Preview Proxy` 이미지로 연산하여 응답 속도를 `50ms` 이내로 유지한다. (슬라이더 입력에는 `requestAnimationFrame` 또는 `80ms` 쓰로틀링 적용)
   * 최종 이미지 저장 및 레슨 시트(PDF/PNG) 내보내기 시에만 원본 고해상도 이미지로 파이프라인을 1회 실행한다.
4. **비동기 로딩 UX:**
   * OpenCV.js WASM 파일 로드 전에도 앱 UI와 사진 불러오기/크롭은 즉시 동작해야 하며, WASM 로딩 상태는 비침투적인 상태 표시줄로 안내한다.

---

## 4. 워크플로우 기반 4단계 핵심 기능 상세 명세

앱은 어반스케치의 실제 작업 순서에 맞춰 **4개의 모드 탭(1. 구도 Frame → 2. 스케치 Line → 3. 채색 Color & Value → 4. 비교/출력 Review)**으로 구성된다.

---

### [Mode 1] 구도 및 원근 정리 (Frame & Perspective)

스마트폰 기본 갤러리 편집기와 차별화되는 **어반스케처 전용 뷰파인더** 모드이다.

#### 1.1 실제 스케치북 비율 크롭 (Sketchbook Aspect Ratios)
* 자유 비율 외에 실제 화방 규격 프리셋 제공:
  * `몰스킨/한네뮬레 펼침면 ( 파노라마 2 : 1.4 / A4 Landscape Spread )`
  * `수채화 블록 F4 / F6 ( 약 1.35 : 1 )`
  * `트래블러스 노트 펼침면 ( 1 : 1 )`
  * `엽서 사이즈 ( 1.48 : 1 )`
* 부드러운 멀티터치/마우스 Pan, Zoom, 회전(Straighten) 뷰포트 구현.

#### 1.2 어반스케치 미니멀 가이드 오버레이 (Minimal Guides)
* 복잡한 치수 입력식 모눈종이 대신 원터치 토글형 벡터 오버레이 3종 제공:
  1. **펼침면 제본선 (Center Fold Line):** 양면 스케치북 중앙 접히는 선 표시 (주요 피사체가 중앙 제본선에 걸리지 않도록 배치 유도).
  2. **주인공 교차점 (Focal Point Rule of Thirds):** 3분할선 및 시선 집중 교차점 4곳 마킹.
  3. **드래그 기준선 2개 (1 Vertical + 1 Horizontal Reference):** 사용자가 손가락/마우스로 직접 움직여 눈높이선과 기준 건물 기둥 위치 비율만 가늠하는 심플 가이드.

#### 1.3 건물 수직 세우기 & 투시/소실점 파인더 (Vertical Keystone Correction & Vanishing Point)
* **목적:** 위로 찍어 뒤로 넘어가는 건물(3점 투시)을 어반스케치용 1·2점 투시로 반듯하게 세운다.
* **알고리즘 파이프라인 (`perspective.ts`):**
  1. 그레이스케일 변환 후 `cv.Canny` + `cv.HoughLinesP`로 이미지 내 주요 직선 성분 추출.
  2. 수직에 가까운 선분($75^\circ \sim 105^\circ$)들을 클러스터링하여 좌/우 기울기 각도 계산.
  3. **자동 모드:** 검출된 수직 기울기를 평행하게 펴주는 Homography 행렬을 계산하여 `cv.warpPerspective` 적용 (강도 슬라이더 0%~100% 지원).
  4. **수동 보조 모드:** 자동 검출이 어려운 사진을 위해 사용자가 화면 위에서 건물 좌우 기둥에 맞춰 **2개의 기준 직선 핸들**만 드래그하면 즉시 수직으로 펴주는 인터랙션 제공.
  5. **눈높이선 & 소실점 시각화:** 수직이 아닌 경사선(지붕, 창틀 연장선)들의 교차 밀집도를 RANSAC 방식으로 추정하여 **눈높이선(Horizon/Eye-Level)**과 **주요 소실점(1~2개)**을 캔버스 바깥 여백 영역까지 연장된 점선 벡터로 렌더링한다.

#### 1.4 화가의 생략 브러시 (Clutter Removal Inpainting)
* **기능:** 전깃줄, 복잡한 간판, 주차된 차량 등을 브러시로 문지르면 배경으로 자연스럽게 덮어 구도를 단순화한다.
* **구현:** Canvas 위에 사용자가 그린 마스크 레이어(Binary Mask)를 Worker로 전달 → `cv.inpaint(src, mask, dst, radius, cv.INPAINT_TELEA)` 실행 후 베이스 이미지 갱신 (Undo/Redo 스택 지원).

---

### [Mode 2] 펜 스케치 & 형태 단순화 (Line & Mass)

자잘한 점 노이즈 없이 **사람이 펜으로 그은 듯한 깔끔한 구조 외곽선**과 **큰 덩어리(Mass)**를 보여준다.

#### 2.1 형태 단순화 뷰 (Mass Simplification)
* 자잘한 벽돌, 나뭇잎 디테일을 뭉개고 큰 형태 실루엣만 확인하는 모드.
* **구현:** `cv.bilateralFilter`(반복 2~3회) 또는 평균 이동 필터링을 적용하여 엣지는 보존하되 내부 질감만 평탄화한다.

#### 2.2 클린 펜 라인 추출기 (Clean Pen Line Extractor)
* **알고리즘 파이프라인 (`lineArt.ts`):**
  1. 사전 노이즈 억제: `cv.bilateralFilter(gray, smooth, d=9, sigmaColor=75, sigmaSpace=75)`로 미세 질감 제거.
  2. 구조선 추출 (택1 또는 블렌딩 옵션 제공):
     * **Mode A (선명한 펜선 - XDoG / Adaptive Threshold):** 두 개의 서로 다른 $\sigma$ 값을 가진 `cv.GaussianBlur` 차분(DoG) 연산 및 `cv.adaptiveThreshold` 조합으로 선 굵기가 자연스러운 드로잉 라인 생성.
     * **Mode B (깔끔한 윤곽선 - Canny + Contour Filtering):** `cv.Canny` 검출 후 `cv.findContours`를 수행하여 **`cv.arcLength(contour, false) < minLengthThreshold`인 짧은 먼지/자잘한 질감 컨투어를 완전히 제거**한 뒤 흰 종이(또는 미색 수채화지 배경) 위에 어두운 세피아/블랙 잉크색으로 `cv.drawContours` 렌더링.
  3. **사용자 컨트롤 슬라이더 (3종으로 단순화):**
     * `단순화 (Simplify)`: 사전 필터링 및 최소 컨투어 길이 임계값 조절 (디테일 묘사 ↔ 큰 외곽선만).
     * `펜 굵기 (Line Weight)`: 모폴로지 연산 또는 스트로크 두께 조절.
     * `원본 겹치기 (Ghost Photo)`: 추출된 펜 선 아래에 원본 사진을 흐릿하게(0~100%) 깔아 확인.

---

### [Mode 3] 투명 수채화 시선 & 채색 설계도 (Watercolor Vision & Value)

본 앱의 **핵심 차별화 기능**이다. 어둡고 탁한 사진을 투명 수채화 화가의 시각으로 번역한다.

#### 3.1 수채화 부적합 사진 자동 진단 & "맑은 수채화 시선" 보정 (Watercolor Vision Translator)
* **자동 진단:** 이미지 로드 시 `CIE Lab` 색공간의 `L`(명도) 히스토그램을 분석. 암부(`L < 25`) 픽셀 비율이 25% 이상이거나 대비가 과도할 경우 상단에 비침투적 배너 표시:
  > *"암부가 어두워 사진 그대로 그리면 수채화가 탁해지기 쉽습니다. [맑은 수채화 시선]을 켜보세요."*
* **알고리즘 파이프라인 (`watercolor.ts`):**
  1. `RGB` → `CIE Lab` 변환 (`cv.cvtColor`).
  2. **암부 구출 (Shadow Lift):** 비선형 커브(Tone Curve / LUT)를 적용해 시커먼 블랙 영역(`L: 0~25`)을 투명 수채화의 최대 암부 한계선(`L: 32~45`)으로 부드럽게 끌어올리고, 중간 밝기 영역을 화사하게 확장한다.
  3. **투명 그림자 색감 주입 (Transparent Shadow Tint):** 채도가 죽은 회색/검정 암부 영역에 한해 `a`, `b` 채널을 미세 조정하여 실제 수채화에서 그림자를 만들 때 쓰는 **맑은 청보라(Ultramarine + Alizarin) 또는 쿨그레이/웜그레이** 톤이 은은하게 돌도록 색감을 번역한다 (쿨 그림자 ↔ 웜 그림자 슬라이더 제공).
  4. `bilateralFilter`를 가볍게 결합해 사진의 날카로운 디지털 픽셀감을 수채화 물 번짐처럼 정돈한다.

#### 3.2 물 농도 3단계 채색 설계도 (Tea → Milk → Honey Value Map)
* 수채화의 핵심 원리인 **"밝은 곳에서 어두운 곳으로(Light to Dark)"** 3단계 레이어 설계도를 생성한다.
* **알고리즘 파이프라인:**
  1. 보정된 `L` 채널을 부드럽게 블러링한 뒤 Otsu 다중 임계값 또는 분위수 기반 K-Means(1D)로 픽셀 밝기를 4개 구간으로 양자화한다:
     * **Zone 0 - Paper White (종이 여백, 상위 ~10% 최고 명도):** 절대 칠하지 않고 남겨둘 하이라이트.
     * **Zone 1 - Tea (차 농도, 맑은 1차 밑색, 약 55~65% 영역):** 물이 아주 많은 맑은 톤으로 넓게 한 번에 깔아줄 영역.
     * **Zone 2 - Milk (우유 농도, 2차 중간톤/큰 그림자, 약 20~25% 영역):** 건물의 그늘진 면, 나무 덩어리 양감을 잡는 영역.
     * **Zone 3 - Honey (꿀 농도, 3차 디테일 악센트, 하위 5~8% 영역):** 물기 적은 진한 물감으로 창틀 틈새, 인물 발밑 그림자 등 마지막에 톡톡 찍어 그림을 선명하게 조여주는 최소 영역.
  2. **인터랙티브 스텝 뷰어 UI:**
     * `[전체 합본 보기]` / `[Step 1: 여백 남기고 Tea 깔기]` / `[Step 2: Milk 얹기]` / `[Step 3: Honey 악센트 찍기]` 탭 버튼을 눌러 **지금 내 붓이 칠해야 할 영역만 직관적으로 하이라이트**해서 볼 수 있게 구현한다.

#### 3.3 하이라이트 여백 보존 경고 마스크 (Paper-White Masking Guide)
* 초보자가 가장 많이 하는 실수(밝은 곳을 다 칠해버려 그림이 답답해지는 현상)를 막기 위해, **종이 흰색 그대로 비워두어야 할 하이라이트 영역(Zone 0)**을 마젠타/시안 네온 컬러 오버레이(깜빡임 또는 투명도 토글 가능)로 명확히 표시한다.

#### 3.4 실제 수채화 물감 팔레트 추천 (Real Pigment Palette Matcher)
* **구현 (`palette.ts`):**
  1. 수채화 시선으로 보정된 이미지에서 `cv.kmeans`($K = 5 \sim 7$)로 대표 색상을 추출한다.
  2. 내장된 주요 수채화 물감 DB(`watercolorPigments.ts`: 예 - Ultramarine Blue, Cerulean Blue, Burnt Sienna, Yellow Ochre, Quinacridone Rose, Sap Green, Payne's Gray 등 약 24개 표준 단일 안료 데이터)와 `CIE Lab` 색공간 기준 유클리드 색차($\Delta E$)를 계산한다.
  3. 단순 HEX 코드가 아니라 **"추천 물감: 울트라마린 블루 + 번트 시엔나 (쿨그레이 그림자)"** 처럼 실제 화구 팔레트에서 바로 짜서 쓸 수 있는 물감 이름과 조색 가이드를 카드로 표시한다.

---

### [Mode 4] 비교 피드백 & 교육용 시트 출력 (Review & Educator Tools)

독학자의 형태 교정과 어반스케치 강사의 수업 자료 제작을 원클릭으로 지원한다.

#### 4.1 내 스케치 vs 원본 자동 정렬 오버레이 (My Sketch Alignment Overlay)
* **시나리오:** 사용자가 종이에 그린 스케치나 완성작을 스마트폰 카메라로 찍어 업로드한다.
* **알고리즘 파이프라인 (`homography.ts`):**
  1. 자동 정렬 시도: 원본(또는 라인 추출본)과 내 그림 이미지 간 `ORB` 특징점 검출 및 매칭 후 `cv.findHomography`로 종이 각도 비뚤어짐을 자동 보정 시도.
  2. **4점 코너 핀 수동 보정 (필수 폴백):** 연필/펜 선과 실제 사진은 특징점 매칭이 실패할 수 있으므로, 사용자가 찍은 스케치북의 **네 모서리(또는 기준점 4곳)를 드래그**하면 `cv.getPerspectiveTransform`으로 원본 구도와 1:1로 정확히 겹쳐주는 직관적인 UI를 반드시 함께 제공한다.
  3. **비교 뷰 모드:** 투명도 페이더(Opacity Slider), 반반 가르기(Split Curtain), 내 펜선만 붉은색으로 변환해 원본 위에 겹쳐 형태 틀어짐 확인하기(Redline Check) 기능 제공.

#### 4.2 교육용 1클릭 워크시트 생성기 (One-Click Lesson Sheet Exporter)
* 강사나 학습 기록자가 버튼 한 번만 누르면 고해상도 Canvas 합성으로 아래 5단계가 깔끔하게 편집된 **인쇄/공유용 A4 가로(또는 세로) 레슨 시트 PNG / PDF**를 즉시 다운로드한다.
  1. 보정된 구도 & 투시/소실점 가이드 이미지
  2. 클린 펜 스케치 라인 가이드
  3. Tea - Milk - Honey 3단계 수채화 명도 맵
  4. 맑은 수채화 시선 보정 레퍼런스
  5. 추출된 추천 수채화 물감 팔레트 스워치 및 메모란

---

## 5. UI / UX 디자인 가이드라인 ("디지털 아틀리에")

1. **점진적 공개 (Progressive Disclosure):**
   * 첫 화면은 사진을 드롭하거나 샘플 어반스케치 사진(유럽 골목, 카페 외관 등 2~3장 기본 내장)을 즉시 체험할 수 있는 간결한 캔버스 중심 구조로 구성한다.
   * 화면의 **80~85% 이상은 항상 이미지 캔버스**가 차지해야 하며, 컨트롤 패널은 하단 플로팅 도크(모바일) 또는 우측 슬림 사이드바(태블릿/데스크톱)에 배치한다.
2. **색감 왜곡 없는 뉴트럴 테마:**
   * 수채화 색감과 명도를 정확히 판단할 수 있도록 UI 배경은 채도가 없는 **Neutral Charcoal (`#1E1E20`)** 또는 **Warm Paper Gray (`#F4F2ED`)** 테마 토글을 제공한다.
3. **화가 친화적 손맛 제스처:**
   * **Long-Press 원본 비교:** 어느 탭에서든 캔버스를 길게 누르고 있는 동안에는 보정 전 원본 사진을 즉시 보여주고, 손을 떼면 현재 작업 뷰로 돌아온다.
   * **Before / After Split Curtain:** 캔버스 위 분할 핸들을 좌우로 밀어 원본과 수채화 시선/라인 추출본을 실시간 비교할 수 있는 토글 버튼을 상단에 상시 배치한다.
   * 야외나 책상 위에서 아이패드·태블릿을 거치해 두고 한 손으로 조작하기 편하도록 모든 슬라이더 핸들과 터치 타겟 높이를 최소 `44px` 이상으로 큼직하게 설계한다.

---

## 6. 단계별 구현 마일스톤 (Implementation Roadmap for AI Agent)

AI 에이전트는 한 번에 모든 코드를 무리하게 작성하지 말고, 아래 순서대로 모듈을 구축하며 동작을 검증할 것.

* **Milestone 1 (Foundation & Worker Pipeline):**
  * 프로젝트 스캐폴딩 + Zustand 스토어 구축.
  * `opencv.worker.ts`, `withMatScope` 메모리 가드, `1080px` 프록시 리사이저 구현.
  * 확대/축소/이동 및 Long-Press 원본 비교, Split View가 가능한 메인 `HybridViewport` 캔버스와 샘플 이미지 로더 완성.
* **Milestone 2 (Mode 1 & Mode 2 - Frame & Clean Sketch):**
  * 스케치북 비율 크롭 및 미니멀 가이드(제본선, 3분할, 드래그 기준선 2개) 벡터 오버레이 구현.
  * 건물 수직 세우기(`warpPerspective` 자동 + 2선 수동 핸들) 및 눈높이선/소실점 오버레이 구현.
  * `bilateralFilter` + `Canny/DoG` + 짧은 컨투어 제거 기반의 클린 펜 라인 추출기 구현.
* **Milestone 3 (Mode 3 - Watercolor Vision & 3-Step Value):**
  * `CIE Lab` 기반 암부 구출 & 투명 그림자 톤 보정 파이프라인 및 자동 진단 배너 구현.
  * `Paper White → Tea → Milk → Honey` 농도 단계별 인터랙티브 스텝 뷰어 및 하이라이트 네온 경고 마스크 구현.
  * K-Means 색상 추출 및 실제 수채화 물감 DB($\Delta E$) 매칭 카드 UI 구현.
* **Milestone 4 (Mode 4 & Polish - Inpaint, Review & PWA):**
  * 전깃줄/방해물 생략 인페인팅 브러시 구현.
  * 내 스케치 사진 4점 코너 핀/자동 정렬 오버레이 비교기 및 1클릭 교육용 레슨 시트 PNG 내보내기 구현.
  * PWA 오프라인 캐싱 및 모바일/태블릿 터치 반응성 최종 폴리싱.