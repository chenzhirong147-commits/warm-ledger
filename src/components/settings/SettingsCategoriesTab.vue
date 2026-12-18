<script setup>
import { ref, computed, watch, onBeforeUnmount } from 'vue'
import { Plus, GripVertical, ArrowUp, ArrowDown, ArrowUpDown, Trash2, Pencil } from 'lucide-vue-next'
import CategoryIcon from '../CategoryIcon.vue'
import { ICON_OPTIONS, COLOR_PRESETS } from '../../constants/icons'
import { useLedger, showToast } from '../../composables/useLedger'

const {
  expenseCategories,
  incomeCategories,
  saveCategory,
  reorderCategories,
  deleteCategory
} = useLedger()

const catTab = ref('expense')
const catSortMode = ref(false)
const showCatForm = ref(false)
const catForm = ref({
  id: '',
  name: '',
  type: 'expense',
  icon: 'utensils',
  color: '#D97757',
  bg: '#FCEEE8'
})

const visibleCategories = computed(() =>
  catTab.value === 'expense' ? expenseCategories.value : incomeCategories.value
)

watch(catTab, () => {
  catSortMode.value = false
  clearDragState()
})

async function moveCategoryStep(idx, delta) {
  const nextIdx = idx + delta
  const ordered = [...visibleCategories.value]
  if (nextIdx < 0 || nextIdx >= ordered.length) return
  const [moved] = ordered.splice(idx, 1)
  ordered.splice(nextIdx, 0, moved)
  await reorderCategories(ordered.map((c) => c.id))
}

function openNewCat() {
  catForm.value = {
    id: '',
    name: '',
    type: catTab.value,
    icon: 'utensils',
    color: COLOR_PRESETS[0].color,
    bg: COLOR_PRESETS[0].bg
  }
  showCatForm.value = true
}

function openEditCat(cat) {
  catForm.value = { ...cat }
  showCatForm.value = true
}

async function submitCat() {
  if (!catForm.value.name.trim()) {
    showToast('请输入分类名称')
    return
  }
  await saveCategory(catForm.value)
  showCatForm.value = false
  showToast('分类已保存')
}

async function removeCat(id) {
  try {
    await deleteCategory(id)
    showToast('分类已删除')
  } catch (err) {
    showToast(err.message || '删除失败')
  }
}

// ===== 分类列表拖拽排序（Pointer Events，支持跨屏边缘自动滚动）=====
const catListRef = ref(null)
const dragState = ref(null)
let autoScrollRaf = 0

function stopAutoScroll() {
  if (autoScrollRaf) {
    cancelAnimationFrame(autoScrollRaf)
    autoScrollRaf = 0
  }
}

function updateDragPosition(clientY) {
  const st = dragState.value
  if (!st) return
  st.lastClientY = clientY
  const total = visibleCategories.value.length
  const scrollDelta = st.scrollEl ? st.scrollEl.scrollTop - st.startScrollTop : 0
  const minOffset = -st.startIndex * st.itemHeight
  const maxOffset = (total - 1 - st.startIndex) * st.itemHeight
  const offset = Math.min(maxOffset, Math.max(minOffset, clientY - st.startY + scrollDelta))
  st.offsetY = offset
  st.targetIndex = Math.min(
    total - 1,
    Math.max(0, st.startIndex + Math.round(offset / st.itemHeight))
  )
}

function tickAutoScroll() {
  const st = dragState.value
  if (!st || !st.scrollEl) {
    stopAutoScroll()
    return
  }
  const rect = st.scrollEl.getBoundingClientRect()
  const edge = 64
  let speed = 0
  if (st.lastClientY < rect.top + edge) {
    speed = -Math.ceil(((rect.top + edge - st.lastClientY) / edge) * 10)
  } else if (st.lastClientY > rect.bottom - edge) {
    speed = Math.ceil(((st.lastClientY - (rect.bottom - edge)) / edge) * 10)
  }
  if (speed !== 0) {
    const prevTop = st.scrollEl.scrollTop
    st.scrollEl.scrollTop += speed
    if (st.scrollEl.scrollTop !== prevTop) {
      updateDragPosition(st.lastClientY)
    }
  }
  autoScrollRaf = requestAnimationFrame(tickAutoScroll)
}

