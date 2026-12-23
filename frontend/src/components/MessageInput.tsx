import { useRef, useState } from 'react'

export interface ComposerValue {
  text: string
  model: string
  thinking: boolean
  webSearch: boolean
}

interface Props {
  disabled: boolean
  onSend: (value: ComposerValue) => void
}

const MODELS = [
  { id: 'deepseek-flash', label: 'DeepSeek-Flash' },
  { id: 'deepseek-v4-pro', label: 'DeepSeek-V4-Pro' },
]

export default function MessageInput({ disabled, onSend }: Props) {
  const [text, setText] = useState('')
  const [thinking, setThinking] = useState(false)
  const [webSearch, setWebSearch] = useState(false)
  const [model, setModel] = useState('deepseek-flash')
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const submit = () => {
    const trimmed = text.trim()
    if (!trimmed || disabled) return
    onSend({ text: trimmed, model, thinking, webSearch })
    setText('')
    if (textareaRef.current) textareaRef.current.style.height = 'auto'
  }

  return (
    <div className="composer-wrap">
      <div className="composer">
        <textarea
          ref={textareaRef}
          value={text}
          placeholder="给 DeepSeek 发送消息"
          onChange={(e) => setText(e.target.value)}
          onInput={(e) => {
            const el = e.currentTarget
            el.style.height = 'auto'
            el.style.height = `${Math.min(el.scrollHeight, 180)}px`
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              submit()
            }
          }}
        />
        <div className="composer-row">
          <button
            className={`toggle${thinking ? ' on' : ''}`}
            onClick={() => setThinking(!thinking)}
            type="button"
          >
            <span>◎</span> 深度思考
          </button>
          <button
            className={`toggle${webSearch ? ' on' : ''}`}
            onClick={() => setWebSearch(!webSearch)}
            type="button"
            disabled={model === 'deepseek-v4-pro'}
            title={
              model === 'deepseek-v4-pro'
                ? 'DeepSeek-V4-Pro 不支持联网搜索，请切换到 Flash'
                : '联网搜索'
            }
          >
            <span>⌕</span> 联网搜索
          </button>
          <select
            className="model-select"
            value={model}
            onChange={(e) => {
              const next = e.target.value
              setModel(next)
              if (next === 'deepseek-v4-pro') setWebSearch(false)
            }}
          >
            {MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
          <button className="send" onClick={submit} disabled={disabled || !text.trim()} type="button">
            ↑
          </button>
        </div>
      </div>
    </div>
  )
}
