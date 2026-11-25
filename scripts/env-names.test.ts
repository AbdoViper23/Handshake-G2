import { describe, expect, it } from 'vitest'
import { envStatus, parseEnvExampleNames } from './env-names.ts'

describe('check-env helpers', () => {
  it('parses names and ignores comments and blanks', () => {
    expect(parseEnvExampleNames('# c\nA_B=1\n\nC=\nlower=x\n')).toEqual(['A_B', 'C'])
  })
  it('reports booleans only, never values', () => {
    const s = envStatus(['A', 'B', 'C'], { A: 'secret-value', B: '  ' })
    expect(s).toEqual({ A: true, B: false, C: false })
    expect(JSON.stringify(s)).not.toContain('secret-value')
  })
})
