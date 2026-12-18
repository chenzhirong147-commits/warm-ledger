<script setup>
import { ref, computed, watch, h, onMounted, defineAsyncComponent, provide } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ReceiptText, PieChart, PiggyBank, Settings, Plus } from 'lucide-vue-next'
import HomeView from './HomeView.vue'
import { legacyShortcut } from '../utils/legacyShortcut'

// 供 KeepAlive 按名称缓存主界面，从记账页返回时保留当前 Tab 与滚动位置
defineOptions({ name: 'MainShell' })

// 异步页面加载占位（延迟显示避免闪烁）
const PageLoading = {
  name: 'PageLoading',
  render: () => h('div', { class: 'py-24 text-center text-xs text-[#9A8B7E]' }, '加载中…')
}

// 非首屏页面按需懒加载，显著减小首屏 JS 体积（尤其是统计页的 ECharts）
const StatsView = defineAsyncComponent({
  loader: () => import('./StatsView.vue'),
  loadingComponent: PageLoading,
  delay: 120
})
const BudgetView = defineAsyncComponent(() => import('./BudgetView.vue'))
const SettingsView = defineAsyncComponent(() => import('./SettingsView.vue'))

const VIEW_MAP = {
  home: HomeView,
  stats: StatsView,
  budget: BudgetView,
  settings: SettingsView
}

const TABS = ['home', 'stats', 'budget', 'settings']

const route = useRoute()
const router = useRouter()

// 初始 Tab：支持新快捷方式 ./#/?tab=stats 与旧版 ./?tab=stats
function resolveInitialTab() {
  const fromQuery = typeof route.query.tab === 'string' ? route.query.tab : ''
  const tab = legacyShortcut.tab || fromQuery
  return TABS.includes(tab) ? tab : 'home'
}
const activeTab = ref(resolveInitialTab()) // 'home' | 'stats' | 'budget' | 'settings'
const currentView = computed(() => VIEW_MAP[activeTab.value] || HomeView)
const mainScrollEl = ref(null)
const settingsResetTick = ref(0)
const budgetResetTick = ref(0)
const homeResetTick = ref(0)

provide('shellResetTicks', {
  settingsResetTick,
  budgetResetTick,
  homeResetTick
})

watch(
  activeTab,
  (next, prev) => {
    if (prev === 'settings' && next !== 'settings') settingsResetTick.value++
    if (prev === 'budget' && next !== 'budget') budgetResetTick.value++
    if (prev === 'home' && next !== 'home') homeResetTick.value++
  },
  { flush: 'sync' }
)

function selectTab(tab) {
  if (tab === activeTab.value) {
    if (tab === 'settings') settingsResetTick.value++
    mainScrollEl.value?.scrollTo({ top: 0, behavior: 'smooth' })
    return
  }
  activeTab.value = tab
}

// 响应 KeepAlive 缓存期间通过快捷方式 ./#/?tab=xxx 再次进入，并清理 URL 残留 query
watch(
  () => route.query.tab,
  (tab) => {
    if (typeof tab === 'string' && TABS.includes(tab)) {
      activeTab.value = tab
      router.replace({ path: '/' })
    }
  },
  { immediate: true }
)

// 首屏空闲时预取统计/预算/设置分包（含 ECharts），首次点开对应 Tab 无需再等待下载与解析
function prefetchTabs() {
  const run = () => {
    import('./StatsView.vue')
    import('./BudgetView.vue')
    import('./SettingsView.vue')
  }
  if (typeof window.requestIdleCallback === 'function') {
    window.requestIdleCallback(run, { timeout: 2500 })
  } else {
    setTimeout(run, 800)
  }
}

onMounted(() => {
  // 旧版快捷方式 ./?action=add 走路由跳转到记账页
  if (legacyShortcut.action === 'add') {
    router.replace({ name: 'add' })
  }
  prefetchTabs()
})

// 跳转到新增记账页面（可预置日期）
function goAdd(presetDate = '') {
  const query = typeof presetDate === 'string' && presetDate ? { date: presetDate } : {}
  router.push({ name: 'add', query })
}

// 跳转到编辑账单页面
function goEdit(tx) {
  if (!tx?.id) return
  router.push({ name: 'edit', params: { id: tx.id } })
}
</script>

