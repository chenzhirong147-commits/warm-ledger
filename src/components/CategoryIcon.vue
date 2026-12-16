<script setup>
import { computed } from 'vue'
import { ICON_MAP } from '../constants/icons'

const props = defineProps({
  icon: { type: String, default: 'more' },
  color: { type: String, default: '#D97757' },
  bg: { type: String, default: '#FCEEE8' },
  size: { type: String, default: 'md' }
})

const iconComp = computed(() => ICON_MAP[props.icon] || ICON_MAP.more)

const boxClass = computed(() => {
  if (props.size === 'sm') return 'w-8 h-8 rounded-xl'
  if (props.size === 'lg') return 'w-11 h-11 rounded-2xl'
  return 'w-10 h-10 rounded-2xl'
})

const iconSize = computed(() => {
  if (props.size === 'sm') return 15
  if (props.size === 'lg') return 20
  return 18
})
</script>

<template>
  <div
    class="cat-icon-box inline-flex items-center justify-center shrink-0 transition-transform"
    :class="boxClass"
    :style="{ backgroundColor: bg, color: color, '--cat-color': color }"
  >
    <component :is="iconComp" :size="iconSize" :stroke-width="2" />
  </div>
</template>
