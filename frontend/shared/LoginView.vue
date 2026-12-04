<script setup>
import { computed, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { usePortal } from './portal.js'

const { portal, auth } = usePortal()
const router = useRouter()
const route = useRoute()
const username = ref('')
const password = ref('')
const submitted = ref(false)
const error = ref('')
const wrongPortal = ref(false)
const otherUrl = computed(() => {
  try {
    const url = new URL('/login', portal.otherOrigin)
    return ['https:', 'http:'].includes(url.protocol) ? url : null
  } catch {
    return null
  }
})

async function submit() {
  if (submitted.value) return
  submitted.value = true
  error.value = ''
  wrongPortal.value = false

  try {
    const result = await auth.login(username.value.trim(), password.value)
    if (!result.otherRole) {
      await router.replace('/')
      return
    }

    wrongPortal.value = true
    if (result.revoked && otherUrl.value) {
      const url = new URL(otherUrl.value)
      url.searchParams.set('switched', '1')
      location.replace(url.href)
    }
  } catch (failure) {
    error.value = failure.message
  } finally {
    password.value = ''
    submitted.value = false
  }
}
</script>

<template>
  <main class="login-layout">
    <section class="entry-intro" aria-labelledby="entry-title">
      <div class="brand"><span class="brand-mark" aria-hidden="true">职</span><span>职境智训 <small>CAREERSIM AGENTS</small></span></div>
      <div class="entry-copy">
        <p class="entry-role">{{ portal.name }}</p>
        <h1 id="entry-title">{{ portal.title }}</h1>
        <p>{{ portal.description }}</p>
      </div>
      <ol class="entry-flow" aria-label="实训业务流程">
        <li>工单</li><li>工程实践</li><li>质量验收</li><li>能力评价</li>
      </ol>
    </section>

    <section class="entry-panel" aria-labelledby="login-title">
      <form class="login-form" @submit.prevent="submit">
        <header>
          <h2 id="login-title">账号登录</h2>
          <p>使用你的实训账号进入{{ portal.name }}。</p>
        </header>
        <p v-if="route.query.switched === '1'" class="notice" role="status">已切换到账号对应的工作端，请登录。</p>
        <p v-if="wrongPortal" class="notice" role="status">该账号属于{{ portal.otherName }}。请前往对应工作端登录。</p>
        <p v-if="auth.notice || error" class="notice error" role="alert">{{ error || auth.notice }}</p>
        <label for="username">账号</label>
        <input id="username" v-model="username" autocomplete="username" required :disabled="submitted">
        <label for="password">密码</label>
        <input id="password" v-model="password" type="password" autocomplete="current-password" required :disabled="submitted">
        <button type="submit" class="primary" :disabled="submitted || !username.trim() || !password">
          {{ submitted ? '正在验证…' : '登录' }}
        </button>
        <a v-if="otherUrl" class="switch-link" :href="otherUrl.href">前往{{ portal.otherName }} <span aria-hidden="true">→</span></a>
      </form>
    </section>
  </main>
</template>
