// 桌面小组件数据桥接：原生端将本月支出与预算写入 SharedPreferences 并刷新 Widget
import { Capacitor } from '@capacitor/core'
import { isNativeApp } from './native'

let plugin = null

function getPlugin() {
  if (!plugin) plugin = Capacitor.registerPlugin('WidgetBridge')
  return plugin
}

export async function syncDesktopWidget({ monthExpense, totalBudget }) {
  if (!isNativeApp()) return
  try {
    const expense = Number(monthExpense) || 0
    const budget = Number(totalBudget) || 0
    const remaining = budget - expense
    const percent = budget > 0 ? Math.min(100, Math.round((expense / budget) * 100)) : 0
    await getPlugin().syncWidget({
      monthExpense: expense,
      totalBudget: budget,
      remaining,
      percent
    })
  } catch {
    // 小组件同步失败不影响记账主流程
  }
}

/** 读取并消费一次由桌面快捷方式或小组件触发的挂起路由 */
export async function consumePendingNativeRoute() {
  if (!isNativeApp()) return ''
  try {
    const res = await getPlugin().consumePendingRoute()
    return typeof res?.route === 'string' ? res.route : ''
  } catch {
    return ''
  }
}