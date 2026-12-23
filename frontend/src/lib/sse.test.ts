import { describe, expect, it } from 'vitest'
import { createSseDecoder, createSseParser } from './sse'

function feed(parser: ReturnType<typeof createSseParser>, lines: string[]) {
  const events = []
  for (const line of lines) events.push(...parser.push(line))
  return events
}

describe('createSseParser', () => {
  it('分流 reasoning 与 content', () => {
    const p = createSseParser()
    const events = feed(p, [
      'data: {"choices":[{"delta":{"reasoning_content":"先想"}}]}\n',
      'data: {"choices":[{"delta":{"content":"你好"}}]}\n',
    ])
    expect(events).toEqual([
      { kind: 'reasoning', text: '先想' },
      { kind: 'content', text: '你好' },
    ])
  })

  it('跨 push 拼接被切断的 JSON 行', () => {
    const p = createSseParser()
    expect(p.push('data: {"choi')).toEqual([])
    expect(p.push('ces":[{"delta":{"content":"x"}}]}\n')).toEqual([
      { kind: 'content', text: 'x' },
    ])
  })

  it('done 事件带 message id 与引用', () => {
    const p = createSseParser()
    const events = feed(p, [
      'data: {"type":"done","message_id":7,"citations":[{"url":"https://a","title":"A"}]}\n',
    ])
    expect(events[0]).toEqual({
      kind: 'done',
      messageId: 7,
      citations: [{ url: 'https://a', title: 'A' }],
    })
  })

  it('引用缺 title 时为 null', () => {
    const p = createSseParser()
    const events = feed(p, [
      'data: {"type":"done","message_id":1,"citations":[{"url":"https://b"}]}\n',
    ])
    expect(events[0]).toMatchObject({
      citations: [{ url: 'https://b', title: null }],
    })
  })

  it('error 事件', () => {
    const p = createSseParser()
    const events = feed(p, ['data: {"type":"error","message":"上游挂了"}\n'])
    expect(events[0]).toEqual({ kind: 'error', message: '上游挂了' })
  })

  it('忽略 bad json、[DONE] 与空行', () => {
    const p = createSseParser()
    const events = feed(p, [
      'data: {bad json}\n',
      'data: [DONE]\n',
      '\n',
      ': keep-alive\n',
    ])
    expect(events).toEqual([])
  })

  it('空 delta 不产生事件', () => {
    const p = createSseParser()
    const events = feed(p, ['data: {"choices":[{"delta":{"role":"assistant"}}]}\n'])
    expect(events).toEqual([])
  })
})

describe('createSseDecoder', () => {
  it('UTF-8 多字节字符被分块切断也能还原', () => {
    const d = createSseDecoder()
    // "你" = E4 BD A0，从中间切开
    expect(d.decode(new Uint8Array([0xe4, 0xbd]))).toBe('')
    expect(d.decode(new Uint8Array([0xa0]))).toBe('你')
  })

  it('连续解码整段中文', () => {
    const d = createSseDecoder()
    const bytes = new TextEncoder().encode('你好，世界')
    expect(d.decode(bytes)).toBe('你好，世界')
  })
})
