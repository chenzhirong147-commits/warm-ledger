<script setup>
// 轻量手账品牌启动封面：与原生 Splash 背景色一致，跟随暖昼/暖夜主题
defineProps({
  leaving: { type: Boolean, default: false }
})

// 通过运行时绑定引用 public/ 下图标，避免 Vite 当成相对模块静态解析报错
const logoSrc = './pwa-192x192.png?v=3'
</script>

<template>
  <div
    class="launch-splash fixed inset-0 z-[120] flex flex-col items-center justify-center gap-4"
    :class="{ 'is-leaving': leaving }"
  >
    <img
      :src="logoSrc"
      alt="暖账"
      class="w-20 h-20 rounded-[24px] shadow-[0_14px_30px_-10px_rgba(214,110,79,0.45)]"
    />
    <div class="text-center space-y-1.5">
      <h1 class="text-xl font-bold tracking-[0.12em] text-[#3D352E]">暖账</h1>
      <p class="text-xs text-[#9A8B7E]">把每一笔日常，记成温柔时光</p>
    </div>
  </div>
</template>

<style scoped>
.launch-splash {
  background-color: var(--bg-cream, #faf6f0);
  transition: opacity 0.28s ease;
}
.launch-splash.is-leaving {
  opacity: 0;
  pointer-events: none;
}
</style>