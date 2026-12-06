import type {
  Board,
  Evidence,
  EvidenceKind,
  Pinned,
  Relation,
} from './types'

/* ------------------------------------------------------------------ *
 * 演示用的虚构案件：青禾资本 × 澜石科技 关联交易
 * 只用于验证视觉与交互，全部内容为杜撰。
 * ------------------------------------------------------------------ */

const iso = (d: string) => `${d}T09:00:00+08:00`
const day = (d: string) => new Date(iso(d)).getTime()
const DAY_MS = 86400000

function hashOf(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** 0.4° ~ 1.7° 的微旋转，左右交替 —— 物理感全靠它 */
/** 1.2°~5.6°，约 1/7 的概率再斜一点（最大约 9.6°）—— 太齐就不像真板子 */
function rotOf(id: string): number {
  const h = hashOf(id)
  const mag = 1.2 + (h % 45) / 10
  const extra = h % 7 === 0 ? (h % 40) / 10 : 0
  return (h % 2 === 0 ? 1 : -1) * (mag + extra)
}

function ev(e: Omit<Evidence, 'asset' | 'createdAt'> & { bytes?: number }): Evidence {
  return {
    ...e,
    asset: {
      ref: `assets/${e.id}.${e.kind === 'web' ? 'png' : e.kind}`,
      mime: 'application/octet-stream',
      bytes: e.bytes ?? 240_000,
      hash: hashOf(e.id).toString(16).padStart(8, '0'),
    },
    createdAt: e.source.capturedAt,
  }
}

/* ---------------------------- 证据库 ---------------------------- */

export const LIBRARY: Evidence[] = [
  ev({
    id: 'ev-financing',
    kind: 'web',
    source: {
      title: '澜石科技完成 2 亿元 B 轮融资，青禾资本领投',
      url: 'https://caijing-frontline.example.com/2021/03/14/lanshi-b-round',
      domain: 'caijing-frontline.example.com',
      origin: '财经前线',
      author: '记者 陈默',
      publishedAt: '2021-03-14',
      capturedAt: '2023-02-12',
      capturedBy: 'server',
      fidelity: 'L1',
    },
    extracted: {
      entity: '澜石科技 / 青禾资本',
      quote: '本轮由青禾资本领投，老股东持续跟投。',
      text: `澜石科技今日宣布完成 2 亿元人民币 B 轮融资，由青禾资本领投，经纬产投、南山创投跟投。

公司创始人兼 CEO 周砚表示，本轮资金将主要用于新一代边缘计算平台的研发与产能扩张。

青禾资本合伙人张某在签约仪式上称，澜石科技是其"在工业智能赛道最重要的一次下注"。

值得注意的是，这是青禾资本近两年在长三角地区的第四笔投资。`,
    },
    bytes: 486_320,
  }),
  ev({
    id: 'ev-localnews',
    kind: 'web',
    source: {
      title: '澜石科技获 2 亿元融资，助力本地数字经济',
      url: 'https://www.hz-news.example.gov.cn/2021/0320/8891.html',
      domain: 'hz-news.example.gov.cn',
      origin: '本地新闻',
      publishedAt: '2021-03-20',
      capturedAt: '2023-02-12',
      capturedBy: 'server',
      fidelity: 'L1',
    },
    extracted: {
      quote: '由本地投资机构青禾资本独家投资。',
      text: `近日，澜石科技宣布完成 2 亿元融资。据悉，本轮融资由本地投资机构青禾资本独家投资。

相关负责人介绍，该项目的落地将进一步带动本地数字经济产业链发展，预计新增就业岗位 300 余个。

（本文来源：区融媒体中心）`,
    },
    bytes: 211_004,
  }),
  ev({
    id: 'ev-team',
    kind: 'web',
    source: {
      title: '青禾资本 · 投资团队',
      url: 'https://qinghe-capital.example.com/team',
      domain: 'qinghe-capital.example.com',
      origin: '青禾资本官网',
      publishedAt: '2023-10-14',
      capturedAt: '2023-10-14',
      capturedBy: 'bookmarklet',
      fidelity: 'L1',
    },
    extracted: {
      quote: '页面已改版：张某的信息已被移除。',
      text: `投资团队

周棠 · 创始合伙人
李岫 · 管理合伙人
吴翟 · 投资总监
沈青 · 分析师

（此前版本中，本页面列有"张某 · 合伙人"一栏。）`,
    },
    bytes: 133_870,
  }),
  ev({
    id: 'ev-zhang',
    kind: 'web',
    source: {
      title: '澜石智能装备（苏州）有限公司 · 工商信息',
      url: 'https://www.gsxt.example.gov.cn/ent/lanshi-sz',
      domain: 'gsxt.example.gov.cn',
      origin: '国家企业信用信息公示系统',
      publishedAt: '2023-02-11',
      capturedAt: '2023-02-11',
      capturedBy: 'bookmarklet',
      fidelity: 'L1',
    },
    extracted: {
      entity: '澜石智能装备（苏州）有限公司',
      quote: '法定代表人：张某',
      text: `统一社会信用代码：91320000MA1XXXXXXX
企业名称：澜石智能装备（苏州）有限公司
法定代表人：张某
注册资本：5000 万人民币
成立日期：2020-08-17
股东：澜石科技（杭州）有限公司 100%
经营范围：智能装备制造；工业自动化设备研发……`,
    },
    bytes: 302_115,
  }),
  ev({
    id: 'ev-audit',
    kind: 'pdf',
    source: {
      title: '澜石科技（杭州）有限公司 2022 年度审计报告',
      origin: '尽调资料包 / 04-财务',
      author: '中衡会计师事务所',
      publishedAt: '2022-04-28',
      capturedAt: '2023-06-15',
      capturedBy: 'upload',
    },
    extracted: {
      pages: 12,
      quote: '关联方清单共 9 家，未见"青禾创投二期"。',
      text: `三、关联方及关联交易

（一）关联方清单
1. 澜石智能装备（苏州）有限公司 —— 全资子公司
2. 澜石新材料（宁波）有限公司 —— 全资子公司
3. 周砚 —— 实际控制人
4. 周砚配偶控制的杭州砚山投资 —— 关联法人
……

（二）关联交易
报告期内，公司向关联方销售商品 4,120 万元，占营业收入 6.2%。`,
    },
    bytes: 4_182_900,
  }),
  ev({
    id: 'ev-boardres',
    kind: 'pdf',
    source: {
      title: '澜石科技第一届董事会第七次会议决议',
      origin: '尽调资料包 / 02-公司治理',
      publishedAt: '2021-06-30',
      capturedAt: '2023-06-15',
      capturedBy: 'upload',
    },
    extracted: {
      pages: 5,
      quote: '审议通过《关于向苏州子公司增资的议案》。',
      text: `澜石科技第一届董事会第七次会议决议

时间：2021 年 6 月 28 日
地点：杭州市滨江区公司会议室
出席：周砚、李某、王某、赵某、孙某（共 5 人）

一、审议通过《关于向澜石智能装备（苏州）有限公司增资 3000 万元的议案》
表决结果：5 票同意，0 票反对。

二、审议通过《关于聘任财务负责人的议案》。`,
    },
    bytes: 986_400,
  }),
  ev({
    id: 'ev-prospectus',
    kind: 'pdf',
    source: {
      title: '澜石科技首次公开发行股票招股说明书（申报稿）',
      origin: '公开披露',
      publishedAt: '2023-08-30',
      capturedAt: '2023-08-31',
      capturedBy: 'upload',
    },
    extracted: {
      pages: 486,
      quote: '第 42 页：报告期内不存在其他应披露未披露的关联交易。',
      text: `第八节 关联交易与同业竞争

（三）关联交易的必要性与公允性

报告期内，公司与关联方之间的交易均按照市场价格定价，不存在损害公司及其他股东利益的情形。

经核查，除上述已披露的关联交易外，报告期内不存在其他应披露未披露的关联交易。`,
    },
    bytes: 12_640_000,
  }),
  ev({
    id: 'ev-reg',
    kind: 'image',
    source: {
      title: '青禾创投二期 工商登记截图',
      origin: '企查查 / 天眼查 截图',
      publishedAt: '2023-02-11',
      capturedAt: '2023-02-11',
      capturedBy: 'upload',
    },
    extracted: {
      entity: '青禾创投二期（有限合伙）',
      quote: '执行事务合伙人：张某',
    },
    bytes: 1_204_880,
  }),
  ev({
    id: 'ev-transfer',
    kind: 'image',
    source: {
      title: '银行流水截图：2021-04-02 转入 3000 万',
      origin: '尽调资料包 / 04-财务',
      publishedAt: '2023-09-01',
      capturedAt: '2023-09-01',
      capturedBy: 'upload',
    },
    extracted: {
      quote: '付方：青禾创投二期（有限合伙）　金额：30,000,000.00',
    },
    bytes: 862_100,
  }),
  ev({
    id: 'ev-photo',
    kind: 'image',
    source: {
      title: '2021 工业智能峰会合影（张某与周砚同台）',
      origin: '主办方官方图集',
      publishedAt: '2021-09-08',
      capturedAt: '2023-03-04',
      capturedBy: 'server',
    },
    extracted: {
      entity: '张某 / 周砚',
      quote: '两人相邻站位，中间为颁奖嘉宾。',
    },
    bytes: 2_331_000,
  }),
  ev({
    id: 'ev-interview',
    kind: 'markdown',
    source: {
      title: '访谈纪要 · 前财务总监（化名"老 K"）',
      origin: '我的调研笔记',
      publishedAt: '2023-06-02',
      capturedAt: '2023-06-02',
      capturedBy: 'upload',
    },
    extracted: {
      quote: '"那笔钱名义上是投资款，三个月后就以采购款回去了。"',
      text: `访谈纪要 2023-06-02

问：苏州子公司的增资，实际到位了吗？
答：到了，账上能看到。但你要看三个月后的应付账款。

问：你指的是什么？
答：那笔钱名义上是投资款，三个月后就以采购款回去了。走的是子公司对母公司。

问：有凭证吗？
答：凭证在邮件里。我那时候抄送过一圈，应该还在。`,
    },
    bytes: 18_400,
  }),
  ev({
    id: 'ev-email',
    kind: 'office',
    source: {
      title: '内部邮件导出（2019–2022），共 1,204 封',
      origin: '尽调资料包 / 05-邮件',
      publishedAt: '2023-07-19',
      capturedAt: '2023-07-19',
      capturedBy: 'upload',
    },
    extracted: {
      quote: '2021-07-15 主题：关于苏州采购合同的价格口径',
      text: `发件人：财务部 王某
收件人：周砚；采购中心
抄送：老 K
日期：2021-07-15 21:04
主题：关于苏州采购合同的价格口径

周总：

苏州那边这个季度的采购价，比市场价高出约 30%。审计如果问到，口径需要统一。

另外，青禾那边的款子到账后我们怎么记？按资本公积还是其他应付？

王`,
    },
    bytes: 66_200_000,
  }),
  ev({
    id: 'ev-timeline',
    kind: 'markdown',
    source: {
      title: '我手写的时间线草稿',
      origin: '我的调研笔记',
      publishedAt: '2023-11-05',
      capturedAt: '2023-11-05',
      capturedBy: 'upload',
    },
    extracted: {
      text: `2021.03  融资消息（青禾领投）
2021.04  3000 万进苏州子公司
2021.06  董事会决议增资
2021.07  采购合同价格异常
2022.04  审计报告关联方清单"干净"
2023.02  工商登记：张某是执行事务合伙人
2023.08  招股书称"无未披露关联交易"
2023.10  官网团队页删掉张某`,
    },
    bytes: 3_100,
  }),
  ev({
    id: 'ev-note-gap',
    kind: 'note',
    source: {
      title: '时间对不上',
      origin: '便签',
      publishedAt: '2023-06-16',
      capturedAt: '2023-06-16',
      capturedBy: 'upload',
    },
    extracted: {
      quote: '2021 年就领投了，2022 年审计报告里居然不算关联方？',
    },
    bytes: 900,
  }),
  ev({
    id: 'ev-hypo',
    kind: 'note',
    source: {
      title: '假设 A：资金闭环',
      origin: '便签',
      publishedAt: '2023-11-02',
      capturedAt: '2023-11-02',
      capturedBy: 'upload',
    },
    extracted: {
      quote: '青禾创投二期 → 增资 → 苏州子公司 → 高价采购 → 回流母公司',
    },
    bytes: 900,
  }),
]

export const EVIDENCE_BY_ID = new Map(LIBRARY.map((e) => [e.id, e]))

/* ---------------------------- 摊开布局 ---------------------------- */

const SIZE: Record<EvidenceKind, [number, number]> = {
  web: [278, 198],
  pdf: [250, 292],
  image: [256, 182],
  markdown: [254, 248],
  office: [254, 248],
  note: [212, 164],
}

const LANE: Record<EvidenceKind, number> = {
  web: 0,
  pdf: 1,
  office: 1,
  markdown: 1,
  image: 2,
  note: 2,
}

const PX_PER_DAY = 1.7
/** 跨批次的最小间距 */
const MIN_GAP = 300
/** 同一批次内允许轻微交叠，制造"挤在一起"的感觉 */
const NEAR_GAP = 214
const LANE_Y = 150
const LANE_H = 392
const PAD_X = 330

const dateOf = (e: Evidence) =>
  day(e.source.publishedAt ?? e.source.capturedAt.slice(0, 10))

/** 一拍摊开：按时间铺开，按类型分道。零决策。 */
export function spread(evidence: Evidence[], title: string): Board {
  const sorted = [...evidence].sort((a, b) => dateOf(a) - dateOf(b))
  const t0 = dateOf(sorted[0])
  /* 游标必须每条道独立 —— 跨道共用会把板撑爆 */
  /* 按道记录上一条的位置与时间，用来判断"是不是同一批料" */
  const cursor = new Map<number, { x: number; t: number }>()

  const pins: Pinned[] = sorted.map((e, i) => {
    const [w, h] = SIZE[e.kind]
    const lane = LANE[e.kind]
    const t = dateOf(e)
    const rawX = PAD_X + ((t - t0) / DAY_MS) * PX_PER_DAY
    const prev = cursor.get(lane)
    /* 同一批（12 天以内）就挤一点，隔得久就留空 —— 这是"批次感"的来源 */
    const gap = prev && t - prev.t < 12 * DAY_MS ? NEAR_GAP : MIN_GAP
    const x = Math.max(rawX, (prev?.x ?? -Infinity) + gap)
    cursor.set(lane, { x, t })

    /* 三处抖动：横向不破坏时间顺序，纵向打破"三条道"的死板，旋转给物理感 */
    const jx = (hashOf(e.id + 'x') % 52) - 26
    const jy = (hashOf(e.id + 'y') % 190) - 95
    return {
      id: `pin-${e.id}`,
      evidenceId: e.id,
      placement: {
        x: x + jx,
        y: LANE_Y + lane * LANE_H + jy,
        w,
        h,
        rotation: rotOf(e.id),
        z: i,
      },
      roles: [],
      viewport: e.kind === 'pdf' ? { page: 1 } : { scrollY: 0 },
    }
  })

  const pin = (evid: string) => `pin-${evid}`
  const relations: Relation[] = [
    {
      id: 'r1',
      fromPin: pin('ev-financing'),
      toPin: pin('ev-audit'),
      fromAnchor: { rect: [0.2, 0.74, 0.6, 0.08] },
      toAnchor: { rect: [0.12, 0.5, 0.76, 0.06] },
      kind: 'contradiction',
      label: '领投方 ≠ 关联方？',
    },
    {
      id: 'r2',
      fromPin: pin('ev-audit'),
      toPin: pin('ev-prospectus'),
      fromAnchor: { rect: [0.12, 0.72, 0.76, 0.06] },
      toAnchor: { rect: [0.5, 0.34, 0.4, 0.06] },
      kind: 'contradiction',
      label: '同一套口径',
    },
    {
      id: 'r3',
      fromPin: pin('ev-reg'),
      toPin: pin('ev-zhang'),
      fromAnchor: { rect: [0.5, 0.62, 0.42, 0.08] },
      toAnchor: { rect: [0.5, 0.3, 0.42, 0.08] },
      kind: 'same-entity',
      label: '张某',
    },
    {
      id: 'r4',
      fromPin: pin('ev-financing'),
      toPin: pin('ev-transfer'),
      kind: 'ownership',
      label: 'B 轮资金',
    },
    {
      id: 'r5',
      fromPin: pin('ev-transfer'),
      toPin: pin('ev-boardres'),
      kind: 'time',
      label: '→ 增资',
    },
    {
      id: 'r6',
      fromPin: pin('ev-boardres'),
      toPin: pin('ev-email'),
      kind: 'causal',
      label: '高价采购',
    },
    {
      id: 'r7',
      fromPin: pin('ev-interview'),
      toPin: pin('ev-email'),
      fromAnchor: { rect: [0.15, 0.42, 0.7, 0.08] },
      kind: 'causal',
      label: '凭证在邮件里',
    },
    {
      id: 'r8',
      fromPin: pin('ev-photo'),
      toPin: pin('ev-zhang'),
      kind: 'same-entity',
      label: '同台',
    },
    {
      id: 'r9',
      fromPin: pin('ev-team'),
      toPin: pin('ev-zhang'),
      fromAnchor: { rect: [0.15, 0.5, 0.7, 0.08] },
      kind: 'contradiction',
      label: '信息被移除',
    },
    {
      id: 'r10',
      fromPin: pin('ev-localnews'),
      toPin: pin('ev-financing'),
      fromAnchor: { rect: [0.15, 0.36, 0.7, 0.08] },
      toAnchor: { rect: [0.2, 0.22, 0.6, 0.08] },
      kind: 'contradiction',
      label: '"独家" vs "领投"',
    },
    {
      id: 'r11',
      fromPin: pin('ev-note-gap'),
      toPin: pin('ev-audit'),
      kind: 'contradiction',
      label: '时间对不上',
    },
  ]

  const board: Board = {
    id: 'board-' + hashOf(title).toString(16),
    title,
    template: 'timeline',
    pins,
    relations,
    tray: [],
    tracks: [],
    chalk: [],
    chalkText: [],
    chalkShapes: [],
    annotations: [],
    summary: [],
    camera: { x: 0, y: 0, z: 1 },
  }

  board.camera = cameraToFit(pins, 0.72)
  return board
}

/* ---------------------------- 镜头计算 ---------------------------- */

/** 让一组证据刚好填满画面的镜头；maxZ 是"最多推到多近" */
export function cameraToFocus(
  pins: Pinned[],
  ids: string[],
  maxZ: number,
  vw = typeof window === 'undefined' ? 1440 : window.innerWidth,
  vh = typeof window === 'undefined' ? 860 : window.innerHeight - 52,
): { x: number; y: number; z: number } {
  const sel = pins.filter((p) => ids.includes(p.id))
  if (!sel.length) return { x: 0, y: 0, z: maxZ }
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of sel) {
    x0 = Math.min(x0, p.placement.x)
    y0 = Math.min(y0, p.placement.y)
    x1 = Math.max(x1, p.placement.x + p.placement.w)
    y1 = Math.max(y1, p.placement.y + p.placement.h)
  }
  const w = Math.max(1, x1 - x0)
  const h = Math.max(1, y1 - y0)
  const z = Math.max(
    0.4,
    Math.min(maxZ, (vw - 300) / w, (vh - 300) / h),
  )
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z }
}

