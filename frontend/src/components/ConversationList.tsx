import { useState } from 'react'
import type { Conversation } from '../api'

interface Props {
  conversations: Conversation[]
  activeId: number | null
  onSelect: (id: number) => void
  onCreate: () => void
  onRename: (id: number, title: string) => void
  onDelete: (id: number) => void
}

export default function ConversationList({
  conversations,
  activeId,
  onSelect,
  onCreate,
  onRename,
  onDelete,
}: Props) {
  const [editingId, setEditingId] = useState<number | null>(null)
  const [editingTitle, setEditingTitle] = useState('')

  const startRename = (conv: Conversation) => {
    setEditingId(conv.id)
    setEditingTitle(conv.title)
  }

  const commitRename = () => {
    if (editingId !== null) {
      const title = editingTitle.trim()
      if (title) onRename(editingId, title)
    }
    setEditingId(null)
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <button className="new-chat" onClick={onCreate}>
          <span>＋</span> 新建对话
        </button>
      </div>
      <div className="conv-list">
        {conversations.map((conv) => (
          <div
            key={conv.id}
            className={`conv-item${conv.id === activeId ? ' active' : ''}`}
            onClick={() => onSelect(conv.id)}
          >
            {editingId === conv.id ? (
              <input
                className="conv-input"
                value={editingTitle}
                autoFocus
                onChange={(e) => setEditingTitle(e.target.value)}
                onBlur={commitRename}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitRename()
                  if (e.key === 'Escape') setEditingId(null)
                }}
                onClick={(e) => e.stopPropagation()}
              />
            ) : (
              <span className="conv-title">{conv.title || '新对话'}</span>
            )}
            <span className="conv-actions">
              <button
                className="mini"
                title="重命名"
                onClick={(e) => {
                  e.stopPropagation()
                  startRename(conv)
                }}
              >
                重命名
              </button>
              <button
                className="mini"
                title="删除"
                onClick={(e) => {
                  e.stopPropagation()
                  if (window.confirm('确定删除该会话？')) onDelete(conv.id)
                }}
              >
                删除
              </button>
            </span>
          </div>
        ))}
      </div>
      <div className="sidebar-foot">
        <span>DeepSeek Chat</span>
      </div>
    </aside>
  )
}
