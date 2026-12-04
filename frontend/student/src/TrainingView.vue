<script setup>
import { onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { usePortal } from '../../shared/portal.js'
import { useRequest } from '../../shared/useRequest.js'
import { dateLabel, stateLabel } from '../../shared/businessLabels.js'
import LoadFeedback from '../../shared/LoadFeedback.vue'

const { auth } = usePortal()
const { data, loading, error, load } = useRequest(async () => {
  const [catalog, history] = await Promise.all([
    auth.api('GET', '/projects'), auth.api('GET', '/sessions'),
  ])
  return { projects: catalog.projects, sessions: history.sessions }
})
const mode = ref('training')
const action = ref('')
const feedback = ref('')
const actionError = ref('')

async function changeSession(key, request, message) {
  if (action.value) return
  action.value = key
  feedback.value = ''
  actionError.value = ''
  try {
    await request()
    feedback.value = message
    await load()
  } catch (failure) {
    actionError.value = failure.message
  } finally {
    action.value = ''
  }
}

function create(project) {
  return changeSession(project.id, () => auth.api('POST', '/sessions', {
    data: { project_id: project.id, mode: mode.value },
  }), '实训会话已创建。')
}

function start(session) {
  return changeSession(session.id, () => auth.api('POST', '/sessions/' + encodeURIComponent(session.id) + '/start', { data: {} }),
    '实训已开始，可前往工单中心查看派单。')
}

onMounted(load)
</script>

<template>
  <p class="workspace-summary">选择岗位项目、创建会话并开始实训。</p>
  <LoadFeedback :loading="loading" :error="error" @retry="load" />
  <p v-if="actionError" class="notice error" role="alert">{{ actionError }}</p>
  <p v-else-if="feedback" class="notice" role="status">{{ feedback }}</p>
  <div v-if="data" class="business-grid">
    <section class="work-panel" aria-labelledby="projects-title">
      <h2 id="projects-title">可用项目</h2>
      <label for="training-mode">实训模式</label>
      <select id="training-mode" v-model="mode"><option value="training">训练</option><option value="assessment">考核</option></select>
      <p v-if="data.projects.length === 0">暂无可用项目。</p>
      <ul v-else class="business-list">
        <li v-for="project in data.projects" :key="project.id">
          <strong>{{ project.name }}</strong><p>{{ project.description }}</p>
          <button type="button" class="secondary" :disabled="Boolean(action)" @click="create(project)">
            {{ action === project.id ? '正在创建…' : '创建实训' }}
          </button>
        </li>
      </ul>
    </section>
    <section class="work-panel" aria-labelledby="my-sessions-title">
      <h2 id="my-sessions-title">我的实训会话</h2>
      <p v-if="data.sessions.length === 0">暂无实训会话。</p>
      <ul v-else class="business-list">
        <li v-for="session in data.sessions" :key="session.id">
          <strong>{{ data.projects.find(project => project.id === session.project_id)?.name ?? session.project_id }}</strong>
          <p>{{ session.id }} · {{ stateLabel(session.status) }} · {{ dateLabel(session.created_at) }}</p>
          <button v-if="session.status === 'created'" type="button" class="secondary" :disabled="Boolean(action)" @click="start(session)">
            {{ action === session.id ? '正在启动…' : '开始实训' }}
          </button>
          <RouterLink v-else :to="{ path: '/tickets', query: { session: session.id } }">查看工单</RouterLink>
        </li>
      </ul>
    </section>
  </div>
</template>
