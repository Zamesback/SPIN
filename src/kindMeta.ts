import type { EvidenceKind, RelationKind } from './types'

export const KIND_LABEL: Record<EvidenceKind, string> = {
  web: '网页',
  pdf: 'PDF',
  image: '图像',
  markdown: 'Markdown',
  office: 'Office',
  note: '便签',
}

export const KIND_GLYPH: Record<EvidenceKind, string> = {
  web: '◍',
  pdf: '▤',
  image: '▣',
  markdown: '≡',
  office: '❖',
  note: '✎',
}

export const KIND_COLOR: Record<EvidenceKind, string> = {
  web: '#6f93b8',
  pdf: '#b8563f',
  image: '#8a7ab0',
  markdown: '#4f8f7a',
  office: '#4a6fa5',
  note: '#c9a227',
}

export const RELATION_LABEL: Record<RelationKind, string> = {
  time: '时间',
  causal: '因果',
  'same-entity': '同一主体',
  contradiction: '矛盾',
  ownership: '资金/股权',
}

export const RELATION_COLOR: Record<RelationKind, string> = {
  time: '#7d8b96',
  causal: '#6f9a5a',
  'same-entity': '#c07a2c',
  contradiction: '#c0392b',
  ownership: '#9467bd',
}
