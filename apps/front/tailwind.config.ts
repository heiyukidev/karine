import plugin from 'tailwindcss/plugin'
import { tailwindTheme, tailwindThemeExtend, tokenVariablesPlugin } from '@karine/design-tokens/tailwind'

export default {
  content: ['./index.html', './src/**/*.{vue,js,ts,jsx,tsx}'],
  // Used only via strings from @karine/task-logic (PRIORITY_*_CLASSES); those files are outside `content`, so JIT would purge them.
  safelist: [
    'text-priority-high',
    'text-priority-medium',
    'text-priority-low',
    'text-priority-none',
    'border-l-priority-high',
    'border-l-priority-medium',
    'border-l-priority-low',
    'border-l-priority-none',
  ],
  darkMode: ['selector', '[data-theme="dark"]'],
  theme: {
    ...tailwindTheme,
    extend: {
      ...tailwindThemeExtend,
      keyframes: {
        slideDown: {
          from: { height: 0 },
          to: { height: 'var(--reka-accordion-content-height)' },
        },
        slideUp: {
          from: { height: 'var(--reka-accordion-content-height)' },
          to: { height: 0 },
        },
        overlayShow: {
          from: { opacity: 0 },
          to: { opacity: 1 },
        },
        contentShow: {
          from: { opacity: 0, transform: 'translate(-50%, -48%) scale(0.96)' },
          to: { opacity: 1, transform: 'translate(-50%, -50%) scale(1)' },
        },
        popoverIn: {
          from: { opacity: 0, transform: 'translateY(-4px) scale(0.97)' },
          to: { opacity: 1, transform: 'translateY(0) scale(1)' },
        },
        popoverOut: {
          from: { opacity: 1, transform: 'translateY(0) scale(1)' },
          to: { opacity: 0, transform: 'translateY(-4px) scale(0.97)' },
        },
        toastIn: {
          from: { opacity: 0, transform: 'translateY(8px)' },
          to: { opacity: 1, transform: 'translateY(0)' },
        },
        toastOut: {
          from: { opacity: 1 },
          to: { opacity: 0 },
        },
        toastSwipeOut: {
          from: { transform: 'translateX(var(--reka-toast-swipe-end-x))' },
          to: { transform: 'translateX(100%)' },
        },
      },
      animation: {
        slideDown: 'slideDown 300ms cubic-bezier(0.87, 0, 0.13, 1)',
        slideUp: 'slideUp 300ms cubic-bezier(0.87, 0, 0.13, 1)',
        overlayShow: 'overlayShow 150ms cubic-bezier(0.16, 1, 0.3, 1)',
        contentShow: 'contentShow 150ms cubic-bezier(0.16, 1, 0.3, 1)',
        popoverIn: 'popoverIn 150ms cubic-bezier(0.16, 1, 0.3, 1)',
        popoverOut: 'popoverOut 100ms cubic-bezier(0.16, 1, 0.3, 1)',
        toastIn: 'toastIn 150ms cubic-bezier(0.16, 1, 0.3, 1)',
        toastOut: 'toastOut 100ms cubic-bezier(0.16, 1, 0.3, 1)',
        toastSwipeOut: 'toastSwipeOut 100ms cubic-bezier(0.16, 1, 0.3, 1)',
      },
    },
  },
  variants: {
    extend: {},
  },
  plugins: [
    tokenVariablesPlugin,
    // `fine:` is a mouse or trackpad: a window narrower than `wide:` keeps 32px rows instead of the 44px a finger
    // needs. It is added first, so `wide:` wins over it. `compact:` is a mouse from a 640px window: room for a row
    // of 32px controls on one line, below `wide:`. `wide:` is `md:`, added after `fine:` so it wins.
    plugin(({ addVariant }) => {
      addVariant('fine', '@media (hover: hover) and (pointer: fine)')
      addVariant('compact', '@media (hover: hover) and (pointer: fine) and (min-width: 640px)')
      addVariant('wide', '@media (min-width: 768px)')
    }),
  ],
}
