<script setup>
import { ref, computed, watch } from 'vue'
import { X, Check, ShieldCheck, AlertCircle, FileSpreadsheet } from 'lucide-vue-next'
import CategoryIcon from './CategoryIcon.vue'
import CategoryPickerModal from './CategoryPickerModal.vue'
import { useLedger, showToast } from '../composables/useLedger'
import { useBackClose } from '../composables/useBackClose'
import { formatMoney } from '../utils/format'

const props = defineProps({
  open: { type: Boolean, default: false },
  result: { type: Object, default: null }
})

const emit = defineEmits(['close', 'imported'])

// 原生 App 内打开时，系统返回键优先关闭本弹层
useBackClose(
  computed(() => props.open),
  () => emit('close')
)

const {
  categoryMap,
  expenseCategories,
  incomeCategories,
  bulkAddTransactions
} = useLedger()

const items = ref([])
const filterTab = ref('all') // 'all' | 'new' | 'dup'
const showLimit = ref(120)
const importing = ref(false)

// 点击单条分类图标调整分类
const editingItemUid = ref('')
const catPickerOpen = ref(false)

watch(
  () => [props.open, props.result],
  ([isOpen, res]) => {
    if (!isOpen || !res) return
    items.value = res.items.map((item) => ({ ...item }))
    filterTab.value = 'all'
    showLimit.value = 120
  },
  { immediate: true }
)

const dupCount = computed(() => items.value.filter((i) => i.isDuplicate).length)
const similarCount = computed(
  () => items.value.filter((i) => i.duplicateReason === 'similar').length
)
const newCount = computed(() => items.value.length - dupCount.value)
const selectedItems = computed(() => items.value.filter((i) => i.selected))
const selectedExpense = computed(() =>
  selectedItems.value
    .filter((i) => i.type === 'expense')
    .reduce((sum, i) => sum + Number(i.amount), 0)
)
const selectedIncome = computed(() =>
  selectedItems.value
    .filter((i) => i.type === 'income')
    .reduce((sum, i) => sum + Number(i.amount), 0)
)

const filteredList = computed(() => {
  if (filterTab.value === 'new') return items.value.filter((i) => !i.isDuplicate)
  if (filterTab.value === 'dup') return items.value.filter((i) => i.isDuplicate)
  return items.value
})

const visibleList = computed(() => filteredList.value.slice(0, showLimit.value))

const editingItem = computed(() => items.value.find((i) => i.uid === editingItemUid.value) || null)

const pickerCategories = computed(() =>
  editingItem.value?.type === 'income' ? incomeCategories.value : expenseCategories.value
)

function openItemCategoryPicker(item) {
  editingItemUid.value = item.uid
  catPickerOpen.value = true
}

function onCategoryPicked(catId) {
  const target = items.value.find((i) => i.uid === editingItemUid.value)
  if (target) target.categoryId = catId
}

function toggleSelectAllNew() {
  const allNewSelected = items.value.filter((i) => !i.isDuplicate).every((i) => i.selected)
  for (const item of items.value) {
    if (!item.isDuplicate) item.selected = !allNewSelected
  }
}

// 一键勾选全部「疑似重复」——是否真重复交还用户决定
function selectSimilarDuplicates() {
  for (const item of items.value) {
    if (item.duplicateReason === 'similar') item.selected = true
  }
}

