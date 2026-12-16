<script setup>
import { onMounted } from 'vue'
import { RouterView, useRouter } from 'vue-router'
import PrivacyLockModal from './components/PrivacyLockModal.vue'
import AppUpdateModal from './components/AppUpdateModal.vue'
import { useLedger, triggerToastAction } from './composables/useLedger'
import { usePrivacyLock } from './composables/usePrivacyLock'
import { useAppUpdater } from './composables/useAppUpdater'
import { initNativeShell, isNativeApp } from './platform/native'
import { bindNotificationTap } from './platform/notifications'

const { init, toastMessage, toastAction } = useLedger()
const { isLocked, initLock } = usePrivacyLock()
const { initUpdater } = useAppUpdater()
const router = useRouter()

onMounted(() => {
  initNativeShell(router)
  bindNotificationTap(router)
  initLock()
  init()
  // 确认 OTA 热更成功（confirmBundleReady）+ 延迟静默检查更新
  initUpdater()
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

      <!-- 全局轻提示 Toast（挂载到 body 顶层，绝不被弹窗遮挡） -->
      <Teleport to="body">
        <Transition name="toast">
          <div
            v-if="toastMessage"
            class="fixed top-12 left-1/2 -translate-x-1/2 z-[90] px-4 py-2 rounded-full bg-[#3D352E]/95 text-[#FFFDF9] text-xs font-medium shadow-xl whitespace-nowrap inline-flex items-center gap-3"
          >
            <span>{{ toastMessage }}</span>
            <button
              v-if="toastAction"
              class="px-2 py-0.5 rounded-full bg-[#E68A6B] text-white text-[11px] font-semibold active:scale-95 transition"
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