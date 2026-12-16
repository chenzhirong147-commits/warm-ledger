// 暖夜手账主题：跟随系统 / 浅色 / 深色，切换时同步原生状态栏
import { ref, computed, watchEffect } from 'vue'
import { StatusBar, Style } from '@capacitor/status-bar'
import { isNativeApp } from '../platform/native'

const THEME_KEY = 'warm_ledger_theme_v1'

function readThemeMode() {
  try {
    const raw = localStorage.getItem(THEME_KEY)
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw
  } catch {
    // ignore corrupted storage
  }
  return 'system'
}

const themeMode = ref(readThemeMode())
const systemDark = ref(
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : false
)

if (typeof window !== 'undefined' && window.matchMedia) {
  window
    .matchMedia('(prefers-color-scheme: dark)')
    .addEventListener?.('change', (e) => {
      systemDark.value = e.matches
    })
}

export const isDarkTheme = computed(
  () => themeMode.value === 'dark' || (themeMode.value === 'system' && systemDark.value)
)

let applied = false

export function useTheme() {
  if (!applied) {
    applied = true
    watchEffect(() => {
      const dark = isDarkTheme.value
      document.documentElement.classList.toggle('theme-dark', dark)
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', dark ? '#1C1815' : '#FAF6F0')

      // 原生 App：同步状态栏底色与图标文字色（深色底配浅色文字 = Style.Dark）
      if (isNativeApp()) {
        StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light }).catch(() => {})
        StatusBar.setBackgroundColor({ color: dark ? '#1C1815' : '#FAF6F0' }).catch(() => {})
      }
    })
  }

  function setThemeMode(mode) {
    themeMode.value = mode
    try {
      localStorage.setItem(THEME_KEY, mode)
    } catch {
      // ignore
    }
  }

  return {
    themeMode,
    isDarkTheme,
    setThemeMode
  }
}
