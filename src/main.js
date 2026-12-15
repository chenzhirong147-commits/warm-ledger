import { createApp } from 'vue'
import { registerSW } from 'virtual:pwa-register'
import './style.css'
import App from './App.vue'
import { router } from './router'
import { isNativeApp } from './platform/native'

// 原生 App 内使用本地打包资源，禁用 SW 缓存避免与 Capacitor 冲突
if (!isNativeApp()) {
  registerSW({ immediate: true })
}

createApp(App).use(router).mount('#app')
