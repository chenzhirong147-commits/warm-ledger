import { createRouter, createWebHashHistory } from 'vue-router'
// 必须在创建路由前执行：清理旧版快捷方式附带的 query 参数
import './utils/legacyShortcut'
import MainShell from './views/MainShell.vue'

// 记账页按需加载，避免拖慢首屏
const TransactionPage = () => import('./views/TransactionPage.vue')

// 使用 hash 路由：静态托管无需服务端回退配置，PWA 离线场景也能正常跳转
export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', name: 'main', component: MainShell },
    { path: '/add', name: 'add', component: TransactionPage },
    { path: '/edit/:id', name: 'edit', component: TransactionPage },
    { path: '/:pathMatch(.*)*', redirect: '/' }
  ]
})