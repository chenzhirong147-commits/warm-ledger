import { createApp } from 'vue'
import { registerSW } from 'virtual:pwa-register'
import './style.css'
import App from './App.vue'
import { router } from './router'
import { isNativeApp } from './platform/native'

// 原生 App 内使用本地打包资源，禁用 SW 缓存避免与 Capacitor 冲突
if (!isNativeApp()) {
  registerSW({ immediate: true })
} else {
  // 冷启兜底：正常从图标打开时保证进入明细列表页，避免 WebView 残留 #/add 或 #/edit 路由
  const hash = window.location.hash || ''
  if (hash.startsWith('#/add') || hash.startsWith('#/edit')) {
    window.location.replace(`${window.location.pathname}${window.location.search}#/`)
  }
}

createApp(App).use(router).mount('#app')
