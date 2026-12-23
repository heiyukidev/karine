import { colors } from '@/lib/design-tokens'
import React, { useState, useEffect, useRef } from 'react'
import { SafeAreaView, View, Alert } from 'react-native'
import { Clock } from 'lucide-react-native'
import { ICON_SIZE } from '@/lib/constants'
import { Button } from '@/components/ui/button'
import { Text } from '@/components/ui/text'

const POMODORO_TIME = 25 * 60
const POMODORO_COUNT = 4

export default function Pomodoro() {
  const [timeLeft, setTimeLeft] = useState(POMODORO_TIME)
  const [isRunning, setIsRunning] = useState(false)
  const [completedPomodoros, setCompletedPomodoros] = useState(0)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    if (isRunning && timeLeft > 0) {
      intervalRef.current = setInterval(() => {
        setTimeLeft((prev) => prev - 1)
      }, 1000)
    } else if (timeLeft === 0) {
      setIsRunning(false)
      setCompletedPomodoros((prev) => prev + 1)
      Alert.alert('Pomodoro Complete!', 'Great job! Time for a break.')
    } else {
      if (intervalRef.current) clearInterval(intervalRef.current)
    }
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current)
    }
  }, [isRunning, timeLeft])

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60)
    const secs = seconds % 60
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`
  }

  return (
    <SafeAreaView className="flex-1 bg-app">
      <View className="flex-1 justify-center items-center px-8">
        <View className="items-center mb-16">
          <Text className="text-accent-text text-lg font-medium mb-2">Focus</Text>
          <Text className="text-primary text-2xl font-semibold text-center px-4">Focus Session</Text>
        </View>
        <View className="items-center mb-16">
          <View className="w-80 h-80 rounded-full justify-center items-center border-8 border-accent">
            <Text className="text-primary text-7xl font-semibold">{formatTime(timeLeft)}</Text>
          </View>
        </View>
        <View className="flex-row justify-center gap-4 mb-16">
          <Button
            onPress={isRunning ? () => setIsRunning(false) : () => setIsRunning(true)}
            className={`px-12 py-4 rounded-full ${timeLeft === POMODORO_TIME && !isRunning ? 'bg-accent' : 'bg-selected'}`}
          >
            <Text className="text-primary text-lg font-semibold">
              {isRunning ? 'Pause' : timeLeft === POMODORO_TIME ? 'Start' : 'Resume'}
            </Text>
          </Button>
          <Button
            onPress={() => {
              setIsRunning(false)
              setTimeLeft(POMODORO_TIME)
              setCompletedPomodoros(0)
            }}
            className="px-12 py-4 rounded-full bg-selected"
          >
            <Text className="text-primary text-lg font-semibold">Reset</Text>
          </Button>
        </View>
        <View className="items-start space-y-4">
          <View className="flex-row items-center">
            <Clock size={ICON_SIZE} color={colors.textSecondary} />
            <Text className="text-primary text-lg ml-3">
              Pomodoro: {completedPomodoros + 1}/{POMODORO_COUNT}
            </Text>
          </View>
          <View className="flex-row items-center">
            <Clock size={ICON_SIZE} color={colors.textTertiary} />
            <Text className="text-primary text-lg ml-3">Break: 5 min after this</Text>
          </View>
        </View>
      </View>
    </SafeAreaView>
  )
}
