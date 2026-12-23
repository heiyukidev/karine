import { colors, inputTokens } from '@/lib/design-tokens'
import { fromPairs, map, toPairs } from 'lodash'
import { StyleSheet } from 'react-native'

export const controlHeightClass = 'h-11 md:h-8 box-border'
export const controlMinHeightClass = 'min-h-11 md:min-h-8 box-border'

const fieldShell = [
  'rounded-md w-full bg-card outline-none',
  'disabled:opacity-[0.55] disabled:cursor-not-allowed',
  'focus-visible:ring-2 focus-visible:ring-accent/60',
].join(' ')

const fieldEmbedded =
  'flex-1 min-w-0 bg-transparent border-0 outline-none h-auto min-h-0 px-0 py-0 text-base text-primary placeholder:text-tertiary shadow-none focus-visible:ring-0'

const fieldVariantDefs = {
  default: 'text-base text-primary px-2 placeholder:text-tertiary',
  title: 'text-base text-primary px-2 placeholder:text-tertiary',
  description: 'text-sm text-secondary px-2 placeholder:text-tertiary',
  composeTitle: 'text-base text-primary px-1 py-2 flex-1 placeholder:text-tertiary',
  composeDescription: 'text-sm text-secondary px-1 py-1.5 placeholder:text-tertiary',
  embedded: fieldEmbedded,
} as const

const fieldTriggerShared = [
  'inline-flex flex-row items-center justify-between',
  'leading-normal',
  'rounded-[10px]',
  'px-2 bg-card text-primary text-base',
  'outline-none select-none',
  'focus-visible:ring-2 focus-visible:ring-accent/60',
  'disabled:opacity-[0.55] disabled:cursor-not-allowed',
  'data-[disabled]:opacity-[0.55] data-[disabled]:cursor-not-allowed',
].join(' ')

/** N/A on React Native — web uses `field-control` to opt out of legacy global input CSS */
export const fieldControlClass = ''

/** Web: `resize-none overflow-y-auto leading-normal` — RN uses leading-normal only */
export const fieldSingleLineMultilineClass = 'leading-normal'

export const fieldIconActionClass = `${controlHeightClass} w-11 md:w-8 shrink-0 inline-flex items-center justify-center`

export const fieldTriggerClass = `${fieldTriggerShared} ${controlHeightClass}`
export const fieldTriggerFlexibleClass = `${fieldTriggerShared} ${controlHeightClass} items-center`
export const fieldActionClass = `${fieldTriggerClass} w-full cursor-pointer justify-start gap-2`
export const fieldEmbeddedClass = fieldEmbedded

const boxedFieldShellStyle = {
  backgroundColor: colors.bgCard,
  borderRadius: inputTokens.radius,
  paddingHorizontal: inputTokens.paddingX,
  height: inputTokens.controlHeightMobile,
}

const composeTitleBase = {
  fontSize: inputTokens.titleFontSize,
  color: colors.text,
  paddingVertical: inputTokens.paddingY,
  paddingHorizontal: 4,
  textAlignVertical: 'top' as const,
  height: inputTokens.controlHeightMobile,
}

const composeDescriptionBase = {
  fontSize: inputTokens.descriptionFontSize,
  color: colors.textSecondary,
  paddingVertical: 6,
  paddingHorizontal: 4,
  height: inputTokens.controlHeightMobile,
}

export const inputStyles = StyleSheet.create({
  default: {
    fontSize: inputTokens.defaultFontSize,
    color: colors.text,
    ...boxedFieldShellStyle,
    paddingVertical: inputTokens.paddingY,
  },
  title: {
    fontSize: inputTokens.titleFontSize,
    color: colors.text,
    ...boxedFieldShellStyle,
    paddingVertical: inputTokens.paddingY,
    flex: 1,
  },
  description: {
    fontSize: inputTokens.descriptionFontSize,
    color: colors.textSecondary,
    ...boxedFieldShellStyle,
    height: undefined,
    minHeight: inputTokens.controlHeightMobile,
    maxHeight: inputTokens.descriptionMaxHeight,
    paddingVertical: inputTokens.paddingY,
    textAlignVertical: 'top',
  },
  composeTitle: {
    ...composeTitleBase,
    flex: 1,
  },
  composeTitleEdit: {
    ...composeTitleBase,
    height: undefined,
    minHeight: inputTokens.controlHeightMobile,
    // Avoid flex:1 inside ScrollView — it can expand and collapse siblings off-screen.
    alignSelf: 'stretch',
    includeFontPadding: false,
  },
  composeDescription: composeDescriptionBase,
  trigger: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: inputTokens.controlHeightMobile,
    paddingHorizontal: inputTokens.paddingX,
    borderRadius: inputTokens.radiusChip,
    backgroundColor: colors.bgCard,
  },
  label: {
    fontSize: inputTokens.labelFontSize,
    fontWeight: '500',
    color: colors.textSecondary,
    marginBottom: 4,
  },
  labelSection: {
    fontSize: inputTokens.labelFontSize,
    fontWeight: '500',
    color: colors.textSecondary,
    marginBottom: 4,
  },
})

export type InputVariant = keyof typeof fieldVariantDefs

export const fieldClassByVariant = fromPairs(
  map(toPairs(fieldVariantDefs), ([variant, variantClasses]) => {
    if (variant === 'embedded' || variant === 'composeTitle' || variant === 'composeDescription') {
      const height =
        variant === 'embedded'
          ? ''
          : ` ${controlHeightClass}${variant === 'composeTitle' ? ' flex-1' : ''} outline-none`
      return [variant, `${variantClasses}${height}`]
    }
    return [variant, `${fieldShell} ${controlHeightClass} ${variantClasses}`]
  }),
) as Record<InputVariant, string>

export const inputVariantClasses = fieldClassByVariant
