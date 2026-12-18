<script setup>
import { ref, computed } from 'vue'
import { RefreshCw, ChevronDown } from 'lucide-vue-next'
import { showToast } from '../../composables/useLedger'
import { useAppUpdater } from '../../composables/useAppUpdater'
import { getUpdaterConfig, DEFAULT_MANIFEST_URL, MIRROR_PRESETS } from '../../platform/updater'

const emit = defineEmits(['request-reset-builtin'])

const {
  checking: updateChecking,
  errorMsg: updateErrorMsg,
  lastCheckAt,
  lastRouteLabel,
  currentVersionInfo,
  webVersionLabel,
  checkForUpdate,
  setAutoCheck,
  updateManifestSource
} = useAppUpdater()

const updaterCfg = ref(getUpdaterConfig())
const updaterSrcOpen = ref(false)

const isOtaActive = computed(
  () =>
    currentVersionInfo.activeWebVersion &&
    currentVersionInfo.activeWebVersion !== 'builtin'
)

const lastCheckLabel = computed(() => {
  const ts = Number(lastCheckAt.value) || 0
  if (!ts) return '尚未检查'
  const diffMin = Math.floor((Date.now() - ts) / 60000)
  if (diffMin < 1) return '刚刚'
  if (diffMin < 60) return `${diffMin} 分钟前`
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
})

function handleCheckUpdate() {
  checkForUpdate({ manual: true })
}

function selectMirrorPreset(p) {
  updaterCfg.value.mirrorPrefix = p.value
  updateManifestSource({
    manifestUrl: updaterCfg.value.manifestUrl,
    mirrorPrefix: p.value
  })
  showToast(`已切换更新线路：${p.label}`)
}

function useMirrorAndRetry() {
  const fallback = MIRROR_PRESETS.find((p) => p.value)?.value || ''
  if (!fallback) return
  updaterCfg.value.mirrorPrefix = fallback
  updateManifestSource({
    manifestUrl: updaterCfg.value.manifestUrl,
    mirrorPrefix: fallback
  })
  handleCheckUpdate()
}

function toggleAutoCheck() {
  updaterCfg.value.autoCheck = !updaterCfg.value.autoCheck
  setAutoCheck(updaterCfg.value.autoCheck)
  showToast(updaterCfg.value.autoCheck ? '已开启启动自动检查更新' : '已关闭启动自动检查更新')
}

function applyUpdaterSource() {
  updateManifestSource({
    manifestUrl: updaterCfg.value.manifestUrl,
    mirrorPrefix: updaterCfg.value.mirrorPrefix
  })
  showToast('更新源已保存')
}

function resetUpdaterSource() {
  updaterCfg.value.manifestUrl = DEFAULT_MANIFEST_URL
  updaterCfg.value.mirrorPrefix = ''
  updateManifestSource({ manifestUrl: DEFAULT_MANIFEST_URL, mirrorPrefix: '' })
  showToast('已恢复默认更新源')
}
</script>

