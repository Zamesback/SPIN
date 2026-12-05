import { useEffect, useRef, useState } from 'react'
import type { Board } from './types'

export const SIDEBAR_W = 234

export default function Sidebar({
  boards,
  currentId,
  collapsed,
  onToggle,
  onSwitch,
  onHome,
  onNew,
  onRename,
  onDelete,
}: {
  boards: Board[]
  currentId: string | null
  collapsed: boolean
  onToggle: () => void
  onSwitch: (id: string) => void
  onHome: () => void
  onNew: () => void
  onRename: (id: string, title: string) => void
  onDelete: (id: string) => void
}) {
  const [menuFor, setMenuFor] = useState<string | null>(null)
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null)
  const menuRef = useRef<HTMLDivElement | null>(null)

  /* 点别处就关掉菜单（侧栏里的菜单没有遮罩，靠这个收） */
  useEffect(() => {
    if (!menuFor) return
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuFor(null)
    }
    document.addEventListener('pointerdown', onDown, true)
    return () => document.removeEventListener('pointerdown', onDown, true)
  }, [menuFor])

  return (
    <>
      {/* 收起后只留一个箭头，跟右侧料槽一致 —— 不再留一条窄边占地方 */}
      <button
        className={'sb-handle' + (collapsed ? ' is-collapsed' : '')}
        style={{ left: collapsed ? 0 : SIDEBAR_W }}
        onClick={onToggle}
        title={collapsed ? '展开项目栏' : '收起项目栏'}
      >
        {collapsed ? '›' : '‹'}
      </button>
      <aside className={'sidebar' + (collapsed ? ' is-collapsed' : '')}>
        <div className="sb-head">
          {!collapsed && (
            <button className="sb-back" onClick={onHome} title="回到所有板">
              ‹ 所有板
            </button>
          )}
        </div>

      <div className="sb-list">
        {boards.map((b) => (
          <div
            key={b.id}
            className={'sb-row' + (b.id === currentId ? ' on' : '')}
            onClick={() => onSwitch(b.id)}
            title={b.title}
          >
            <span className="sb-mark" />
            {!collapsed && editing?.id === b.id && (
              <input
                className="sb-rename"
                autoFocus
                value={editing.value}
                onChange={(e) => setEditing({ id: b.id, value: e.target.value })}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onKeyDown={(e) => {
                  e.stopPropagation()
                  if (e.key === 'Enter') {
                    const t = editing.value.trim()
                    if (t) onRename(b.id, t)
                    setEditing(null)
                  }
                  if (e.key === 'Escape') setEditing(null)
                }}
                onBlur={() => {
                  const t = editing.value.trim()
                  if (t && t !== b.title) onRename(b.id, t)
                  setEditing(null)
                }}
              />
            )}
            {!collapsed && editing?.id !== b.id && (
              <span className="sb-body">
                <span className="sb-name">{b.title}</span>
                <span className="sb-meta">
                  {b.pins.length} 块
                  {b.tracks.length ? ` · ${b.tracks.length} 脚本` : ''}
                </span>
              </span>
            )}
            {!collapsed && (
              <button
                className="sb-more"
                onClick={(e) => {
                  e.stopPropagation()
                  setMenuFor((v) => (v === b.id ? null : b.id))
                }}
              >
                ⋯
              </button>
            )}
            {menuFor === b.id && (
              <div
                className="sb-menu"
                ref={menuRef}
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  onClick={() => {
                    setMenuFor(null)
                    setEditing({ id: b.id, value: b.title })
                  }}
                >
                  重命名
                </button>
                <button
                  className="fm-danger"
                  onClick={() => {
                    onDelete(b.id)
                    setMenuFor(null)
                  }}
                >
                  删除这块板
                </button>
              </div>
            )}
          </div>
        ))}
      </div>

        <button className="sb-new" onClick={onNew} title="新建一块板">
          ＋{!collapsed && ' 新建板'}
        </button>
      </aside>
    </>
  )
}
