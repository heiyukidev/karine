// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import { dismissToast, notify, notifyAppUpdated, notifyFailedWrite, notifyReminder, toastManager } from '@/lib/toast'
import ToastHost from './ToastHost.vue'

const toastTexts = () => Array.from(document.querySelectorAll('li[data-state]'), (li) => li.textContent?.trim())

const mountHost = async (path = '/') => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: { template: '<div />' } }],
  })
  await router.push(path)
  const wrapper = mount(ToastHost, { attachTo: document.body, global: { plugins: [router] } })
  await flushPromises()
  return wrapper
}

const toastButton = (label: string) =>
  Array.from(document.querySelectorAll<HTMLButtonElement>('li[data-state] button')).find(
    (candidate) => candidate.textContent?.trim() === label,
  )!

afterEach(async () => {
  toastManager.close()
  await flushPromises()
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('ToastHost', () => {
  it('shows a notified toast with its title and text', async () => {
    const wrapper = await mountHost()
    notify({ title: 'Error', text: 'Failed to delete filter', type: 'error' })
    await flushPromises()

    expect(toastTexts()).toEqual(['ErrorFailed to delete filter'])
    expect(document.querySelector('li[data-state]')?.getAttribute('data-status')).toBe('error')
    expect(document.querySelector('li[data-state] [role="alert"]')?.textContent).toContain('Failed to delete filter')
    wrapper.unmount()
  })

  it('removes a toast when its close button is clicked', async () => {
    const wrapper = await mountHost()
    notify({ text: 'Task placed on list', type: 'success' })
    await flushPromises()
    expect(document.querySelector('li[data-state] [role="status"]')?.textContent).toContain('Task placed on list')

    ;(document.querySelector('[aria-label="Dismiss"]') as HTMLElement).click()
    await flushPromises()

    expect(toastTexts()).toEqual([])
    wrapper.unmount()
  })

  it('dismisses a success toast after 4 seconds and an error after 6', async () => {
    vi.useFakeTimers()
    const wrapper = await mountHost()
    notify({ title: 'Filter created', type: 'success' })
    notify({ title: 'Name is required', type: 'error' })
    await flushPromises()

    await vi.advanceTimersByTimeAsync(4100)
    expect(toastTexts()).toEqual(['Name is required'])

    await vi.advanceTimersByTimeAsync(2000)
    expect(toastTexts()).toEqual([])
    wrapper.unmount()
  })

  it('keeps a toast with Undo up for 8 seconds', async () => {
    vi.useFakeTimers()
    const wrapper = await mountHost()
    notify({ title: 'Closed Work', type: 'success', action: { label: 'Undo', run: vi.fn() } })
    await flushPromises()

    await vi.advanceTimersByTimeAsync(7000)
    expect(toastTexts()).toEqual(['Closed WorkUndo'])
    await vi.advanceTimersByTimeAsync(1500)
    expect(toastTexts()).toEqual([])
    wrapper.unmount()
  })

  it('runs Undo when pressed and closes the toast', async () => {
    const wrapper = await mountHost()
    const undo = vi.fn()
    notify({ title: 'Closed Work', type: 'success', action: { label: 'Undo', run: undo } })
    await flushPromises()

    const button = Array.from(document.querySelectorAll<HTMLButtonElement>('li[data-state] button')).find(
      (candidate) => candidate.textContent?.trim() === 'Undo',
    )!
    button.click()
    await flushPromises()

    expect(undo).toHaveBeenCalledTimes(1)
    expect(toastTexts()).toEqual([])
    wrapper.unmount()
  })

  it('shows at most three toasts, newest in front, with the fourth tucked behind', async () => {
    const wrapper = await mountHost()
    for (const name of ['Today', 'Inbox', 'Habits', 'Lists']) notify({ title: `Closed ${name}`, type: 'success' })
    await flushPromises()

    const cards = Array.from(document.querySelectorAll<HTMLElement>('li[data-state="open"]'))
    expect(cards).toHaveLength(4)
    const limited = cards.filter((card) => card.hasAttribute('data-limited'))
    expect(limited.map((card) => card.textContent?.trim())).toEqual(['Closed Today'])
    const front = cards.find((card) => card.style.getPropertyValue('--reka-toast-index') === '0')
    expect(front?.textContent).toContain('Closed Lists')
    wrapper.unmount()
  })

  it('keeps a failed write up until Retry, and Retry runs it', async () => {
    vi.useFakeTimers()
    const wrapper = await mountHost()
    const retry = vi.fn()
    notifyFailedWrite('rename the List', retry)
    await flushPromises()

    await vi.advanceTimersByTimeAsync(60_000)
    expect(toastTexts()).toEqual(['Couldn’t rename the ListRetry'])
    toastButton('Retry').click()
    await flushPromises()
    expect(retry).toHaveBeenCalledTimes(1)
    expect(toastTexts()).toEqual([])
    wrapper.unmount()
  })

  it('pauses while the deck is hovered', async () => {
    vi.useFakeTimers()
    const wrapper = await mountHost()
    notify({ title: 'Link copied', type: 'success' })
    await flushPromises()

    document.querySelector('ol')!.dispatchEvent(new Event('pointermove', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(10_000)
    expect(toastTexts()).toEqual(['Link copied'])
    wrapper.unmount()
  })

  it('shows a Reminder once, with Open and Done, until acted on or cleared', async () => {
    vi.useFakeTimers()
    const wrapper = await mountHost()
    const reminder = { id: 'r1', title: 'Call mom', open: vi.fn(), done: vi.fn() }
    notifyReminder(reminder)
    notifyReminder(reminder)
    await flushPromises()

    await vi.advanceTimersByTimeAsync(60_000)
    expect(toastTexts()).toEqual(['ReminderCall momOpenDone'])
    toastButton('Done').click()
    await flushPromises()
    expect(reminder.done).toHaveBeenCalledTimes(1)
    expect(toastTexts()).toEqual([])

    notifyReminder({ ...reminder, id: 'r2' })
    await flushPromises()
    dismissToast('reminder:r2')
    await flushPromises()
    expect(toastTexts()).toEqual([])
    wrapper.unmount()
  })

  it('opens what the toast is about when its body is clicked, and closes it', async () => {
    const wrapper = await mountHost()
    const open = vi.fn()
    notify({ title: 'Shared with you', text: 'Call mom', shared: true, open })
    await flushPromises()

    ;(document.querySelector('[data-toast-body]') as HTMLElement).click()
    await flushPromises()
    expect(open).toHaveBeenCalledTimes(1)
    expect(toastTexts()).toEqual([])
    wrapper.unmount()
  })

  it('shows a press on the body, each button and the close', async () => {
    const wrapper = await mountHost()
    notify({ title: 'Reminder', open: () => {}, actions: [{ label: 'Done', run: () => {} }] })
    await flushPromises()

    const controls = ['[data-toast-body]', '[data-toast-action]', '[aria-label="Dismiss"]']
    for (const selector of controls) {
      const control = document.querySelector(selector)!
      expect(control.className, selector).toMatch(/(^| )active:/)
    }
    wrapper.unmount()
  })

  it('says Karine has updated once, until the User reloads', async () => {
    vi.useFakeTimers()
    const wrapper = await mountHost()
    notifyAppUpdated()
    notifyAppUpdated()
    await flushPromises()

    await vi.advanceTimersByTimeAsync(60_000)
    expect(toastTexts()).toEqual(['Karine has updatedReload'])
    wrapper.unmount()
  })
})
