import { createApp } from 'vue'
import './style.css'
import App from './App.vue'
import { router } from './router'
import { isNativeApp } from './platform/native'

if (isNativeApp()) {
  // 冷启兜底：正常从图标打开时保证进入明细列表页，避免 WebView 残留 #/add 或 #/edit 路由
  const hash = window.location.hash || ''
  if (hash.startsWith('#/add') || hash.startsWith('#/edit')) {
    window.location.replace(`${window.location.pathname}${window.location.search}#/`)
  }
} else if (typeof navigator !== 'undefined' && navigator.serviceWorker) {
  // 清理旧版 PWA Service Worker 与缓存，确保浏览器端不再受旧离线缓存拦截
  navigator.serviceWorker.getRegistrations().then((regs) => {
    for (const reg of regs) reg.unregister().catch(() => {})
  }).catch(() => {})
}

createApp(App).use(router).mount('#app')