export function cameraToFit(
  pins: Pinned[],
  maxZ: number,
  vw = typeof window === 'undefined' ? 1440 : window.innerWidth,
  vh = typeof window === 'undefined' ? 860 : window.innerHeight - 52,
  pad = 90,
): { x: number; y: number; z: number } {
  if (!pins.length) return { x: 0, y: 0, z: 1 }
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of pins) {
    x0 = Math.min(x0, p.placement.x)
    y0 = Math.min(y0, p.placement.y)
    x1 = Math.max(x1, p.placement.x + p.placement.w)
    y1 = Math.max(y1, p.placement.y + p.placement.h)
  }
  const w = x1 - x0
  const h = y1 - y0
  const z = Math.min((vw - pad * 2) / w, (vh - pad * 2) / h, maxZ)
  return { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z }
}

/** 打开态四周留白（世界单位 ≈ 屏幕像素，因为打开时 z≈1） */
export const READER_PAD = 34

/** A4 竖版一页的宽高比 */
const PDF_PAGE_ASPECT = 0.7071

/**
 * 双击打开时，这块证据在画布上「展开」成多大。
 * 目标：把可用屏幕面积尽量吃满，而不是固定尺寸。
 */
/** 打开态可用的画布区域（要扣掉左侧项目栏） */
function viewportOf(): { w: number; h: number } {
  if (typeof window === 'undefined') return { w: 1440, h: 860 }
  const el =
    typeof document !== 'undefined'
      ? document.querySelector('.canvas-area')
      : null
  const r = el?.getBoundingClientRect()
  if (r && r.width > 200) return { w: r.width, h: r.height }
  /* 兜底也不能用整窗宽 —— 那会让「打开卡片」的窗口比可视区还宽，左半边钻到项目栏底下 */
  return {
    w: Math.max(420, window.innerWidth - 234 - 286),
    h: Math.max(360, window.innerHeight - 52),
  }
}

