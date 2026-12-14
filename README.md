# Atelier — Urban Sketch & Watercolor Studio

사진을 바탕으로 구도·원근, 펜선, 수채화 명도, 스케치 리뷰를 준비하는 브라우저 앱입니다. 사진은 브라우저 안에서 처리합니다.

## 시작하기

```sh
npm install
npm run dev
```

## 사진 입력

- 카메라 촬영, 앨범/파일 선택, 드래그 앤 드롭
- 사용자가 제공한 1점·2점·3점 투시 샘플을 시작 화면 또는 캔버스의 `투시 샘플` 메뉴에서 선택
- 샘플 출처: `sample_1p.webp`, `sample_2p.jpeg`, `sample_3p.jpeg`

## 현재 구현

- 4단계 Frame / Line / Color / Review 워크플로우
- 1080px 미리보기 프록시와 OpenCV.js Web Worker
- 종이 비율 크롭, 캔버스 pan/zoom, 가이드, 원본 비교
- OpenCV 기반 투시 분석/보정, 선화, 수채화 명도/팔레트 파이프라인
- 방해물 인페인트, 스케치 비교, PNG 및 A4 레슨 시트 PNG 출력

## 확인 명령

```sh
npm run build
npm test
```

현재 자동 소실점 검출은 제공된 세 샘플 사진에서 점을 찾지 못했습니다. 샘플 선택과 OpenCV 처리 자체는 동작하지만, 투시 검출 결과는 실제 사진 기준으로 추가 조정이 필요합니다. 자세한 구현 및 미완료 항목은 [HANDOFF.md](./HANDOFF.md)를 참고하세요.
