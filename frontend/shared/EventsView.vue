<script setup>
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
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
const route = useRoute()
const { data, error, loading, load, reset } = useRequest(async () => {
  const endpoint = portal.role === 'manager' ? '/manager/events' : sessionPath('/events')
  const params = portal.role === 'manager' ? { session_id: sessionId.value } : undefined
  const [timeline, registry] = await Promise.all([
    auth.api('GET', endpoint, { params }),
    auth.api('GET', sessionPath('/agents')),
  ])
  return { events: timeline.events, agents: registry.agents, mode: registry.model_mode }
})
const eventId = computed(() => typeof route.query.event === 'string' ? route.query.event : '')
const activeEvent = computed(() => data.value?.events.find(event => event.id === eventId.value))
const eventPanel = ref(null)

watch(sessionId, id => { reset(); if (id) load() }, { immediate: true })
watch([eventPanel, eventId], ([panel, id]) => { if (id && panel) panel.focus() }, { flush: 'post' })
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
      <section v-if="eventId && !loading && !error" ref="eventPanel" tabindex="-1" class="notice" aria-labelledby="selected-event-title">
        <h3 id="selected-event-title">来源事件</h3>
        <template v-if="activeEvent">
          <p><strong>{{ activeEvent.type }}</strong> · {{ stateLabel(activeEvent.status) }} · {{ dateLabel(activeEvent.created_at) }}</p>
          <p>事件编号 {{ activeEvent.id }}</p>
          <RouterLink v-if="activeEvent.parent_event_id" :to="{ path: '/agents', query: { session: sessionId, event: activeEvent.parent_event_id } }">查看上游事件</RouterLink>
        </template>
        <p v-else>当前会话的时间线中找不到该事件。</p>
        <RouterLink :to="{ path: '/agents', query: { session: sessionId } }">清除定位</RouterLink>
      </section>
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
