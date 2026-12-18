// 暖夜手账主题：跟随系统 / 浅色 / 深色，切换时同步原生状态栏
import { ref, computed, watchEffect } from 'vue'
import { registerPlugin } from '@capacitor/core'
import { StatusBar, Style } from '@capacitor/status-bar'
import { isNativeApp } from '../platform/native'

const WidgetBridge = registerPlugin('WidgetBridge')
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

async function syncNativeBars(dark) {
  if (!isNativeApp()) return
  const bgColor = dark ? '#1C1815' : '#FAF6F0'
  try {
    await StatusBar.show()
    await StatusBar.setStyle({ style: dark ? Style.Dark : Style.Light })
    await StatusBar.setBackgroundColor({ color: bgColor })
  } catch {
    // 忽略不支持状态栏插件的设备
  }
  // 串行调用原生同步作为最终事实源：清除对比度灰膜并确保 Android 15 Edge-to-Edge 底色与图标对比度
  WidgetBridge.syncSystemBars({ dark, color: bgColor }).catch(() => {})
}

export function reapplyThemeBars() {
  return syncNativeBars(isDarkTheme.value)
}

export function useTheme() {
  if (!applied) {
    applied = true
    watchEffect(() => {
      const dark = isDarkTheme.value
      document.documentElement.classList.toggle('theme-dark', dark)
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', dark ? '#1C1815' : '#FAF6F0')

      syncNativeBars(dark)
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
