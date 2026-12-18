import { defineConfig } from 'vite'
import { readFileSync } from 'node:fs'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

export default defineConfig({
  base: './',
  define: {
    // CI 通过环境变量注入构建版本（如 1.1.25），本地默认取 package.json version
    __APP_WEB_VERSION__: JSON.stringify(process.env.APP_WEB_VERSION || pkg.version || '1.0.0'),
    __APP_BUILD_TIME__: JSON.stringify(new Date().toISOString())
  },
  plugins: [vue(), tailwindcss()],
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
