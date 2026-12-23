import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { get, map } from 'lodash'
import * as catchUpChrome from '../catch-up-chrome'
import * as composer from '../composer'
import * as edit from '../edit'
import * as pipeline from '../pipeline'
import * as titleTags from '../title-tags'
import * as tickMenu from '../tick-menu'
import * as taskLogic from '../index'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

describe('public seam', () => {
  it('does not export product symbols from the package root', () => {
    expect(get(taskLogic, 'fromConvexTask')).toBeUndefined()
    expect(get(taskLogic, 'createTaskEditPersist')).toBeUndefined()
    expect(get(taskLogic, 'resolveCaptureCreatePolicy')).toBeUndefined()
    expect(get(taskLogic, 'runHabitsDone')).toBeUndefined()
    expect(get(taskLogic, 'processTaskPipeline')).toBeUndefined()
    expect(get(taskLogic, 'canAttachFile')).toBeUndefined()
    expect(get(taskLogic, 'PRESET_COLORS')).toBeUndefined()
    expect(get(taskLogic, 'parseCaptureTitle')).toBeUndefined()
    expect(get(taskLogic, 'assembleTaskEditShare')).toBeUndefined()
    expect(get(taskLogic, 'createTaskEditCta')).toBeUndefined()
    expect(get(taskLogic, 'computeDateContext')).toBeUndefined()
    expect(get(taskLogic, 'rruleToText')).toBeUndefined()
    expect(get(taskLogic, 'tagCatalogForNlp')).toBeUndefined()
    expect(get(taskLogic, 'getPriorityTextClass')).toBeUndefined()
    expect(get(taskLogic, 'projectOpenedTask')).toBeUndefined()
    expect(get(taskLogic, 'loadOpenedTask')).toBeUndefined()
    expect(get(taskLogic, 'HABIT_LIFECYCLE_CHROME_LABELS')).toBeUndefined()
    expect(get(taskLogic, 'planTaskEditComposer')).toBeUndefined()
    expect(get(taskLogic, 'parseDueScheduleQuery')).toBeUndefined()
    expect(get(taskLogic, 'createCatchUpStackSession')).toBeUndefined()
    expect(get(taskLogic, 'catchUpStackView')).toBeUndefined()
  })

  it('removed folded entry files', () => {
    const gone = map(['due-schedule.ts', 'due-scheduling.ts', 'presentation.ts', 'tag-chrome.ts'], (name) =>
      join(packageRoot, name),
    )
    expect(map(gone, existsSync)).toEqual([false, false, false, false])
  })
})

describe('composer entry', () => {
  it('exports the due overlay and the staged draft', () => {
    expect(get(composer, 'planTaskEditComposer')).toBeUndefined()
    expect(get(composer, 'applyTaskComposerFields')).toBeUndefined()
    expect(get(composer, 'parseDueScheduleQuery')).toBeTypeOf('function')
    expect(get(composer, 'applyDueSchedule')).toBeTypeOf('function')
    expect(get(composer, 'applyComposerDuePatch')).toBeTypeOf('function')
    expect(get(composer, 'composerDueChip')).toBeTypeOf('function')
    expect(get(composer, 'createDueDateSession')).toBeTypeOf('function')
    expect(get(composer, 'applyDueDateOpen')).toBeTypeOf('function')
    expect(get(composer, 'createTaskEditPage')).toBeUndefined()
    expect(get(composer, 'loadOpenedTask')).toBeUndefined()
  })

  it('keeps opened-task page on /edit without composer chrome', () => {
    expect(get(edit, 'createTaskEditPage')).toBeTypeOf('function')
    expect(get(edit, 'createTaskEditCta')).toBeTypeOf('function')
    expect(get(edit, 'loadOpenedTask')).toBeTypeOf('function')
    expect(get(edit, 'planTaskEditComposer')).toBeUndefined()
    expect(get(edit, 'parseDueScheduleQuery')).toBeUndefined()
  })
})

describe('tick-menu entry', () => {
  it('exports the field reducer and keeps it off the package root', () => {
    expect(get(tickMenu, 'applyTickField')).toBeTypeOf('function')
    expect(get(tickMenu, 'planTickMenu')).toBeTypeOf('function')
    expect(get(tickMenu, 'planTaskFieldWrite')).toBeTypeOf('function')
    expect(get(tickMenu, 'resolveCaptureDraftFields')).toBeTypeOf('function')
    expect(get(tickMenu, 'tickCommandGuard')).toBeTypeOf('function')
    expect(get(taskLogic, 'applyTickField')).toBeUndefined()
    expect(get(composer, 'applyTickField')).toBeUndefined()
  })
})

describe('pipeline entry', () => {
  it('exports list surface, due facts, and priority paint', () => {
    expect(get(pipeline, 'processTaskPipeline')).toBeTypeOf('function')
    expect(get(pipeline, 'resolveTaskListSurface')).toBeTypeOf('function')
    expect(get(pipeline, 'bindTaskListSurface')).toBeTypeOf('function')
    expect(get(pipeline, 'computeDateContext')).toBeTypeOf('function')
    expect(get(pipeline, 'formatTaskDueSummary')).toBeTypeOf('function')
    expect(get(pipeline, 'DUE_BEFORE_TOMORROW')).toBeTypeOf('function')
    expect(get(pipeline, 'getPriorityTextClass')).toBeTypeOf('function')
    expect(get(pipeline, 'PRIORITY_BORDER_HEX_COLORS')).toBeDefined()
    expect(get(pipeline, 'getPriorityBorderClass')).toBeUndefined()
    expect(get(pipeline, 'sortTasks')).toBeUndefined()
    expect(get(pipeline, 'displayedTasksForListSurface')).toBeUndefined()
  })
})

describe('title-tags entry', () => {
  it('exports catalog colors and tag picker chrome', () => {
    expect(get(titleTags, 'PRESET_COLORS')).toBeDefined()
    expect(get(titleTags, 'createTagChrome')).toBeTypeOf('function')
  })
})

describe('catch-up-chrome entry', () => {
  it('exports stack present, hide, and exhaust chrome', () => {
    expect(get(catchUpChrome, 'createCatchUpStackSession')).toBeTypeOf('function')
    expect(get(catchUpChrome, 'catchUpStackView')).toBeTypeOf('function')
    expect(get(catchUpChrome, 'CATCH_UP_CARD_ACTIONS')).toBeDefined()
    expect(get(catchUpChrome, 'buildCatchUpDueStatusLabels')).toBeTypeOf('function')
    expect(get(pipeline, 'createCatchUpStackSession')).toBeUndefined()
    expect(get(composer, 'catchUpStackView')).toBeUndefined()
  })
})
