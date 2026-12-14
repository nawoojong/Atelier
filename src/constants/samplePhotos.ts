import onePointPhoto from '../../sample_1p.webp?url'
import twoPointPhoto from '../../sample_2p.jpeg?url'
import threePointPhoto from '../../sample_3p.jpeg?url'

export interface SamplePhotoPreset {
  id: '1pt' | '2pt' | '3pt'
  badge: string
  title: string
  subtitle: string
  url: string
  thumbnailUrl: string
}

export const PERSPECTIVE_TEST_SAMPLES: SamplePhotoPreset[] = [
  {
    id: '1pt',
    badge: '1점 투시',
    title: '중심 골목',
    subtitle: '중앙 소실점 · 건물 수직선 비교',
    url: onePointPhoto,
    thumbnailUrl: `${import.meta.env.BASE_URL}sample-thumbs/1p.jpg`,
  },
  {
    id: '2pt',
    badge: '2점 투시',
    title: '코너 카페 거리',
    subtitle: '좌우 소실점 · 코너 건물 비교',
    url: twoPointPhoto,
    thumbnailUrl: `${import.meta.env.BASE_URL}sample-thumbs/2p.jpg`,
  },
  {
    id: '3pt',
    badge: '3점 투시',
    title: '고층부 조감 거리',
    subtitle: '수직축 수렴 · 3점 투시 분석',
    url: threePointPhoto,
    thumbnailUrl: `${import.meta.env.BASE_URL}sample-thumbs/3p.jpg`,
  },
]
