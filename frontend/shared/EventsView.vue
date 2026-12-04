<script setup>
import { watch } from 'vue'
import { usePortal } from './portal.js'
import { useTrainingSession } from './useTrainingSession.js'
import { useRequest } from './useRequest.js'
import { stateLabel, dateLabel } from './businessLabels.js'
import SessionPicker from './SessionPicker.vue'
import LoadFeedback from './LoadFeedback.vue'
import MentorPanel from './MentorPanel.vue'
import AgentRuns from './AgentRuns.vue'

const { auth, portal } = usePortal()
const { sessionId, sessionPath } = useTrainingSession()
const { data, error, loading, load, reset } = useRequest(async () => {
  const endpoint = portal.role === 'manager' ? '/manager/events' : sessionPath('/events')
  const params = portal.role === 'manager' ? { session_id: sessionId.value } : undefined
  const [timeline, registry] = await Promise.all([
    auth.api('GET', endpoint, { params }),
    auth.api('GET', sessionPath('/agents')),
  ])
  return { events: timeline.events, agents: registry.agents, mode: registry.model_mode }
})

watch(sessionId, id => { reset(); if (id) load() }, { immediate: true })
</script>

<template>
  <SessionPicker />
  <section v-if="sessionId" class="work-panel" aria-labelledby="events-title">
    <div class="panel-heading">
      <h2 id="events-title">Agent 与事件时间线</h2>
      <button type="button" class="secondary" :disabled="loading" @click="load">刷新</button>
    </div>
    <LoadFeedback :loading="loading" :error="error" @retry="load" />
    <template v-if="data">
      <p v-if="data.mode === 'rule'" class="notice">规则模式 · 当前运行未使用大模型。</p>
      <ul class="agent-list" aria-label="Agent 当前状态">
        <li v-for="agent in data.agents" :key="agent.key">{{ agent.name }} · {{ stateLabel(agent.status) }}</li>
      </ul>
      <p v-if="data.events.length === 0">此会话暂无事件。</p>
      <ol v-else class="business-list">
        <li v-for="event in data.events" :key="event.id">
          <strong>{{ event.type }}</strong>
          <p>{{ stateLabel(event.status) }} · {{ dateLabel(event.created_at) }} · 尝试 {{ event.attempts }} 次</p>
          <p v-if="event.status === 'failed' && event.error" class="notice error">{{ event.error }}</p>
        </li>
      </ol>
    </template>
  </section>
  <AgentRuns v-if="sessionId && portal.role === 'manager'" :key="sessionId" :session-id="sessionId" />
  <MentorPanel v-else-if="sessionId" :key="sessionId" :session-id="sessionId" @answered="load" />
</template>
