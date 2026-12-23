import { cva, type VariantProps } from 'class-variance-authority'
import * as React from 'react'
import { Pressable } from 'react-native'
import { cn } from '@/lib/utils'
import { TextClassContext } from '@/components/ui/text'

const buttonVariants = cva('group flex items-center justify-center rounded-lg', {
  variants: {
    variant: {
      default: 'bg-accent active:bg-accent-hover',
      destructive: 'bg-danger active:opacity-90',
      outline: 'border border-line bg-transparent active:bg-active',
      ghost: 'active:bg-active',
      link: '',
    },
    size: {
      default: 'h-11 px-4',
      sm: 'h-9 px-3',
      lg: 'h-11 px-8',
      icon: 'h-11 w-11',
    },
  },
  defaultVariants: {
    variant: 'default',
    size: 'default',
  },
})

const buttonTextVariants = cva('text-base font-medium text-primary', {
  variants: {
    variant: {
      default: 'text-on-accent',
      destructive: 'text-on-accent',
      outline: '',
      ghost: '',
      link: 'text-accent-text group-active:underline',
    },
    size: {
      default: '',
      sm: '',
      lg: '',
      icon: '',
    },
  },
  defaultVariants: {
    variant: 'default',
    size: 'default',
  },
})

type ButtonProps = React.ComponentPropsWithoutRef<typeof Pressable> & VariantProps<typeof buttonVariants>

const Button = React.forwardRef<React.ElementRef<typeof Pressable>, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => {
    return (
      <TextClassContext.Provider
        value={buttonTextVariants({
          variant,
          size,
        })}
      >
        <Pressable
          className={cn(props.disabled && 'opacity-50', buttonVariants({ variant, size, className }))}
          ref={ref}
          role="button"
          {...props}
        />
      </TextClassContext.Provider>
    )
  },
)
Button.displayName = 'Button'

export { Button, buttonTextVariants, buttonVariants }
export type { ButtonProps }
