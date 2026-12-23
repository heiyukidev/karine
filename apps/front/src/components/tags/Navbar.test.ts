// @vitest-environment jsdom

import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import Navbar from './Navbar.vue'

describe('Tags Navbar', () => {
  it('shows an Active and an Archived tab, and no unlabelled one for deleted tags', () => {
    const tabs = mount(Navbar).findAll('button')

    expect(tabs.map((tab) => tab.text())).toEqual(['Active', 'Archived'])
  })
})
