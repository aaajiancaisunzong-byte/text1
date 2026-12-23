import { describe, expect, it } from 'vitest'
import { validateCredentials } from './auth'

describe('validateCredentials', () => {
  it('拒绝过短用户名', () => {
    expect(validateCredentials('ab', '12345678')).toBe('用户名至少 3 个字符')
  })

  it('用户名过长', () => {
    expect(validateCredentials('a'.repeat(33), '12345678')).toBe('用户名最多 32 个字符')
  })

  it('密码不足 8 位', () => {
    expect(validateCredentials('abc', '1234567')).toBe('密码至少 8 个字符')
  })

  it('合法输入返回 null', () => {
    expect(validateCredentials('abc', '12345678')).toBeNull()
  })
})
