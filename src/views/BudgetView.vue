<script setup>
import { ref, computed, watch, inject } from 'vue'
import { ChevronLeft, ChevronRight, ChevronDown, AlertTriangle, CheckCircle2, Pencil } from 'lucide-vue-next'
import CategoryIcon from '../components/CategoryIcon.vue'
import DatePickerModal from '../components/DatePickerModal.vue'
import { useLedger, showToast } from '../composables/useLedger'
import { formatMoney, formatMonthLabel, getCurrentMonthStr, shiftMonth } from '../utils/format'

const shellResetTicks = inject('shellResetTicks', null)

const {
  transactions,
  expenseCategories,
  totalBudget,
  categoryBudgetMap,
  setTotalBudget,
  setCategoryBudget
} = useLedger()

const selectedMonth = ref(getCurrentMonthStr())
const monthPickerOpen = ref(false)
const editingTotal = ref(false)
const totalInput = ref('')

const editingCatId = ref('')
const catInput = ref('')
const showUnbudgetedCats = ref(false)

if (shellResetTicks?.budgetResetTick) {
  watch(
    shellResetTicks.budgetResetTick,
    () => {
      editingTotal.value = false
      editingCatId.value = ''
      showUnbudgetedCats.value = false
    },
    { flush: 'sync' }
  )
}

const monthExpenseTx = computed(() =>
  transactions.value.filter(
    (tx) => tx.type === 'expense' && tx.date.startsWith(selectedMonth.value)
  )
)

const totalSpent = computed(() =>
  monthExpenseTx.value.reduce((sum, tx) => sum + Number(tx.amount), 0)
)

const totalPercent = computed(() => {
  if (!totalBudget.value) return 0
  return Math.round((totalSpent.value / totalBudget.value) * 100)
})

const totalRemaining = computed(() => totalBudget.value - totalSpent.value)

// 今日安全额度：总预算剩余 ÷ 本月剩余天数（含今天），仅当月且已设总预算时展示
const remainingDaysInMonth = computed(() => {
  if (selectedMonth.value !== getCurrentMonthStr()) return 0
  const [y, m] = selectedMonth.value.split('-').map(Number)
  const daysInMonth = new Date(y, m, 0).getDate()
  return daysInMonth - new Date().getDate() + 1
})

const todaySafeSpend = computed(() => {
  if (!remainingDaysInMonth.value || !totalBudget.value) return null
  return Math.max(0, totalRemaining.value / remainingDaysInMonth.value)
})

const spentByCategory = computed(() => {
  const map = new Map()
  for (const tx of monthExpenseTx.value) {
    map.set(tx.categoryId, (map.get(tx.categoryId) || 0) + Number(tx.amount))
  }
  return map
})

const categoryBudgetRows = computed(() =>
  expenseCategories.value.map((cat) => {
    const budget = categoryBudgetMap.value.get(cat.id) || 0
    const spent = spentByCategory.value.get(cat.id) || 0
    const percent = budget > 0 ? Math.round((spent / budget) * 100) : 0
    return { cat, budget, spent, percent }
  })
)

const budgetedCategoryRows = computed(() =>
  categoryBudgetRows.value.filter((row) => row.budget > 0)
)

const unbudgetedCategoryRows = computed(() =>
  categoryBudgetRows.value.filter((row) => row.budget <= 0)
)

function startEditTotal() {
  totalInput.value = totalBudget.value ? String(totalBudget.value) : ''
  editingTotal.value = true
}

async function saveTotal() {
  const val = Number(totalInput.value)
  if (Number.isNaN(val) || val < 0) {
    showToast('请输入有效的预算金额')
    return
  }
  await setTotalBudget(val)
  editingTotal.value = false
  showToast('月度总预算已更新')
}

function startEditCat(catId, current) {
  editingCatId.value = catId
  catInput.value = current ? String(current) : ''
}

async function saveCatBudget(catId) {
  const val = Number(catInput.value || 0)
  if (Number.isNaN(val) || val < 0) {
    showToast('请输入有效金额')
    return
  }
  await setCategoryBudget(catId, val)
  editingCatId.value = ''
  showToast(val > 0 ? '分类预算已保存' : '已取消该分类预算')
}

