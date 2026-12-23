import { describe, expect, it } from 'vitest'
import { example } from '../index'

describe('example', () => {
  it('trims through the public function', () => {
    expect(example('  hi  ')).toBe('hi')
  })
})