function onDragHandleDown(e, idx) {
  const rows = catListRef.value?.children
  if (!rows || !rows.length || !visibleCategories.value[idx]) return
  if (e.pointerType === 'mouse' && e.button !== 0) return
  const itemHeight = rows[0].getBoundingClientRect().height
  if (!itemHeight) return

  const scrollEl = catListRef.value?.closest('main') || null
  dragState.value = {
    pointerId: e.pointerId,
    startIndex: idx,
    targetIndex: idx,
    startY: e.clientY,
    lastClientY: e.clientY,
    startScrollTop: scrollEl ? scrollEl.scrollTop : 0,
    offsetY: 0,
    itemHeight,
    scrollEl
  }
  e.currentTarget.setPointerCapture?.(e.pointerId)
  e.preventDefault()
  stopAutoScroll()
  if (scrollEl) autoScrollRaf = requestAnimationFrame(tickAutoScroll)
}

function onDragHandleMove(e) {
  const st = dragState.value
  if (!st || e.pointerId !== st.pointerId) return
  updateDragPosition(e.clientY)
}

async function onDragHandleUp(e) {
  const st = dragState.value
  if (!st || e.pointerId !== st.pointerId) return
  stopAutoScroll()
  const { startIndex, targetIndex } = st
  dragState.value = null
  if (targetIndex === startIndex) return

  const ordered = [...visibleCategories.value]
  const [moved] = ordered.splice(startIndex, 1)
  ordered.splice(targetIndex, 0, moved)
  await reorderCategories(ordered.map((c) => c.id))
}

function onDragHandleCancel(e) {
  const st = dragState.value
  if (!st || e.pointerId !== st.pointerId) return
  stopAutoScroll()
  dragState.value = null
}

function clearDragState() {
  stopAutoScroll()
  dragState.value = null
}

onBeforeUnmount(clearDragState)

function dragItemStyle(idx) {
  const st = dragState.value
  if (!st) return null
  if (idx === st.startIndex) {
    return { transform: `translateY(${st.offsetY}px)`, transition: 'none' }
  }
  let shift = 0
  if (st.targetIndex > st.startIndex && idx > st.startIndex && idx <= st.targetIndex) {
    shift = -st.itemHeight
  } else if (st.targetIndex < st.startIndex && idx >= st.targetIndex && idx < st.startIndex) {
    shift = st.itemHeight
  }
  return shift ? { transform: `translateY(${shift}px)` } : null
}
</script>

