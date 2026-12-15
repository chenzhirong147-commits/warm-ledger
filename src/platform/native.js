// 统一平台适配层：原生能力封装，Web 端调用一律安全 no-op
import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { StatusBar, Style } from '@capacitor/status-bar'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { showToast } from '../composables/useLedger'
import { usePrivacyLock } from '../composables/usePrivacyLock'

export function isNativeApp() {
  return typeof Capacitor.isNativePlatform === 'function' && Capacitor.isNativePlatform()
}

let shellInitialized = false
let lastBackAt = 0

/**
 * 原生外壳初始化：状态栏、系统返回键拦截
 * 返回键策略：锁屏态最小化 → 非首页路由返回 → 首页 2 秒内双击退出
 */
export async function initNativeShell(router) {
  if (!isNativeApp() || shellInitialized) return
  shellInitialized = true

  try {
    await StatusBar.setStyle({ style: Style.Dark }) // 暖纸色背景配深色状态栏图标
    await StatusBar.setBackgroundColor({ color: '#FAF6F0' })
    await StatusBar.setOverlaysWebView({ overlay: false })
  } catch {
    // 个别 ROM 不支持状态栏定制时静默降级
  }

  App.addListener('backButton', () => {
    // 锁屏中按返回：切到后台，避免绕过隐私锁
    const { isLocked, enabled } = usePrivacyLock()
    if (enabled.value && isLocked.value) {
      App.minimizeApp()
      return
    }
    handleBackNavigation(router)
  })
}

function handleBackNavigation(router) {
  const current = router.currentRoute.value
  if (current.path !== '/') {
    if (window.history.state?.back) {
      router.back()
    } else {
      router.replace('/')
    }
    return
  }
  const now = Date.now()
  if (now - lastBackAt < 2000) {
    App.exitApp()
  } else {
    lastBackAt = now
    showToast('再按一次退出暖账')
  }
}

// 轻触感：计算器按键、PIN 键盘
export async function hapticLight() {
  if (!isNativeApp()) return
  try {
    await Haptics.impact({ style: ImpactStyle.Light })
  } catch {
    // 无震动马达设备忽略
  }
}

// 成功触感：记账成功
export async function hapticSuccess() {
  if (!isNativeApp()) return
  try {
    await Haptics.notification({ type: NotificationType.Success })
  } catch {
    // ignore
  }
}

// 警告触感：输错密码、删除操作
export async function hapticWarning() {
  if (!isNativeApp()) return
  try {
    await Haptics.notification({ type: NotificationType.Warning })
  } catch {
    // ignore
  }
}
