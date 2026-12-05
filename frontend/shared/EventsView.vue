<script setup>
import { computed, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { usePortal } from './portal.js'
import { useTrainingSession } from './useTrainingSession.js'
import { useRequest } from './useRequest.js'
import { stateLabel, dateLabel, eventLabel } from './businessLabels.js'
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
const agentRuns = ref(null)
const eventFilter = ref('')
const eventTypes = computed(() => [...new Set((data.value?.events ?? []).map(event => event.type))])
const visibleEvents = computed(() => (data.value?.events ?? []).filter(event => !eventFilter.value || event.type === eventFilter.value))
const showSourceEvent = computed(() => eventId.value && !loading.value && !error.value
  && (!eventFilter.value || !activeEvent.value || activeEvent.value.type === eventFilter.value))

watch(sessionId, id => { reset(); eventFilter.value = ''; if (id) load() }, { immediate: true })
watch(eventTypes, types => {
  if (eventFilter.value && !types.includes(eventFilter.value)) eventFilter.value = ''
})
watch(eventId, () => {
  if (eventFilter.value && activeEvent.value) eventFilter.value = activeEvent.value.type
})
watch([eventPanel, eventId], ([panel, id]) => { if (id && panel) panel.focus() }, { flush: 'post' })

function refreshActivity() {
  load()
  agentRuns.value?.reload()
}
</script>

<template>
  <SessionPicker />
  <section v-if="sessionId" class="work-panel" aria-labelledby="events-title">
    <div class="panel-heading">
      <h2 id="events-title">Agent 与事件时间线</h2>
      <button type="button" class="secondary" :disabled="loading" @click="refreshActivity">刷新</button>
    </div>
    <LoadFeedback :loading="loading" :error="error" @retry="load" />
    <template v-if="data">
      <p v-if="data.mode === 'rule'" class="notice">当前新触发的 Agent 运行使用规则模式。历史记录显示生成时的模式。</p>
      <p v-else-if="data.mode === 'model'" class="notice">当前新触发的 Agent 运行使用大模型模式。历史记录显示生成时的模式。</p>
      <section v-if="showSourceEvent" ref="eventPanel" tabindex="-1" class="notice" aria-labelledby="selected-event-title">
        <h3 id="selected-event-title">来源事件</h3>
        <template v-if="activeEvent">
          <p><strong>{{ eventLabel(activeEvent.type) }}</strong> · {{ stateLabel(activeEvent.status) }} · {{ dateLabel(activeEvent.created_at) }}</p>
          <details v-if="portal.role === 'manager'">
            <summary>审计详情</summary>
            <p>{{ activeEvent.type }} · {{ activeEvent.id }}</p>
          </details>
          <RouterLink v-if="activeEvent.parent_event_id" :to="{ path: '/agents', query: { session: sessionId, event: activeEvent.parent_event_id } }">查看上游事件</RouterLink>
        </template>
        <p v-else>当前会话的时间线中找不到该事件。</p>
        <RouterLink :to="{ path: '/agents', query: { session: sessionId } }">清除定位</RouterLink>
      </section>
      <ul class="agent-list" aria-label="Agent 当前状态">
        <li v-for="agent in data.agents" :key="agent.key"><strong>{{ agent.name }}</strong><p>{{ stateLabel(agent.status) }}</p></li>
      </ul>
      <p v-if="data.events.length === 0">此会话暂无事件。</p>
      <div v-else class="inline-fields event-toolbar">
        <label for="event-type">事件类型</label>
        <select id="event-type" v-model="eventFilter" aria-describedby="event-filter-scope">
          <option value="">全部事件</option>
          <option v-for="type in eventTypes" :key="type" :value="type">{{ eventLabel(type) }}</option>
        </select>
        <small id="event-filter-scope">同时筛选事件时间线和 Agent 运行记录</small>
      </div>
      <ol v-if="visibleEvents.length" class="business-list event-list">
        <li v-for="event in visibleEvents" :key="event.id">
          <strong>{{ eventLabel(event.type) }}</strong>
          <p>{{ stateLabel(event.status) }} · {{ dateLabel(event.created_at) }} · 尝试 {{ event.attempts }} 次</p>
          <p v-if="event.status === 'failed'" class="notice error">{{ portal.role === 'manager' ? event.error || '处理失败' : '处理未完成，请稍后刷新。' }}</p>
        </li>
      </ol>
    </template>
  </section>
  <MentorPanel v-if="sessionId && portal.role === 'student'" :key="'mentor-' + sessionId" :session-id="sessionId" @answered="refreshActivity" />
  <AgentRuns v-if="sessionId" ref="agentRuns" :key="'runs-' + sessionId" :session-id="sessionId" :event-type="eventFilter" />
</template>
