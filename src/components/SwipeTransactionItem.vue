<script>
import { ref } from 'vue'

// 全局保证同一时间最多只有一行处于左滑展开状态
const activeSwipeId = ref(null)
</script>

<script setup>
import { ref as localRef, watch } from 'vue'
import { CopyPlus, Trash2 } from 'lucide-vue-next'
import CategoryIcon from './CategoryIcon.vue'
import { formatMoney } from '../utils/format'

const props = defineProps({
  tx: { type: Object, required: true },
  category: { type: Object, default: null },
  multiSelectMode: { type: Boolean, default: false },
  checked: { type: Boolean, default: false }
})

const emit = defineEmits(['edit', 'duplicate', 'delete', 'tag-click', 'toggle-check'])

const ACTION_WIDTH = 124
const OPEN_THRESHOLD = 36

const offsetX = localRef(0)
const isDragging = localRef(false)

let startX = 0
let startY = 0
let startOffset = 0
let startTime = 0
let lockedAxis = null
let lastSwipeEndTime = 0

// 当其他行展开时，自动收回当前行
watch(activeSwipeId, (id) => {
  if (id !== props.tx.id && offsetX.value !== 0) {
    offsetX.value = 0
  }
})

function onTouchStart(e) {
  if (e.touches.length !== 1) return
  // 如果别的行开着，先关掉它
  if (activeSwipeId.value !== null && activeSwipeId.value !== props.tx.id) {
    activeSwipeId.value = null
  }
  startX = e.touches[0].clientX
  startY = e.touches[0].clientY
  startOffset = offsetX.value
  startTime = Date.now()
  lockedAxis = null
  isDragging.value = true
}

function onTouchMove(e) {
  if (!isDragging.value || e.touches.length !== 1) return
  // 多选模式下禁用左滑，避免与勾选交互冲突
  if (props.multiSelectMode) {
    isDragging.value = false
    offsetX.value = 0
    return
  }
  const dx = e.touches[0].clientX - startX
  const dy = e.touches[0].clientY - startY

  if (!lockedAxis) {
    if (Math.abs(dx) < 5 && Math.abs(dy) < 5) return
    lockedAxis = Math.abs(dx) >= Math.abs(dy) ? 'x' : 'y'
  }

  if (lockedAxis === 'y') return

  // 水平滑动时阻止浏览器默认横滑/返回手势干扰
  if (e.cancelable) e.preventDefault()

  const raw = startOffset + dx
  // 右滑超过 0 阻尼禁止，左滑轻微过拉阻尼
  if (raw > 0) {
    offsetX.value = 0
  } else if (raw < -ACTION_WIDTH) {
    offsetX.value = -ACTION_WIDTH + (raw + ACTION_WIDTH) * 0.2
  } else {
    offsetX.value = raw
  }
}

function finishSwipe() {
  if (!isDragging.value) return
  isDragging.value = false

  // 多选模式下不做左滑判定
  if (props.multiSelectMode) {
    lockedAxis = null
    return
  }

  if (lockedAxis === 'x') {
    lastSwipeEndTime = Date.now()
    const elapsed = Math.max(1, Date.now() - startTime)
    const moved = offsetX.value - startOffset
    const velocity = moved / elapsed // 负值表示向左快速划动

    let shouldOpen = false
    if (startOffset === 0) {
      shouldOpen = offsetX.value <= -OPEN_THRESHOLD || (velocity < -0.25 && moved < -16)
    } else {
      // 原本已展开：向右滑动超过 24px 或快速右划则收回
      shouldOpen = !(moved > 24 || (velocity > 0.25 && moved > 12))
    }

    if (shouldOpen) {
      offsetX.value = -ACTION_WIDTH
      activeSwipeId.value = props.tx.id
    } else {
      offsetX.value = 0
      if (activeSwipeId.value === props.tx.id) activeSwipeId.value = null
    }
  }
  lockedAxis = null
}

function handleMainClick() {
  // 多选模式下点击整行切换勾选状态
  if (props.multiSelectMode) {
    emit('toggle-check', props.tx.id)
    return
  }
  // 刚结束水平滑动时不误触点击编辑
  if (Date.now() - lastSwipeEndTime < 260) return

  if (offsetX.value !== 0) {
    offsetX.value = 0
    if (activeSwipeId.value === props.tx.id) activeSwipeId.value = null
    return
  }
  if (activeSwipeId.value !== null) {
    activeSwipeId.value = null
    return
  }
  emit('edit', props.tx)
}

function handleDuplicate() {
  offsetX.value = 0
  if (activeSwipeId.value === props.tx.id) activeSwipeId.value = null
  emit('duplicate', props.tx)
}

