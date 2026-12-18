<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { RouterView, useRouter } from 'vue-router'
import { SplashScreen } from '@capacitor/splash-screen'
import PrivacyLockModal from './components/PrivacyLockModal.vue'
import AppUpdateModal from './components/AppUpdateModal.vue'
import LaunchSplash from './components/LaunchSplash.vue'
import { useLedger, triggerToastAction } from './composables/useLedger'
import { usePrivacyLock } from './composables/usePrivacyLock'
import { useAppUpdater } from './composables/useAppUpdater'
import { useTheme } from './composables/useTheme'
import { initNativeShell, isNativeApp } from './platform/native'
import { bindNotificationTap } from './platform/notifications'
import { consumePendingNativeRoute } from './platform/widget'

const { init, initialized, toastMessage, toastAction } = useLedger()
const { isLocked, initLock } = usePrivacyLock()
const { initUpdater } = useAppUpdater()
// 顶层立即激活主题监听：冷启首帧即同步 .theme-dark 与原生状态栏
useTheme()
const router = useRouter()

// 启动封面仅在进程冷启首次加载展示；WebView 热重载/页面切换不重复打扰
const LAUNCH_SHOWN_KEY = 'warm_ledger_launch_shown_v1'
function shouldShowLaunchSplash() {
  try {
    return !sessionStorage.getItem(LAUNCH_SHOWN_KEY)
  } catch {
    return true
  }
}
const splashVisible = ref(shouldShowLaunchSplash())
const splashLeaving = ref(false)
const splashStartAt = Date.now()
let nativeSplashHidden = false

async function hideNativeSplash() {
  if (nativeSplashHidden) return
  nativeSplashHidden = true
  try {
    await SplashScreen.hide({ fadeOutDuration: 280 })
  } catch {
    // Web/PWA 无原生启动页时安全忽略
  }
}

function waitForDataReady(timeoutMs = 2500) {
  return new Promise((resolve) => {
    if (initialized.value) {
      resolve()
      return
    }
    let done = false
    let stop = null
    let timer = null
    const finish = () => {
      if (done) return
      done = true
      stop?.()
      if (timer) clearTimeout(timer)
      resolve()
    }
    stop = watch(initialized, (v) => {
      if (v) finish()
    })
    timer = setTimeout(finish, timeoutMs)
  })
}

async function applyPendingLaunchRoute() {
  const route = await consumePendingNativeRoute()
  if (!route) return
  await router.isReady()
  if (route === '/add') {
    if (router.currentRoute.value.path !== '/add') {
      await router.push('/add')
    }
  } else {
    await router.replace(route)
  }
}

onMounted(async () => {
  try {
    sessionStorage.setItem(LAUNCH_SHOWN_KEY, '1')
  } catch {
    // ignore
  }
  // 原生启动页兜底：无论如何 2.5 秒后必隐藏，避免异常时永久卡住
  setTimeout(hideNativeSplash, 2500)

  initNativeShell(router)
  bindNotificationTap(router)
  if (isNativeApp()) {
    window.addEventListener('warm-native-route', applyPendingLaunchRoute)
    applyPendingLaunchRoute().catch(() => {})
  }
  initLock()
  init().catch(() => {})
  // 确认 OTA 热更成功（confirmBundleReady）+ 延迟静默检查更新
  initUpdater()

  if (!splashVisible.value) {
    hideNativeSplash()
    return
  }
  // 最短展示 750ms，待数据初始化就绪后平滑淡出
  await waitForDataReady(2500)
  const rest = 750 - (Date.now() - splashStartAt)
  if (rest > 0) await new Promise((r) => setTimeout(r, rest))
  await hideNativeSplash()
  splashLeaving.value = true
  setTimeout(() => {
    splashVisible.value = false
  }, 300)
})

onBeforeUnmount(() => {
  window.removeEventListener('warm-native-route', applyPendingLaunchRoute)
})

// 原生 App 铺满全屏（无桌面预览圆角相框），并适配状态栏安全区
const shellClass = isNativeApp()
  ? 'w-full h-dvh journal-paper flex flex-col relative overflow-hidden'
  : 'w-full max-w-[430px] h-dvh sm:h-[min(860px,calc(100dvh-2rem))] sm:rounded-[36px] sm:shadow-[0_24px_60px_-15px_rgba(92,68,46,0.22)] sm:ring-1 sm:ring-[#DFD2C0] journal-paper flex flex-col relative overflow-hidden'
const shellStyle = isNativeApp()
  ? { paddingTop: 'env(safe-area-inset-top, 0px)' }
  : null
</script>

<template>
  <div :class="isNativeApp() ? 'min-h-dvh bg-[#FAF6F0]' : 'min-h-dvh flex items-center justify-center bg-gradient-to-br from-[#F1E9DD] via-[#EBE1D3] to-[#E5D9C8] sm:p-4'">
    <!-- 移动端 H5 容器（电脑端自适应视口高度居中展示，绝不溢出裁切底部导航） -->
    <div :class="shellClass" :style="shellStyle">
      <!-- 路由视图：主界面（/）与记账页面（/add、/edit/:id）；主界面用 KeepAlive 保留当前 Tab 与滚动位置 -->
      <RouterView v-slot="{ Component }">
        <KeepAlive include="MainShell">
          <component :is="Component" />
        </KeepAlive>
      </RouterView>

      <!-- 全局轻提示 Toast（挂载到 body 顶层，绝不被弹窗遮挡；超长提示自动换行不超出屏幕） -->
      <Teleport to="body">
        <Transition name="toast">
          <div
            v-if="toastMessage"
            class="fixed left-1/2 -translate-x-1/2 z-[90] max-w-[min(calc(100vw-2rem),398px)] w-max px-4 py-2 rounded-2xl bg-[#3D352E]/95 text-[#FFFDF9] text-xs font-medium shadow-xl inline-flex items-center gap-3"
            style="top: max(2.75rem, calc(env(safe-area-inset-top, 0px) + 0.75rem))"
          >
            <span
              class="min-w-0 leading-relaxed break-words [overflow-wrap:anywhere]"
              :class="toastAction ? 'text-left' : 'text-center'"
            >{{ toastMessage }}</span>
            <button
              v-if="toastAction"
              class="px-2.5 py-0.5 rounded-full bg-[#E68A6B] text-white text-[11px] font-semibold active:scale-95 transition shrink-0 whitespace-nowrap"
              @click="triggerToastAction"
            >
              {{ toastAction.label }}
            </button>
          </div>
        </Transition>
      </Teleport>
    </div>

    <!-- 本地隐私锁全屏解锁层 -->
    <PrivacyLockModal :open="isLocked" mode="unlock" />

    <!-- 双轨自动更新弹窗（OTA 热更新 / APK 整包更新） -->
    <AppUpdateModal />

    <!-- 手账品牌启动封面 -->
    <LaunchSplash v-if="splashVisible" :leaving="splashLeaving" />
  </div>
</template>

<style scoped>
.toast-enter-active,
.toast-leave-active {
  transition: all 0.2s ease;
}
.toast-enter-from,
.toast-leave-to {
  opacity: 0;
  transform: translate(-50%, -8px);
}
</style>