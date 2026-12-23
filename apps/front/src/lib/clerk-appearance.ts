import { computed } from 'vue'
import type { ThemeName } from '@karine/design-tokens'
import { appearance } from './appearance'
import { colorTokensFor } from './color-tokens'

/** Clerk components in the given theme. Hexes from color-tokens only. */
export const clerkAppearanceFor = (theme: ThemeName) => {
  const colorTokens = colorTokensFor(theme)
  return {
    variables: {
      colorBackground: colorTokens.bgSidebar,
      colorPrimary: colorTokens.accent,
      colorPrimaryForeground: colorTokens.onAccent,
      colorForeground: colorTokens.text,
      colorMutedForeground: colorTokens.textSecondary,
      colorMuted: colorTokens.surfaceHover,
      colorInput: colorTokens.surfaceHover,
      colorInputForeground: colorTokens.text,
      colorBorder: colorTokens.border,
      colorNeutral: colorTokens.textSecondary,
      colorDanger: colorTokens.danger,
      colorSuccess: colorTokens.success,
      colorWarning: colorTokens.warning,
      colorModalBackdrop: colorTokens.scrim,
      borderRadius: '10px',
      // Deprecated Clerk aliases (still accepted) — same hexes as above.
      colorText: colorTokens.text,
      colorTextOnPrimaryBackground: colorTokens.onAccent,
      colorTextSecondary: colorTokens.textSecondary,
      colorInputBackground: colorTokens.surfaceHover,
      colorInputText: colorTokens.text,
    },
    elements: {
      card: {
        backgroundColor: colorTokens.bgSidebar,
        borderColor: colorTokens.border,
        boxShadow: 'none',
      },
      headerTitle: { color: colorTokens.text },
      headerSubtitle: { color: colorTokens.textSecondary },
      socialButtonsBlockButton: {
        backgroundColor: colorTokens.surfaceHover,
        borderColor: colorTokens.border,
        color: colorTokens.text,
      },
      formFieldLabel: { color: colorTokens.text },
      formFieldInput: {
        backgroundColor: colorTokens.surfaceHover,
        color: colorTokens.text,
        borderColor: colorTokens.border,
      },
      footerActionLink: { color: colorTokens.accentText },
      identityPreviewText: { color: colorTokens.text },
      identityPreviewEditButton: { color: colorTokens.accentText },
    },
  }
}

/** Clerk components in the theme on screen; pass as their `appearance` prop. */
export const useClerkAppearance = () => computed(() => clerkAppearanceFor(appearance.value))
