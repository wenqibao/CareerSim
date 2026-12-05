<script setup>
import { computed, onMounted, watch } from 'vue'
import { usePortal } from './portal.js'
import { useRequest } from './useRequest.js'
import { useTrainingSession } from './useTrainingSession.js'
import { trainingSessionLabel } from './businessLabels.js'
import LoadFeedback from './LoadFeedback.vue'
import WorkspaceIcon from './WorkspaceIcon.vue'

const props = defineProps({ preferActive: Boolean })
const emit = defineEmits(['ready'])
const { auth, portal } = usePortal()
const { sessionId, chooseSession } = useTrainingSession()
const manager = portal.role === 'manager'
const { data, loading, error, load } = useRequest(async () => {
  if (manager) return auth.api('GET', '/manager/sessions')
  const sessions = await auth.api('GET', '/sessions')
  if (sessions.sessions.every(session => session.project_name)) return sessions
  const catalog = await auth.api('GET', '/projects').catch(() => null)
  const names = new Map((catalog?.projects ?? []).map(project => [project.id, project.name]))
  return { sessions: sessions.sessions.map(session => ({
    ...session,
    project_name: session.project_name ?? names.get(session.project_id),
  })) }
})
const choices = computed(() => data.value?.sessions ?? [])
watch(data, result => {
  if (!result) return
  emit('ready', choices.value)
  if (props.preferActive && !sessionId.value) {
    const active = choices.value.find(session => session.status === 'running')
    if (active) chooseSession(active.id)
  }
})
onMounted(load)
</script>

<template>
  <div class="session-strip">
    <WorkspaceIcon name="layers" />
    <label for="training-session">实训会话</label>
    <select id="training-session" :value="sessionId" :disabled="loading" @change="chooseSession($event.target.value)">
      <option value="">选择会话</option>
      <option v-if="sessionId && !choices.some(item => item.id === sessionId)" :value="sessionId" disabled>当前实训不可用</option>
      <option v-for="item in choices" :key="item.id" :value="item.id">
        {{ trainingSessionLabel(item, manager) }}
      </option>
    </select>
    <LoadFeedback :loading="loading" :error="error" @retry="load" />
    <p v-if="data && choices.length === 0">暂无实训会话。</p>
  </div>
</template>
