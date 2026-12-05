import { useMemo, useState } from 'react'
import type { VaultNote } from './vault'

/**
 * Obsidian 笔记选择器：按库的目录结构显示，可折叠、可搜索。
 * 之前是平铺一张清单，177 篇根本找不着。
 */

interface Node {
  type: 'dir' | 'note'
  name: string
  path: string
  note?: VaultNote
  children: Node[]
}

function buildTree(notes: VaultNote[]): Node[] {
  const root: Node[] = []
  const dirs = new Map<string, Node>()

  const ensureDir = (parts: string[]): Node[] => {
    let list = root
    let acc = ''
    for (const p of parts) {
      acc = acc ? acc + '/' + p : p
      let node = dirs.get(acc)
      if (!node) {
        node = { type: 'dir', name: p, path: acc, children: [] }
        dirs.set(acc, node)
        list.push(node)
      }
      list = node.children
    }
    return list
  }

  for (const n of notes) {
    const parts = n.path.split('/')
    const parent = ensureDir(parts.slice(0, -1))
    parent.push({
      type: 'note',
      name: n.name,
      path: n.path,
      note: n,
      children: [],
    })
  }

  const sort = (list: Node[]) => {
    list.sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1
      return a.name.localeCompare(b.name, 'zh')
    })
    for (const x of list) if (x.children.length) sort(x.children)
  }
  sort(root)
  return root
}

export default function VaultPicker({
  notes,
  vaultName,
  busy,
  onImport,
  onClose,
}: {
  notes: VaultNote[]
  vaultName: string | null
  busy: boolean
  onImport: (paths: string[]) => void
  onClose: () => void
}) {
  const tree = useMemo(() => buildTree(notes), [notes])
  const [q, setQ] = useState('')
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [picked, setPicked] = useState<Set<string>>(new Set())

  const query = q.trim().toLowerCase()
  const match = (n: Node): boolean =>
    !query ||
    n.path.toLowerCase().includes(query) ||
    (n.note?.name ?? '').toLowerCase().includes(query)

  /** 过滤后的树：命中笔记 + 它所有的祖先目录 */
  const filtered = useMemo(() => {
    if (!query) return tree
    const walk = (list: Node[]): Node[] =>
      list
        .map((n) => {
          if (n.type === 'note') return match(n) ? n : null
          const kids = walk(n.children)
          return kids.length ? { ...n, children: kids } : null
        })
        .filter((x): x is Node => !!x)
    return walk(tree)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tree, query])

  const flatNotes = useMemo(() => {
    const out: VaultNote[] = []
    const walk = (list: Node[]) => {
      for (const n of list) {
        if (n.type === 'note') out.push(n.note!)
        else walk(n.children)
      }
    }
    walk(filtered)
    return out
  }, [filtered])

  const toggle = (path: string) =>
    setPicked((s) => {
      const next = new Set(s)
      if (next.has(path)) next.delete(path)
      else next.add(path)
      return next
    })

  const renderNodes = (list: Node[], depth: number) =>
    list.map((n) => {
      if (n.type === 'dir') {
        const open = !collapsed.has(n.path)
        const count = n.children.reduce((a, c) => a + (c.type === 'note' ? 1 : 0), 0)
        return (
          <div key={n.path}>
            <div
              className="vp-dir"
              style={{ paddingLeft: 8 + depth * 14 }}
              onClick={() =>
                setCollapsed((s) => {
                  const next = new Set(s)
                  if (next.has(n.path)) next.delete(n.path)
                  else next.add(n.path)
                  return next
                })
              }
            >
              <span className="vp-caret">{open ? '▾' : '▸'}</span>
              <span className="vp-dirname">{n.name}</span>
              <span className="vp-count">{count}</span>
            </div>
            {open && renderNodes(n.children, depth + 1)}
          </div>
        )
      }
      return (
        <label
          key={n.path}
          className={'vp-note' + (picked.has(n.path) ? ' on' : '')}
          style={{ paddingLeft: 8 + depth * 14 }}
        >
          <input
            type="checkbox"
            checked={picked.has(n.path)}
            onChange={() => toggle(n.path)}
          />
          <span className="vp-notename">{n.name}</span>
          <span className="vp-size">
            {n.note ? Math.max(1, Math.round(n.note.size / 1024)) : 0}K
          </span>
        </label>
      )
    })

  return (
    <>
      <div className="menu-veil" style={{ zIndex: 2300 }} onClick={onClose} />
      <div className="tray-pick vault-pick">
        <header>
          <span>
            Obsidian · {vaultName} · {notes.length} 篇
          </span>
          <button onClick={onClose}>×</button>
        </header>

        <div className="vp-search">
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="搜标题或路径…"
            autoFocus
          />
          {query && (
            <button
              className="vp-all"
              onClick={() =>
                setPicked((s) => {
                  const next = new Set(s)
                  for (const n of flatNotes) next.add(n.path)
                  return next
                })
              }
            >
              全选 {flatNotes.length} 条结果
            </button>
          )}
        </div>

        <div className="vp-list">{renderNodes(filtered, 0)}</div>

        <div className="rp-foot">
          <button
            className="rp-all"
            onClick={() => setPicked(new Set())}
            disabled={!picked.size}
          >
            清空
          </button>
          <button
            className="rp-all rp-all--lay"
            disabled={busy || !picked.size}
            onClick={() => onImport([...picked])}
          >
            {busy ? '导入中…' : `导入选中 ${picked.size} 篇`}
          </button>
        </div>
      </div>
    </>
  )
}
