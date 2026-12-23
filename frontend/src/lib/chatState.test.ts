import { describe, expect, it } from 'vitest'
import { applyEvent, emptyDraft, type DraftMessage } from './chatState'

describe('applyEvent', () => {
  it('reasoning 追加到思考区，不混入正文', () => {
    let draft = applyEvent(emptyDraft(), { kind: 'reasoning', text: '先想' })
    draft = applyEvent(draft, { kind: 'content', text: '你好' })
    expect(draft.reasoning).toBe('先想')
    expect(draft.content).toBe('你好')
  })

  it('content 连续追加', () => {
    let draft = emptyDraft()
    draft = applyEvent(draft, { kind: 'content', text: '你' })
    draft = applyEvent(draft, { kind: 'content', text: '好' })
    expect(draft.content).toBe('你好')
  })

  it('done 设置 messageId 与 citations，并结束流式', () => {
    let draft = emptyDraft()
    draft.streaming = true
    draft = applyEvent(draft, {
      kind: 'done',
      messageId: 7,
      citations: [{ url: 'https://a', title: 'A' }],
    })
    expect(draft.messageId).toBe(7)
    expect(draft.citations).toEqual([{ url: 'https://a', title: 'A' }])
    expect(draft.streaming).toBe(false)
  })

  it('done 之前 messageId 为 undefined', () => {
    const draft = emptyDraft()
    expect(draft.messageId).toBeUndefined()
  })

  it('error 保留已输出正文并记录错误、结束流式', () => {
    let draft = emptyDraft()
    draft.streaming = true
    draft = applyEvent(draft, { kind: 'content', text: '半截' })
    draft = applyEvent(draft, { kind: 'error', message: '断线' })
    expect(draft.content).toBe('半截')
    expect(draft.error).toBe('断线')
    expect(draft.streaming).toBe(false)
  })

  it('applyEvent 返回新对象，不修改原 draft', () => {
    const original: DraftMessage = emptyDraft()
    const next = applyEvent(original, { kind: 'content', text: 'x' })
    expect(original.content).toBe('')
    expect(next.content).toBe('x')
  })
})
