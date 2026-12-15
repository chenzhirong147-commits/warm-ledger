import { ref, computed } from 'vue'
import { App } from '@capacitor/app'
import { isNativeApp } from '../platform/native'
import { verifyBiometric } from '../platform/biometric'

const STORAGE_KEY = 'warm_ledger_privacy_lock_v1'

const enabled = ref(false)
const biometricEnabled = ref(false) // 指纹/面容解锁（需先开启 PIN 作为兜底）
const autoLockMinutes = ref(1) // 0=立即, 1=1分钟, 5=5分钟, -1=仅重新打开时锁
const isLocked = ref(false)
const storedSalt = ref('')
const storedHash = ref('')
const failedCount = ref(0)
const lockUntil = ref(0)

let visibilityBound = false
let lastHiddenAt = 0

function readConfig() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') return parsed
  } catch {
    // ignore corrupted storage
  }
  return null
}

function writeConfig() {
  localStorage.setItem(
    STORAGE_KEY,
    JSON.stringify({
      enabled: enabled.value,
      biometricEnabled: biometricEnabled.value,
      autoLockMinutes: autoLockMinutes.value,
      salt: storedSalt.value,
      hash: storedHash.value
    })
  )
}

function generateSalt() {
  const bytes = new Uint8Array(12)
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256)
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

// 兼容 HTTPS（Web Crypto SHA-256）与非 HTTPS 局域网 HTTP 调试环境
async function hashPin(pin, salt) {
  const input = `warm-ledger::${salt}::${pin}`
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(input)
    const digest = await crypto.subtle.digest('SHA-256', data)
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
  }
  // 纯 JS 兜底哈希（仅在非 HTTPS 局域网 HTTP 环境触发）
  let h1 = 0x811c9dc5
  let h2 = 0x01000193
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0
    h2 = Math.imul(h2 ^ (c + i), 0x85ebca6b) >>> 0
  }
  return `fb_${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`
}

function handleVisibilityChange() {
  if (!enabled.value) return
  if (autoLockSuspendCount > 0) return // 生物识别/系统分享等弹窗期间不计时
  if (document.hidden) {
    lastHiddenAt = Date.now()
  } else if (lastHiddenAt > 0 && autoLockMinutes.value >= 0) {
    const elapsedMs = Date.now() - lastHiddenAt
    if (elapsedMs >= autoLockMinutes.value * 60000) {
      isLocked.value = true
    }
    lastHiddenAt = 0
  }
}

// 原生 App 仅绑定 appStateChange（替代不稳定的 WebView visibilitychange），Web 端仍用 visibilitychange
let appStateBound = false
// 当前存活的文件选择器守卫释放回调（回到前台时联动解除）
let activeBypassRelease = null

function handleAppStateChange({ isActive }) {
  // 回到前台时优先联动释放 bypass 守卫（不依赖 WebView window.focus）
  if (isActive && activeBypassRelease) {
    activeBypassRelease()
  }
  if (!enabled.value) return
  if (autoLockSuspendCount > 0) return // 守卫期间不记录隐藏时间，避免返回后误锁
  if (!isActive) {
    lastHiddenAt = Date.now()
  } else if (lastHiddenAt > 0 && autoLockMinutes.value >= 0) {
    const elapsedMs = Date.now() - lastHiddenAt
    if (elapsedMs >= autoLockMinutes.value * 60000) {
      isLocked.value = true
    }
    lastHiddenAt = 0
  }
}

// ===== 自动锁守卫：包裹会短暂把 App 顶到后台的系统弹窗（指纹验证、分享面板） =====
let autoLockSuspendCount = 0

/**
 * 守卫期间挂起自动锁定判定，结束并延迟 1 秒后恢复
 * 彻底杜绝「指纹刚通过 → appStateChange 立即重锁」的死循环
 */
export async function runWithoutAutoLock(asyncFn) {
  autoLockSuspendCount += 1
  try {
    return await asyncFn()
  } finally {
    setTimeout(() => {
      autoLockSuspendCount = Math.max(0, autoLockSuspendCount - 1)
    }, 1000)
  }
}

/**
 * 无法用 await 包裹的系统弹窗守卫（如 <input type="file"> 文件选择器）：
 * 调用后立即挂起自动锁，窗口重新获得焦点 1 秒后、appStateChange 回到前台时，
 * 或超时（默认 60 秒，手机文件管理器找账单文件常超 15 秒）后自动解除
 */