export function readerSizeOf(ev: Evidence | undefined): [number, number] {
  const { w: vw, h: vh } = viewportOf()
  const pw = Math.max(380, vw - READER_PAD * 2)
  const ph = Math.max(300, vh - READER_PAD * 2)

  if (!ev) return [pw, ph]
  switch (ev.kind) {
    case 'web':
      /* 网页：直接铺满可用区，里面就是个大浏览器窗口 */
      return [pw, ph]
    case 'pdf': {
      /* 竖版两页并排，按高度顶满 */
      const aspect = PDF_PAGE_ASPECT * 2
      const w = Math.min(pw, ph * aspect)
      return [w, w / aspect]
    }
    case 'markdown':
    case 'office':
      /* 文档有阅读行长上限，太宽反而不好读 */
      return [Math.min(pw, 1040), ph]
    case 'image':
      return [Math.min(pw, 1160), ph]
    case 'note':
      return [Math.min(pw, 620), Math.min(ph, 460)]
  }
}

/** 打开后的位置：以原来那块纸为中心为中心，原地长大 */
export function readerRect(
  pin: Pinned,
  ev: Evidence | undefined,
  maxed = false,
): { x: number; y: number; w: number; h: number } {
  /* 放大到应用边界：直接铺满可用画布区，不留白 */
  const [w, h] = maxed
    ? (() => {
        const v = viewportOf()
        return [v.w, v.h] as [number, number]
      })()
    : readerSizeOf(ev)
  const cx = pin.placement.x + pin.placement.w / 2
  const cy = pin.placement.y + pin.placement.h / 2
  return { x: cx - w / 2, y: cy - h / 2, w, h }
}

