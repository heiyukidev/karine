import { describe, expect, it, vi, afterEach } from 'vitest'
import { ConvexError } from 'convex/values'
import type { Id } from './_generated/dataModel'
import * as auth from './lib/auth'
import * as productAnalytics from './lib/productAnalytics'
import * as taskImageAccess from './lib/taskImageAccess'
import { recordTaskImageExportHandler } from './tasks'

const storageId = 'storage-1' as Id<'_storage'>
const taskId = 'task-1'

const makeCtx = () => ({
  auth: {},
  db: {
    get: vi.fn(),
  },
  scheduler: {
    runAfter: vi.fn(),
  },
})

describe('recordTaskImageExportHandler', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('schedules analytics when export is allowed', async () => {
    vi.spyOn(auth, 'resolveUser').mockResolvedValue({ _id: 'user-1' } as never)
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team-1'])
    vi.spyOn(taskImageAccess, 'assertTaskImageExportAllowed').mockResolvedValue(undefined)
    const scheduleTaskDomainEvent = vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue()

    await recordTaskImageExportHandler(makeCtx() as never, {
      storageId,
      taskId,
      surface: 'web',
      action: 'save',
    })

    expect(taskImageAccess.assertTaskImageExportAllowed).toHaveBeenCalledWith(
      expect.anything(),
      'user-1',
      storageId,
      ['team-1'],
      taskId,
    )
    expect(scheduleTaskDomainEvent).toHaveBeenCalledWith(
      expect.anything(),
      'user-1',
      'task_image_export_requested',
      taskId,
      {
        surface: 'web',
        action: 'save',
      },
    )
  })

  it('throws when export is denied', async () => {
    vi.spyOn(auth, 'resolveUser').mockResolvedValue({ _id: 'user-1' } as never)
    vi.spyOn(auth, 'getUserTeamIds').mockResolvedValue(['team-1'])
    vi.spyOn(taskImageAccess, 'assertTaskImageExportAllowed').mockRejectedValue(
      new ConvexError('image_storage_access_denied'),
    )
    const scheduleTaskDomainEvent = vi.spyOn(productAnalytics, 'scheduleTaskDomainEvent').mockResolvedValue()

    await expect(
      recordTaskImageExportHandler(makeCtx() as never, {
        storageId,
        taskId,
        surface: 'mobile',
        action: 'share',
      }),
    ).rejects.toThrow(ConvexError)

    expect(scheduleTaskDomainEvent).not.toHaveBeenCalled()
  })
})
