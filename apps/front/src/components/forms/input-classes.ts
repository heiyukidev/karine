import { fromPairs, map, toPairs } from 'lodash'

export const controlHeightClass = 'h-11 md:h-8 box-border'
export const controlMinHeightClass = 'min-h-11 md:min-h-8 box-border'
export const fieldControlClass = 'field-control'

const fieldShell = [
  'rounded-md w-full bg-card border outline-none',
  'disabled:opacity-[0.55] disabled:cursor-not-allowed',
  'focus-visible:ring-2 focus-visible:ring-focus/60',
].join(' ')

const fieldEmbedded =
  'flex-1 min-w-0 bg-transparent border-0 outline-none h-auto min-h-0 px-0 py-0 text-base text-primary placeholder:text-tertiary shadow-none focus-visible:ring-0'

const fieldVariantDefs = {
  default: 'text-base text-primary px-2 placeholder:text-tertiary',
  title: 'text-base text-primary px-2 placeholder:text-tertiary',
  description: 'text-sm text-secondary px-2 placeholder:text-tertiary',
  embedded: fieldEmbedded,
} as const

export type InputFieldVariant = keyof typeof fieldVariantDefs

const fieldTriggerShared = [
  'inline-flex items-center justify-between',
  'leading-normal',
  'rounded-lg',
  'px-2 bg-card border text-primary text-base',
  'outline-none select-none',
  'focus-visible:ring-2 focus-visible:ring-focus/60',
  'disabled:opacity-[0.55] disabled:cursor-not-allowed',
  'data-[disabled]:opacity-[0.55] data-[disabled]:cursor-not-allowed',
].join(' ')

export const fieldIconActionClass = `${controlHeightClass} w-11 md:w-8 shrink-0 inline-flex items-center justify-center`

export const fieldSingleLineMultilineClass = 'resize-none overflow-y-auto leading-normal'

export const inputClasses = {
  field: `${fieldShell} ${controlHeightClass} ${fieldVariantDefs.default}`,
  fieldTitle: `${fieldShell} ${controlHeightClass} ${fieldVariantDefs.title}`,
  fieldDescription: `${fieldShell} ${controlHeightClass} ${fieldVariantDefs.description}`,
  fieldTrigger: `${fieldTriggerShared} ${controlHeightClass}`,
  fieldTriggerFlexible: `${fieldTriggerShared} ${controlHeightClass} items-center`,
  label: 'text-sm font-medium text-secondary mb-1',
  labelSection: 'text-base text-primary mb-1',
} as const

export const fieldClassByVariant = fromPairs(
  map(toPairs(fieldVariantDefs), ([variant, variantClasses]) => {
    if (variant === 'embedded') {
      return [variant, variantClasses]
    }
    return [variant, `${fieldShell} ${controlHeightClass} ${variantClasses}`]
  }),
) as Record<InputFieldVariant, string>

export const fieldTriggerClass = inputClasses.fieldTrigger
export const fieldTriggerFlexibleClass = inputClasses.fieldTriggerFlexible
export const fieldActionClass = `${fieldTriggerClass} w-full cursor-pointer justify-start gap-2`
export const fieldEmbeddedClass = fieldEmbedded
