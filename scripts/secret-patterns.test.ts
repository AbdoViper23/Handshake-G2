import { describe, expect, it } from 'vitest'
import { findSecrets } from './secret-patterns.ts'

describe('secret patterns', () => {
  it('flags credential-shaped strings', () => {
    const fake = ['sk-ant-', 'api03-', 'x'.repeat(30)].join('')
    expect(findSecrets(`KEY=${fake}`)).toHaveLength(1)
    expect(findSecrets(`Authorization: Bearer ${'a'.repeat(43)}`)).toHaveLength(1)
  })
  it('does not flag docs that only name a prefix', () => {
    expect(findSecrets('grep for `sk-ant-`, `AIza`, `GOCSPX-`')).toHaveLength(0)
  })
})
