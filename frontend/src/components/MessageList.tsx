import { useState } from 'react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import type { Citation } from '../lib/sse'
import type { DraftMessage } from '../lib/chatState'

export interface DisplayMessage {
  id?: number
  role: 'user' | 'assistant'
  content: string
  reasoning: string
  citations: Citation[]
  error: string | null
  streaming: boolean
  thinking: boolean
  webSearch: boolean
}

function ReasoningBlock({ text, active }: { text: string; active: boolean }) {
  const [open, setOpen] = useState(false)
  if (!text) {
    return active ? (
      <div className="reasoning">
        <div className="reasoning-toggle">
          <span className="spinner" /> 深度思考中…
        </div>
      </div>
    ) : null
  }
  return (
    <div className="reasoning">
      <button className="reasoning-toggle" onClick={() => setOpen(!open)}>
        {open ? '▾' : '▸'} 已深度思考（点击{open ? '收起' : '展开'}）
      </button>
      {open && <div className="reasoning-text">{text}</div>}
    </div>
  )
}

function Citations({ citations }: { citations: Citation[] }) {
  if (!citations.length) return null
  return (
    <div className="citations">
      参考来源
      {citations.map((c) => (
        <a key={c.url} href={c.url} target="_blank" rel="noreferrer">
          {c.title || c.url}
        </a>
      ))}
    </div>
  )
}

function AssistantRow({ msg }: { msg: DisplayMessage }) {
  return (
    <div className="msg">
      {msg.thinking && msg.webSearch && (
        <div className="searching">
          <span className="spinner" /> 已开启深度思考与联网搜索
        </div>
      )}
      <div className="assistant-row">
        <div className="avatar">D</div>
        <div className="assistant-body">
          {msg.thinking && <ReasoningBlock text={msg.reasoning} active={msg.streaming && !msg.content} />}
          {msg.content ? (
            <div className="markdown">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{msg.content}</ReactMarkdown>
            </div>
          ) : (
            msg.streaming && <div className="searching"><span className="spinner" /> 正在生成…</div>
          )}
          {msg.streaming && msg.content && <span className="spinner" />}
          <Citations citations={msg.citations} />
          {msg.error && <div className="error-line">{msg.error}</div>}
          {msg.content && !msg.streaming && (
            <div className="msg-tools">
              <button onClick={() => navigator.clipboard?.writeText(msg.content)}>复制</button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export default function MessageList({ messages }: { messages: DisplayMessage[] }) {
  if (!messages.length) {
    return <div className="messages"><div className="empty">有什么可以帮你的？</div></div>
  }
  return (
    <div className="messages">
      {messages.map((msg, i) =>
        msg.role === 'user' ? (
          <div className="msg user" key={msg.id ?? `u${i}`}>
            <div className="bubble">{msg.content}</div>
          </div>
        ) : (
          <div key={msg.id ?? `a${i}`}>
            <AssistantRow msg={msg} />
          </div>
        ),
      )}
    </div>
  )
}

export function draftToDisplay(draft: DraftMessage, thinking: boolean, webSearch: boolean): DisplayMessage {
  return {
    id: draft.messageId,
    role: 'assistant',
    content: draft.content,
    reasoning: draft.reasoning,
    citations: draft.citations,
    error: draft.error,
    streaming: draft.streaming,
    thinking,
    webSearch,
  }
}
