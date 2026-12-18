<script setup>
import { ref, computed, watch, nextTick, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, Delete, Calendar, Trash2, Sparkles, ChevronDown, Plus, X, Camera, Hash, Wallet } from 'lucide-vue-next'
import CategoryIcon from '../components/CategoryIcon.vue'
import DatePickerModal from '../components/DatePickerModal.vue'
import { useLedger, showToast } from '../composables/useLedger'
import { hapticLight, hapticSuccess } from '../platform/native'
import { pickAndSaveReceipt, getReceiptUrl, deleteReceiptFile, revokeReceiptUrl } from '../platform/receiptPhoto'
import { getTodayStr, toDateStr } from '../utils/format'

const route = useRoute()
const router = useRouter()

const {
  initialized,
  transactions,
  categoryMap,
  expenseCategories,
  incomeCategories,
  templates,
  accounts,
  accountsEnabled,
  saveTransaction,
  deleteTransaction,
  getFrequentNotes
} = useLedger()

// 路由带 id 为编辑模式，否则为新增模式
const isEdit = computed(() => route.params.id !== undefined)
const editingTx = computed(() => {
  if (!isEdit.value) return null
  const id = String(route.params.id)
  return transactions.value.find((t) => String(t.id) === id) || null
})

const type = ref('expense')
const categoryId = ref('')
const date = ref(getTodayStr())
const note = ref('')
const expr = ref('0')
const formTags = ref([]) // 本笔记绑定的标签
const tagInputOpen = ref(false)
const tagInput = ref('')
const datePickerOpen = ref(false)
const isKeypadOpen = ref(false)
const isNoteFocused = ref(false)
const noteInputEl = ref(null)
const tagInputEl = ref(null)
const accountId = ref('')
const receiptPath = ref('')
const receiptUrl = ref('')
const receiptBusy = ref(false)
const receiptPreviewOpen = ref(false)
// 渐进式展开：标签栏与账户栏默认收起，避免挤占分类网格视野
const tagsExpanded = ref(false)
const accountsExpanded = ref(false)
// 编辑模式加载时的原始小票路径：保存前绝不删除，防止放弃编辑丢图
const originalReceiptPath = ref('')
// 本次会话新拍/新选但尚未保存的临时路径，离开页面时统一清理防孤儿文件
let tempReceiptPaths = []

function isTempReceipt(path) {
  return tempReceiptPaths.includes(path)
}

function dropTempReceipt(path) {
  tempReceiptPaths = tempReceiptPaths.filter((p) => p !== path)
}

async function refreshReceiptPreview() {
  const prevUrl = receiptUrl.value
  if (!receiptPath.value) {
    receiptUrl.value = ''
    revokeReceiptUrl(prevUrl)
    return
  }
  const nextUrl = await getReceiptUrl(receiptPath.value)
  receiptUrl.value = nextUrl
  if (prevUrl && prevUrl !== nextUrl) revokeReceiptUrl(prevUrl)
}

async function addReceipt(source = 'camera') {
  if (receiptBusy.value) return
  receiptBusy.value = true
  try {
    const path = await pickAndSaveReceipt(source)
    if (!path) return
    // 替换旧图：若旧图是本次会话的临时图则立即清理；原图保留到保存成功后再清理
    if (receiptPath.value && receiptPath.value !== path && isTempReceipt(receiptPath.value)) {
      deleteReceiptFile(receiptPath.value).catch(() => {})
      dropTempReceipt(receiptPath.value)
    }
    tempReceiptPaths.push(path)
    receiptPath.value = path
    await refreshReceiptPreview()
    showToast('小票已保存到本地')
  } catch (err) {
    showToast(err.message || '小票保存失败')
  } finally {
    receiptBusy.value = false
  }
}

function removeReceipt() {
  const current = receiptPath.value
  if (current) {
    if (isTempReceipt(current)) {
      // 临时图未提交，立即清理
      deleteReceiptFile(current).catch(() => {})
      dropTempReceipt(current)
    }
    // 原图只在引用层面移除，保存成功后才会物理删除
  }
  receiptPath.value = ''
  revokeReceiptUrl(receiptUrl.value)
  receiptUrl.value = ''
  receiptPreviewOpen.value = false
}

