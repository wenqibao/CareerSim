<script setup>
import { ref } from 'vue'
import { RouterLink, RouterView, useRoute } from 'vue-router'
import { usePortal } from './portal.js'

const { portal, auth } = usePortal()
const route = useRoute()
const exiting = ref(false)

async function exit() {
  exiting.value = true
  await auth.logout()
  exiting.value = false
}
</script>

<template>
  <div class="workspace-layout">
    <a class="skip-link" href="#main-content">跳到主要内容</a>
    <aside class="workspace-sidebar">
      <RouterLink class="brand" to="/"><span class="brand-mark" aria-hidden="true">职</span><span>职境智训 <small>{{ portal.name }}</small></span></RouterLink>
      <nav aria-label="工作端导航">
        <RouterLink v-for="page in portal.pages" :key="page.path" :to="{ path: page.path, query: { session: route.query.session } }">{{ page.title }}</RouterLink>
      </nav>
    </aside>
    <div class="workspace-main">
      <header class="topbar">
        <span>{{ portal.title }}</span>
        <div><span>{{ auth.user?.display_name || auth.user?.username }}</span><button type="button" :disabled="exiting" @click="exit">退出登录</button></div>
      </header>
      <main id="main-content" tabindex="-1">
        <h1>{{ route.meta.title }}</h1>
        <RouterView />
      </main>
    </div>
  </div>
</template>
