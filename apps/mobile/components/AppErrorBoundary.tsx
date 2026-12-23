import React from 'react'
import { Pressable, View } from 'react-native'
import { Text } from '@/components/ui/text'
import { colors } from '@/lib/design-tokens'

type AppErrorBoundaryProps = {
  children: React.ReactNode
}

type AppErrorBoundaryState = {
  hasError: boolean
  resetKey: number
}

export class AppErrorBoundary extends React.Component<AppErrorBoundaryProps, AppErrorBoundaryState> {
  state: AppErrorBoundaryState = { hasError: false, resetKey: 0 }

  static getDerivedStateFromError(): Pick<AppErrorBoundaryState, 'hasError'> {
    return { hasError: true }
  }

  componentDidCatch(error: Error) {
    console.error('AppErrorBoundary', error)
  }

  render() {
    if (this.state.hasError) {
      return (
        <View className="flex-1 bg-app items-center justify-center px-6">
          <Text className="text-lg font-semibold text-primary text-center">Something went wrong</Text>
          <Text className="text-base text-secondary mt-2 text-center leading-relaxed">
            The last screen hit an error. You can try again without restarting the app.
          </Text>
          <Pressable
            className="mt-6 min-h-11 px-4 items-center justify-center"
            onPress={() => this.setState((current) => ({ hasError: false, resetKey: current.resetKey + 1 }))}
          >
            <Text className="text-base font-semibold" style={{ color: colors.accentText }}>
              Try again
            </Text>
          </Pressable>
        </View>
      )
    }

    return <React.Fragment key={this.state.resetKey}>{this.props.children}</React.Fragment>
  }
}
