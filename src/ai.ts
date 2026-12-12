/**
 * AI 是旁路：没配 Key 时所有 AI 功能整个消失，应用回到纯手工流程。
 * 零服务器 —— 浏览器直连 OpenAI 兼容端点。
 */

const KEY = 'spin.ai.v1'

export interface AiConfig {
  baseUrl: string
  apiKey: string
  model: string
  /** 有些中转要求额外请求头（OpenCode 要 x-opencode-session） */
  headers?: Record<string, string>
}

export const AI_PRESETS: {
  name: string
  baseUrl: string
  model: string
  headers?: Record<string, string>
}[] = [
  {
    name: 'OpenCode Go',
    /* 走本地中转：这个端点不回 CORS 头，浏览器直连必失败 */
    baseUrl: '/ai-proxy/zen/go/v1',
    /* 实测：同一问题 flash 与 pro 都能答好，瓶颈在提示词不在模型。
       flash 快且便宜，作为默认；需要更深推理时改成 deepseek-v4-pro。 */
    model: 'deepseek-v4.1-flash',
    /* OpenCode 用它路由 / 做 prompt 缓存，不带会被降级 */
    headers: { 'x-opencode-session': 'dsh-zames-local' },
  },
  { name: 'DeepSeek', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
  { name: '本地 / 自建', baseUrl: 'http://127.0.0.1:11434/v1', model: 'qwen2.5' },
]

/**
 * 老配置里存的是绝对地址 https://opencode.ai/…，浏览器直连会被 CORS 拦。
 * 这里自动改写成走本地中转，用户不用重新配一遍。
 */
function normalizeBaseUrl(url: string): string {
  const u = url.replace(/\s+/g, '')
  const m = /^https?:\/\/opencode\.ai(\/.*)?$/.exec(u)
  if (m) return '/ai-proxy' + (m[1] || '')
  return u
}

export function getAiConfig(): AiConfig | null {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return null
    const c = JSON.parse(raw) as AiConfig
    if (!c?.baseUrl || !c?.model) return null
    const baseUrl = normalizeBaseUrl(c.baseUrl)
    /* OpenCode 必须带这个头，否则 400 MissingSessionID。
       老配置没存 headers，这里补上。 */
    const headers = { ...(c.headers ?? {}) }
    if (baseUrl.includes('/ai-proxy/') && !headers['x-opencode-session']) {
      headers['x-opencode-session'] = 'dsh-zames-local'
    }
    return { ...c, baseUrl, headers }
  } catch {
    return null
  }
}

export function setAiConfig(c: AiConfig | null): void {
  try {
    if (!c) localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, JSON.stringify(c))
  } catch {
    /* ignore */
  }
}

export const aiReady = (): boolean => {
  const c = getAiConfig()
  return !!c?.baseUrl && !!c?.model && !!c?.apiKey
}

const SYSTEM = `你是一个证据分析助手。用户给你一份材料（可能是审计报告、新闻、访谈纪要、PDF 转出的文字）。
请用中文输出，只输出 JSON，不要任何解释、不要代码块：
{
  "summary": "120 字以内的整体概括，说清这份材料是什么、说了什么",
  "points": ["关键事实或数据，3-5 条，每条不超过 40 字"],
  "holes": ["这份材料里含糊、缺失或值得继续追的地方，0-3 条"]
}
严禁编造材料里没有的内容；不确定就写"材料未提及"。`

