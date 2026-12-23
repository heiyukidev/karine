import { describe, expect, it } from 'vitest'
import { followsWrite } from './useTaskEditScope'

const OCCURRENCE = 'task_milk::1767225600000'

describe('the Task edit after a write', () => {
  it('follows the Series head when a field save on an occurrence wrote the Series', () => {
    expect(followsWrite(OCCURRENCE, 'task_head')).toBe(true)
  })

  it('follows an occurrence that a write on its slot turned into its own Task', () => {
    expect(followsWrite(OCCURRENCE, 'task_own')).toBe(true)
  })

  it('stays when the write answers with the Task already open', () => {
    expect(followsWrite('task_milk', 'task_milk')).toBe(false)
  })
})