function handleDelete() {
  offsetX.value = 0
  if (activeSwipeId.value === props.tx.id) activeSwipeId.value = null
  emit('delete', props.tx.id)
}
</script>

<template>
  <div class="relative overflow-hidden group select-none">
    <!-- 移动端左滑露出的底部操作按钮 -->
    <div
      class="absolute inset-y-0 right-0 z-0 flex w-[124px]"
      :class="offsetX === 0 && !isDragging ? 'pointer-events-none' : 'pointer-events-auto'"
    >
      <button
        type="button"
        class="flex-1 bg-[#E08A68] text-white text-[11px] font-semibold flex flex-col items-center justify-center gap-0.5 active:brightness-95"
        @click.stop="handleDuplicate"
      >
        <CopyPlus :size="15" />
        <span>再记</span>
      </button>
      <button
        type="button"
        class="flex-1 bg-[#D95D5D] text-white text-[11px] font-semibold flex flex-col items-center justify-center gap-0.5 active:brightness-95"
        @click.stop="handleDelete"
      >
        <Trash2 :size="15" />
        <span>删除</span>
      </button>
    </div>

    <!-- 主内容行 -->
    <div
      class="relative z-10 touch-pan-y bg-[#FFFDF9] flex items-center justify-between gap-3 px-4 py-3 cursor-pointer active:bg-[#FAF5EE]"
      :class="[
        isDragging ? '' : 'transition-transform duration-200 ease-out',
        props.multiSelectMode && props.checked ? 'bg-[#FAF5EE]' : ''
      ]"
      :style="{ transform: `translate3d(${offsetX}px, 0, 0)` }"
      @touchstart.passive="onTouchStart"
      @touchmove="onTouchMove"
      @touchend="finishSwipe"
      @touchcancel="finishSwipe"
      @click="handleMainClick"
    >
      <div class="flex items-center gap-3 min-w-0">
        <!-- 多选勾选框 -->
        <button
          v-if="props.multiSelectMode"
          type="button"
          class="w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition"
          :class="props.checked ? 'bg-[#D97757] border-[#D97757] text-white' : 'bg-[#FAF5EE] border-[#D7C9BA]'"
          @click.stop="emit('toggle-check', props.tx.id)"
        >
          <svg v-if="props.checked" viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
        </button>
        <CategoryIcon
          :icon="category?.icon"
          :color="category?.color"
          :bg="category?.bg"
          size="md"
        />
        <div class="min-w-0">
          <div class="text-sm font-semibold text-[#3D352E] truncate">
            {{ category?.name || '未分类' }}
          </div>
          <div v-if="tx.note" class="text-xs text-[#9A8B7E] truncate mt-0.5">
            {{ tx.note }}
          </div>
          <!-- 标签徽章（点击筛选同标签账单） -->
          <div v-if="(tx.tags || []).length" class="flex items-center gap-1 mt-1 flex-wrap" @click.stop>
            <button
              v-for="t in tx.tags"
              :key="t"
              type="button"
              class="px-1.5 py-0.5 rounded-md bg-[#FCEEE8] text-[#D97757] text-[10px] font-medium active:scale-95 transition"
              title="点击筛选该标签"
              @click="emit('tag-click', t)"
            >
              #{{ t }}
            </button>
          </div>
        </div>
      </div>

      <div class="flex items-center gap-2 shrink-0">
        <!-- 桌面端悬停快捷按钮 -->
        <div
          class="hidden sm:flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity"
          @click.stop
        >
          <button
            type="button"
            class="w-7 h-7 rounded-lg bg-[#FCEEE8] text-[#D97757] flex items-center justify-center hover:bg-[#F8DFD4] active:scale-95 transition"
            title="再记一笔到今天"
            @click="handleDuplicate"
          >
            <CopyPlus :size="14" />
          </button>
          <button
            type="button"
            class="w-7 h-7 rounded-lg bg-[#FDECEC] text-[#D95D5D] flex items-center justify-center hover:bg-[#FAD7D7] active:scale-95 transition"
            title="删除（支持撤销）"
            @click="handleDelete"
          >
            <Trash2 :size="14" />
          </button>
        </div>

        <div
          class="text-sm font-bold num-font"
          :class="tx.type === 'expense' ? 'text-[#D95D5D]' : 'text-[#529471]'"
        >
          {{ tx.type === 'expense' ? '-' : '+' }}¥{{ formatMoney(tx.amount) }}
        </div>
      </div>
    </div>
  </div>
</template>
