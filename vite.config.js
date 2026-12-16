import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

export default defineConfig({
  base: './',
  define: {
    // CI 通过环境变量注入构建版本（如 1.0.0+42），本地默认取 package.json version
    __APP_WEB_VERSION__: JSON.stringify(process.env.APP_WEB_VERSION || pkg.version || '1.0.0'),
    __APP_BUILD_TIME__: JSON.stringify(new Date().toISOString())
  },
  plugins: [
    vue(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'icon-maskable.svg', 'pwa-192x192.png', 'pwa-512x512.png', 'pwa-maskable-512x512.png'],
      manifest: {
        name: '暖账 · 温暖手账记账本',
        short_name: '暖账',
        description: '本地离线可用、温暖手账风格的个人记账 H5 应用',
        theme_color: '#FAF6F0',
        background_color: '#FAF6F0',
        display: 'standalone',
        orientation: 'portrait',
        start_url: './',
        scope: './',
        icons: [
          {
            src: 'pwa-192x192.png?v=3',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: 'pwa-512x512.png?v=3',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any'
          },
          {
            src: 'pwa-maskable-512x512.png?v=3',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable'
          }
        ],
        shortcuts: [
          {
            name: '记一笔',
            short_name: '记一笔',
            description: '快速打开暖账记一笔收支',
            url: './#/add',
            icons: [{ src: 'pwa-192x192.png?v=3', sizes: '192x192', type: 'image/png' }]
          },
          {
            name: '收支统计',
            short_name: '统计',
            description: '查看月度/年度收支趋势与分类占比',
            url: './#/?tab=stats',
            icons: [{ src: 'pwa-192x192.png?v=3', sizes: '192x192', type: 'image/png' }]
          },
          {
            name: '预算规划',
            short_name: '预算',
            description: '查看本月总预算与分类预算进度',
            url: './#/?tab=budget',
            icons: [{ src: 'pwa-192x192.png?v=3', sizes: '192x192', type: 'image/png' }]
          }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}']
      }
    })
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/echarts') || id.includes('node_modules/zrender')) {
            return 'echarts'
          }
          if (id.includes('node_modules/dexie')) {
            return 'dexie'
          }
          if (id.includes('node_modules/xlsx')) {
            return 'xlsx'
          }
        }
      }
    }
  },
  server: {
    port: 5173
  }
})
