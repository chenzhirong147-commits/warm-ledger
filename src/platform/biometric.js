// 生物识别（指纹/面容）封装：Web 端不可用，Android 走 BiometricPrompt
import { NativeBiometric } from '@capgo/capacitor-native-biometric'
import { isNativeApp } from './native'

/** 硬件支持且用户已录入指纹/面容时返回 true */
export async function isBiometricAvailable() {
  if (!isNativeApp()) return false
  try {
    const res = await NativeBiometric.isAvailable()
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
  if (!isNativeApp()) return { ok: false, error: '当前环境不支持生物识别' }
  try {
    await NativeBiometric.verifyIdentity({
      reason,
      title: '验证身份',
      subtitle: '使用指纹或面容解锁暖账',
      description: '验证通过后即可解锁手账',
      negativeButtonText: '改用 PIN 解锁'
    })
    return { ok: true }
  } catch (err) {
    // 用户主动取消 / 点击「改用 PIN 解锁」（插件错误码 15/16）统一回退 PIN
    const code = Number(err?.code)
    const msg = String(err?.message || '')
    const canceled =
      code === 15 ||
      code === 16 ||
      /cancel|取消|pin/i.test(msg)
    return { ok: false, canceled, error: msg }
  }
}
