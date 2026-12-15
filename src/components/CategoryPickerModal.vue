<script setup>
import { computed } from 'vue'
import { X, Check } from 'lucide-vue-next'
import CategoryIcon from './CategoryIcon.vue'
import { useBackClose } from '../composables/useBackClose'

const props = defineProps({
  open: { type: Boolean, default: false },
  categories: { type: Array, default: () => [] },
  modelValue: { type: String, default: '' },
  title: { type: String, default: '选择分类' }
})

const emit = defineEmits(['close', 'select'])

// 原生 App 内打开时，系统返回键优先关闭本弹层
useBackClose(
  computed(() => props.open),
  () => emit('close')
)

function handlePick(id) {
  emit('select', id)
  emit('close')
}
</script>

<template>
  <Teleport to="body">
    <Transition name="fade">
      <div
        v-if="open"
        class="fixed inset-0 z-[65] flex items-end sm:items-center justify-center bg-[#2E251F]/40 backdrop-blur-[2px] p-0 sm:p-4"
        @click.self="emit('close')"
      >
        <div
          class="w-full max-w-[430px] bg-[#FAF7F2] rounded-t-[28px] sm:rounded-[28px] shadow-2xl overflow-hidden max-h-[75dvh] flex flex-col safe-bottom"
        >
          <div class="flex items-center justify-between px-4 py-3.5 border-b border-[#EFE6DA]">
            <h3 class="text-sm font-bold text-[#3D352E]">{{ title }}</h3>
            <button
              class="w-7 h-7 rounded-full bg-[#F2EAE0] text-[#7A6C60] flex items-center justify-center active:scale-95"
              @click="emit('close')"
              aria-label="关闭"
            >
              <X :size="16" />
            </button>
          </div>

          <div class="p-4 overflow-y-auto grid grid-cols-4 gap-2.5">
            <button
              v-for="cat in categories"
              :key="cat.id"
              class="relative flex flex-col items-center gap-1.5 py-2.5 px-1 rounded-2xl transition active:scale-95 border"
              :class="
                modelValue === cat.id
                  ? 'bg-[#FFFDF9] border-[#D97757] shadow-xs'
                  : 'bg-[#FFFDF9]/70 border-[#EFE6DA] hover:bg-[#FFFDF9]'
              "
              @click="handlePick(cat.id)"
            >
              <span
                v-if="modelValue === cat.id"
                class="absolute top-1.5 right-1.5 w-4 h-4 rounded-full bg-[#D97757] text-white flex items-center justify-center"
              >
                <Check :size="10" :stroke-width="3" />
              </span>
              <CategoryIcon
                :icon="cat.icon"
                :color="cat.color"
                :bg="cat.bg"
                size="md"
              />
              <span
                class="text-[11px] truncate max-w-[72px]"
                :class="
                  modelValue === cat.id
                    ? 'font-semibold text-[#D97757]'
                    : 'text-[#5B4F45]'
                "
              >
                {{ cat.name }}
              </span>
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