export function armAutoLockBypass(timeoutMs = 60000) {
  if (!isNativeApp()) return
  // 重复调用先释放上一次守卫，避免挂起计数叠加泄漏
  if (activeBypassRelease) activeBypassRelease()

  autoLockSuspendCount += 1
  let released = false

  const release = () => {
    if (released) return
    released = true
    clearTimeout(timer)
    window.removeEventListener('focus', onFocus)
    if (activeBypassRelease === release) activeBypassRelease = null
    setTimeout(() => {
      autoLockSuspendCount = Math.max(0, autoLockSuspendCount - 1)
    }, 1000)
  }

  const onFocus = () => setTimeout(release, 1000)
  const timer = setTimeout(release, timeoutMs)
  window.addEventListener('focus', onFocus)
  activeBypassRelease = release
}

export function usePrivacyLock() {
  function initLock() {
    const cfg = readConfig()
    if (cfg && cfg.enabled && cfg.hash && cfg.salt) {
      enabled.value = true
      storedSalt.value = cfg.salt
      storedHash.value = cfg.hash
      autoLockMinutes.value =
        typeof cfg.autoLockMinutes === 'number' ? cfg.autoLockMinutes : 1
      biometricEnabled.value = Boolean(cfg.biometricEnabled)
      isLocked.value = true
    } else {
      enabled.value = false
      biometricEnabled.value = false
      isLocked.value = false
    }

    // Web 端仍用 visibilitychange；原生端只用 appStateChange，避免双监听竞争
    if (!visibilityBound && typeof document !== 'undefined' && !isNativeApp()) {
      document.addEventListener('visibilitychange', handleVisibilityChange)
      visibilityBound = true
    }

    if (!appStateBound && isNativeApp()) {
      App.addListener('appStateChange', handleAppStateChange)
      appStateBound = true
    }
  }

  const remainingCooldownSec = computed(() => {
    const diff = lockUntil.value - Date.now()
    return diff > 0 ? Math.ceil(diff / 1000) : 0
  })

  async function setPin(pin) {
    const salt = generateSalt()
    const hash = await hashPin(pin, salt)
    storedSalt.value = salt
    storedHash.value = hash
    enabled.value = true
    isLocked.value = false
    failedCount.value = 0
    lockUntil.value = 0
    writeConfig()
  }

  async function verifyPin(pin) {
    if (Date.now() < lockUntil.value) {
      return { ok: false, lockedOut: true }
    }
    const candidate = await hashPin(pin, storedSalt.value)
    if (candidate === storedHash.value) {
      failedCount.value = 0
      lockUntil.value = 0
      return { ok: true, lockedOut: false }
    }
    failedCount.value += 1
    if (failedCount.value >= 5) {
      lockUntil.value = Date.now() + 30000
      failedCount.value = 0
      return { ok: false, lockedOut: true }
    }
    return { ok: false, lockedOut: false, remainingTries: 5 - failedCount.value }
  }

  async function unlockWithPin(pin) {
    const res = await verifyPin(pin)
    if (res.ok) {
      isLocked.value = false
    }
    return res
  }

  async function unlockWithBiometric() {
    if (!enabled.value || !biometricEnabled.value) {
      return { ok: false, error: '未启用生物识别' }
    }
    // 生物识别弹窗会把 App 短暂顶到后台，守卫期间不触发自动锁定
    const res = await runWithoutAutoLock(() => verifyBiometric('解锁暖账'))
    if (res.ok) {
      failedCount.value = 0
      lockUntil.value = 0
      isLocked.value = false
    }
    return res
  }

  function setBiometricEnabled(val) {
    biometricEnabled.value = Boolean(val)
    writeConfig()
  }

  function disableLock() {
    enabled.value = false
    biometricEnabled.value = false
    isLocked.value = false
    storedSalt.value = ''
    storedHash.value = ''
    failedCount.value = 0
    lockUntil.value = 0
    localStorage.removeItem(STORAGE_KEY)
  }

  function setAutoLockMinutes(mins) {
    autoLockMinutes.value = mins
    if (enabled.value) writeConfig()
  }

  function lockNow() {
    if (enabled.value) {
      isLocked.value = true
    }
  }

  return {
    enabled,
    biometricEnabled,
    autoLockMinutes,
    isLocked,
    lockUntil,
    remainingCooldownSec,
    initLock,
    setPin,
    verifyPin,
    unlockWithPin,
    unlockWithBiometric,
    setBiometricEnabled,
    disableLock,
    setAutoLockMinutes,
    lockNow
  }
}
