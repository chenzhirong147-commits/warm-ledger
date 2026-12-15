// 兼容旧版 PWA 桌面快捷方式（./?tab=stats、./?action=add）：
// 读取后立即清理 query，避免 location.search 被 hash 路由的 base 永久携带
const params = new URLSearchParams(window.location.search)

export const legacyShortcut = {
  tab: params.get('tab') || '',
  action: params.get('action') || ''
}

if (legacyShortcut.tab || legacyShortcut.action) {
  // 保留 vue-router 写入的 history state
  window.history.replaceState(window.history.state, '', window.location.pathname + window.location.hash)
}