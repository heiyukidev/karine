import { map } from 'lodash'
import { describe, expect, it } from 'vitest'

import { activeCatalogLists } from '../catalogLists'

describe('activeCatalogLists', () => {
  const rows = [{ _id: 'list_open', isActive: true }, { _id: 'list_plain' }, { _id: 'list_old', isActive: false }]

  it('drops an archived List', () => {
    expect(map(activeCatalogLists(rows), '_id')).toEqual(['list_open', 'list_plain'])
  })

  it('keeps the archived List a Task already sits in', () => {
    expect(map(activeCatalogLists(rows, 'list_old'), '_id')).toEqual(['list_open', 'list_plain', 'list_old'])
  })
})