async function confirmImport() {
  if (!selectedItems.value.length || importing.value) return
  importing.value = true
  try {
    const count = await bulkAddTransactions(selectedItems.value)
    showToast(`成功导入 ${count} 笔账单`)
    emit('imported', count)
    emit('close')
  } catch (err) {
    showToast(err.message || '导入失败，请重试')
  } finally {
    importing.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div
        v-if="open && result"
        class="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-[#2E251F]/45 backdrop-blur-[2px] p-0 sm:p-4"
        @click.self="emit('close')"
      >
        <div
          class="w-full max-w-[430px] bg-[#FAF6F0] rounded-t-[28px] sm:rounded-[28px] shadow-2xl overflow-hidden flex flex-col max-h-[88dvh] safe-bottom"
        >
          <!-- 头部 -->
          <div class="shrink-0 flex items-center justify-between px-4 py-3.5 border-b border-[#EFE5D8] bg-[#FFFDF9]">
            <div class="flex items-center gap-2 min-w-0">
              <div class="w-8 h-8 rounded-xl bg-[#FCEEE8] text-[#D97757] flex items-center justify-center shrink-0">
                <FileSpreadsheet :size="16" />
              </div>
              <div class="min-w-0">
                <div class="flex items-center gap-1.5">
                  <h3 class="text-sm font-bold text-[#3D352E]">账单导入预览</h3>
                  <span class="px-2 py-0.5 rounded-full bg-[#E9F5EE] text-[#529471] text-[10px] font-semibold">
                    {{ result.sourceLabel }}
                  </span>
                </div>
                <p class="text-[11px] text-[#9A8B7E] truncate">{{ result.fileName }}</p>
              </div>
            </div>
            <button
              class="w-7 h-7 rounded-full bg-[#F2EAE0] text-[#7A6C60] flex items-center justify-center shrink-0 active:scale-95"
              @click="emit('close')"
              aria-label="关闭"
            >
              <X :size="16" />
            </button>
          </div>

          <!-- 汇总与过滤区 -->
          <div class="shrink-0 px-4 pt-3 pb-2.5 space-y-2.5 border-b border-[#EFE5D8]">
            <div class="flex items-center justify-between text-[11px] px-3 py-2 rounded-2xl bg-[#FFFDF9] border border-[#EFE5D8]">
              <div class="flex items-center gap-1.5 text-[#529471] font-medium">
                <ShieldCheck :size="14" />
                <span>纯本地解析 · 已自动匹配分类与去重</span>
              </div>
              <span v-if="result.skippedNonCashflow > 0" class="text-[#9A8B7E] shrink-0">
                过滤 {{ result.skippedNonCashflow }} 笔非收支
              </span>
            </div>

            <div class="flex items-center justify-between gap-2">
              <div class="inline-flex p-0.5 rounded-full journal-segment text-[11px]">
                <button
                  class="px-2.5 py-1 rounded-full font-semibold transition"
                  :class="filterTab === 'all' ? 'bg-[#FFFDF9] text-[#3D352E] shadow-2xs' : 'text-[#8C7E72]'"
                  @click="filterTab = 'all'"
                >
                  全部 {{ items.length }}
                </button>
                <button
                  class="px-2.5 py-1 rounded-full font-semibold transition"
                  :class="filterTab === 'new' ? 'bg-[#FFFDF9] text-[#529471] shadow-2xs' : 'text-[#8C7E72]'"
                  @click="filterTab = 'new'"
                >
                  新增 {{ newCount }}
                </button>
                <button
                  v-if="dupCount > 0"
                  class="px-2.5 py-1 rounded-full font-semibold transition"
                  :class="filterTab === 'dup' ? 'bg-[#FFFDF9] text-[#C7923E] shadow-2xs' : 'text-[#8C7E72]'"
                  @click="filterTab = 'dup'"
                >
                  重复 {{ dupCount }}
                </button>
              </div>

              <div class="flex items-center gap-2">
                <button
                  v-if="similarCount > 0"
                  class="text-[11px] font-semibold text-[#C7923E]"
                  @click="selectSimilarDuplicates"
                >
                  勾选疑似重复（{{ similarCount }}）
                </button>
                <button
                  v-if="newCount > 0"
                  class="text-[11px] font-semibold text-[#D97757]"
                  @click="toggleSelectAllNew"
                >
                  全选/取消新增
                </button>
              </div>
            </div>
          </div>

          <!-- 账单预览列表 -->
          <div class="flex-1 overflow-y-auto px-4 py-3 space-y-2">
            <div
              v-if="visibleList.length"
              class="space-y-2"
            >
              <div
                v-for="item in visibleList"
                :key="item.uid"
                class="flex items-center gap-2.5 p-2.5 rounded-2xl bg-[#FFFDF9] border transition"
                :class="item.selected ? 'border-[#E8D5C5]' : 'border-[#EFE5D8] opacity-60'"
              >
                <!-- 勾选框 -->
                <button
                  type="button"
                  class="w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition"
                  :class="
                    item.selected
                      ? 'bg-[#D97757] border-[#D97757] text-white'
                      : 'bg-[#FAF5EE] border-[#D7C9BA]'
                  "
                  @click="item.selected = !item.selected"
                >
                  <Check v-if="item.selected" :size="12" :stroke-width="3" />
                </button>

                <!-- 可点击修改分类的图标 -->
                <button
                  type="button"
                  class="shrink-0 active:scale-95 transition"
                  title="点击修改分类"
                  @click="openItemCategoryPicker(item)"
                >
                  <CategoryIcon
                    :icon="categoryMap.get(item.categoryId)?.icon"
                    :color="categoryMap.get(item.categoryId)?.color"
                    :bg="categoryMap.get(item.categoryId)?.bg"
                    size="sm"
                  />
                </button>

                <!-- 信息 -->
                <div class="flex-1 min-w-0">
                  <div class="flex items-center gap-1.5">
                    <button
                      type="button"
                      class="text-xs font-semibold text-[#3D352E] underline decoration-dotted decoration-[#C9B9A8] underline-offset-2 truncate"
                      @click="openItemCategoryPicker(item)"
                    >
                      {{ categoryMap.get(item.categoryId)?.name || '未分类' }}
                    </button>
                    <span
                      v-if="item.duplicateReason === 'order_id'"
                      class="px-1.5 py-0.5 rounded-md bg-[#FBE3E3] text-[#C45050] text-[10px] font-medium shrink-0"
                    >
                      单号重复
                    </span>
                    <span
                      v-else-if="item.isDuplicate"
                      class="px-1.5 py-0.5 rounded-md bg-[#FFF3DC] text-[#B97F24] text-[10px] font-medium shrink-0"
                    >
                      疑似重复
                    </span>
                  </div>
                  <div class="text-[11px] text-[#9A8B7E] truncate mt-0.5">
                    <span class="num-font">{{ item.date }}</span>
                    <span v-if="item.txTime" class="num-font"> {{ item.txTime.slice(0, 5) }}</span>
                    <span v-if="item.note"> · {{ item.note }}</span>
                  </div>
                </div>

                <!-- 金额 -->
                <div
                  class="text-xs font-bold num-font shrink-0"
                  :class="item.type === 'expense' ? 'text-[#D95D5D]' : 'text-[#529471]'"
                >
                  {{ item.type === 'expense' ? '-' : '+' }}¥{{ formatMoney(item.amount) }}
                </div>
              </div>

              <button
                v-if="filteredList.length > showLimit"
                class="w-full py-2 rounded-xl bg-[#EFE7DC] text-xs font-semibold text-[#6B5D52]"
                @click="showLimit += 200"
              >
                展开更多（还有 {{ filteredList.length - showLimit }} 笔）
              </button>
            </div>

            <div v-else class="py-10 text-center space-y-2">
              <AlertCircle :size="24" class="mx-auto text-[#C7923E]" />
              <p class="text-xs text-[#8C7E72]">当前筛选下没有可显示的账单记录</p>
            </div>
          </div>

          <!-- 底部操作栏 -->
          <div class="shrink-0 px-4 py-3 bg-[#FFFDF9] border-t border-[#EFE5D8] space-y-2">
            <div class="flex items-center justify-between text-[11px] text-[#8C7E72] num-font">
              <span>已选 <b class="text-[#3D352E]">{{ selectedItems.length }}</b> 笔（点击分类可微调）</span>
              <div class="flex items-center gap-2">
                <span v-if="selectedExpense > 0" class="text-[#D95D5D]">支 ¥{{ formatMoney(selectedExpense) }}</span>
                <span v-if="selectedIncome > 0" class="text-[#529471]">收 ¥{{ formatMoney(selectedIncome) }}</span>
              </div>
            </div>

            <div class="flex items-center gap-2">
              <button
                type="button"
                class="px-4 py-2.5 rounded-2xl bg-[#EFE7DC] text-xs font-semibold text-[#6B5D52] active:scale-95"
                @click="emit('close')"
              >
                取消
              </button>
              <button
                type="button"
                :disabled="!selectedItems.length || importing"
                class="flex-1 py-2.5 rounded-2xl bg-[#D97757] text-white text-xs font-semibold shadow-sm active:scale-95 transition disabled:opacity-40"
                @click="confirmImport"
              >
                {{ importing ? '正在写入本地库...' : `确认导入（${selectedItems.length} 笔）` }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </Transition>

    <CategoryPickerModal
      :open="catPickerOpen"
      :categories="pickerCategories"
      :model-value="editingItem?.categoryId || ''"
      title="调整该笔账单分类"
      @select="onCategoryPicked"
      @close="catPickerOpen = false"
    />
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
