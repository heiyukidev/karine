import { createContext, useContext } from 'react'

export type FieldContextValue = {
  controlId: string
  label?: string
  labelNativeId?: string
}

export const FieldContext = createContext<FieldContextValue | null>(null)

export const useFieldContext = () => useContext(FieldContext)

export const sanitizeNativeId = (id: string) => id.replace(/:/g, '_')
