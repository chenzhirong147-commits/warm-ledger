<script setup>
import { computed } from 'vue'
import { X, Sparkles, Zap, Package, ArrowRight, ShieldAlert, Download } from 'lucide-vue-next'
import { useAppUpdater } from '../composables/useAppUpdater'
import { useBackClose } from '../composables/useBackClose'

const {
  updateModalOpen,
  updateInfo,
  downloading,
  progress,
  errorMsg,
  needInstallPermission,
  startUpdate,
  continueInstallApk,
  openInstallPermission,
  ignoreCurrentUpdate,
  closeUpdateModal
} = useAppUpdater()

// 弹窗打开时系统返回键关闭（下载中不关闭）
useBackClose(updateModalOpen, closeUpdateModal)

const isWebUpdate = computed(() => updateInfo.value?.kind === 'web')
// chunked 响应无 Content-Length 时 percent 为 -1，使用不确定进度条
const isIndeterminate = computed(() => downloading.value && Number(progress.percent) < 0)

function formatSize(bytes) {
  const n = Number(bytes) || 0
  if (n <= 0) return ''
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`
  return `${Math.max(1, Math.round(n / 1024))} KB`
}

const loadedText = computed(() => {
  const loaded = Number(progress.loaded) || 0
  const total = Number(progress.total) || Number(updateInfo.value?.size) || 0
  if (total <= 0) {
    // 未知总大小：只展示已下载体积
    return loaded > 0 ? `已下载 ${formatSize(loaded)}` : ''
  }
  return `${formatSize(loaded)} / ${formatSize(total)}`
})
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div
        v-if="updateModalOpen && updateInfo"
        class="fixed inset-0 z-[78] flex items-end sm:items-center justify-center bg-[#2E251F]/45 backdrop-blur-[2px] p-0 sm:p-4"
        @click.self="closeUpdateModal"
      >
        <div
          class="w-full max-w-[430px] bg-[#FAF6F0] rounded-t-[28px] sm:rounded-[28px] shadow-2xl overflow-hidden flex flex-col max-h-[88dvh] safe-bottom"
        >
          <!-- 头部 -->
          <div class="shrink-0 flex items-center justify-between px-4 py-3.5 border-b border-[#EFE5D8] bg-[#FFFDF9]">
            <div class="flex items-center gap-2">
              <div
                class="w-8 h-8 rounded-xl flex items-center justify-center"
                :class="isWebUpdate ? 'bg-[#FCEEE8] text-[#D97757]' : 'bg-[#EEF5FA] text-[#5B84B1]'"
              >
                <Zap v-if="isWebUpdate" :size="16" />
                <Package v-else :size="16" />
              </div>
              <div>
                <h3 class="text-sm font-bold text-[#3D352E]">发现新版本</h3>
                <p class="text-[10px] font-semibold" :class="isWebUpdate ? 'text-[#D97757]' : 'text-[#5B84B1]'">
                  {{ isWebUpdate ? '轻量热更新 · 无需重新安装' : '完整安装包更新' }}
                </p>
              </div>
            </div>
            <button
              type="button"
              class="w-7 h-7 rounded-full bg-[#F2EAE0] text-[#7A6C60] flex items-center justify-center active:scale-95 disabled:opacity-40"
              :disabled="downloading"
              aria-label="关闭"
              @click="closeUpdateModal"
            >
              <X :size="16" />
            </button>
          </div>

          <div class="flex-1 overflow-y-auto px-4 py-3.5 space-y-3">
            <!-- 版本对比卡片 -->
            <div class="rounded-2xl bg-[#FFFDF9] border border-[#EFE5D8] px-3.5 py-3">
              <div class="flex items-center justify-between gap-2 text-xs num-font">
                <div class="min-w-0">
                  <div class="text-[10px] text-[#9A8B7E]">当前版本</div>
                  <div class="font-semibold text-[#6B5D52] truncate">{{ updateInfo.currentVersion }}</div>
                </div>
                <ArrowRight :size="15" class="text-[#C9B9A8] shrink-0" />
                <div class="min-w-0 text-right">
                  <div class="text-[10px] text-[#9A8B7E]">最新版本</div>
                  <div class="font-bold text-[#D97757] truncate">{{ updateInfo.version }}</div>
                </div>
              </div>
              <div
                v-if="formatSize(updateInfo.size)"
                class="mt-2 pt-2 border-t border-dashed border-[#F0E6D9] flex items-center justify-between text-[11px] text-[#8C7E72]"
              >
                <span>{{ isWebUpdate ? '热更新包体积' : '安装包体积' }}</span>
                <span class="font-semibold num-font">{{ formatSize(updateInfo.size) }}</span>
              </div>
            </div>

            <!-- 更新日志 -->
            <div v-if="updateInfo.changelog" class="rounded-2xl bg-[#FFFDF9] border border-[#EFE5D8] px-3.5 py-3">
              <div class="text-[11px] font-semibold text-[#6B5D52] mb-1">更新内容</div>
              <p class="text-[11px] text-[#8C7E72] leading-relaxed whitespace-pre-wrap max-h-32 overflow-y-auto">
                {{ updateInfo.changelog }}
              </p>
            </div>

            <!-- 下载进度 -->
            <div v-if="downloading" class="rounded-2xl bg-[#FFFDF9] border border-[#EFE5D8] px-3.5 py-3 space-y-2">
              <div class="flex items-center justify-between text-[11px] num-font">
                <span class="text-[#6B5D52]">
                  {{ isWebUpdate ? '正在下载热更新包…' : '正在下载安装包…' }}
                </span>
                <span class="font-bold text-[#D97757]">
                  {{ isIndeterminate ? '下载中' : `${progress.percent}%` }}
                </span>
              </div>
              <div class="h-2 w-full rounded-full bg-[#F3ECE2] overflow-hidden">
                <div
                  v-if="isIndeterminate"
                  class="h-full w-full rounded-full bg-[#D97757] animate-pulse"
                />
                <div
                  v-else
                  class="h-full rounded-full bg-[#D97757] transition-all duration-200"
                  :style="{ width: `${Math.min(100, Math.max(0, progress.percent))}%` }"
                />
              </div>
              <div v-if="loadedText" class="text-[10px] text-[#9A8B7E] num-font text-right">
                {{ loadedText }}
              </div>
            </div>

            <!-- 安装未知应用权限引导 -->
            <div
              v-if="needInstallPermission"
              class="rounded-2xl bg-[#FFF8EB] border border-[#F2DFBA] px-3.5 py-3 space-y-2"
            >
              <div class="flex items-start gap-2 text-xs text-[#9C6B25]">
                <ShieldAlert :size="15" class="shrink-0 mt-0.5 text-[#C7923E]" />
                <p class="leading-relaxed">
                  安装包已下载完成。请在系统设置中允许「暖账」安装未知应用，返回后即可继续安装。
                </p>
              </div>
              <button
                type="button"
                class="w-full py-2 rounded-xl bg-[#C7923E] text-white text-xs font-semibold active:scale-95 transition"
                @click="openInstallPermission"
              >
                前往开启安装权限
              </button>
              <button
                type="button"
                class="w-full py-2 rounded-xl bg-[#FFFDF9] border border-[#F2DFBA] text-[#9C6B25] text-xs font-semibold active:scale-95 transition disabled:opacity-40"
                :disabled="downloading"
                @click="continueInstallApk"
              >
                已开启权限，继续安装
              </button>
            </div>

            <!-- 错误提示 -->
            <div
              v-if="errorMsg && !downloading"
              class="rounded-2xl bg-[#FDECEC] border border-[#F5CFCF] px-3.5 py-2.5 text-[11px] text-[#C45050] leading-relaxed break-words [overflow-wrap:anywhere]"
            >
              {{ errorMsg }}
            </div>

            <!-- 轨道说明 -->
            <p class="text-[10px] text-[#A09183] leading-relaxed flex items-start gap-1.5">
              <Sparkles :size="12" class="shrink-0 mt-0.5 text-[#D97757]" />
              <span v-if="isWebUpdate">
                仅更新页面与功能资源（约 1MB），完成校验后自动切换生效，你的账单数据完全不受影响。
              </span>
              <span v-else>
                包含原生能力 / 桌面小组件等更新，下载校验完成后将调起系统安装器覆盖安装，账单数据不受影响。
              </span>
            </p>
          </div>

          <!-- 底部按钮 -->
          <div class="shrink-0 px-4 py-3 bg-[#FFFDF9] border-t border-[#EFE5D8] space-y-2">
            <div class="flex items-center gap-2">
              <button
                type="button"
                class="flex-1 py-2.5 rounded-2xl bg-[#F3ECE2] text-xs font-semibold text-[#6B5D52] active:scale-95 transition disabled:opacity-40"
                :disabled="downloading"
                @click="closeUpdateModal"
              >
                稍后再说
              </button>
              <button
                type="button"
                class="flex-1 py-2.5 rounded-2xl bg-[#D97757] text-white text-xs font-semibold active:scale-95 transition disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                :disabled="downloading"
                @click="needInstallPermission ? continueInstallApk() : startUpdate()"
              >
                <Download :size="14" />
                {{
                  downloading
                    ? isIndeterminate
                      ? '下载中…'
                      : `下载中 ${progress.percent}%`
                    : needInstallPermission
                      ? '继续安装'
                      : '立即更新'
                }}
              </button>
            </div>
            <button
              v-if="!downloading"
              type="button"
              class="w-full text-center text-[11px] text-[#9A8B7E] py-0.5 active:opacity-70"
              @click="ignoreCurrentUpdate"
            >
              忽略此版本（不再主动提醒）
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.18s ease;
}
.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}
</style>