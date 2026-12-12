/**
 * Spin 数据模型 —— 与 docs/00-概念与架构.md 第 7 节保持一致
 *
 * 核心：证据是全局的，位置是每块板私有的。
 *   Library ──> Evidence（内容，全局唯一）
 *   Board   ──> Pinned（引用 + 这块板上的位置/旋转/批注）
 *           ──> Relation（连的是 Pinned，不是 Evidence）
 */

export type EvidenceKind =
  | 'web'
  | 'pdf'
  | 'image'
  | 'markdown'
  | 'office'
  | 'note'

export type Fidelity = 'L0' | 'L1' | 'L2'

export interface EvidenceAsset {
  ref: string
  mime: string
  bytes: number
  hash: string
}

export interface EvidenceSource {
  url?: string
  title: string
  /** 站点 / 出版物 / 文件名 */
  origin?: string
  author?: string
  publishedAt?: string
  domain?: string
  capturedAt: string
  capturedBy: 'server' | 'bookmarklet' | 'url' | 'upload' | 'manual'
  fidelity?: Fidelity
}

export interface Evidence {
  /** 这份素材属于哪块板（一块板 = 一个包；不填 = 老数据，迁移时补） */
  boardId?: string
  id: string
  kind: EvidenceKind
  asset: EvidenceAsset
  source: EvidenceSource
  /** Readability / 解析产物 */
  extracted?: {
    /** Markdown 正文 */
    text?: string
    entity?: string
    /** 这份材料里最要紧的一句 */
    quote?: string
    pages?: number
  }
  createdAt: string
  /**
   * 书签小工具抓到的东西。
   * ref 指向 IndexedDB 里的 HTML（不再塞进快照，否则一个页面就撑爆 5MB 配额）；
   * html 字段只为兼容老数据，启动时会自动迁移进 IndexedDB。
   */
  captured?: {
    ref?: string
    html?: string
    text?: string
    /** AI 把抓到的正文重述成 Markdown —— 可读性比原文好得多 */
    md?: string
    /** Readability 抽出来的干净正文 HTML（阅读模式） */
    readerHtml?: string
    readerTitle?: string
  }
  /** 从本地拖进来的原件信息 */
  file?: { name: string; mime: string; size: number; label: string }
  /** 卡片展示方式：阅读模式 / 原样截图 */
  viewMode?: 'reader' | 'raw'
  /** 试过但没有可提取正文 —— 记住它，不要把同一个失败反复重跑 */
  aiNoText?: boolean
  /** 卡片正面那句 60 字摘要（AI 开的时候自动生成，只算一次） */
  aiCard?: string
  /** AI 摘要缓存：算一次就够了，不要每次打开都重算 */
  aiSummary?: {
    summary: string
    points: string[]
    holes: string[]
    at: string
    model: string
  }
}

export type RelationKind =
  | 'time'
  | 'causal'
  | 'same-entity'
  | 'contradiction'
  | 'ownership'

/** 锚点：连到元素内部的某一段，而不是卡片边缘 */
export interface Anchor {
  page?: number
  scrollY?: number
  /** 块内归一化坐标 0~1 */
  rect?: [number, number, number, number]
}

export interface Relation {
  id: string
  fromPin: string
  toPin: string
  fromAnchor?: Anchor
  toAnchor?: Anchor
  kind: RelationKind
  label?: string
  /** 这行字已经变成粉笔字对象了（指向 ChalkText.id），就不再画成胶囊标签 */
  labelChalkId?: string
  /** AI 连出来的：重排时会被整批替换，手画的不会被动 */
  byAI?: boolean
}

export interface Placement {
  x: number
  y: number
  w: number
  h: number
  /** 0.5°~2°，物理感全靠它 */
  rotation: number
  z: number
}

export interface Pinned {
  id: string
  evidenceId: string
  placement: Placement
  roles: string[]
  viewport?: { page?: number; scrollY?: number }
}

