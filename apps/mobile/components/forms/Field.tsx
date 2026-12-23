import React, { useId, useMemo } from 'react'
import { View, Text, type ViewProps } from 'react-native'
import { inputStyles } from '@/lib/input-styles'
import { FieldContext, sanitizeNativeId } from './field-context'

type FieldProps = ViewProps & {
  label?: string
  hint?: string
  variant?: 'default' | 'section'
  controlId?: string
  children: React.ReactNode
}

export function Field({
  label,
  hint,
  variant = 'default',
  controlId: controlIdProp,
  children,
  style,
  ...rest
}: FieldProps) {
  const generatedId = sanitizeNativeId(useId())
  const controlId = controlIdProp ?? generatedId
  const labelNativeId = label ? `${controlId}-label` : undefined
  const labelStyle = variant === 'section' ? inputStyles.labelSection : inputStyles.label

  const contextValue = useMemo(
    () => ({
      controlId,
      label,
      labelNativeId,
    }),
    [controlId, label, labelNativeId],
  )

  return (
    <FieldContext.Provider value={contextValue}>
      <View style={style} {...rest}>
        {label ? (
          <Text nativeID={labelNativeId} style={labelStyle} accessibilityRole="text">
            {label}
          </Text>
        ) : null}
        {hint ? <Text style={inputStyles.label}>{hint}</Text> : null}
        {children}
      </View>
    </FieldContext.Provider>
  )
}
