<script setup>
// 轻量手账品牌启动封面：与原生 Splash 矢量徽章一脉相承，跟随暖昼/暖夜主题
defineProps({
  leaving: { type: Boolean, default: false }
})
</script>

<template>
  <div
    class="launch-splash fixed inset-0 z-[120] flex flex-col items-center justify-between py-14 px-6"
    :class="{ 'is-leaving': leaving }"
  >
    <div />

    <div class="flex flex-col items-center gap-5">
      <!-- 柔光矢量手账徽章（全分辨率清晰，无位图锯齿与硬方框） -->
      <div class="relative flex items-center justify-center">
        <div
          class="absolute -inset-4 rounded-full bg-[#D97757]/12 blur-xl pointer-events-none"
        />
        <svg
          viewBox="0 0 120 120"
          class="relative w-24 h-24 drop-shadow-[0_14px_28px_rgba(206,99,68,0.28)]"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="splashSquircle" x1="16" y1="8" x2="104" y2="112" gradientUnits="userSpaceOnUse">
              <stop offset="0" stop-color="#F6AD87" />
              <stop offset="0.52" stop-color="#E27A55" />
              <stop offset="1" stop-color="#C3583B" />
            </linearGradient>
            <linearGradient id="splashPaper" x1="34" y1="24" x2="86" y2="96" gradientUnits="userSpaceOnUse">
              <stop offset="0" stop-color="#FFFFFF" />
              <stop offset="1" stop-color="#FCF3EA" />
            </linearGradient>
          </defs>
          <rect x="10" y="10" width="100" height="100" rx="28" fill="url(#splashSquircle)" />
          <g transform="rotate(-4 60 60)">
            <rect x="31" y="25" width="58" height="72" rx="11" fill="#8C3E22" opacity="0.16" />
            <rect x="30" y="23" width="58" height="72" rx="11" fill="url(#splashPaper)" />
            <g fill="#FAF6F0" stroke="#A74E31" stroke-width="2.4">
              <circle cx="45" cy="23.5" r="3.6" />
              <circle cx="59" cy="23.5" r="3.6" />
              <circle cx="73" cy="23.5" r="3.6" />
            </g>
            <circle cx="59" cy="49" r="16.5" fill="#DF7854" />
            <g
              fill="none"
              stroke="#FFFDF9"
              stroke-width="3.6"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M51.5 39.5 L59 46.2 L66.5 39.5" />
              <path d="M59 46.2 V57.5" />
              <path d="M52.2 50.2 H65.8" />
              <path d="M52.2 54.6 H65.8" />
            </g>
            <rect x="42" y="73" width="34" height="4.2" rx="2.1" fill="#EED7C4" />
            <rect x="42" y="81" width="22" height="3.8" rx="1.9" fill="#F6E9DC" />
          </g>
        </svg>
      </div>

      <div class="text-center space-y-2">
        <div class="flex items-center justify-center gap-2">
          <h1 class="text-[22px] font-bold tracking-[0.18em] text-[#3D352E] pl-[0.18em]">暖账</h1>
        </div>
        <p class="text-xs tracking-wide text-[#9A8B7E]">把每一笔日常，记成温柔时光</p>
      </div>
    </div>

    <div class="text-[11px] text-[#B1A396] tracking-wider">
      本地离线 · 纯净无广告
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