// 保存成功后调用：清理被替换/移除的旧原图，并把已提交的临时图标为正式引用
function finalizeReceiptAfterSave(savedPath) {
  if (originalReceiptPath.value && originalReceiptPath.value !== savedPath) {
    deleteReceiptFile(originalReceiptPath.value).catch(() => {})
  }
  if (savedPath && isTempReceipt(savedPath)) {
    dropTempReceipt(savedPath)
  }
  originalReceiptPath.value = savedPath || ''
}

// 离开页面未保存时，清理本次会话产生的未提交临时图（不动原图）与预览 URL
onBeforeUnmount(() => {
  revokeReceiptUrl(receiptUrl.value)
  for (const p of tempReceiptPaths) deleteReceiptFile(p).catch(() => {})
  tempReceiptPaths = []
})

// 历史常用标签（按使用频次取前 8，排除已选）
const commonTags = computed(() => {
  const freq = new Map()
  for (const tx of transactions.value) {
    for (const t of Array.isArray(tx.tags) ? tx.tags : []) {
      freq.set(t, (freq.get(t) || 0) + 1)
    }
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([t]) => t)
    .filter((t) => !formTags.value.includes(t))
    .slice(0, 8)
})

function addTag(t) {
  const clean = String(t).trim().replace(/^#/, '').slice(0, 12)
  if (!clean) return
  if (!formTags.value.includes(clean) && formTags.value.length < 8) {
    formTags.value.push(clean)
  }
  tagInput.value = ''
  tagInputOpen.value = false
}

function removeTag(t) {
  formTags.value = formTags.value.filter((x) => x !== t)
}

function openTagInput() {
  tagInputOpen.value = true
  nextTick(() => tagInputEl.value?.focus())
}

function onTagInputBlur() {
  if (tagInput.value.trim()) {
    addTag(tagInput.value)
  } else {
    tagInputOpen.value = false
  }
}

function dismissNoteKeyboard() {
  noteInputEl.value?.blur()
  isNoteFocused.value = false
}

function selectCategory(id) {
  categoryId.value = id
  dismissNoteKeyboard()
  isKeypadOpen.value = true
}

function closeKeypad() {
  dismissNoteKeyboard()
  isKeypadOpen.value = false
}

const dateButtonLabel = computed(() => {
  const today = getTodayStr()
  const yest = new Date()
  yest.setDate(yest.getDate() - 1)
  const yesterday = toDateStr(yest)
  const mmdd = date.value ? `${Number(date.value.slice(5, 7))}/${Number(date.value.slice(8, 10))}` : ''
  if (date.value === today) return `今天 ${mmdd}`
  if (date.value === yesterday) return `昨天 ${mmdd}`
  return date.value
})

const currentCategories = computed(() =>
  type.value === 'expense' ? expenseCategories.value : incomeCategories.value
)

const noteSuggestions = computed(() => getFrequentNotes(categoryId.value, 6))

const selectedCategory = computed(() => categoryMap.value.get(categoryId.value) || null)

// 账户按钮上的简称：如 微信零钱 → 微信、支付宝余额 → 支付宝
const selectedAccountShort = computed(() => {
  const acc = accounts.value.find((a) => a.id === accountId.value)
  if (!acc) return ''
  const name = acc.name || ''
  if (name.includes('微信')) return '微信'
  if (name.includes('支付宝')) return '支付宝'
  if (name.includes('现金')) return '现金'
  if (name.includes('储蓄')) return '储蓄'
  if (name.includes('信用')) return '信用'
  return name.slice(0, 2)
})

// 新增模式：初始化表单，支持 ?date=YYYY-MM-DD 预置日期；计算器默认收起，点击分类项目后再打开
function initNewForm() {
  type.value = 'expense'
  categoryId.value = ''
  const preset = typeof route.query.date === 'string' ? route.query.date : ''
  date.value = /^\d{4}-\d{2}-\d{2}$/.test(preset) ? preset : getTodayStr()
  note.value = ''
  formTags.value = []
  tagInputOpen.value = false
  tagInput.value = ''
  accountId.value = ''
  receiptPath.value = ''
  receiptUrl.value = ''
  originalReceiptPath.value = ''
  expr.value = '0'
  isKeypadOpen.value = false
  isNoteFocused.value = false
  tagsExpanded.value = false
  accountsExpanded.value = false
}

// 编辑模式：把账单数据回填到表单，并直接展开计算器方便修改
function fillFromTx(tx) {
  type.value = tx.type
  categoryId.value = tx.categoryId
  date.value = tx.date
  note.value = tx.note || ''
  formTags.value = Array.isArray(tx.tags) ? [...tx.tags] : []
  accountId.value = tx.accountId || ''
  receiptPath.value = tx.receiptPath || ''
  originalReceiptPath.value = tx.receiptPath || ''
  refreshReceiptPreview()
  expr.value = String(Number(tx.amount))
  isKeypadOpen.value = true
  // 编辑已有标签的账单时自动展开标签栏，方便直接增删
  tagsExpanded.value = Array.isArray(tx.tags) && tx.tags.length > 0
  accountsExpanded.value = false
}

let isDeleting = false

// 路由切换（例如从 /edit/:id 直接跳到 /add 或 /add?date=...）时确保重置表单
watch(
  () => route.fullPath,
  () => {
    isDeleting = false
    if (!isEdit.value) {
      initNewForm()
    }
  },
  { immediate: true }
)

// 编辑数据可能异步就绪（直接刷新 /edit/:id），出现后回填
watch(
  editingTx,
  (tx) => {
    if (tx) fillFromTx(tx)
  },
  { immediate: true }
)

// 编辑目标不存在时回到首页（主动删除触发的不误报）
watch([initialized, editingTx], ([ready, tx]) => {
  if (isDeleting) return
  if (isEdit.value && ready && !tx) {
    showToast('未找到该账单')
    router.replace('/')
  }
})

function switchType(nextType) {
  if (type.value === nextType) return
  type.value = nextType
  if (isEdit.value || isKeypadOpen.value) {
    const list = nextType === 'expense' ? expenseCategories.value : incomeCategories.value
    categoryId.value = list[0]?.id || ''
  } else {
    categoryId.value = ''
  }
}

function applyTemplate(tpl) {
  type.value = tpl.type
  categoryId.value = tpl.categoryId
  expr.value = String(Number(tpl.amount))
  note.value = tpl.note || tpl.name
  dismissNoteKeyboard()
  isKeypadOpen.value = true
  showToast(`已套用模板：${tpl.name}`)
}

const hasOperator = computed(() => {
  const s = expr.value
  return /[+-]/.test(s.slice(1))
})

function evaluateExpr(str) {
  const cleaned = str.replace(/[+-]+$/, '')
  if (!cleaned) return 0
  const tokens = cleaned.match(/[+-]?[^+-]+/g)
  if (!tokens) return 0
  let sum = 0
  for (const t of tokens) {
    const val = parseFloat(t)
    if (!Number.isNaN(val)) sum += val
  }
  return Math.round(sum * 100) / 100
}

function pressDigit(d) {
  hapticLight()
  if (expr.value === '0') {
    expr.value = d
    return
  }
  const parts = expr.value.split(/[+-]/)
  const lastPart = parts[parts.length - 1]
  if (lastPart.includes('.')) {
    const decimals = lastPart.split('.')[1]
    if (decimals.length >= 2) return
  }
  if (lastPart === '0') {
    expr.value = expr.value.slice(0, -1) + d
    return
  }
  if (expr.value.length >= 16) return
  expr.value += d
}

function pressDot() {
  const parts = expr.value.split(/[+-]/)
  const lastPart = parts[parts.length - 1]
  if (lastPart.includes('.')) return
  if (lastPart === '') {
    expr.value += '0.'
  } else {
    expr.value += '.'
  }
}

function pressOperator(op) {
  if (expr.value === '0') return
  const lastChar = expr.value.slice(-1)
  if (lastChar === '+' || lastChar === '-') {
    expr.value = expr.value.slice(0, -1) + op
    return
  }
  if (lastChar === '.') {
    expr.value = expr.value.slice(0, -1) + op
    return
  }
  if (hasOperator.value) {
    const res = evaluateExpr(expr.value)
    expr.value = (res > 0 ? String(res) : '0') + op
  } else {
    expr.value += op
  }
}

function pressBackspace() {
  if (expr.value.length <= 1) {
    expr.value = '0'
  } else {
    expr.value = expr.value.slice(0, -1)
  }
}

function pressClear() {
  expr.value = '0'
}

// 返回上一页；没有历史可退（如快捷方式直接打开）时回首页
function goBack() {
  if (window.history.state?.back) {
    router.back()
  } else {
    router.replace('/')
  }
}

async function pressSubmit() {
  if (hasOperator.value) {
    const res = evaluateExpr(expr.value)
    expr.value = res > 0 ? String(res) : '0'
    return
  }

  const amount = evaluateExpr(expr.value)
  if (amount <= 0) {
    showToast('请输入大于 0 的金额')
    return
  }
  if (!categoryId.value) {
    showToast('请选择一个分类')
    return
  }

  await saveTransaction({
    id: editingTx.value?.id,
    createdAt: editingTx.value?.createdAt,
    type: type.value,
    amount,
    categoryId: categoryId.value,
    date: date.value,
    note: note.value,
    tags: formTags.value,
    accountId: accountId.value,
    receiptPath: receiptPath.value
  })
  // 保存成功后才清理被替换/移除的旧原图，避免放弃编辑导致原图丢失
  finalizeReceiptAfterSave(receiptPath.value)
  showToast(editingTx.value ? '账单已更新' : '记账成功')
  hapticSuccess()
  goBack()
}

// 连续记账：保存当前笔后清空金额与备注，停留在记账页继续录入
async function saveAndContinue() {
  if (hasOperator.value) {
    const res = evaluateExpr(expr.value)
    expr.value = res > 0 ? String(res) : '0'
    return
  }
  const amount = evaluateExpr(expr.value)
  if (amount <= 0) {
    showToast('请输入大于 0 的金额')
    return
  }
  if (!categoryId.value) {
    showToast('请选择一个分类')
    return
  }
  await saveTransaction({
    type: type.value,
    amount,
    categoryId: categoryId.value,
    date: date.value,
    note: note.value,
    tags: formTags.value,
    accountId: accountId.value,
    receiptPath: receiptPath.value
  })
  // 已提交的小票从临时列表移除，避免卸载时误删；更换旧图时清理
  finalizeReceiptAfterSave(receiptPath.value)
  showToast('记账成功，可继续记下一笔')
  hapticSuccess()
  note.value = ''
  expr.value = '0'
  // 连续记账清空金额备注，小票保留已保存文件不重复使用
  receiptPath.value = ''
  receiptUrl.value = ''
  originalReceiptPath.value = ''
  isKeypadOpen.value = true
}

async function handleDelete() {
  if (!editingTx.value?.id) return
  isDeleting = true
  await deleteTransaction(editingTx.value.id, true)
  goBack()
}
</script>

<template>
  <div class="flex-1 min-h-0 flex flex-col bg-[#FAF7F2] safe-bottom">
    <!-- 顶部栏 -->
    <div class="flex items-center justify-between px-4 pt-3.5 pb-2.5 border-b border-[#EFE6DA]">
      <button
        class="w-8 h-8 rounded-full bg-[#F2EAE0] text-[#7A6C60] flex items-center justify-center active:scale-95"
        @click="goBack"
        aria-label="返回"
      >
        <ArrowLeft :size="18" />
      </button>

      <div class="inline-flex p-1 rounded-full bg-[#EFE7DC]">
        <button
          class="px-5 py-1 rounded-full text-sm font-semibold transition-all"
          :class="
            type === 'expense'
              ? 'bg-[#FFFDF9] text-[#D95D5D] shadow-xs'
              : 'text-[#8C7E72]'
          "
          @click="switchType('expense')"
        >
          支出
        </button>
        <button
          class="px-5 py-1 rounded-full text-sm font-semibold transition-all"
          :class="
            type === 'income'
              ? 'bg-[#FFFDF9] text-[#529471] shadow-xs'
              : 'text-[#8C7E72]'
          "
          @click="switchType('income')"
        >
          收入
        </button>
      </div>

      <button
        v-if="editingTx"
        class="w-8 h-8 rounded-full bg-[#FDECEC] text-[#D95D5D] flex items-center justify-center active:scale-95"
        @click="handleDelete"
        aria-label="删除"
      >
        <Trash2 :size="16" />
      </button>
      <div v-else class="w-8" />
    </div>

    <!-- 快捷模板栏 -->
    <div
      v-if="!editingTx && templates.length"
      class="shrink-0 px-4 py-3 border-b border-[#EFE6DA]/80 bg-[#F7F1E8]/55 flex items-center gap-2 overflow-x-auto no-scrollbar"
    >
      <span class="inline-flex items-center gap-1 text-[11px] font-medium text-[#9A8B7E] shrink-0">
        <Sparkles :size="12" class="text-[#D97757]" />
        模板
      </span>
      <button
        v-for="tpl in templates"
        :key="tpl.id"
        class="shrink-0 px-3 py-1.5 rounded-full bg-[#FFFDF9] border border-[#EAE0D3] shadow-2xs text-xs text-[#594D43] active:scale-95 transition"
        @click="applyTemplate(tpl)"
      >
        {{ tpl.name }}
        <span class="ml-1 font-semibold text-[#D97757] num-font">¥{{ tpl.amount }}</span>
      </button>
    </div>

    <!-- 分类选择网格 -->
    <div class="px-4 pt-4 pb-3 overflow-y-auto flex-1 min-h-[140px]">
      <div class="grid grid-cols-5 gap-y-3 gap-x-1.5">
        <button
          v-for="cat in currentCategories"
          :key="cat.id"
          class="flex flex-col items-center gap-1.5 py-1 rounded-2xl transition-all active:scale-95"
          :class="
            categoryId === cat.id
              ? 'bg-[#F3E9DC]/90 ring-1.5 ring-[#D97757]/50'
              : 'hover:bg-[#F3ECE2]/60'
          "
          @click="selectCategory(cat.id)"
        >
          <CategoryIcon
            :icon="cat.icon"
            :color="cat.color"
            :bg="cat.bg"
            size="md"
          />
          <span
            class="text-[11px] truncate max-w-[64px]"
            :class="
              categoryId === cat.id
                ? 'font-semibold text-[#3D352E]'
                : 'text-[#7A6C60]'
            "
          >
            {{ cat.name }}
          </span>
        </button>
      </div>
    </div>

    <!-- 未选择分类时的底部轻提示 -->
    <div
      v-if="!isKeypadOpen"
      class="shrink-0 px-4 py-3 border-t border-[#EFE6DA]/80 bg-[#FFFDF9]/85 text-center text-xs text-[#A09183]"
    >
      点击上方分类项目或快捷模板，开始输入金额
    </div>

    <!-- 金额显示 + 日期备注栏 + 内置计算器（点击分类项目或模板后展开） -->
    <Transition name="keypad-slide">
      <div v-if="isKeypadOpen" class="shrink-0">
        <!-- 金额显示 + 日期备注栏 -->
        <div class="bg-[#FFFDF9] border-t border-[#EFE6DA] px-4 pt-3 pb-2.5">
          <div class="flex items-center justify-between mb-2.5 gap-2">
            <div class="flex items-center gap-1.5 min-w-0">
              <button
                type="button"
                class="w-6 h-6 rounded-full bg-[#F5EFE6] text-[#8C7E72] flex items-center justify-center shrink-0 active:scale-95 transition"
                aria-label="收起计算器"
                @click="closeKeypad"
              >
                <ChevronDown :size="15" />
              </button>
              <CategoryIcon
                v-if="selectedCategory"
                :icon="selectedCategory.icon"
                :color="selectedCategory.color"
                :bg="selectedCategory.bg"
                size="sm"
              />
              <span class="text-xs font-medium text-[#5B4F45] truncate">
                {{ selectedCategory?.name || (type === 'expense' ? '支出金额' : '收入金额') }}
              </span>
            </div>
            <div
              class="text-3xl font-bold tracking-tight num-font truncate max-w-[70%]"
              :class="type === 'expense' ? 'text-[#D95D5D]' : 'text-[#529471]'"
            >
              <span class="text-lg mr-0.5 font-semibold">¥</span>{{ expr }}
            </div>
          </div>

          <div class="flex items-center gap-1.5">
            <button
              type="button"
              class="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#FAF5EE] border border-[#EDE3D6] text-xs font-medium text-[#5B4F45] shrink-0 active:scale-95 transition"
              @click="datePickerOpen = true"
            >
              <Calendar :size="13" class="text-[#D97757]" />
              <span class="num-font">{{ dateButtonLabel }}</span>
            </button>

            <input
              ref="noteInputEl"
              v-model="note"
              type="text"
              maxlength="40"
              placeholder="写点备注..."
              class="flex-1 min-w-0 px-3 py-1.5 rounded-xl bg-[#FAF5EE] border border-[#EDE3D6] text-xs text-[#3D352E] placeholder:text-[#B1A396] outline-none focus:border-[#D97757]"
              @focus="isNoteFocused = true"
              @blur="isNoteFocused = false"
              @keyup.enter="dismissNoteKeyboard"
            />

            <!-- 备注聚焦时优先显示收起；平时展示标签 / 小票 / 账户 3 个紧凑工具 -->
            <button
              v-if="isNoteFocused"
              type="button"
              class="px-2.5 py-1.5 rounded-xl bg-[#D97757] text-white text-xs font-semibold shrink-0 active:scale-95"
              @mousedown.prevent="dismissNoteKeyboard"
            >
              收起
            </button>
            <template v-else>
              <button
                type="button"
                class="relative w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 active:scale-95 transition"
                :class="
                  tagsExpanded || formTags.length
                    ? 'bg-[#FCEEE8] border-[#E8B8A6] text-[#D97757]'
                    : 'bg-[#FAF5EE] border-[#EDE3D6] text-[#7A6C60]'
                "
                title="标签"
                @click="tagsExpanded = !tagsExpanded"
              >
                <Hash :size="14" />
                <span
                  v-if="formTags.length"
                  class="absolute -top-1 -right-1 min-w-[14px] h-[14px] px-0.5 rounded-full bg-[#D97757] text-white text-[9px] font-bold flex items-center justify-center num-font"
                >
                  {{ formTags.length }}
                </span>
              </button>

              <div v-if="receiptUrl" class="relative shrink-0">
                <img
                  :src="receiptUrl"
                  class="w-8 h-8 rounded-xl object-cover border border-[#E6DACB] active:scale-95 transition"
                  alt="小票"
                  @click="receiptPreviewOpen = true"
                />
                <button
                  type="button"
                  class="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-[#D95D5D] text-white flex items-center justify-center"
                  title="移除小票"
                  @click.stop="removeReceipt"
                >
                  <X :size="9" />
                </button>
              </div>
              <button
                v-else
                type="button"
                class="w-8 h-8 rounded-xl bg-[#FAF5EE] border border-[#EDE3D6] text-[#7A6C60] flex items-center justify-center shrink-0 active:scale-95 transition"
                title="添加小票"
                :disabled="receiptBusy"
                @click="addReceipt()"
              >
                <Camera :size="14" />
              </button>

              <button
                v-if="accountsEnabled && accounts.length"
                type="button"
                class="h-8 px-2 rounded-xl border text-[11px] font-medium flex items-center gap-1 shrink-0 active:scale-95 transition"
                :class="
                  accountsExpanded || accountId
                    ? 'bg-[#FCEEE8] border-[#E8B8A6] text-[#D97757]'
                    : 'bg-[#FAF5EE] border-[#EDE3D6] text-[#7A6C60]'
                "
                :title="selectedAccountShort ? `账户：${selectedAccountShort}` : '选择账户'"
                @click="accountsExpanded = !accountsExpanded"
              >
                <Wallet :size="13" />
                <span v-if="selectedAccountShort">{{ selectedAccountShort }}</span>
              </button>
            </template>
          </div>

          <!-- 常用备注一键联想：仅输入备注时浮现，平时不占高度 -->
          <div
            v-if="isNoteFocused && noteSuggestions.length"
            class="mt-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar"
          >
            <span class="text-[10px] text-[#A09183] shrink-0">常用备注</span>
            <button
              v-for="s in noteSuggestions"
              :key="s"
              type="button"
              class="shrink-0 px-2.5 py-0.5 rounded-full text-[11px] transition active:scale-95"
              :class="
                note === s
                  ? 'bg-[#D97757] text-white'
                  : 'bg-[#F5EFE6] text-[#6B5D52] hover:bg-[#ECE2D5]'
              "
              @mousedown.prevent
              @click="note = s"
            >
              {{ s }}
            </button>
          </div>

          <!-- 标签胶囊栏：按需展开，编辑带标签账单时自动展开 -->
          <div
            v-if="tagsExpanded"
            class="mt-2 flex items-center gap-1.5 flex-wrap"
          >
            <button
              v-for="t in formTags"
              :key="t"
              type="button"
              class="px-2 py-0.5 rounded-full text-[11px] font-medium bg-[#D97757] text-white inline-flex items-center gap-0.5 active:scale-95 transition"
              title="点击移除"
              @click="removeTag(t)"
            >
              #{{ t }}
              <X :size="10" />
            </button>
            <button
              v-for="t in commonTags"
              :key="t"
              type="button"
              class="px-2 py-0.5 rounded-full text-[11px] bg-[#F5EFE6] text-[#6B5D52] active:scale-95 transition"
              @click="addTag(t)"
            >
              #{{ t }}
            </button>
            <input
              v-if="tagInputOpen"
              ref="tagInputEl"
              v-model="tagInput"
              maxlength="12"
              placeholder="新标签"
              class="w-16 px-1.5 py-0.5 rounded-full bg-[#FFFDF9] border border-[#D97757] text-[11px] outline-none"
              @keyup.enter="addTag(tagInput)"
              @blur="onTagInputBlur"
            />
            <button
              v-else-if="formTags.length < 8"
              type="button"
              class="px-2 py-0.5 rounded-full text-[11px] border border-dashed border-[#C9B9A8] text-[#9A8B7E] active:scale-95 transition"
              @click="openTagInput"
            >
              +自定义
            </button>
          </div>

          <!-- 账户选择胶囊：按需展开 -->
          <div
            v-if="accountsEnabled && accounts.length && accountsExpanded"
            class="mt-2 flex items-center gap-1.5 overflow-x-auto no-scrollbar"
          >
            <button
              v-for="a in accounts"
              :key="a.id"
              type="button"
              class="shrink-0 px-2 py-0.5 rounded-full text-[11px] transition active:scale-95"
              :class="
                accountId === a.id
                  ? 'bg-[#3D352E] text-white font-medium'
                  : 'bg-[#F5EFE6] text-[#6B5D52]'
              "
              @click="accountId = accountId === a.id ? '' : a.id"
            >
              {{ a.name }}
            </button>
          </div>
        </div>

        <!-- 内置计算器数字键盘（输入备注时自动收起，避免与手机系统输入法抢占屏幕） -->
        <div
          v-show="!isNoteFocused"
          class="bg-[#F5EFE6] p-2.5 grid grid-cols-4 gap-2 select-none"
        >
          <button class="calc-key" @click="pressDigit('7')">7</button>
          <button class="calc-key" @click="pressDigit('8')">8</button>
          <button class="calc-key" @click="pressDigit('9')">9</button>
          <button class="calc-key-fn" @click="pressBackspace" aria-label="退格">
            <Delete :size="20" />
          </button>

          <button class="calc-key" @click="pressDigit('4')">4</button>
          <button class="calc-key" @click="pressDigit('5')">5</button>
          <button class="calc-key" @click="pressDigit('6')">6</button>
          <button class="calc-key-fn text-xl font-medium" @click="pressOperator('+')">+</button>

          <button class="calc-key" @click="pressDigit('1')">1</button>
          <button class="calc-key" @click="pressDigit('2')">2</button>
          <button class="calc-key" @click="pressDigit('3')">3</button>
          <button class="calc-key-fn text-xl font-medium" @click="pressOperator('-')">−</button>

          <button class="calc-key" @click="pressDot">.</button>
          <button class="calc-key" @click="pressDigit('0')">0</button>
          <button class="calc-key-fn text-sm font-medium" @click="pressClear">清空</button>
          <button
            class="h-12 rounded-2xl font-semibold text-white text-base shadow-sm active:scale-95 transition flex items-center justify-center"
            :class="
              hasOperator
                ? 'bg-[#C7923E]'
                : type === 'expense'
                  ? 'bg-[#D97757]'
                  : 'bg-[#529471]'
            "
            @click="pressSubmit"
          >
            {{ hasOperator ? '=' : '完成' }}
          </button>

          <!-- 连续记账：仅新增模式显示，保存后停留在本页继续录入 -->
          <button
            v-if="!editingTx"
            class="col-span-4 h-10 -mt-0.5 rounded-2xl bg-[#FFFDF9] border border-[#E6DACB] text-xs font-semibold text-[#D97757] active:scale-[0.98] transition inline-flex items-center justify-center gap-1.5"
            @click="saveAndContinue"
          >
            <Plus :size="14" />
            保存并再记一笔
          </button>
        </div>
      </div>
    </Transition>

    <DatePickerModal
      :open="datePickerOpen"
      mode="day"
      :model-value="date"
      title="选择记账日期"
      @select="(val) => (date = val)"
      @close="datePickerOpen = false"
    />

    <!-- 小票照片全屏预览 -->
    <Teleport to="body">
      <div
        v-if="receiptPreviewOpen && receiptUrl"
        class="fixed inset-0 z-[75] bg-black/80 flex items-center justify-center p-4"
        @click.self="receiptPreviewOpen = false"
      >
        <img :src="receiptUrl" class="max-w-full max-h-full rounded-2xl object-contain" alt="小票预览" />
        <button
          type="button"
          class="absolute top-5 right-5 w-9 h-9 rounded-full bg-white/20 text-white flex items-center justify-center active:scale-95"
          aria-label="关闭预览"
          @click="receiptPreviewOpen = false"
        >
          <X :size="18" />
        </button>
        <div class="absolute bottom-8 inset-x-0 flex items-center justify-center gap-3">
          <button
            type="button"
            class="px-4 py-2 rounded-full bg-white/20 text-white text-xs font-semibold active:scale-95 disabled:opacity-50"
            :disabled="receiptBusy"
            @click="addReceipt()"
          >
            {{ receiptBusy ? '保存中…' : '替换小票' }}
          </button>
          <button
            type="button"
            class="px-4 py-2 rounded-full bg-[#D95D5D] text-white text-xs font-semibold active:scale-95"
            @click="removeReceipt"
          >
            移除小票
          </button>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.calc-key {
  height: 3.1rem;
  border-radius: 1rem;
  background-color: #fffdf9;
  color: #3b312b;
  font-size: 1.15rem;
  font-weight: 600;
  border: 1px solid #f0e6d9;
  box-shadow: 0 2px 0 #e6dacb;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.08s ease, box-shadow 0.08s ease, background-color 0.08s ease;
}
.calc-key:active {
  transform: translateY(1px) scale(0.97);
  box-shadow: 0 0 0 #e6dacb;
  background-color: #f6efe6;
}

.calc-key-fn {
  height: 3.1rem;
  border-radius: 1rem;
  background-color: #ede4d8;
  color: #5b4f45;
  border: 1px solid #e4d8c8;
  box-shadow: 0 2px 0 #dcd0c0;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.08s ease, box-shadow 0.08s ease, background-color 0.08s ease;
}
.calc-key-fn:active {
  transform: translateY(1px) scale(0.97);
  box-shadow: 0 0 0 #dcd0c0;
  background-color: #e2d6c7;
}

.keypad-slide-enter-active,
.keypad-slide-leave-active {
  transition: transform 0.2s ease, opacity 0.2s ease;
}
.keypad-slide-enter-from,
.keypad-slide-leave-to {
  transform: translateY(18px);
  opacity: 0;
}
</style>