<template>
  <div class="space-y-3">
    <div class="flex items-center justify-between gap-2">
      <div class="inline-flex p-1 rounded-full journal-segment">
        <button
          class="px-3.5 py-1 rounded-full text-xs font-semibold"
          :class="catTab === 'expense' ? 'bg-[#FFFDF9] text-[#D95D5D]' : 'text-[#8C7E72]'"
          @click="catTab = 'expense'"
        >
          支出分类
        </button>
        <button
          class="px-3.5 py-1 rounded-full text-xs font-semibold"
          :class="catTab === 'income' ? 'bg-[#FFFDF9] text-[#529471]' : 'text-[#8C7E72]'"
          @click="catTab = 'income'"
        >
          收入分类
        </button>
      </div>

      <div class="flex items-center gap-1.5 shrink-0">
        <button
          v-if="visibleCategories.length > 1"
          type="button"
          class="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-semibold active:scale-95 transition whitespace-nowrap"
          :class="
            catSortMode
              ? 'bg-[#3D352E] text-[#FFFDF9]'
              : 'bg-[#FFFDF9] border border-[#E6DACB] text-[#6B5D52]'
          "
          @click="catSortMode = !catSortMode; clearDragState()"
        >
          <ArrowUpDown :size="13" />
          {{ catSortMode ? '完成' : '排序' }}
        </button>
        <button
          v-if="!catSortMode"
          type="button"
          class="inline-flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#D97757] text-white text-xs font-semibold active:scale-95 whitespace-nowrap"
          @click="openNewCat"
        >
          <Plus :size="14" />
          新增分类
        </button>
      </div>
    </div>

    <!-- 新增/编辑分类表单 -->
    <div v-if="showCatForm" class="journal-card rounded-[22px] p-4 space-y-3 border-[#E6C5B4]">
      <div class="text-xs font-bold text-[#3D352E]">
        {{ catForm.id ? '编辑分类' : '新建分类' }}
      </div>
      <input
        v-model="catForm.name"
        type="text"
        maxlength="8"
        placeholder="输入分类名称（如：宠物、咖啡）"
        class="w-full px-3 py-2 rounded-xl bg-[#FAF5EE] border border-[#E6DACB] text-xs outline-none focus:border-[#D97757]"
      />

      <div>
        <div class="text-[11px] text-[#8C7E72] mb-1.5">选择徽章配色</div>
        <div class="flex items-center gap-2 flex-wrap">
          <button
            v-for="preset in COLOR_PRESETS"
            :key="preset.color"
            class="w-7 h-7 rounded-full border-2 transition"
            :style="{ backgroundColor: preset.bg, borderColor: catForm.color === preset.color ? preset.color : 'transparent' }"
            @click="catForm.color = preset.color; catForm.bg = preset.bg"
          >
            <span
              class="block w-3 h-3 rounded-full mx-auto"
              :style="{ backgroundColor: preset.color }"
            />
          </button>
        </div>
      </div>

      <div>
        <div class="text-[11px] text-[#8C7E72] mb-1.5">选择图标</div>
        <div class="grid grid-cols-6 gap-1.5">
          <button
            v-for="ic in ICON_OPTIONS"
            :key="ic"
            class="p-0.5 rounded-xl flex items-center justify-center transition"
            :class="catForm.icon === ic ? 'ring-2 ring-[#D97757] bg-[#FAF5EE]' : ''"
            @click="catForm.icon = ic"
          >
            <CategoryIcon :icon="ic" :color="catForm.color" :bg="catForm.bg" size="md" />
          </button>
        </div>
      </div>

      <div class="flex justify-end gap-2 pt-1">
        <button
          class="px-3 py-1.5 rounded-xl bg-[#F3ECE2] text-[#7A6C60] text-xs"
          @click="showCatForm = false"
        >
          取消
        </button>
        <button
          class="px-4 py-1.5 rounded-xl bg-[#D97757] text-white text-xs font-semibold"
          @click="submitCat"
        >
          保存分类
        </button>
      </div>
    </div>

    <!-- 分类列表（默认专注浏览与编辑，防右手误触拖拽；进入「排序」模式后支持 ↑↓ 点按与左侧拖动） -->
    <div class="text-[11px] text-[#9A8B7E] px-1">
      {{
        catSortMode
          ? '点击右侧 ↑ ↓ 按钮或按住左侧手柄拖动排序，完成后点右上角「完成」。'
          : '上下滑动浏览全部分类；需要调整显示顺序时请点右上角「排序」。'
      }}
    </div>
    <div
      ref="catListRef"
      class="journal-card rounded-[22px] divide-y divide-[#F4ECE1] overflow-hidden"
    >
      <div
        v-for="(cat, idx) in visibleCategories"
        :key="cat.id"
        class="flex items-center justify-between px-3.5 h-14 select-none transition-transform duration-150"
        :class="
          dragState && dragState.startIndex === idx
            ? 'relative z-20 bg-[#FFFDF9] rounded-2xl shadow-[0_12px_26px_-14px_rgba(90,60,40,0.45)]'
            : ''
        "
        :style="dragItemStyle(idx)"
      >
        <div class="flex items-center gap-3 min-w-0">
          <button
            v-if="catSortMode"
            type="button"
            class="w-7 h-9 -ml-1 flex items-center justify-center text-[#B9AB9D] touch-none cursor-grab active:cursor-grabbing shrink-0"
            title="按住拖动调整顺序"
            aria-label="按住拖动调整顺序"
            @pointerdown="onDragHandleDown($event, idx)"
            @pointermove="onDragHandleMove"
            @pointerup="onDragHandleUp"
            @pointercancel="onDragHandleCancel"
          >
            <GripVertical :size="17" />
          </button>
          <CategoryIcon :icon="cat.icon" :color="cat.color" :bg="cat.bg" size="lg" />
          <span class="text-[13px] font-semibold text-[#3D352E] truncate">{{ cat.name }}</span>
        </div>

        <div v-if="catSortMode" class="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            :disabled="idx === 0"
            class="w-7 h-7 rounded-lg bg-[#FAF5EE] text-[#6B5D52] flex items-center justify-center active:scale-95 disabled:opacity-30"
            title="上移"
            aria-label="上移"
            @click="moveCategoryStep(idx, -1)"
          >
            <ArrowUp :size="14" />
          </button>
          <button
            type="button"
            :disabled="idx === visibleCategories.length - 1"
            class="w-7 h-7 rounded-lg bg-[#FAF5EE] text-[#6B5D52] flex items-center justify-center active:scale-95 disabled:opacity-30"
            title="下移"
            aria-label="下移"
            @click="moveCategoryStep(idx, 1)"
          >
            <ArrowDown :size="14" />
          </button>
        </div>

        <div v-else class="flex items-center gap-1 shrink-0">
          <button
            type="button"
            class="w-7 h-7 rounded-lg bg-[#FAF5EE] text-[#7A6C60] flex items-center justify-center"
            @click="openEditCat(cat)"
            title="编辑"
          >
            <Pencil :size="13" />
          </button>
          <button
            type="button"
            class="w-7 h-7 rounded-lg bg-[#FDECEC] text-[#D95D5D] flex items-center justify-center"
            @click="removeCat(cat.id)"
            title="删除"
          >
            <Trash2 :size="13" />
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