<template>
  <div class="flex-1 min-h-0 flex flex-col relative overflow-hidden">
    <!-- 主滚动内容区：KeepAlive 缓存各 Tab 页面，切回统计页不再重建、不再重新初始化 ECharts -->
    <main ref="mainScrollEl" class="flex-1 overflow-y-auto no-scrollbar pb-28">
      <KeepAlive>
        <component
          :is="currentView"
          @edit-tx="goEdit"
          @add-tx-date="goAdd"
          @go-budget="activeTab = 'budget'"
        />
      </KeepAlive>
    </main>

    <!-- 底部导航栏 + 中央悬浮记账按钮 -->
    <nav
      class="absolute bottom-0 inset-x-0 bg-[#FFFDF9]/92 backdrop-blur-lg border-t border-[#EFE5D8] shadow-[0_-8px_24px_-12px_rgba(107,82,59,0.12)] px-2 pt-2 pb-2.5 safe-bottom z-30"
    >
      <div class="grid grid-cols-5 items-center">
        <button
          class="flex flex-col items-center gap-0.5 py-0.5 transition"
          :class="activeTab === 'home' ? 'text-[#D97757]' : 'text-[#9A8B7E]'"
          @click="selectTab('home')"
        >
          <span
            class="px-3 py-1 rounded-full transition-colors"
            :class="activeTab === 'home' ? 'bg-[#FCEEE8]' : 'bg-transparent'"
          >
            <ReceiptText :size="19" :stroke-width="activeTab === 'home' ? 2.3 : 1.8" />
          </span>
          <span class="text-[10px] font-semibold">明细</span>
        </button>

        <button
          class="flex flex-col items-center gap-0.5 py-0.5 transition"
          :class="activeTab === 'stats' ? 'text-[#D97757]' : 'text-[#9A8B7E]'"
          @click="selectTab('stats')"
        >
          <span
            class="px-3 py-1 rounded-full transition-colors"
            :class="activeTab === 'stats' ? 'bg-[#FCEEE8]' : 'bg-transparent'"
          >
            <PieChart :size="19" :stroke-width="activeTab === 'stats' ? 2.3 : 1.8" />
          </span>
          <span class="text-[10px] font-semibold">统计</span>
        </button>

        <!-- 中央记一笔按钮：路由跳转记账页面 -->
        <div class="flex justify-center -mt-7">
          <button
            class="w-14 h-14 rounded-full bg-gradient-to-br from-[#EA9272] via-[#DE7857] to-[#CC6141] text-white shadow-[0_10px_22px_-4px_rgba(217,119,87,0.55)] flex items-center justify-center ring-[5px] ring-[#FAF6F0] active:scale-95 transition"
            aria-label="记一笔"
            @click="goAdd()"
          >
            <Plus :size="27" :stroke-width="2.6" />
          </button>
        </div>

        <button
          class="flex flex-col items-center gap-0.5 py-0.5 transition"
          :class="activeTab === 'budget' ? 'text-[#D97757]' : 'text-[#9A8B7E]'"
          @click="selectTab('budget')"
        >
          <span
            class="px-3 py-1 rounded-full transition-colors"
            :class="activeTab === 'budget' ? 'bg-[#FCEEE8]' : 'bg-transparent'"
          >
            <PiggyBank :size="19" :stroke-width="activeTab === 'budget' ? 2.3 : 1.8" />
          </span>
          <span class="text-[10px] font-semibold">预算</span>
        </button>

        <button
          class="flex flex-col items-center gap-0.5 py-0.5 transition"
          :class="activeTab === 'settings' ? 'text-[#D97757]' : 'text-[#9A8B7E]'"
          @click="selectTab('settings')"
        >
          <span
            class="px-3 py-1 rounded-full transition-colors"
            :class="activeTab === 'settings' ? 'bg-[#FCEEE8]' : 'bg-transparent'"
          >
            <Settings :size="19" :stroke-width="activeTab === 'settings' ? 2.3 : 1.8" />
          </span>
          <span class="text-[10px] font-semibold">我的</span>
        </button>
      </div>
    </nav>
  </div>
</template>