/** 带超时与明确报错的单次调用 */
async function chat(
  cfg: AiConfig,
  messages: { role: string; content: string }[],
  timeoutMs = 120_000,
): Promise<string> {
  const url = cfg.baseUrl.replace(/\/$/, '') + '/chat/completions'
  const headers = {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${cfg.apiKey}`,
    ...(cfg.headers ?? {}),
  }
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)

  const send = (extra: Record<string, unknown>) =>
    fetch(url, {
      method: 'POST',
      signal: ctrl.signal,
      headers,
      body: JSON.stringify({
        model: cfg.model,
        temperature: 0.2,
        messages,
        ...extra,
      }),
    })

  try {
    /* 关掉"思考"：这个模型会先吐一大段 reasoning_content 再给正文，
       复杂的追问经常 45 秒都还没开始写正文 → 前端只看到超时。
       网关不认识这个字段时会返回 400，那就退回普通请求。 */
    let res = await send({ thinking: { type: 'disabled' } })
    if (!res.ok && res.status === 400) res = await send({})

    if (!res.ok) {
      const body = await res.text().catch(() => '')
      throw new Error(`HTTP ${res.status} ${body.slice(0, 160)}`)
    }
    const data = await res.json()
    const msg = data?.choices?.[0]?.message
    /* 万一只有 reasoning_content（极小 max_tokens 时会发生），也拿来用，别回空 */
    const text = (msg?.content ?? '').trim() || (msg?.reasoning_content ?? '').trim()
    if (!text) throw new Error('返回内容为空')
    return text
  } catch (err) {
    if ((err as Error).name === 'AbortError') {
      throw new Error(`超时（${Math.round(timeoutMs / 1000)} 秒）`)
    }
    throw err
  } finally {
    clearTimeout(timer)
  }
}

export interface AiSummaryData {
  summary: string
  points: string[]
  holes: string[]
  at: string
  model: string
}

/** 从模型输出里抠出 JSON（它偶尔还是会给 ```json 包一层） */
function parseSummary(raw: string): AiSummaryData | null {
  const cleaned = raw
    .replace(/^```(?:json)?/i, '')
    .replace(/```$/, '')
    .trim()
  const tryParse = (t: string) => {
    try {
      const o = JSON.parse(t)
      if (o && typeof o.summary === 'string') {
        return {
          summary: o.summary,
          points: Array.isArray(o.points) ? o.points.map(String) : [],
          holes: Array.isArray(o.holes) ? o.holes.map(String) : [],
          at: new Date().toISOString(),
          model: '',
        } as AiSummaryData
      }
    } catch {
      /* ignore */
    }
    return null
  }
  const direct = tryParse(cleaned)
  if (direct) return direct
  const i = cleaned.indexOf('{')
  const j = cleaned.lastIndexOf('}')
  if (i >= 0 && j > i) return tryParse(cleaned.slice(i, j + 1))
  /* 实在不行就把原文当 summary，别让用户什么都看不到 */
  return cleaned
    ? { summary: cleaned.slice(0, 600), points: [], holes: [], at: new Date().toISOString(), model: '' }
    : null
}

export async function summarize(
  title: string,
  text: string,
): Promise<AiSummaryData> {
  const cfg = getAiConfig()
  if (!cfg) throw new Error('还没有配置 AI')
  const clipped = text.length > 14_000 ? text.slice(0, 14_000) + '\n\n（以下略）' : text
  const raw = await chat(cfg, [
    { role: 'system', content: SYSTEM },
    {
      role: 'user',
      content: `标题：${title}\n\n材料正文：\n${clipped}`,
    },
  ])
  const parsed = parseSummary(raw)
  if (!parsed) throw new Error('模型返回的不是可用的 JSON')
  return { ...parsed, model: cfg.model }
}

export async function pingAi(): Promise<string> {
  const cfg = getAiConfig()
  if (!cfg) throw new Error('还没有配置 AI')
  const out = await chat(cfg, [{ role: 'user', content: '只回复两个字：可用' }], 20_000)
  return out.slice(0, 40)
}

/* ============================ 卡片摘要 ============================ */

const CARD_SYSTEM = `你在帮一个调查员整理证据卡片。
给一份材料的标题和正文，写一句「卡片摘要」，让他在黑板上一眼就知道这张纸是什么。
要求：中文，60 字以内，只陈述材料里的事实，不要评论、不要「本文」开头、不要引号。
只输出这一句摘要，不要 JSON，不要解释。`

/** 卡片正面那句摘要（60 字以内） */
export async function cardSummary(title: string, text: string): Promise<string> {
  const cfg = getAiConfig()
  if (!cfg) throw new Error('还没有配置 AI')
  const clipped = text.length > 9000 ? text.slice(0, 9000) + '\n\n（以下略）' : text
  const raw = await chat(
    cfg,
    [
      { role: 'system', content: CARD_SYSTEM },
      { role: 'user', content: `标题：${title}\n\n正文：\n${clipped}` },
    ],
    40_000,
  )
  return raw.replace(/^["「『]|["」』]$/g, '').trim().slice(0, 90)
}

/* ============================ 对话 + 动作 ============================ */

export interface AiAction {
  type: 'sticky' | 'note' | 'link' | 'pin' | 'read' | 'search'
  text?: string
  url?: string
  title?: string
  evidenceId?: string
  /** search 动作的检索词 */
  query?: string
}

export interface AiChatReply {
  reply: string
  actions: AiAction[]
}

const CHAT_SYSTEM = `你是 Spin 的助手。用户在整理一批材料，你可以：
1) 回答他的问题（用中文，简洁，直接说结论）
2) 帮他动手：往黑板上加东西

**只要用户是让你「动手」（贴、加、记、写、存、钉），就必须返回 actions。**
只回一句「好的/已处理」而不给 actions，等于什么都没做，是错误行为。

你只能通过 actions 数组来动手。每个动作必须是下面几种之一：
{"type":"sticky","text":"贴纸内容","title":"可选：这张贴纸小标题"}
   普通贴纸 20 字以内；「数据缺口」清单可以多行，每行前面加「- 」
{"type":"note","title":"笔记标题","text":"# Markdown 正文"}
   长文笔记：一整段分析、纪要、论证放这里（可以几百字、可以多级标题和列表）。
   用户说「写一篇」「整理成笔记」「长一点的」→ 用 note；只说「贴一句」→ 用 sticky
{"type":"link","url":"https://…","title":"这条链接是什么"}
{"type":"pin","evidenceId":"材料库里已有的 id"}
{"type":"search","query":"检索词"} → 我去搜，把结果（标题+网址+摘要）给你，你再决定读哪几篇
{"type":"read","url":"https://…"}   → 我去抓这个网页的正文，**并且自动钉到板上**，然后你再回答

**关于 search / read（你的研究工具）**
- 要具体数字、要某篇研报、要判断某件事真假时，**先 search**（一次 1-2 个检索式），
  看返回结果再决定 read 哪几篇；不要凭空答。
- 检索式要具体：机构 + 年份 + 术语 + 数据口径。
- read 一次最多 3 篇，读完的内容会自动钉到板上。
- 一共最多给你 3 轮工具调用，所以第一次 search 就要问到点子上。
- 抓完之后要做**对比**：不要一篇一篇说，用一张紧凑的表，最多 4 列，
  用「｜」分隔，例如：
  　机构｜口径｜关键数字｜对电池厂意味着什么
  　信通院｜机架数｜2024 年 XX 万架｜…
- 如果 3 篇里有的抓不到，直接在表里写「抓取失败」，不要编。

**关于「像行业分析师那样想」**
用户要的是专业判断，不是百科。默认按这个顺序组织：
1. **需求**：谁在花钱、花多少、增速多少（尽量给数字和口径）
2. **产业链**：上游/中游/下游各是谁，利润在哪一环，我（用户）在哪一环
3. **数字**：每个论点都要挂数字；没有数字就说"这是定性判断"
4. **缺口**：明确列出还缺哪几个数、去哪找
禁止：罗列常识、给通用建议、"建议您进一步核实"这类空话。
不要一次把话说满；先给结论，再给依据，最后给缺口。

**关于研究规划**
用户问"还缺什么/下一步查什么"时，用**一个 sticky 动作**输出清单，
标题写「数据缺口」，text 用换行分点（每点一行，前面加「- 」），最多 6 行。
不要写成一段话。

规则：
- 只输出 JSON，不要代码块，不要多余解释：
  {"reply":"给人看的回答","actions":[]}
- 不需要动手时 actions 给空数组
- 不要编造材料里没有的事实；不确定就在 reply 里说清
- 不要一次给超过 3 个动作

【关于你没有联网这件事 —— 很重要】
你**没有实时搜索能力**。用户让你"推荐几篇文章/帮我查一下"时：
- 不要假装搜过，也不要堆"某某研究院""某某报告"这种笼统到无法核实的名字
- 正确做法：给出**能直接粘进搜索引擎的精准检索式**（3-4 条），
  每条要具体到可命中：机构名 + 年份 + 术语 + 数据口径
  例如「中国信通院 2024 智算中心 液冷 白皮书 pdf」
- 如果你确实记得某几篇，可以说出来，但要标明「凭记忆，需核实」
- 只有用户明确要"存一个网址"时，才用 link 动作，且必须是你有把握的官方域名
- 一句话点明你的局限，再给出检索式；不要长篇解释

【找不到具体文章时怎么办 —— 很重要】
不要留一堆中文检索词让用户自己复制。**用 link 动作存一条搜索页链接**：
  url = https://www.bing.com/search?q=<把检索式 URL 编码后的字符串>
  title = "搜索：<检索式原样>"
这样用户点一下卡片就打开搜索结果。
- 检索式里可以用 site: 限定站点，例如 site:caict.ac.cn 算力白皮书
- 一次最多 2 条搜索链接，不要刷屏
- 官网首页那种"没有具体文章"的链接**不要**再存（用户点开也找不到东西）`

/** 把当前的板 + 材料库压成一段上下文 */
export function boardContext(
  boardTitle: string,
  pins: { title: string; kind: string; summary?: string }[],
  library: { id: string; title: string; kind: string }[],
): string {
  const pinLines = pins
    .map((p, i) => `${i + 1}. [${p.kind}] ${p.title}${p.summary ? ` —— ${p.summary}` : ''}`)
    .join('\n')
  const libLines = library
    .slice(0, 60)
    .map((e) => `- id=${e.id} [${e.kind}] ${e.title}`)
    .join('\n')
  return `当前板：${boardTitle || '（未命名）'}

板上已有的纸（按位置顺序）：
${pinLines || '（空板）'}

材料库（可以用 pin 动作钉到板上，只能引用这些 id）：
${libLines || '（空库）'}`
}

export async function chatWithActions(
  ctx: string,
  history: { role: 'user' | 'assistant'; content: string }[],
  userText: string,
): Promise<AiChatReply> {
  const cfg = getAiConfig()
  if (!cfg) throw new Error('还没有配置 AI')
  const raw = await chat(
    cfg,
    [
      { role: 'system', content: CHAT_SYSTEM },
      { role: 'system', content: ctx },
      ...history.slice(-8),
      { role: 'user', content: userText },
    ],
    /* 对话要带上下文、还可能触发多轮工具调用，给足时间 */
    180_000,
  )
  const cleaned = raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  const pick = (t: string) => {
    try {
      const o = JSON.parse(t)
      if (o && typeof o.reply === 'string') {
        const actions = Array.isArray(o.actions)
          ? o.actions
              .filter((a: unknown) => {
                const x = a as AiAction
                return (
                  x &&
                  (x.type === 'sticky' ||
                    x.type === 'note' ||
                    x.type === 'link' ||
                    x.type === 'pin' ||
                    x.type === 'read' ||
                    x.type === 'search')
                )
              })
              .slice(0, 3)
          : []
        return { reply: o.reply, actions } as AiChatReply
      }
    } catch {
      /* ignore */
    }
    return null
  }
  const direct = pick(cleaned)
  if (direct) return direct
  const i = cleaned.indexOf('{')
  const j = cleaned.lastIndexOf('}')
  if (i >= 0 && j > i) {
    const inner = pick(cleaned.slice(i, j + 1))
    if (inner) return inner
  }
  /* 模型没按格式给，就把原文当回答 */
  return { reply: cleaned.slice(0, 1200), actions: [] }
}

/* ============================ 整块板的解读 ============================ */

const BOARD_SYSTEM = `你在帮一个调查员看一整块证据板。
给你板上所有材料的清单（标题、类型、已知摘要），你要回答两件事：
1. 这块板目前主要在讲什么
2. 从这些材料能得出什么结论 / 还缺什么

要求：中文，输出 JSON，不要代码块：
{"lines":["第一句","第二句","第三句"]}
每句不超过 40 字，3-6 句。
前面 2-4 句是「板上有什么」和「能看出什么」，最后 1-2 句写「还缺什么 / 该继续查什么」。
只依据给的材料，不要编造；材料不足就直接说材料不足。`

/** 整块板的 AI 解读（结论向的 bullet） */
export async function summarizeBoard(
  title: string,
  items: { title: string; kind: string; line?: string }[],
): Promise<string[]> {
  const cfg = getAiConfig()
  if (!cfg) throw new Error('还没有配置 AI')
  if (!items.length) throw new Error('这块板上还没有纸 —— 先从料槽拖几张上来')
  const list = items
    .map((it, i) => `${i + 1}. [${it.kind}] ${it.title}${it.line ? ` —— ${it.line}` : ''}`)
    .join('\n')
  const raw = await chat(
    cfg,
    [
      { role: 'system', content: BOARD_SYSTEM },
      { role: 'user', content: `板名：${title || '（未命名）'}\n\n材料清单：\n${list}` },
    ],
    60_000,
  )
  const cleaned = raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  const pick = (t: string) => {
    try {
      const o = JSON.parse(t)
      if (Array.isArray(o?.lines)) {
        return o.lines.map(String).map((x: string) => x.trim()).filter(Boolean).slice(0, 8)
      }
    } catch {
      /* ignore */
    }
    return null
  }
  const direct = pick(cleaned)
  if (direct?.length) return direct
  const i = cleaned.indexOf('{')
  const j = cleaned.lastIndexOf('}')
  if (i >= 0 && j > i) {
    const inner = pick(cleaned.slice(i, j + 1))
    if (inner?.length) return inner
  }
  throw new Error('模型返回的不是可用的 JSON')
}


/* ============================ 长文检索 ============================ */

/**
 * 长材料不要「取前 N 字」——超过长度的部分模型根本看不到，
 * 于是它会认真地说「材料里没写」，用户就以为 AI 笨。
 *
 * 这里按问题做一次极简检索：切块 → 用问题里的字/词打分 → 取最相关的几块，
 * 再补上开头一块（摘要通常在开头）。
 */
export function pickRelevant(text: string, question: string, budget = 14_000): string {
  if (text.length <= budget) return text

  const size = 1100
  const overlap = 120
  const chunks: string[] = []
  for (let i = 0; i < text.length; i += size - overlap) {
    chunks.push(text.slice(i, i + size))
    if (chunks.length > 400) break
  }

  /* 问题里的检索词：中文按 2 字滑窗，英文/数字按整词 */
  const terms = new Set<string>()
  const q = question.replace(/[\s，。？！、；：""''（）()\[\]]+/g, '')
  for (let i = 0; i < q.length - 1; i++) terms.add(q.slice(i, i + 2))
  for (const w of question.match(/[A-Za-z0-9][A-Za-z0-9._-]{1,}/g) ?? []) {
    terms.add(w.toLowerCase())
  }

  const score = (c: string) => {
    const lc = c.toLowerCase()
    let n = 0
    for (const t of terms) {
      let idx = lc.indexOf(t)
      while (idx >= 0) {
        n++
        idx = lc.indexOf(t, idx + t.length)
      }
    }
    return n
  }

  const ranked = chunks
    .map((c, i) => ({ i, c, s: score(c) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)

  const picked = new Set<number>([0])
  for (const r of ranked) {
    if (picked.size >= 5) break
    picked.add(r.i)
  }

  const out: string[] = []
  let used = 0
  for (const i of [...picked].sort((a, b) => a - b)) {
    if (used + chunks[i].length > budget) break
    out.push(chunks[i])
    used += chunks[i].length
  }
  return out.join('\n…\n')
}

/* ============================ 卡片内追问 ============================ */

const ASK_SYSTEM = `你是帮调查员读材料的助手。用户已经看过这份材料的 AI 摘要，现在追问细节。

回答规则：
1. **先给答案**：一句话直接说结论，不要铺垫、不要复述问题、不要「根据材料…」开头
2. **能引就引**：用「」原样带上材料里的关键短语或数字
3. **摘要也算材料**：如果答案在上面的摘要/要点里，就用它，不要因为正文里没有就说"没写"
4. 材料确实没有时，直接说「材料里没写」，再用一句话说还需要什么
5. 允许推断，但推断必须标明：先说材料事实，再写「据此推断…」
6. 禁止：不要给通用建议、不要「建议您进一步核实」、不要罗列材料没提到的常识
7. 中文，3 句以内，不要分点罗列`

export interface AskContext {
  /** 卡片摘要一句话 */
  card?: string
  /** 结构化摘要 */
  summary?: string
  points?: string[]
  holes?: string[]
  /** 同一张卡片里之前的问答，给追问保留上下文 */
  history?: { q: string; a: string }[]
}

export async function askAboutEvidence(
  title: string,
  text: string,
  question: string,
  ctx: AskContext = {},
): Promise<string> {
  const cfg = getAiConfig()
  if (!cfg) throw new Error('还没有配置 AI')
  /* 关键：长文按问题检索，避免「4 类电池」这种段落在截断之外 */
  const clipped = pickRelevant(text, question, 14_000)

  const brief = [
    ctx.card && `一句话：${ctx.card}`,
    ctx.summary && `摘要：${ctx.summary}`,
    ctx.points?.length && `要点：${ctx.points.map((p) => '·' + p).join(' ')}`,
    ctx.holes?.length && `已知的空白：${ctx.holes.join('；')}`,
  ]
    .filter(Boolean)
    .join('\n')

  const history = (ctx.history ?? []).slice(-4).flatMap((h) => [
    { role: 'user' as const, content: h.q },
    { role: 'assistant' as const, content: h.a },
  ])

  const raw = await chat(
    cfg,
    [
      { role: 'system', content: ASK_SYSTEM },
      {
        role: 'user',
        content:
          `材料标题：${title}\n` +
          (brief ? `\n【已有的摘要，可直接引用】\n${brief}\n` : '') +
          `\n【正文】\n${clipped || '（这份材料没有可读正文，只有链接）'}`,
      },
      ...history,
      { role: 'user', content: question },
    ],
    45_000,
  )
  return raw.slice(0, 1200)
}

/* ============================ AI 提议连线 ============================ */

const REL_SYSTEM = `你在看一整块证据板。你的任务是找出材料之间**真实存在**的关系，并提出连线。

关系类型只能是：time（时间先后）/ causal（因果）/ same-entity（同一主体）/ contradiction（互相矛盾）/ ownership（股权或归属）

要求：
- 最多 5 条，宁缺毋滥。**找不到有把握的就返回空数组**
- 只连你有依据的，不要为了凑数硬连
- 每条的 why 用一句话说清依据，20 字以内
- 只输出 JSON，不要代码块：
{"links":[{"from":1,"to":2,"kind":"causal","why":"年报说扩产，白皮书说产能过剩"}]}
- from / to 是材料清单里的序号（从 1 开始）`

export interface RelSuggestion {
  from: number
  to: number
  kind: string
  why: string
}

export async function suggestRelations(
  title: string,
  items: { title: string; kind: string; line?: string }[],
): Promise<RelSuggestion[]> {
  const cfg = getAiConfig()
  if (!cfg) throw new Error('还没有配置 AI')
  if (items.length < 2) throw new Error('板上至少要有两张纸才能连线')
  const list = items
    .map((it, i) => `${i + 1}. [${it.kind}] ${it.title}${it.line ? ` —— ${it.line}` : ''}`)
    .join('\n')
  const raw = await chat(
    cfg,
    [
      { role: 'system', content: REL_SYSTEM },
      { role: 'user', content: `板名：${title || '（未命名）'}\n\n材料清单：\n${list}` },
    ],
    60_000,
  )
  const cleaned = raw.replace(/^```(?:json)?/i, '').replace(/```$/, '').trim()
  const pick = (t: string) => {
    try {
      const o = JSON.parse(t)
      const arr = Array.isArray(o?.links) ? o.links : []
      return arr
        .map((x: Record<string, unknown>) => ({
          from: Number(x.from),
          to: Number(x.to),
          kind: String(x.kind ?? ''),
          why: String(x.why ?? ''),
        }))
        .filter(
          (x: RelSuggestion) =>
            Number.isFinite(x.from) &&
            Number.isFinite(x.to) &&
            x.from !== x.to &&
            x.from >= 1 &&
            x.from <= items.length &&
            x.to >= 1 &&
            x.to <= items.length,
        )
        .slice(0, 5)
    } catch {
      return null
    }
  }
  const direct = pick(cleaned)
  if (direct) return direct
  const i = cleaned.indexOf('{')
  const j = cleaned.lastIndexOf('}')
  if (i >= 0 && j > i) return pick(cleaned.slice(i, j + 1)) ?? []
  return []
}

/* ============================ 网页 → Markdown 重述 ============================ */

const MD_SYSTEM = `你在把一篇网页"重述"成可读的中文 Markdown。

要求：
1. 用 \`##\` 分小节（3-6 节），小节名自己起，反映内容而不是"第一部分"
2. 关键数字、机构名、时间、产品型号**必须原样保留**，不要改写成"约""左右"
3. 用无序列表整理并列信息；不要写成大段文字
4. 原文里明显是导航/广告/推荐位的，直接丢掉
5. 不要评价、不要总结成"本文介绍了…"；直接给内容
6. 全文控制在 900 字以内
7. 如果原文几乎没有实质内容（只有菜单、版权、登录提示），只输出一行：\`> 这一页没有实质正文\`

只输出 Markdown 本体，不要代码块包裹。`

export async function pageToMarkdown(
  title: string,
  url: string,
  text: string,
): Promise<string> {
  const cfg = getAiConfig()
  if (!cfg) throw new Error('还没有配置 AI')
  const clipped = text.length > 16000 ? text.slice(0, 16000) + '\n\n（以下略）' : text
  const raw = await chat(
    cfg,
    [
      { role: 'system', content: MD_SYSTEM },
      {
        role: 'user',
        content: `页面标题：${title}\n网址：${url}\n\n原始文本：\n${clipped}`,
      },
    ],
    90_000,
  )
  return raw.replace(/^```(?:markdown|md)?/i, '').replace(/```$/, '').trim()
}

/* ============================ 对话压缩 ============================ */

const COMPACT_SYSTEM = `你在压缩一段对话，为的是腾出上下文空间。

要求：
1. 用中文，输出 4-8 条无序列表（以 "- " 开头），不要别的内容
2. 保留：用户关心的问题、已确认的结论、关键数字与出处、还没解决的缺口
3. 丢掉：寒暄、重复、已经被推翻的中间猜想
4. 不要写"用户问了…助手回答了…"这种流水账，直接给内容
5. 总长度不超过 400 字`

/** 把旧对话压成一段要点（用于快接近上限时） */
export async function compactChat(
  msgs: { role: 'user' | 'assistant'; content: string }[],
): Promise<string> {
  const cfg = getAiConfig()
  if (!cfg) throw new Error('还没有配置 AI')
  const body = msgs
    .map((m) => `${m.role === 'user' ? '用户' : '助手'}：${m.content.slice(0, 1200)}`)
    .join('\n\n')
  return chat(
    cfg,
    [
      { role: 'system', content: COMPACT_SYSTEM },
      { role: 'user', content: body },
    ],
    40_000,
  )
}
