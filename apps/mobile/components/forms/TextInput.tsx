import React, { useId } from 'react'
import { View, type TextInputProps } from 'react-native'
import { Input, type InputVariant } from '@/components/ui/input'
import { Field } from './Field'
import { sanitizeNativeId } from './field-context'

type Props = TextInputProps & {
  id?: string
  label?: string
  className?: string
  variant?: InputVariant
  onKeyUpEnter?: (text: string) => void
}

const CustomTextInput: React.FC<Props> = ({
  id,
  label,
  className,
  placeholder,
  value,
  variant = 'default',
  accessibilityLabel,
  onBlur,
  onChangeText,
  onKeyUpEnter,
  ...rest
}) => {
  const fallbackId = sanitizeNativeId(useId())
  const controlId = id ?? fallbackId

  const control = (
    <Input
      id={controlId}
      nativeID={controlId}
      className={className}
      variant={variant}
      placeholder={placeholder}
      value={value}
      accessibilityLabel={accessibilityLabel ?? (label && !accessibilityLabel ? label : undefined)}
      onChangeText={onChangeText}
      onSubmitEditing={(event) => {
        if (onKeyUpEnter) {
          onKeyUpEnter(event.nativeEvent.text)
        }
      }}
      onBlur={onBlur}
      {...rest}
    />
  )

  if (label) {
    return (
      <Field label={label} controlId={controlId}>
        {control}
      </Field>
    )
  }

  return <View>{control}</View>
}

export default CustomTextInput
