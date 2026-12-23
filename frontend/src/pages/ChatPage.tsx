import { useCallback, useEffect, useRef, useState } from 'react'
import {
  ApiError,
  createConversation,
  deleteConversation,
  getMessages,
  listConversations,
  renameConversation,
  streamChat,
  type Conversation,
} from '../api'
import { useAuth } from '../auth'
import ConversationList from '../components/ConversationList'
import MessageInput, { type ComposerValue } from '../components/MessageInput'
import MessageList, { draftToDisplay, type DisplayMessage } from '../components/MessageList'
import { applyEvent, emptyDraft } from '../lib/chatState'

export default function ChatPage() {
  const { token, user, logout } = useAuth()
  const [conversations, setConversations] = useState<Conversation[]>([])
  const [activeId, setActiveId] = useState<number | null>(null)
  const [messages, setMessages] = useState<DisplayMessage[]>([])
  const [busy, setBusy] = useState(false)
  const [topError, setTopError] = useState('')
  const activeIdRef = useRef(activeId)
  activeIdRef.current = activeId

  const refreshConversations = useCallback(async () => {
    try {
      const list = await listConversations()
      setConversations(list)
      return list
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) logout()
      return []
    }
  }, [logout])

  useEffect(() => {
    // On mount: open the most recent conversation so history is visible after reload.
    refreshConversations().then((list) => {
      if (activeIdRef.current === null && list.length > 0) setActiveId(list[0].id)
    })
  }, [refreshConversations])

  useEffect(() => {
    if (activeId === null) {
      setMessages([])
      return
    }
    getMessages(activeId)
      .then((list) =>
        setMessages(
          list.map((m) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            reasoning: m.reasoning_content ?? '',
            citations: m.citations ?? [],
            error: null,
            streaming: false,
            thinking: m.thinking,
            webSearch: m.web_search,
          })),
        ),
      )
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401) logout()
        else setTopError('加载历史消息失败')
      })
  }, [activeId, logout])

  const handleCreate = async () => {
    try {
      const conv = await createConversation()
      setConversations((prev) => [conv, ...prev])
      setActiveId(conv.id)
    } catch (err) {
      setTopError(err instanceof ApiError ? err.message : '新建会话失败')
    }
  }

  const handleRename = async (id: number, title: string) => {
    try {
      const updated = await renameConversation(id, title)
      setConversations((prev) => prev.map((c) => (c.id === id ? updated : c)))
    } catch (err) {
      setTopError(err instanceof ApiError ? err.message : '重命名失败')
    }
  }

  const handleDelete = async (id: number) => {
    try {
      await deleteConversation(id)
      setConversations((prev) => prev.filter((c) => c.id !== id))
      if (activeId === id) setActiveId(null)
    } catch (err) {
      setTopError(err instanceof ApiError ? err.message : '删除失败')
    }
  }

  const handleSend = async (value: ComposerValue) => {
    if (!token) return
    let conversationId = activeId
    if (conversationId === null) {
      try {
        const conv = await createConversation()
        setConversations((prev) => [conv, ...prev])
        conversationId = conv.id
        setActiveId(conv.id)
        setMessages([])
      } catch {
        setTopError('新建会话失败')
        return
      }
    }

    const userMsg: DisplayMessage = {
      role: 'user',
      content: value.text,
      reasoning: '',
      citations: [],
      error: null,
      streaming: false,
      thinking: false,
      webSearch: false,
    }
    setMessages((prev) => [...prev, userMsg])

    let draft = emptyDraft()
    const index = messages.length + 1
    setMessages((prev) => [...prev, draftToDisplay(draft, value.thinking, value.webSearch)])
    setBusy(true)
    setTopError('')

    const updateDraft = (next: typeof draft) => {
      draft = next
      setMessages((prev) => {
        const copy = [...prev]
        copy[index] = draftToDisplay(draft, value.thinking, value.webSearch)
        return copy
      })
    }

    try {
      await streamChat(
        {
          conversation_id: conversationId,
          content: value.text,
          model: value.model,
          thinking: value.thinking,
          web_search: value.webSearch,
        },
        token,
        (event) => updateDraft(applyEvent(draft, event)),
      )
    } catch (err) {
      updateDraft(applyEvent(draft, {
        kind: 'error',
        message: err instanceof ApiError ? err.message : '网络异常，消息未发送成功',
      }))
    } finally {
      updateDraft({ ...draft, streaming: false })
      setBusy(false)
      refreshConversations()
    }
  }

  return (
    <div className="chat-shell">
      <ConversationList
        conversations={conversations}
        activeId={activeId}
        onSelect={(id) => !busy && setActiveId(id)}
        onCreate={handleCreate}
        onRename={handleRename}
        onDelete={handleDelete}
      />
      <main className="main">
        <div className="main-head">
          <span>{conversations.find((c) => c.id === activeId)?.title || '新对话'}</span>
          <span style={{ marginLeft: 'auto', fontSize: 13, color: '#8b939e' }}>
            {user?.username}
            <button className="mini" onClick={logout} style={{ marginLeft: 8 }}>
              退出
            </button>
          </span>
        </div>
        {topError && <div className="error-line" style={{ padding: '0 24px' }}>{topError}</div>}
        <MessageList messages={messages} />
        <MessageInput disabled={busy} onSend={handleSend} />
      </main>
    </div>
  )
}
