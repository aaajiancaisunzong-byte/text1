import type { Citation, ChatEvent } from './sse'

export interface DraftMessage {
  messageId?: number
  content: string
  reasoning: string
  citations: Citation[]
  error: string | null
  streaming: boolean
}

export function emptyDraft(): DraftMessage {
  return {
    messageId: undefined,
    content: '',
    reasoning: '',
    citations: [],
    error: null,
    streaming: true,
  }
}

export function applyEvent(draft: DraftMessage, event: ChatEvent): DraftMessage {
  switch (event.kind) {
    case 'reasoning':
      return { ...draft, reasoning: draft.reasoning + event.text }
    case 'content':
      return { ...draft, content: draft.content + event.text }
    case 'done':
      return {
        ...draft,
        messageId: event.messageId,
        citations: event.citations,
        streaming: false,
      }
    case 'error':
      return { ...draft, error: event.message, streaming: false }
  }
}
