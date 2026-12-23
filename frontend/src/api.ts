import { createSseDecoder, createSseParser, type ChatEvent } from './lib/sse'

export class ApiError extends Error {
  status: number

  constructor(status: number, detail: string) {
    super(detail)
    this.status = status
  }
}

const TOKEN_KEY = 'ds_token'

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token)
  else localStorage.removeItem(TOKEN_KEY)
}

function authHeaders(): Record<string, string> {
  const token = getToken()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

export async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders(),
      ...(init.headers ?? {}),
    },
  })
  if (!res.ok) {
    let detail = `请求失败（${res.status}）`
    try {
      const body = await res.json()
      if (typeof body.detail === 'string') detail = body.detail
      else if (Array.isArray(body.detail)) detail = body.detail[0]?.msg ?? detail
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, detail)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

export interface User {
  id: number
  username: string
}

export interface AuthResult {
  token: string
  user: User
}

export interface Conversation {
  id: number
  title: string
  created_at: string
  updated_at: string
}

export interface Citation {
  url: string
  title: string | null
}

export interface Message {
  id: number
  role: 'user' | 'assistant'
  content: string
  reasoning_content: string | null
  citations: Citation[] | null
  model: string | null
  thinking: boolean
  web_search: boolean
  created_at: string
}

export const register = (username: string, password: string) =>
  request<AuthResult>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  })

export const login = (username: string, password: string) =>
  request<AuthResult>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  })

export const me = () => request<User>('/api/auth/me')

export const listConversations = () => request<Conversation[]>('/api/conversations')

export const createConversation = () =>
  request<Conversation>('/api/conversations', { method: 'POST' })

export const renameConversation = (id: number, title: string) =>
  request<Conversation>(`/api/conversations/${id}`, {
    method: 'PATCH',
    body: JSON.stringify({ title }),
  })

export const deleteConversation = (id: number) =>
  request<void>(`/api/conversations/${id}`, { method: 'DELETE' })

export const getMessages = (id: number) =>
  request<Message[]>(`/api/conversations/${id}/messages`)

export interface StreamPayload {
  conversation_id: number
  content: string
  model: string
  thinking: boolean
  web_search: boolean
}

export async function streamChat(
  payload: StreamPayload,
  token: string,
  onEvent: (event: ChatEvent) => void,
): Promise<void> {
  const res = await fetch('/api/chat/stream', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(payload),
  })
  if (!res.ok) {
    let detail = `请求失败（${res.status}）`
    try {
      const body = await res.json()
      if (typeof body.detail === 'string') detail = body.detail
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, detail)
  }
  if (!res.body) throw new ApiError(500, '浏览器不支持流式响应')

  const reader = res.body.getReader()
  const decoder = createSseDecoder()
  const parser = createSseParser()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    for (const event of parser.push(decoder.decode(value))) onEvent(event)
  }
}
