// 统一平台适配层：原生能力封装，Web 端调用一律安全 no-op
import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { StatusBar } from '@capacitor/status-bar'
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics'
import { showToast } from '../composables/useLedger'
import { usePrivacyLock } from '../composables/usePrivacyLock'
import { reapplyThemeBars } from '../composables/useTheme'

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
    // capacitor.config.json 已预设 overlaysWebView: false；这里仅保证显示并重申主题栏对比度（避免 setOverlaysWebView 覆写色值）
    await StatusBar.show()
    await reapplyThemeBars()
  } catch {
    // 个别 ROM 不支持状态栏定制时静默降级
  }

  App.addListener('backButton', () => {
    // 1) 优先让已打开的全屏/弹层自行关闭（后注册的弹层先响应）
    for (let i = backHandlers.length - 1; i >= 0; i--) {
      if (backHandlers[i]() === true) return
    }
    // 2) 锁屏中按返回：切到后台，避免绕过隐私锁
    const { isLocked, enabled } = usePrivacyLock()
    if (enabled.value && isLocked.value) {
      App.minimizeApp()
      return
    }
    // 3) 路由返回 / 首页双击退出
    handleBackNavigation(router)
  })
}

// ===== 系统返回键弹层拦截注册表 =====
const backHandlers = []

/**
 * 注册返回键拦截器：返回 true 表示本次按键已消费（如关闭弹层），不再走路由返回
 * @param {() => boolean} handler
 * @returns {() => void} 注销函数
 */
export function registerBackHandler(handler) {
  backHandlers.push(handler)
  return () => {
    const idx = backHandlers.indexOf(handler)
    if (idx >= 0) backHandlers.splice(idx, 1)
  }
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
