<script setup>
import { ref, computed } from 'vue'
import { Plus, Trash2, Sparkles, Bell, ChevronDown, CalendarDays, X } from 'lucide-vue-next'
import CategoryIcon from '../CategoryIcon.vue'
import CategoryPickerModal from '../CategoryPickerModal.vue'
import { useLedger, showToast } from '../../composables/useLedger'
import { useBackClose } from '../../composables/useBackClose'
import { formatMoney } from '../../utils/format'

const {
  expenseCategories,
  incomeCategories,
  categoryMap,
  templates,
  recurringRules,
  saveTemplate,
  deleteTemplate,
  saveRecurringRule,
  deleteRecurringRule
} = useLedger()

const catPickerOpen = ref(false)
const catPickerTarget = ref('rule') // 'rule' | 'tpl'
const dayGridOpen = ref(false)

useBackClose(dayGridOpen, () => {
  dayGridOpen.value = false
})

const showTplForm = ref(false)
const tplForm = ref({
  name: '',
  type: 'expense',
  amount: '',
  categoryId: 'exp_food',
  note: ''
})

const showRuleForm = ref(false)
const ruleForm = ref({
  name: '',
  type: 'expense',
  amount: '',
  categoryId: 'exp_home',
  dayOfMonth: 1,
  note: ''
})

const catPickerList = computed(() => {
  const t = catPickerTarget.value === 'rule' ? ruleForm.value.type : tplForm.value.type
  return t === 'expense' ? expenseCategories.value : incomeCategories.value
})

const catPickerValue = computed(() =>
  catPickerTarget.value === 'rule' ? ruleForm.value.categoryId : tplForm.value.categoryId
)

function openCatPicker(target) {
  catPickerTarget.value = target
  catPickerOpen.value = true
}

function onCatPicked(id) {
  if (catPickerTarget.value === 'rule') {
    ruleForm.value.categoryId = id
  } else {
    tplForm.value.categoryId = id
  }
}

function setRuleType(nextType) {
  ruleForm.value.type = nextType
  ruleForm.value.categoryId =
    (nextType === 'expense' ? expenseCategories.value[0]?.id : incomeCategories.value[0]?.id) || ''
}

function setTplType(nextType) {
  tplForm.value.type = nextType
  tplForm.value.categoryId =
    (nextType === 'expense' ? expenseCategories.value[0]?.id : incomeCategories.value[0]?.id) || ''
}

function openNewTpl() {
  tplForm.value = {
    name: '',
    type: 'expense',
    amount: '',
    categoryId: expenseCategories.value[0]?.id || '',
    note: ''
  }
  showTplForm.value = true
}

async function submitTpl() {
  if (!tplForm.value.name.trim() || Number(tplForm.value.amount) <= 0) {
    showToast('请填写模板名称与大于 0 的金额')
    return
  }
  await saveTemplate(tplForm.value)
  showTplForm.value = false
  showToast('快捷模板已添加')
}

function openNewRule() {
  ruleForm.value = {
    name: '',
    type: 'expense',
    amount: '',
    categoryId: expenseCategories.value[0]?.id || '',
    dayOfMonth: 1,
    note: ''
  }
  showRuleForm.value = true
}

async function submitRule() {
  if (!ruleForm.value.name.trim() || Number(ruleForm.value.amount) <= 0) {
    showToast('请填写周期账单名称与金额')
    return
  }
  await saveRecurringRule(ruleForm.value)
  showRuleForm.value = false
  showToast('周期提醒规则已添加')
}

async function toggleRule(rule) {
  await saveRecurringRule({ ...rule, enabled: !rule.enabled })
  showToast(rule.enabled ? '已暂停提醒' : '已开启提醒')
}
</script>

