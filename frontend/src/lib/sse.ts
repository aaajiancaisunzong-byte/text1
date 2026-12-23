export interface Citation {
  url: string
  title: string | null
}

export type ChatEvent =
  | { kind: 'reasoning'; text: string }
  | { kind: 'content'; text: string }
  | { kind: 'done'; messageId: number; citations: Citation[] }
  | { kind: 'error'; message: string }

/** Decodes byte chunks into text without splitting UTF-8 multibyte chars. */
export function createSseDecoder() {
  const decoder = new TextDecoder('utf-8')
  return {
    decode(chunk: Uint8Array): string {
      return decoder.decode(chunk, { stream: true })
    },
  }
}

function normaliseCitations(raw: unknown): Citation[] {
  if (!Array.isArray(raw)) return []
  return raw
    .filter((c): c is Record<string, unknown> => !!c && typeof c === 'object')
    .filter((c) => typeof c.url === 'string')
    .map((c) => ({
      url: c.url as string,
      title: typeof c.title === 'string' ? c.title : null,
    }))
}

/** Turns `text/event-stream` text into typed chat events. */
export function createSseParser() {
  let buffer = ''

  function parseLine(line: string): ChatEvent | null {
    if (!line.startsWith('data: ')) return null
    const raw = line.slice('data: '.length).trim()
    if (!raw || raw === '[DONE]') return null
    let payload: Record<string, unknown>
    try {
      payload = JSON.parse(raw)
    } catch {
      return null
    }
    if (payload.type === 'done') {
      return {
        kind: 'done',
        messageId: Number(payload.message_id),
        citations: normaliseCitations(payload.citations),
      }
    }
    if (payload.type === 'error') {
      return { kind: 'error', message: String(payload.message ?? '未知错误') }
    }
    const delta = (
      payload.choices as Array<{ delta?: Record<string, unknown> }> | undefined
    )?.[0]?.delta
    if (!delta) return null
    if (typeof delta.reasoning_content === 'string' && delta.reasoning_content) {
      return { kind: 'reasoning', text: delta.reasoning_content }
    }
    if (typeof delta.content === 'string' && delta.content) {
      return { kind: 'content', text: delta.content }
    }
    return null
  }

  return {
    push(text: string): ChatEvent[] {
      buffer += text
      const events: ChatEvent[] = []
      let newline: number
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newline).replace(/\r$/, '')
        buffer = buffer.slice(newline + 1)
        const event = parseLine(line)
        if (event) events.push(event)
      }
      return events
    },
  }
}
