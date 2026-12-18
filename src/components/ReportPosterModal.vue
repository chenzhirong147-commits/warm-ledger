<script setup>
import { ref, computed, watch } from 'vue'
import { X, Download, Share2 } from 'lucide-vue-next'
import { Filesystem, Directory } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { useBackClose } from '../composables/useBackClose'
import { showToast } from '../composables/useLedger'
import { isNativeApp } from '../platform/native'
import { runWithoutAutoLock } from '../composables/usePrivacyLock'
import { generateReportPoster } from '../utils/posterGenerator'

const props = defineProps({
  open: { type: Boolean, default: false },
  report: { type: Object, default: null }
})

const emit = defineEmits(['close'])

useBackClose(
  computed(() => props.open),
  () => emit('close')
)

const posterUrl = ref('')
const busy = ref(false)

watch(
  () => [props.open, props.report],
  ([isOpen, report]) => {
    if (!isOpen || !report) return
    posterUrl.value = generateReportPoster(report)
  },
  { immediate: true }
)

async function handleSaveOrShare() {
  if (!posterUrl.value || busy.value) return
  busy.value = true
  try {
    if (isNativeApp()) {
      const base64 = posterUrl.value.split(',')[1]
      const filename = `warm-ledger-poster-${Date.now()}.png`
      const res = await Filesystem.writeFile({
        path: filename,
        data: base64,
        directory: Directory.Cache
      })
      await runWithoutAutoLock(() =>
        Share.share({
          title: '暖账手账总结海报',
          url: res.uri,
          dialogTitle: '保存或分享海报'
        })
      )
    } else {
      const a = document.createElement('a')
      a.href = posterUrl.value
      a.download = `暖账总结海报_${Date.now()}.png`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      showToast('海报已保存到本地')
    }
  } catch (err) {
    if (/cancel/i.test(String(err?.message || ''))) {
      return
    }
    showToast(err?.message || '海报保存失败')
  } finally {
    busy.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div
        v-if="open && report"
        class="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-[#2E251F]/50 backdrop-blur-[2px] p-0 sm:p-4"
        @click.self="emit('close')"
      >
        <div
          class="w-full max-w-[430px] bg-[#FAF6F0] rounded-t-[28px] sm:rounded-[28px] shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]"
        >
          <div class="shrink-0 flex items-center justify-between px-4 py-3 border-b border-[#EFE5D8] bg-[#FFFDF9]">
            <h3 class="text-sm font-bold text-[#3D352E]">手账总结海报</h3>
            <button
              class="w-7 h-7 rounded-full bg-[#F2EAE0] text-[#7A6C60] flex items-center justify-center active:scale-95"
              aria-label="关闭"
              @click="emit('close')"
            >
              <X :size="16" />
            </button>
          </div>

          <div class="flex-1 overflow-y-auto px-4 py-4">
            <img
              v-if="posterUrl"
              :src="posterUrl"
              class="w-full rounded-2xl shadow-lg border border-[#EFE5D8]"
              alt="暖账总结海报"
            />
          </div>

          <div class="shrink-0 px-4 py-3 bg-[#FFFDF9] border-t border-[#EFE5D8] flex items-center gap-2 safe-bottom">
            <button
              class="flex-1 py-2.5 rounded-2xl bg-[#F3ECE2] text-xs font-semibold text-[#6B5D52] active:scale-95 transition inline-flex items-center justify-center gap-1.5"
              @click="emit('close')"
            >
              关闭
            </button>
            <button
              :disabled="busy"
              class="flex-1 py-2.5 rounded-2xl bg-[#D97757] text-white text-xs font-semibold active:scale-95 transition inline-flex items-center justify-center gap-1.5 disabled:opacity-50"
              @click="handleSaveOrShare"
            >
              <Share2 v-if="isNativeApp()" :size="14" />
              <Download v-else :size="14" />
              {{ busy ? '正在生成…' : isNativeApp() ? '保存 / 分享海报' : '保存海报' }}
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