<template>
  <div class="space-y-4">
    <!-- 周期账单提醒 -->
    <div class="journal-card rounded-[22px] p-4 space-y-3">
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-1.5">
          <Bell :size="15" class="text-[#C7923E]" />
          <h2 class="text-sm font-bold text-[#3D352E]">周期账单提醒</h2>
        </div>
        <button
          class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FCEEE8] text-[#D97757] text-xs font-semibold"
          @click="openNewRule"
        >
          <Plus :size="13" />
          添加规则
        </button>
      </div>
      <p class="text-[11px] text-[#9A8B7E]">
        到期后会在首页弹出“待入账提醒”卡片，由你手动点击确认后再正式入账。
      </p>

      <div v-if="showRuleForm" class="p-3.5 rounded-2xl bg-[#FAF5EE] border border-[#EFE5D8] space-y-2.5">
        <div class="flex items-center justify-between gap-2">
          <div class="inline-flex p-0.5 rounded-full bg-[#EFE7DC]">
            <button
              type="button"
              class="px-3.5 py-1 rounded-full text-xs font-semibold transition"
              :class="
                ruleForm.type === 'expense'
                  ? 'bg-[#FFFDF9] text-[#D95D5D] shadow-2xs'
                  : 'text-[#8C7E72]'
              "
              @click="setRuleType('expense')"
            >
              支出
            </button>
            <button
              type="button"
              class="px-3.5 py-1 rounded-full text-xs font-semibold transition"
              :class="
                ruleForm.type === 'income'
                  ? 'bg-[#FFFDF9] text-[#529471] shadow-2xs'
                  : 'text-[#8C7E72]'
              "
              @click="setRuleType('income')"
            >
              收入
            </button>
          </div>

          <button
            type="button"
            class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs font-medium text-[#5B4F45] active:scale-95 transition"
            @click="dayGridOpen = true"
          >
            <CalendarDays :size="13" class="text-[#D97757]" />
            <span class="num-font">每月 {{ ruleForm.dayOfMonth }} 日</span>
            <ChevronDown :size="12" class="text-[#9A8B7E]" />
          </button>
        </div>

        <div class="grid grid-cols-2 gap-2">
          <input
            v-model="ruleForm.name"
            placeholder="名称（如：房租）"
            class="px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs text-[#3D352E] placeholder:text-[#B1A396] outline-none focus:border-[#D97757]"
          />
          <input
            v-model="ruleForm.amount"
            type="number"
            inputmode="decimal"
            placeholder="金额（元）"
            class="px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs text-[#3D352E] placeholder:text-[#B1A396] outline-none focus:border-[#D97757] num-font"
          />
        </div>

        <button
          type="button"
          class="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] active:bg-[#F5EFE6] transition"
          @click="openCatPicker('rule')"
        >
          <div class="flex items-center gap-2">
            <CategoryIcon
              :icon="categoryMap.get(ruleForm.categoryId)?.icon"
              :color="categoryMap.get(ruleForm.categoryId)?.color"
              :bg="categoryMap.get(ruleForm.categoryId)?.bg"
              size="sm"
            />
            <span class="text-xs font-medium text-[#3D352E]">
              {{ categoryMap.get(ruleForm.categoryId)?.name || '选择分类' }}
            </span>
          </div>
          <ChevronDown :size="14" class="text-[#9A8B7E]" />
        </button>

        <div class="flex justify-end gap-2 pt-0.5">
          <button class="px-3 py-1.5 rounded-xl bg-[#EAE0D3] text-xs text-[#6B5D52]" @click="showRuleForm = false">
            取消
          </button>
          <button class="px-3.5 py-1.5 rounded-xl bg-[#D97757] text-white text-xs font-semibold active:scale-95" @click="submitRule">
            保存规则
          </button>
        </div>
      </div>

      <div v-if="recurringRules.length" class="space-y-2">
        <div
          v-for="rule in recurringRules"
          :key="rule.id"
          class="flex items-center justify-between px-3 py-2.5 rounded-2xl bg-[#FAF5EE]"
        >
          <div class="flex items-center gap-2.5 min-w-0">
            <CategoryIcon
              :icon="categoryMap.get(rule.categoryId)?.icon"
              :color="categoryMap.get(rule.categoryId)?.color"
              :bg="categoryMap.get(rule.categoryId)?.bg"
              size="sm"
            />
            <div class="min-w-0">
              <div class="text-xs font-semibold text-[#3D352E] truncate">{{ rule.name }}</div>
              <div class="text-[11px] text-[#8C7E72] num-font">
                每月 {{ rule.dayOfMonth }} 日 · ¥{{ formatMoney(rule.amount) }}
              </div>
            </div>
          </div>
          <div class="flex items-center gap-1.5">
            <button
              class="px-2 py-1 rounded-full text-[11px] font-medium"
              :class="rule.enabled ? 'bg-[#E9F5EE] text-[#529471]' : 'bg-[#EAE0D3] text-[#8C7E72]'"
              @click="toggleRule(rule)"
            >
              {{ rule.enabled ? '开启中' : '已暂停' }}
            </button>
            <button
              class="w-7 h-7 rounded-lg bg-[#FDECEC] text-[#D95D5D] flex items-center justify-center"
              @click="deleteRecurringRule(rule.id)"
            >
              <Trash2 :size="13" />
            </button>
          </div>
        </div>
      </div>
      <p v-else class="text-center text-xs text-[#9A8B7E] py-2">
        暂未添加周期账单（如房租、话费、会员订阅）
      </p>
    </div>

    <!-- 一键快捷模板 -->
    <div class="journal-card rounded-[22px] p-4 space-y-3">
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-1.5">
          <Sparkles :size="15" class="text-[#D97757]" />
          <h2 class="text-sm font-bold text-[#3D352E]">一键快捷模板</h2>
        </div>
        <button
          class="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#FCEEE8] text-[#D97757] text-xs font-semibold"
          @click="openNewTpl"
        >
          <Plus :size="13" />
          添加模板
        </button>
      </div>

      <div v-if="showTplForm" class="p-3.5 rounded-2xl bg-[#FAF5EE] border border-[#EFE5D8] space-y-2.5">
        <div class="inline-flex p-0.5 rounded-full bg-[#EFE7DC]">
          <button
            type="button"
            class="px-3.5 py-1 rounded-full text-xs font-semibold transition"
            :class="
              tplForm.type === 'expense'
                ? 'bg-[#FFFDF9] text-[#D95D5D] shadow-2xs'
                : 'text-[#8C7E72]'
            "
            @click="setTplType('expense')"
          >
            支出
          </button>
          <button
            type="button"
            class="px-3.5 py-1 rounded-full text-xs font-semibold transition"
            :class="
              tplForm.type === 'income'
                ? 'bg-[#FFFDF9] text-[#529471] shadow-2xs'
                : 'text-[#8C7E72]'
            "
            @click="setTplType('income')"
          >
            收入
          </button>
        </div>

        <div class="grid grid-cols-2 gap-2">
          <input
            v-model="tplForm.name"
            placeholder="模板名（如：早安拿铁）"
            class="px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs text-[#3D352E] placeholder:text-[#B1A396] outline-none focus:border-[#D97757]"
          />
          <input
            v-model="tplForm.amount"
            type="number"
            inputmode="decimal"
            placeholder="金额（元）"
            class="px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] text-xs text-[#3D352E] placeholder:text-[#B1A396] outline-none focus:border-[#D97757] num-font"
          />
        </div>

        <button
          type="button"
          class="w-full flex items-center justify-between px-3 py-2 rounded-xl bg-[#FFFDF9] border border-[#E6DACB] active:bg-[#F5EFE6] transition"
          @click="openCatPicker('tpl')"
        >
          <div class="flex items-center gap-2">
            <CategoryIcon
              :icon="categoryMap.get(tplForm.categoryId)?.icon"
              :color="categoryMap.get(tplForm.categoryId)?.color"
              :bg="categoryMap.get(tplForm.categoryId)?.bg"
              size="sm"
            />
            <span class="text-xs font-medium text-[#3D352E]">
              {{ categoryMap.get(tplForm.categoryId)?.name || '选择分类' }}
            </span>
          </div>
          <ChevronDown :size="14" class="text-[#9A8B7E]" />
        </button>

        <div class="flex justify-end gap-2 pt-0.5">
          <button class="px-3 py-1.5 rounded-xl bg-[#EAE0D3] text-xs text-[#6B5D52]" @click="showTplForm = false">
            取消
          </button>
          <button class="px-3.5 py-1.5 rounded-xl bg-[#D97757] text-white text-xs font-semibold active:scale-95" @click="submitTpl">
            保存模板
          </button>
        </div>
      </div>

      <div v-if="templates.length" class="space-y-2">
        <div
          v-for="tpl in templates"
          :key="tpl.id"
          class="flex items-center justify-between px-3 py-2.5 rounded-2xl bg-[#FAF5EE]"
        >
          <div class="flex items-center gap-2.5">
            <CategoryIcon
              :icon="categoryMap.get(tpl.categoryId)?.icon"
              :color="categoryMap.get(tpl.categoryId)?.color"
              :bg="categoryMap.get(tpl.categoryId)?.bg"
              size="sm"
            />
            <div>
              <div class="text-xs font-semibold text-[#3D352E]">{{ tpl.name }}</div>
              <div class="text-[11px] text-[#8C7E72] num-font">¥{{ formatMoney(tpl.amount) }}</div>
            </div>
          </div>
          <button
            class="w-7 h-7 rounded-lg bg-[#FDECEC] text-[#D95D5D] flex items-center justify-center"
            @click="deleteTemplate(tpl.id)"
          >
            <Trash2 :size="13" />
          </button>
        </div>
      </div>
      <p v-else class="text-center text-xs text-[#9A8B7E] py-2">
        暂无快捷模板，添加后记账页可一键入账
      </p>
    </div>

    <CategoryPickerModal
      :open="catPickerOpen"
      :categories="catPickerList"
      :model-value="catPickerValue"
      title="选择账单分类"
      @select="onCatPicked"
      @close="catPickerOpen = false"
    />

    <!-- 每月几日手账选择弹层 -->
    <Teleport to="body">
      <div
        v-if="dayGridOpen"
        class="fixed inset-0 z-[65] flex items-end sm:items-center justify-center bg-[#2E251F]/40 backdrop-blur-[2px] p-0 sm:p-4"
        @click.self="dayGridOpen = false"
      >
        <div class="w-full max-w-[430px] bg-[#FAF7F2] rounded-t-[28px] sm:rounded-[28px] shadow-2xl overflow-hidden safe-bottom">
          <div class="flex items-center justify-between px-4 py-3.5 border-b border-[#EFE5D8] bg-[#FFFDF9]">
            <h3 class="text-sm font-bold text-[#3D352E]">选择每月提醒日期</h3>
            <button
              class="w-7 h-7 rounded-full bg-[#F2EAE0] text-[#7A6C60] flex items-center justify-center"
              @click="dayGridOpen = false"
            >
              <X :size="16" />
            </button>
          </div>
          <div class="p-4 grid grid-cols-7 gap-1.5">
            <button
              v-for="d in 31"
              :key="d"
              class="h-9 rounded-xl text-xs font-semibold num-font transition active:scale-95"
              :class="
                ruleForm.dayOfMonth === d
                  ? 'bg-[#D97757] text-white shadow-xs'
                  : 'bg-[#FFFDF9] border border-[#EFE6DA] text-[#3D352E]'
              "
              @click="ruleForm.dayOfMonth = d; dayGridOpen = false"
            >
              {{ d }}
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </div>
</template>
