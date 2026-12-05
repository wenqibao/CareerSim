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
const sessionKey = (projectId, sessionMode) => `${projectId}:${sessionMode}`
const preferredSessions = computed(() => {
  const rank = { running: 0, completed: 1, archived: 1, created: 2 }
  const entries = new Map()
  for (const session of data.value?.sessions ?? []) {
    const key = sessionKey(session.project_id, session.mode)
    const existing = entries.get(key)
    if (!existing || rank[session.status] < rank[existing.status]
      || (rank[session.status] === rank[existing.status] && `${session.created_at}/${session.id}` < `${existing.created_at}/${existing.id}`)) {
      entries.set(key, session)
    }
  }
  return entries
})
const duplicateDrafts = computed(() => (data.value?.sessions ?? []).filter(session =>
  session.status === 'created' && preferredSessions.value.get(sessionKey(session.project_id, session.mode))?.id !== session.id,
))
const visibleSessions = computed(() => (data.value?.sessions ?? []).filter(session => !duplicateDrafts.value.includes(session)))
const projectCards = computed(() => (data.value?.projects ?? []).map(project => ({
  ...project,
  existing: preferredSessions.value.get(sessionKey(project.id, mode.value)),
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
  if (preferredSessions.value.has(sessionKey(project.id, mode.value))) return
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
      <p v-if="visibleSessions.length === 0" class="empty-note">暂无实训会话。</p>
      <ul v-else class="business-list">
        <li v-for="session in visibleSessions" :key="session.id">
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
      <details v-if="duplicateDrafts.length" class="ticket-detail">
        <summary>历史重复记录（{{ duplicateDrafts.length }} 条）</summary>
        <ul class="business-list"><li v-for="session in duplicateDrafts" :key="session.id">
          <strong>{{ session.project_name ?? '实训项目' }}</strong>
          <p>{{ trainingModeLabel(session.mode) }} · {{ dateLabel(session.created_at) }} · 请使用已有会话</p>
        </li></ul>
      </details>
    </section>
  </div>
</template>