export interface TrackStep {
  focus: string[]
  /** 世界坐标下的镜头（画布中心 + 缩放） */
  camera: { x: number; y: number; z: number }
  litRelations?: string[]
  narration?: string
  transition?: 'cut' | 'pan' | 'zoom'
  /** 这一步停留多久（毫秒）——从录制时的真实节奏还原 */
  hold?: number
}

/** 一次聚焦访问：讲述时每双击一块就产生一条 */
export interface FocusVisit {
  pinId: string
  camera: { x: number; y: number; z: number }
  at: number
}

export interface DirectorTrack {
  name: string
  steps: TrackStep[]
}

/** 标注色：只要 3 个，别给用户一个调色盘 */
export type AnnotationColor = 'amber' | 'red' | 'green'

/**
 * 系统层标注：不碰原文件。
 * rects 一律是「归一化坐标」（0–1，相对那张页面/那张图/那个文档），
 * 所以缩放、重渲染、换设备都不会错位。
 */
export interface Annotation {
  id: string
  /** 标在哪块证据上（板内） */
  pinId: string
  /** PDF 页码（1 起）；图片 / 网页 / 文档统一为 0 */
  page: number
  /** 归一化矩形 [x0,y0,x1,y1] */
  rects: number[][]
  /** 被标的原文（有的话），用来做锚点校验和以后 AI 引用 */
  text?: string
  color: AnnotationColor
  createdAt: string
}

export interface Board {
  id: string
  title: string
  template: 'timeline' | 'entity' | 'hypothesis' | 'reading' | 'blank'
  pins: Pinned[]
  relations: Relation[]
  /** 待钉托盘：Evidence.id */
  tray: string[]
  /** 预留：将来把「讲过的路径」沉淀成脚本时用 */
  tracks: DirectorTrack[]
  /** 粉笔字与划线（背景层，压在纸下面） */
  chalk: ChalkStroke[]
  /** 打字的粉笔字 */
  chalkText: ChalkText[]
  /** 形状笔迹：箭头 / 直线 / 圆圈（可拖动对象） */
  chalkShapes: ChalkShape[]
  /** 系统层标注（荧光笔） */
  annotations: Annotation[]
  /** 黑板左上角的要点摘要（不是目录，是给整块板看的 3–6 条） */
  summary: string[]
  /** 左上角标题/要点用的字体 id（CHALK_FONTS）；不填 = 手写体 */
  noteFont?: string
  /** AI 对整块板的解读（结论向），显示在要点下面 */
  aiBoard?: { lines: string[]; at: string }
  /** 这块板的 AI 对话（跟着板走，也会进 .spinwork 备份） */
  chat?: { role: 'user' | 'assistant'; content: string; compacted?: boolean }[]
  camera: { x: number; y: number; z: number }
}

/** 视口状态：世界坐标 + 缩放 */
export interface Camera {
  x: number
  y: number
  z: number
}

/* ---------------------------- 粉笔 ---------------------------- */

export type ChalkTool = 'chalk' | 'mark' | 'erase'

export interface ChalkStroke {
  id: string
  tool: ChalkTool
  color: string
  width: number
  /** 世界坐标下的折线，扁平存储：[x0,y0,x1,y1,...] */
  pts: number[]
}

/**
 * 形状笔迹（箭头 / 直线 / 圆圈）：**是可拖动对象**，不是像素。
 * 只存几何，画的时候再生成粉笔折线 —— 所以拖动时线会跟着重算。
 * 自由涂写仍然走 ChalkStroke（像素），两者分工明确。
 */
export interface ChalkShape {
  id: string
  kind: 'arrow' | 'line' | 'ellipse'
  x1: number
  y1: number
  x2: number
  y2: number
  color: string
  width: number
}

/** 打字的粉笔字：呈现成手写粉笔，但内容是打出来的 */
export interface ChalkText {
  id: string
  x: number
  y: number
  text: string
  /** 世界单位字号 */
  size: number
  color: string
  rotate: number
  /** 字体 id（CHALK_FONTS 里的）；不填跟着黑板默认字体走 */
  font?: string
  /** 字重，默认 400 */
  weight?: number
}
