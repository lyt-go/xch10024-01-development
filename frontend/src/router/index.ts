import { createRouter, createWebHistory } from 'vue-router'

import Overview from '@/views/Overview.vue'
import ShiftView from '@/views/ShiftView.vue'
import WorkbenchView from '@/views/WorkbenchView.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'overview', component: Overview },
    { path: '/shift', name: 'shift', component: ShiftView },
    { path: '/:moduleKey', name: 'module', component: WorkbenchView, props: true },
  ],
})

export default router
