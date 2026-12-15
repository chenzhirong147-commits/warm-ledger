// 本地通知调度器：Web 端全部安全降级为 no-op
import { LocalNotifications } from '@capacitor/local-notifications'
import { isNativeApp } from './native'

const CHANNEL_ID = 'warm_ledger_reminders'
const DAILY_REMINDER_ID = 10001 // 每日提醒固定 ID
const RECURRING_ID_BASE = 20000 // 周期账单提醒 ID 段：20000 + rule.id
const RECURRING_ID_MAX = RECURRING_ID_BASE + 9999

const DAILY_CFG_KEY = 'warm_ledger_daily_reminder_v1'

export function getDailyReminderConfig() {
  try {
    const raw = localStorage.getItem(DAILY_CFG_KEY)
    if (raw) {
      const cfg = JSON.parse(raw)
      // 注意：0 点合法，不能用 `Number(x) || 默认值`，否则 00:xx 会被错误重置
      const rawHour = Number(cfg.hour)
      const rawMin = Number(cfg.minute)
      return {
        enabled: Boolean(cfg.enabled),
        hour: Number.isFinite(rawHour) ? Math.min(23, Math.max(0, rawHour)) : 21,
        minute: Number.isFinite(rawMin) ? Math.min(59, Math.max(0, rawMin)) : 0
      }
    }
  } catch {
    // ignore corrupted config
  }
  return { enabled: false, hour: 21, minute: 0 }
}

/** 请求通知权限并创建高优先级通知渠道 */
export async function ensureNotificationPermission() {
  if (!isNativeApp()) return { granted: false }
  try {
    // importance 仅允许 1-5：4 = IMPORTANCE_HIGH（横幅 + 提示音）
    // 不传 sound：Android 26+ 渠道默认使用系统通知提示音（自定义值需指向 res/raw 文件名）
    await LocalNotifications.createChannel({
      id: CHANNEL_ID,
      name: '记账提醒',
      description: '暖账每日记账与周期账单到期提醒',
      importance: 4,
      visibility: 1, // 公开内容
      vibrate: true
    })

    const current = await LocalNotifications.checkPermissions()
    if (current.display !== 'granted') {
      const req = await LocalNotifications.requestPermissions()
      return { granted: req.display === 'granted' }
    }
    return { granted: true }
  } catch {
    return { granted: false }
  }
}

async function cancelById(id) {
  await LocalNotifications.cancel({ notifications: [{ id }] })
}

/** 串行队列：连续触发 cancel+schedule 时按序执行，杜绝并发桥接竞态 */
let scheduleQueue = Promise.resolve()

function enqueueSchedule(task) {
  const next = scheduleQueue.then(task, task)
  scheduleQueue = next.catch(() => {})
  return next
}

/** 设定每日固定时间重复提醒（如每晚 21:00），多次快速调用自动串行 */
export function scheduleDailyReminder({ enabled, hour, minute }) {
  if (!isNativeApp()) return Promise.resolve()
  return enqueueSchedule(async () => {
    await cancelById(DAILY_REMINDER_ID)
    if (!enabled) return

    await LocalNotifications.schedule({
      notifications: [
        {
          id: DAILY_REMINDER_ID,
          title: '今天花钱了吗？',
          body: '花 3 秒记一笔吧，暖账等你',
          schedule: { on: { hour, minute }, repeats: true, allowWhileIdle: true },
          channelId: CHANNEL_ID,
          extra: { type: 'daily' }
        }
      ]
    })
  })
}

/** 持久化并应用每日提醒配置 */
export async function setDailyReminderConfig({ enabled, hour, minute }) {
  localStorage.setItem(DAILY_CFG_KEY, JSON.stringify({ enabled, hour, minute }))
  await scheduleDailyReminder({ enabled, hour, minute })
}

/** 根据周期规则同步每月到期提醒（规则增删改后调用，自动重排） */
export async function syncRecurringNotifications(rules) {
  if (!isNativeApp()) return
  try {
    // 无通知权限时静默跳过，避免异常冒泡影响记账主流程
    const perm = await LocalNotifications.checkPermissions()
    if (perm.display !== 'granted') return

    // 先清理本应用 ID 段内的全部待发通知，再按最新规则重排
    const pending = await LocalNotifications.getPending()
    const oldIds = pending.notifications
      .map((n) => n.id)
      .filter((id) => id >= RECURRING_ID_BASE && id <= RECURRING_ID_MAX)
    if (oldIds.length) {
      await LocalNotifications.cancel({
        notifications: oldIds.map((id) => ({ id }))
      })
    }

    const enabledRules = (rules || []).filter((r) => r.enabled && r.id)
    if (!enabledRules.length) return

    // 29/30/31 日在小月不存在，统一按 28 日提醒避免通知失效
    const notifications = enabledRules.map((rule) => {
      const day = Math.min(Math.max(1, Math.floor(Number(rule.dayOfMonth) || 1)), 28)
      return {
        id: RECURRING_ID_BASE + Number(rule.id),
        title: `「${rule.name}」即将到期`,
        body: `每月 ${day} 日的周期账单该处理了，点击查看待入账提醒`,
        schedule: {
          on: { day, hour: 9, minute: 0 },
          repeats: true,
          allowWhileIdle: true
        },
        channelId: CHANNEL_ID,
        extra: { type: 'recurring', ruleId: rule.id }
      }
    })

    await LocalNotifications.schedule({ notifications })
  } catch (err) {
    console.warn('[warm-ledger] 周期提醒同步失败:', err)
  }
}

/** 点击通知跳转：每日提醒 → 记账页；周期提醒 → 首页待入账卡片 */
export function bindNotificationTap(router) {
  if (!isNativeApp()) return
  LocalNotifications.addListener('localNotificationActionPerformed', ({ notification }) => {
    const type = notification?.extra?.type
    if (type === 'daily') {
      router.push('/add')
    } else if (type === 'recurring') {
      router.push('/')
    }
  })
}
