// 生物识别（指纹/面容）封装：Web 端不可用，Android 走 BiometricPrompt
import { Capacitor } from '@capacitor/core'
import { isNativeApp } from './native'

let cachedPlugin = null

async function getBiometricPlugin() {
  if (!isNativeApp()) return null
  if (!cachedPlugin) {
    cachedPlugin = Capacitor.registerPlugin('NativeBiometric')
  }
  return cachedPlugin
}

/** 硬件支持且用户已录入指纹/面容时返回 true */
export async function isBiometricAvailable() {
  const plugin = await getBiometricPlugin()
  if (!plugin) return false
  try {
    const res = await plugin.isAvailable()
    return Boolean(res?.isAvailable)
  } catch {
    return false
  }
}

/**
 * 唤起系统生物识别弹窗
 * @returns {{ ok: boolean, error?: string, canceled?: boolean }}
 */
export async function verifyBiometric(reason = '解锁暖账') {
  const plugin = await getBiometricPlugin()
  if (!plugin) return { ok: false, error: '当前环境不支持生物识别' }
  try {
    await plugin.verifyIdentity({ reason, title: '验证身份', subtitle: '使用指纹或面容解锁暖账' })
    return { ok: true }
  } catch (err) {
    // 用户主动取消与验证失败统一回退 PIN
    return { ok: false, canceled: String(err?.message || '').toLowerCase().includes('cancel'), error: err?.message }
  }
}
