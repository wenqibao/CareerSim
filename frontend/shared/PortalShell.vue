<script setup>
import { computed, ref } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { usePortal } from './portal.js'
import WorkspaceIcon from './WorkspaceIcon.vue'

const { portal, auth } = usePortal()
const route = useRoute()
const exiting = ref(false)
const userName = computed(() => auth.user?.display_name || auth.user?.username || portal.name)
const sections = [
  { label: portal.role === 'manager' ? '实训管理' : '实训工作', pages: portal.pages.slice(0, 4) },
  { label: portal.role === 'manager' ? '证据与运营' : '协作与成长', pages: portal.pages.slice(4) },
]

async function exit() {
  exiting.value = true
  try { await auth.logout() } finally { exiting.value = false }
}
</script>

<template>
  <div class="workspace-layout" :data-portal="portal.role">
    <a class="skip-link" href="#main-content">跳到主要内容</a>
    <aside class="workspace-sidebar">
      <RouterLink class="brand" to="/">
        <span class="brand-mark" aria-hidden="true">职</span>
        <span>职境智训 <small>{{ portal.name }}</small></span>
      </RouterLink>
      <nav aria-label="工作端导航">
        <div v-for="section in sections" :key="section.label" class="nav-section">
          <p class="nav-label">{{ section.label }}</p>
          <RouterLink v-for="page in section.pages" :key="page.path" :to="{ path: page.path, query: { session: route.query.session } }">
            <WorkspaceIcon :name="page.icon" />
            <span>{{ page.title }}</span>
          </RouterLink>
        </div>
      </nav>
      <div class="sidebar-account">
        <span class="avatar" aria-hidden="true">{{ userName.slice(0, 1) }}</span>
        <div><strong>{{ userName }}</strong><small>{{ portal.name }}</small></div>
      </div>
    </aside>
    <div class="workspace-main">
      <header class="topbar">
        <span class="topbar-context"><WorkspaceIcon name="layers" />{{ portal.title }}</span>
        <button type="button" class="quiet-button" :disabled="exiting" @click="exit"><WorkspaceIcon name="logout" />退出登录</button>
      </header>
      <main id="main-content" tabindex="-1">
        <header class="page-heading">
          <h1>{{ route.meta.title }}</h1>
          <p v-if="route.meta.summary">{{ route.meta.summary }}</p>
        </header>
        <RouterView />
      </main>
    </div>
  </div>
</template>
