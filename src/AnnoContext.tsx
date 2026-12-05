import { createContext, useContext } from 'react'
import type { Annotation, AnnotationColor } from './types'

export interface AnnoApi {
  enabled: boolean
  color: AnnotationColor
  /** 这块板上的全部标注 */
  list: Annotation[]
  add: (
    pinId: string,
    a: { page: number; rects: number[][]; text?: string; color: AnnotationColor },
  ) => void
  remove: (id: string) => void
}

export const AnnoCtx = createContext<AnnoApi | null>(null)

export const useAnno = () => useContext(AnnoCtx)
