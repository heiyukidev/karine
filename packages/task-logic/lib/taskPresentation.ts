import { get } from 'lodash'
import { Priority } from '@karine/types'
import { themeColors } from '@karine/design-tokens'

export const PRIORITY_BORDER_CLASSES: Record<string, string> = {
  [Priority.High]: 'border-l-priority-high',
  [Priority.Medium]: 'border-l-priority-medium',
  [Priority.Low]: 'border-l-priority-low',
  [Priority.Neutral]: 'border-l-priority-none',
}

const darkPalette = themeColors('dark')

/** Dark theme; for surfaces that cannot use the `*-priority-*` classes (React Native styles). */
export const PRIORITY_BORDER_HEX_COLORS: Record<string, string> = {
  [Priority.High]: darkPalette.priorityHigh,
  [Priority.Medium]: darkPalette.priorityMedium,
  [Priority.Low]: darkPalette.priorityLow,
  [Priority.Neutral]: darkPalette.priorityNone,
}

export const PRIORITY_TEXT_CLASSES: Record<string, string> = {
  [Priority.High]: 'text-priority-high',
  [Priority.Medium]: 'text-priority-medium',
  [Priority.Low]: 'text-priority-low',
  [Priority.Neutral]: 'text-priority-none',
}

export const getPriorityBorderClass = (priority: string | undefined): string =>
  get(PRIORITY_BORDER_CLASSES, priority ?? '', 'border-l-priority-none')

export const getPriorityBorderLeftColor = (priority: string | undefined): string =>
  get(PRIORITY_BORDER_HEX_COLORS, priority ?? '', darkPalette.priorityNone)

export const getPriorityTextClass = (priority: string | undefined): string =>
  get(PRIORITY_TEXT_CLASSES, priority ?? '', 'text-priority-none')