/** 像黑板外框那样，把内容连同留白一起装进画面 */
export function cameraToBox(
  box: { x: number; y: number; w: number; h: number },
  maxZ = 0.9,
  vw?: number,
  vh?: number,
  pad = 70,
): { x: number; y: number; z: number } {
  /* 默认自己量画布区（要扣掉左右面板），别让调用方猜 */
  if (vw === undefined || vh === undefined) {
    const v = viewportOf()
    vw = v.w
    vh = v.h
  }
  const z = Math.max(
    0.2,
    Math.min(maxZ, (vw - pad * 2) / box.w, (vh - pad * 2) / box.h),
  )
  return { x: box.x + box.w / 2, y: box.y + box.h / 2, z }
}

/**
 * 空板的黑板尺寸。
 * 这里**不能**去量 DOM —— 新建板的第一帧里画布还没挂载，量到的是整窗，
 * 板会算歪（左侧被项目栏压住、点不到）。用一个固定尺寸，交给镜头去适配。
 */
/* 基础尺寸：板再空也要有这么大，东西多了它会继续往外长 */
/* 黑板是横向长方形的：16:9 左右，不是正方体 */
const MIN_BOARD_W = 1600
const MIN_BOARD_H = 900

/** 板的内容范围 + 黑板外框的留白 */
export function contentBox(b: Board): { x: number; y: number; w: number; h: number } {
  if (!b.pins.length && !b.chalkText.length) {
    return {
      x: -MIN_BOARD_W / 2,
      y: -MIN_BOARD_H / 2,
      w: MIN_BOARD_W,
      h: MIN_BOARD_H,
    }
  }
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const p of b.pins) {
    x0 = Math.min(x0, p.placement.x)
    y0 = Math.min(y0, p.placement.y)
    x1 = Math.max(x1, p.placement.x + p.placement.w)
    y1 = Math.max(y1, p.placement.y + p.placement.h)
  }
  for (const t of b.chalkText) {
    x0 = Math.min(x0, t.x)
    y0 = Math.min(y0, t.y - t.size)
    x1 = Math.max(x1, t.x + Math.max(80, t.text.length * t.size * 0.62))
    y1 = Math.max(y1, t.y + t.size * 0.4)
  }
  const padX = 240
  const padY = 200
  /* 黑板是钉在墙上的：基础框固定在世界原点，
     只有当卡片被拖出这个范围时，框才向外长。
     如果按内容包围盒算，拖动最左/最上的那张卡片，整个框（连粉笔标题）就会跟着平移。 */
  const bx0 = -MIN_BOARD_W / 2
  const by0 = -MIN_BOARD_H / 2
  const bx1 = bx0 + MIN_BOARD_W
  const by1 = by0 + MIN_BOARD_H
  const fx0 = Math.min(bx0, x0 - padX)
  const fy0 = Math.min(by0, y0 - padY)
  let fx1 = Math.max(bx1, x1 + padX)
  const fy1 = Math.max(by1, y1 + padY)

  /* 黑板必须保持"横向长方形"的观感：内容再高，也把宽度补够，
     而不是让它变成一根纵向的细条。 */
  const RATIO = 1.32
  const h = fy1 - fy0
  const w = fx1 - fx0
  if (w < h * RATIO) {
    const extra = h * RATIO - w
    /* 左右各补一半，视觉上仍然居中 */
    const left = Math.min(extra / 2, Math.max(0, fx0 - (x0 - padX)))
    void left
    fx1 += extra
  }
  return { x: fx0, y: fy0, w: fx1 - fx0, h: fy1 - fy0 }
}

/** 让一个矩形刚好填满画面的镜头 */
export function cameraToRect(
  r: { x: number; y: number; w: number; h: number },
  maxZ = 1.2,
  vw = typeof window === 'undefined' ? 1440 : window.innerWidth,
  vh = typeof window === 'undefined' ? 860 : window.innerHeight - 52,
  pad = 130,
): { x: number; y: number; z: number } {
  const z = Math.max(
    0.35,
    Math.min(maxZ, (vw - pad * 2) / r.w, (vh - pad * 2) / r.h),
  )
  return { x: r.x + r.w / 2, y: r.y + r.h / 2, z }
}

/** 供交互层使用：新建一块证据时要知道它的初始尺寸与旋转 */
export function sizeOf(kind: EvidenceKind): [number, number] {
  return SIZE[kind]
}

export function rotationOf(id: string): number {
  return rotOf(id)
}
