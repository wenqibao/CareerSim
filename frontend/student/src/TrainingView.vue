<script setup>
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { usePortal } from '../../shared/portal.js'
import { useRequest } from '../../shared/useRequest.js'
import { dateLabel, projectDomainLabel, stateLabel, trainingModeLabel } from '../../shared/businessLabels.js'
import LoadFeedback from '../../shared/LoadFeedback.vue'
import WorkspaceIcon from '../../shared/WorkspaceIcon.vue'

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
const existingByProject = computed(() => {
  const rank = { running: 0, created: 1, completed: 2, archived: 2 }
  const entries = new Map()
  for (const session of data.value?.sessions ?? []) {
    if (session.mode !== mode.value) continue
    const existing = entries.get(session.project_id)
    if (!existing || rank[session.status] < rank[existing.status]) entries.set(session.project_id, session)
  }
  return entries
})
const projectCards = computed(() => (data.value?.projects ?? []).map(project => ({
  ...project,
  existing: existingByProject.value.get(project.id),
})))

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
    if (failure.code === 'SESSION_ALREADY_EXISTS') await load()
  } finally {
    action.value = ''
  }
}

function create(project) {
  if (existingByProject.value.has(project.id)) return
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
  <LoadFeedback :loading="loading" :error="error" @retry="load" />
  <p v-if="actionError" class="notice error" role="alert">{{ actionError }}</p>
  <p v-else-if="feedback" class="notice" role="status">{{ feedback }}</p>
  <div v-if="data" class="training-directory">
    <section aria-labelledby="projects-title">
      <div class="panel-heading directory-heading">
        <h2 id="projects-title">可用项目</h2>
        <div class="inline-fields"><label for="training-mode">实训模式</label>
          <select id="training-mode" v-model="mode"><option value="training">训练</option><option value="assessment">考核</option></select>
        </div>
      </div>
      <p v-if="data.projects.length === 0" class="empty-note">暂无可用项目。</p>
      <ul v-else class="catalog-grid">
        <li v-for="project in projectCards" :key="project.id" class="work-panel catalog-card">
          <div class="row-heading">
            <span class="icon-tile"><WorkspaceIcon name="folder" /></span>
            <span class="badge">{{ projectDomainLabel(project.domain) }}</span>
          </div>
          <h3>{{ project.name }}</h3>
          <p>{{ project.description }}</p>
          <div class="catalog-card-footer">
            <span v-if="project.existing">{{ stateLabel(project.existing.status) }}</span>
            <span v-else-if="project.template_count != null">{{ project.template_count }} 项任务</span>
            <button v-if="!project.existing" type="button" class="primary" :aria-label="'创建实训：' + project.name" :disabled="Boolean(action)" @click="create(project)">
              {{ action === project.id ? '正在创建…' : '创建实训' }}
            </button>
            <button v-else-if="project.existing.status === 'created'" type="button" class="primary" :disabled="Boolean(action)" @click="start(project.existing)">开始实训</button>
            <RouterLink v-else-if="project.existing.status === 'running'" class="action-link" :to="{ path: '/tickets', query: { session: project.existing.id } }">继续实训</RouterLink>
            <RouterLink v-else class="action-link" :to="{ path: '/growth', query: { session: project.existing.id } }">查看结项报告</RouterLink>
          </div>
        </li>
      </ul>
    </section>
    <section class="work-panel" aria-labelledby="my-sessions-title">
      <h2 id="my-sessions-title">我的实训会话</h2>
      <p v-if="data.sessions.length === 0" class="empty-note">暂无实训会话。</p>
      <ul v-else class="business-list">
        <li v-for="session in data.sessions" :key="session.id">
          <div class="row-heading">
            <strong>{{ session.project_name ?? data.projects.find(project => project.id === session.project_id)?.name ?? '实训项目' }}</strong>
            <span class="badge">{{ stateLabel(session.status) }}</span>
          </div>
          <p>{{ trainingModeLabel(session.mode) }} · {{ dateLabel(session.created_at) }}</p>
          <button v-if="session.status === 'created'" type="button" class="secondary" :disabled="Boolean(action)" @click="start(session)">
            {{ action === session.id ? '正在启动…' : '开始实训' }}
          </button>
          <div v-else class="action-row"><RouterLink class="action-link" :to="{ path: '/tickets', query: { session: session.id } }">查看工单</RouterLink></div>
        </li>
      </ul>
    </section>
  </div>
</template>
