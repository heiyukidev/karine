import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('express', () => ({
  Router: () => ({
    post: vi.fn(),
  }),
}))

vi.mock('../../modules/convex', () => ({
  convexNotifications: {
    sendToUser: vi.fn(),
  },
}))

import router from './notifications.router'
import { convexNotifications } from '../../modules/convex'

const postMock = (router as unknown as { post: ReturnType<typeof vi.fn> }).post

const handler = postMock.mock.calls.find((c: unknown[]) => c[0] === '/send')?.[1] as
  | undefined
  | ((req: any, res: any) => Promise<void>)

const makeRes = () => {
  const jsonFn = vi.fn()
  const statusFn = vi.fn().mockReturnValue({ json: jsonFn })
  return { status: statusFn, json: jsonFn }
}

describe('POST /v1/notifications/send', () => {
  beforeEach(() => {
    vi.resetAllMocks()
  })

  it('returns 401 when there is no authenticated user', async () => {
    expect(handler).toBeDefined()
    const req = {
      body: { title: 'Hello' },
      user: undefined,
    }
    const res = makeRes()
    await handler!(req, res)
    expect(res.status).toHaveBeenCalledWith(401)
    expect(convexNotifications.sendToUser).not.toHaveBeenCalled()
  })

  it('returns 403 when body userId differs from authenticated user', async () => {
    const req = {
      body: { userId: 'other', title: 'Hello' },
      user: { _id: 'self' },
    }
    const res = makeRes()
    await handler!(req, res)
    expect(res.status).toHaveBeenCalledWith(403)
    expect(convexNotifications.sendToUser).not.toHaveBeenCalled()
  })

  it('sends to req.user._id when userId omitted', async () => {
    vi.mocked(convexNotifications.sendToUser).mockResolvedValue({} as never)
    const req = {
      body: { title: 'Hi', body: 'There' },
      user: { _id: 'convex-u1' },
    }
    const res = makeRes()
    await handler!(req, res)
    expect(convexNotifications.sendToUser).toHaveBeenCalledWith({
      userId: 'convex-u1',
      title: 'Hi',
      body: 'There',
      data: undefined,
    })
    expect(res.status).toHaveBeenCalledWith(200)
  })

  it('allows body userId matching authenticated user', async () => {
    vi.mocked(convexNotifications.sendToUser).mockResolvedValue({} as never)
    const req = {
      body: { userId: 'same', title: 'T' },
      user: { _id: 'same' },
    }
    const res = makeRes()
    await handler!(req, res)
    expect(convexNotifications.sendToUser).toHaveBeenCalledWith({
      userId: 'same',
      title: 'T',
      body: undefined,
      data: undefined,
    })
  })
})
