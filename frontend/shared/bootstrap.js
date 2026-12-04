import { createApp, h, watch } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory, RouterView } from 'vue-router'
import { createAuthStore } from './auth.js'
import { portalKey } from './portal.js'
import LoginView from './LoginView.vue'
import PortalShell from './PortalShell.vue'
import PendingView from './PendingView.vue'
import './theme.css'

export async function mountPortal(portal) {
  const pinia = createPinia()
  const auth = createAuthStore(portal.role)(pinia)
  const router = createRouter({
    history: createWebHistory(),
    routes: [
      { path: '/login', component: LoginView, meta: { title: '账号登录' } },
      {
        path: '/',
        component: PortalShell,
        meta: { protected: true },
        children: portal.pages.map(page => ({
          path: page.path === '/' ? '' : page.path.slice(1),
          component: page.component ?? PendingView,
          props: page.component ? false : { summary: page.summary },
          meta: { title: page.title, summary: page.summary },
        })),
      },
      { path: '/:pathMatch(.*)*', redirect: '/' },
    ],
  })

  const restored = auth.restore()
  router.beforeEach(async to => {
    await restored
    if (to.meta.protected && !auth.signedIn) return '/login'
    if (to.path === '/login' && auth.signedIn) return '/'
  })
  router.afterEach(to => {
    document.title = to.meta.title + ' · 职境智训 ' + portal.name
  })

  watch(() => auth.signedIn, signedIn => {
    if (!signedIn && router.currentRoute.value.meta.protected) router.replace('/login')
  })

  const app = createApp({ render: () => h(RouterView) })
  app.provide(portalKey, { portal, auth })
  app.use(pinia).use(router).mount('#app')
}