<template>
  <div class="journal-card rounded-[22px] p-4 space-y-2.5">
    <div class="flex items-center justify-between">
      <div class="flex items-center gap-1.5">
        <RefreshCw :size="15" class="text-[#D97757]" :class="updateChecking ? 'animate-spin' : ''" />
        <h2 class="text-sm font-bold text-[#3D352E]">应用更新</h2>
      </div>
      <span
        class="px-2 py-0.5 rounded-full text-[10px] font-semibold"
        :class="isOtaActive ? 'bg-[#E9F5EE] text-[#529471]' : 'bg-[#F3ECE2] text-[#8C7E72]'"
      >
        {{ isOtaActive ? '热更新运行中' : '内置版本' }}
      </span>
    </div>
    <p class="text-xs text-[#8C7E72] leading-relaxed">
      前端小改动推送后可通过轻量热更新秒级生效，原生能力或小组件变更会自动提示下载完整安装包。
    </p>

    <div class="rounded-xl bg-[#FAF5EE] px-3 py-2 space-y-1 text-[11px] num-font">
      <div class="flex items-center justify-between">
        <span class="text-[#8C7E72]">App 安装包版本</span>
        <span class="text-[#3D352E] font-semibold">
          {{ currentVersionInfo.nativeVersionName ? `v${currentVersionInfo.nativeVersionName}` : '—' }}
        </span>
      </div>
      <div class="flex items-center justify-between">
        <span class="text-[#8C7E72]">当前运行版本</span>
        <span class="text-[#3D352E] font-semibold">
          {{ webVersionLabel }}
        </span>
      </div>
      <div class="flex items-center justify-between">
        <span class="text-[#8C7E72]">最近检查</span>
        <span class="text-[#3D352E] font-medium">
          {{ lastCheckLabel }}{{ lastRouteLabel ? ` · ${lastRouteLabel}` : '' }}
        </span>
      </div>
    </div>

    <div
      v-if="updateErrorMsg"
      class="rounded-xl bg-[#FDECEC] border border-[#F5CFCF] px-3 py-2 space-y-1.5"
    >
      <div class="text-[11px] text-[#C45050] leading-relaxed break-words [overflow-wrap:anywhere]">
        {{ updateErrorMsg }}
      </div>
      <button
        v-if="!updaterCfg.mirrorPrefix"
        type="button"
        class="px-2.5 py-1 rounded-full bg-[#D97757] text-white text-[11px] font-semibold active:scale-95 transition"
        @click="useMirrorAndRetry"
      >
        使用国内加速代理重试
      </button>
    </div>

    <div class="flex items-center gap-2">
      <button
        type="button"
        class="flex-1 py-2.5 rounded-2xl bg-[#D97757] text-white text-xs font-semibold active:scale-95 transition disabled:opacity-50"
        :disabled="updateChecking"
        @click="handleCheckUpdate"
      >
        {{ updateChecking ? '正在检查更新…' : '检查更新' }}
      </button>
      <button
        v-if="isOtaActive"
        type="button"
        class="px-3 py-2.5 rounded-2xl bg-[#F3ECE2] text-xs font-semibold text-[#6B5D52] active:scale-95 transition"
        @click="emit('request-reset-builtin')"
      >
        恢复内置版本
      </button>
    </div>

    <div class="flex items-center justify-between">
      <span class="text-[11px] text-[#8C7E72]">启动时自动检查更新</span>
      <button
        type="button"
        class="px-3 py-1 rounded-full text-[11px] font-semibold active:scale-95 transition"
        :class="updaterCfg.autoCheck ? 'bg-[#E9F5EE] text-[#529471]' : 'bg-[#F3ECE2] text-[#8C7E72]'"
        @click="toggleAutoCheck"
      >
        {{ updaterCfg.autoCheck ? '已开启' : '已关闭' }}
      </button>
    </div>

    <button
      type="button"
      class="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#FAF5EE] text-[11px] font-medium text-[#6B5D52] active:bg-[#F1E8DC] transition"
      @click="updaterSrcOpen = !updaterSrcOpen"
    >
      <span>更新源设置（默认 GitHub Release，可配国内加速 / EdgeOne）</span>
      <ChevronDown :size="14" class="transition-transform" :class="updaterSrcOpen ? 'rotate-180' : ''" />
    </button>

    <div v-if="updaterSrcOpen" class="space-y-2 pt-0.5">
      <input
        v-model="updaterCfg.manifestUrl"
        type="url"
        placeholder="update.json 地址（如 https://你的域名/update.json）"
        class="w-full px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs outline-none focus:border-[#D97757]"
      />
      <div>
        <div class="text-[10px] text-[#9A8B7E] mb-1">国内加速代理（不填时直连超时会自动轮询国内镜像）</div>
        <div class="flex items-center gap-1.5 flex-wrap">
          <button
            v-for="p in MIRROR_PRESETS"
            :key="p.value"
            type="button"
            class="px-2.5 py-1 rounded-full text-[11px] transition active:scale-95"
            :class="
              updaterCfg.mirrorPrefix === p.value
                ? 'bg-[#D97757] text-white font-semibold'
                : 'bg-[#F5EFE6] text-[#6B5D52]'
            "
            @click="selectMirrorPreset(p)"
          >
            {{ p.label }}
          </button>
        </div>
      </div>
      <input
        v-model="updaterCfg.mirrorPrefix"
        placeholder="自定义加速前缀（如 https://ghproxy.net/，留空关闭）"
        class="w-full px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs outline-none focus:border-[#D97757]"
      />
      <div class="flex gap-2">
        <button
          type="button"
          class="flex-1 py-2 rounded-xl bg-[#F3ECE2] text-[11px] font-semibold text-[#6B5D52] active:scale-95"
          @click="resetUpdaterSource"
        >
          恢复默认
        </button>
        <button
          type="button"
          class="flex-1 py-2 rounded-xl bg-[#D97757] text-[11px] font-semibold text-white active:scale-95"
          @click="applyUpdaterSource"
        >
          保存更新源
        </button>
      </div>
    </div>
  </div>
</template>