function barColor(percent) {
  if (percent > 100) return 'bg-[#D95D5D]'
  if (percent >= 80) return 'bg-[#D69A3A]'
  return 'bg-[#529471]'
}
</script>

<template>
  <div class="px-4 pt-4 pb-6 space-y-4">
    <!-- 顶部栏 -->
    <div class="flex items-center justify-between">
      <div>
        <h1 class="text-lg font-bold text-[#3D352E]">预算规划</h1>
        <p class="text-[11px] text-[#9A8B7E]">合理控制花销，超支提前提醒</p>
      </div>

      <div class="inline-flex items-center gap-1 bg-[#FFFDF9] border border-[#EDE4D8] rounded-full px-1.5 py-1">
        <button
          class="w-6 h-6 rounded-full flex items-center justify-center text-[#7A6C60]"
          @click="selectedMonth = shiftMonth(selectedMonth, -1)"
        >
          <ChevronLeft :size="15" />
        </button>
        <button
          class="inline-flex items-center gap-0.5 text-xs font-semibold text-[#3D352E] px-1 num-font"
          @click="monthPickerOpen = true"
        >
          <span>{{ formatMonthLabel(selectedMonth) }}</span>
          <ChevronDown :size="13" class="text-[#9A8B7E]" />
        </button>
        <button
          class="w-6 h-6 rounded-full flex items-center justify-center text-[#7A6C60]"
          @click="selectedMonth = shiftMonth(selectedMonth, 1)"
        >
          <ChevronRight :size="15" />
        </button>
      </div>
    </div>

    <!-- 月度总预算卡片 -->
    <div class="journal-card rounded-[24px] p-4 space-y-3">
      <div class="flex items-center justify-between">
        <span class="text-sm font-bold text-[#3D352E]">月度总预算</span>
        <button
          v-if="!editingTotal"
          class="inline-flex items-center gap-1 text-xs font-medium text-[#D97757]"
          @click="startEditTotal"
        >
          <Pencil :size="12" />
          {{ totalBudget > 0 ? '修改' : '立即设置' }}
        </button>
      </div>

      <div v-if="editingTotal" class="flex items-center gap-2">
        <input
          v-model="totalInput"
          type="number"
          inputmode="decimal"
          placeholder="输入月度总预算（元）"
          class="flex-1 min-w-0 px-3 py-2 rounded-xl bg-[#FAF5EE] border border-[#E6DACB] text-sm num-font outline-none focus:border-[#D97757]"
        />
        <button
          type="button"
          class="px-3.5 py-2 rounded-xl bg-[#D97757] text-white text-xs font-semibold shrink-0 whitespace-nowrap active:scale-95 transition"
          @click="saveTotal"
        >
          保存
        </button>
        <button
          type="button"
          class="px-3 py-2 rounded-xl bg-[#F3ECE2] text-[#7A6C60] text-xs font-medium shrink-0 whitespace-nowrap active:scale-95 transition"
          @click="editingTotal = false"
        >
          取消
        </button>
      </div>

      <template v-else-if="totalBudget > 0">
        <div class="flex items-end justify-between">
          <div>
            <div class="text-xs text-[#8C7E72]">
              {{ totalRemaining >= 0 ? '本月剩余可用' : '本月已超支' }}
            </div>
            <div
              class="text-2xl font-bold num-font mt-0.5"
              :class="totalRemaining >= 0 ? 'text-[#3D352E]' : 'text-[#D95D5D]'"
            >
              ¥{{ formatMoney(Math.abs(totalRemaining)) }}
            </div>
          </div>
          <div class="text-right text-xs text-[#8C7E72] num-font">
            <div>预算 ¥{{ formatMoney(totalBudget) }}</div>
            <div class="mt-0.5">已支 ¥{{ formatMoney(totalSpent) }}</div>
          </div>
        </div>

        <div class="h-2.5 w-full rounded-full bg-[#F3ECE2] overflow-hidden">
          <div
            class="h-full rounded-full transition-all duration-300"
            :class="barColor(totalPercent)"
            :style="{ width: `${Math.min(totalPercent, 100)}%` }"
          />
        </div>

        <!-- 今日安全额度（仅当月展示） -->
        <div
          v-if="todaySafeSpend !== null"
          class="flex items-center justify-between text-xs num-font"
        >
          <span class="text-[#8C7E72]">
            今日还可花 <b class="text-[#D97757] font-bold">¥{{ formatMoney(todaySafeSpend) }}</b>
          </span>
          <span class="text-[#9A8B7E]">本月剩余 {{ remainingDaysInMonth }} 天</span>
        </div>

        <div class="flex items-center justify-between text-xs">
          <span
            v-if="totalPercent > 100"
            class="inline-flex items-center gap-1 text-[#D95D5D] font-medium"
          >
            <AlertTriangle :size="14" />
            已超出总预算 {{ totalPercent - 100 }}%
          </span>
          <span
            v-else-if="totalPercent >= 80"
            class="inline-flex items-center gap-1 text-[#B97F24] font-medium"
          >
            <AlertTriangle :size="14" />
            预算已消耗 {{ totalPercent }}%，注意控制花销
          </span>
          <span
            v-else
            class="inline-flex items-center gap-1 text-[#529471] font-medium"
          >
            <CheckCircle2 :size="14" />
            预算健康，已用 {{ totalPercent }}%
          </span>
          <span class="text-[#9A8B7E] num-font">{{ totalPercent }}%</span>
        </div>
      </template>

      <div v-else class="py-3 text-center text-xs text-[#9A8B7E]">
        尚未设置月度总预算，点击右上角「立即设置」开启支出预警
      </div>
    </div>

    <!-- 分类预算列表（优先展示已设预算；未设分类默认收起） -->
    <div class="journal-card rounded-[24px] p-4 space-y-3.5">
      <div class="flex items-center justify-between gap-2">
        <h2 class="text-sm font-bold text-[#3D352E]">分类预算</h2>
        <button
          v-if="unbudgetedCategoryRows.length > 0"
          type="button"
          class="text-[11px] font-semibold text-[#D97757] px-2.5 py-1 rounded-full bg-[#FCEEE8] active:scale-95 transition shrink-0 whitespace-nowrap"
          @click="showUnbudgetedCats = !showUnbudgetedCats"
        >
          {{ showUnbudgetedCats ? '收起未设分类' : `+ 添加分类预算 (${unbudgetedCategoryRows.length})` }}
        </button>
      </div>

      <!-- 已设预算的分类 -->
      <div v-if="budgetedCategoryRows.length > 0" class="space-y-3.5">
        <div
          v-for="row in budgetedCategoryRows"
          :key="row.cat.id"
          class="space-y-2 pb-3 border-b border-[#F4ECE1] last:border-b-0 last:pb-0"
        >
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0 flex-1">
              <CategoryIcon
                :icon="row.cat.icon"
                :color="row.cat.color"
                :bg="row.cat.bg"
                size="sm"
              />
              <div class="min-w-0">
                <div class="text-xs font-semibold text-[#3D352E] truncate">{{ row.cat.name }}</div>
                <div class="text-[11px] text-[#9A8B7E] num-font">
                  本月已支 ¥{{ formatMoney(row.spent) }}
                </div>
              </div>
            </div>

            <div v-if="editingCatId === row.cat.id" class="flex items-center gap-1.5 shrink-0">
              <input
                v-model="catInput"
                type="number"
                inputmode="decimal"
                placeholder="0为取消"
                class="w-20 min-w-0 px-2.5 py-1 rounded-xl bg-[#FAF5EE] border border-[#D97757] text-xs num-font outline-none"
              />
              <button
                type="button"
                class="px-2.5 py-1 rounded-xl bg-[#D97757] text-white text-xs font-medium shrink-0 whitespace-nowrap"
                @click="saveCatBudget(row.cat.id)"
              >
                确定
              </button>
              <button
                type="button"
                class="px-2 py-1 rounded-xl bg-[#F3ECE2] text-[#7A6C60] text-xs shrink-0 whitespace-nowrap"
                @click="editingCatId = ''"
              >
                取消
              </button>
            </div>

            <button
              v-else
              type="button"
              class="text-right shrink-0"
              @click="startEditCat(row.cat.id, row.budget)"
            >
              <div
                class="text-xs font-semibold num-font"
                :class="row.percent > 100 ? 'text-[#D95D5D]' : 'text-[#3D352E]'"
              >
                预算 ¥{{ formatMoney(row.budget) }}
              </div>
              <div
                class="text-[10px] num-font"
                :class="
                  row.percent > 100
                    ? 'text-[#D95D5D]'
                    : row.percent >= 80
                      ? 'text-[#B97F24]'
                      : 'text-[#8C7E72]'
                "
              >
                {{ row.percent > 100 ? `超支 ¥${formatMoney(row.spent - row.budget)}` : `已用 ${row.percent}%` }}
              </div>
            </button>
          </div>

          <div class="h-1.5 w-full rounded-full bg-[#F3ECE2] overflow-hidden">
            <div
              class="h-full rounded-full transition-all duration-300"
              :class="barColor(row.percent)"
              :style="{ width: `${Math.min(row.percent, 100)}%` }"
            />
          </div>
        </div>
      </div>

      <div v-else class="py-3 text-center text-xs text-[#9A8B7E]">
        暂未设置分类预算，点击右上角「+ 添加分类预算」按分类控制花销
      </div>

      <!-- 展开后的未设预算分类 -->
      <div
        v-if="showUnbudgetedCats && unbudgetedCategoryRows.length > 0"
        class="pt-3 border-t border-dashed border-[#EDE4D8] space-y-2.5"
      >
        <div class="text-[11px] font-medium text-[#9A8B7E]">未设预算分类（点击右侧设定）</div>
        <div
          v-for="row in unbudgetedCategoryRows"
          :key="row.cat.id"
          class="flex items-center justify-between gap-2 py-1"
        >
          <div class="flex items-center gap-2.5 min-w-0 flex-1">
            <CategoryIcon
              :icon="row.cat.icon"
              :color="row.cat.color"
              :bg="row.cat.bg"
              size="sm"
            />
            <div class="min-w-0">
              <div class="text-xs font-semibold text-[#3D352E] truncate">{{ row.cat.name }}</div>
              <div class="text-[11px] text-[#9A8B7E] num-font">
                本月已支 ¥{{ formatMoney(row.spent) }}
              </div>
            </div>
          </div>

          <div v-if="editingCatId === row.cat.id" class="flex items-center gap-1.5 shrink-0">
            <input
              v-model="catInput"
              type="number"
              inputmode="decimal"
              placeholder="输入预算"
              class="w-20 min-w-0 px-2.5 py-1 rounded-xl bg-[#FAF5EE] border border-[#D97757] text-xs num-font outline-none"
            />
            <button
              type="button"
              class="px-2.5 py-1 rounded-xl bg-[#D97757] text-white text-xs font-medium shrink-0 whitespace-nowrap"
              @click="saveCatBudget(row.cat.id)"
            >
              确定
            </button>
            <button
              type="button"
              class="px-2 py-1 rounded-xl bg-[#F3ECE2] text-[#7A6C60] text-xs shrink-0 whitespace-nowrap"
              @click="editingCatId = ''"
            >
              取消
            </button>
          </div>

          <button
            v-else
            type="button"
            class="px-2.5 py-1 rounded-full bg-[#FAF5EE] border border-[#EDE4D8] text-[11px] font-medium text-[#8C7E72] hover:text-[#D97757] shrink-0 whitespace-nowrap active:scale-95 transition"
            @click="startEditCat(row.cat.id, 0)"
          >
            + 设预算
          </button>
        </div>
      </div>
    </div>

    <DatePickerModal
      :open="monthPickerOpen"
      mode="month"
      :model-value="selectedMonth"
      title="选择预算月份"
      @select="(val) => (selectedMonth = val)"
      @close="monthPickerOpen = false"
    />
  </div>
</template>
