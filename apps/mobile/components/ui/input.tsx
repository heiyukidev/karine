import * as React from 'react'
import { TextInput, type TextInputProps } from 'react-native'
import { useFieldContext } from '@/components/forms/field-context'
import { inputVariantClasses, type InputVariant } from '@/lib/input-styles'
import { cn } from '~/lib/utils'

type InputProps = TextInputProps & {
  variant?: InputVariant
  id?: string
}

const Input = React.forwardRef<React.ElementRef<typeof TextInput>, InputProps>(
  (
    {
      className,
      style,
      variant = 'default',
      id,
      nativeID,
      accessibilityLabel,
      editable,
      placeholderTextColor,
      ...props
    },
    ref,
  ) => {
    const fieldContext = useFieldContext()
    const resolvedNativeId = nativeID ?? id ?? fieldContext?.controlId
    const resolvedAccessibilityLabel = accessibilityLabel ?? fieldContext?.label

    return (
      <TextInput
        ref={ref}
        nativeID={resolvedNativeId}
        accessibilityLabel={resolvedAccessibilityLabel}
        accessibilityLabelledBy={
          !accessibilityLabel && fieldContext?.labelNativeId ? fieldContext.labelNativeId : undefined
        }
        editable={editable}
        placeholderTextColor={placeholderTextColor}
        {...props}
        style={style}
        className={cn(
          inputVariantClasses[variant],
          editable === false && 'opacity-[0.55] web:cursor-not-allowed',
          className,
        )}
      />
    )
  },
)

Input.displayName = 'TextInputComponent'

export { Input }
export type { InputVariant }
