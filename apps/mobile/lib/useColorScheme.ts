import { useUniwind, Uniwind } from 'uniwind'

export function useColorScheme() {
  const { theme } = useUniwind()
  const colorScheme = theme === 'dark' ? 'dark' : 'light'

  return {
    colorScheme,
    isDarkColorScheme: colorScheme === 'dark',
    setColorScheme: (scheme: 'light' | 'dark' | 'system') => {
      Uniwind.setTheme(scheme)
    },
    toggleColorScheme: () => {
      Uniwind.setTheme(colorScheme === 'dark' ? 'light' : 'dark')
    },
  }
}
