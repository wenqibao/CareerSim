<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { usePortal } from './portal.js'
import { useRequest } from './useRequest.js'
import { useTrainingSession } from './useTrainingSession.js'
import { stateLabel } from './businessLabels.js'
import LoadFeedback from './LoadFeedback.vue'
import SessionPicker from './SessionPicker.vue'
import TicketIntervention from './TicketIntervention.vue'

const { auth, portal } = usePortal()
const { sessionId, sessionPath } = useTrainingSession()
const manager = portal.role === 'manager'
const ticketPath = (id, suffix = '') => '/tickets/' + encodeURIComponent(id) + suffix
const { data, loading, error, load, reset } = useRequest(() => manager
  ? auth.api('GET', '/manager/tickets', { params: { session_id: sessionId.value } })
  : auth.api('GET', sessionPath('/tickets')))
const detail = useRequest(id => auth.api('GET', ticketPath(id)))
const detailId = ref('')
const updating = ref('')
const actionError = ref('')
const message = ref('')
const category = ref('all')
const groups = [
  { key: 'all', label: '全部', states: [] },
  { key: 'active', label: '待处理', states: ['pending', 'in_progress'] },
  { key: 'review', label: '验收中', states: ['in_review', 'accepting'] },
  { key: 'rework', label: '返工', states: ['rework'] },
  { key: 'done', label: '已完成', states: ['done', 'archived'] },
]
const columns = computed(() => groups.map(group => ({
  ...group,
  tickets: (data.value?.tickets ?? []).filter(ticket => !group.states.length || group.states.includes(ticket.status)),
})))
const visibleTickets = computed(() => columns.value.find(group => group.key === category.value)?.tickets ?? [])
const parentTicket = computed(() => data.value?.tickets.find(ticket => ticket.id === detail.data.value?.ticket?.parent_ticket_id))

watch(sessionId, id => {
  reset()
  detail.reset()
  detailId.value = ''
  actionError.value = ''
  message.value = ''
  category.value = 'all'
  if (id) load()
}, { immediate: true })

function open(id) {
  detailId.value = id
  detail.reset()
  return detail.load(id)
}

function closeDetail() {
  detailId.value = ''
  detail.reset()
}

function toggleDetail(id) {
  if (detailId.value === id) return closeDetail()
  return open(id)
}

function selectCategory(key) {
  category.value = key
  if (detailId.value && !visibleTickets.value.some(ticket => ticket.id === detailId.value)) closeDetail()
}

async function openParent(id) {
  if (!visibleTickets.value.some(ticket => ticket.id === id)) category.value = 'all'
  await open(id)
  await nextTick()
  if (detailId.value !== id) return
  const heading = document.getElementById(`ticket-detail-title-${id}`)
  heading?.focus({ preventScroll: true })
  heading?.scrollIntoView({ block: 'nearest' })
}

async function showIntervention(ticket) {
  if (detailId.value !== ticket.id || sessionId.value !== ticket.session_id) return
  detail.data.value = { ...detail.data.value, ticket }
  message.value = '工单干预已保存。'
  await load()
}

async function claim(ticket) {
  if (updating.value) return
  const originalSession = sessionId.value
  updating.value = ticket.id
  actionError.value = ''
  message.value = ''
  try {
    await auth.api('POST', ticketPath(ticket.id, '/claim'), { data: {} })
    if (sessionId.value !== originalSession) return
    message.value = '工单已领取。'
    await load()
    if (detailId.value === ticket.id) {
      if (!visibleTickets.value.some(item => item.id === ticket.id)) category.value = 'all'
      await open(ticket.id)
    }
  } catch (failure) {
    if (sessionId.value === originalSession) actionError.value = failure.message
  } finally {
    updating.value = ''
  }
}
</script>

<template>
  <SessionPicker />
  <section v-if="sessionId" class="work-panel" aria-labelledby="tickets-title">
    <div class="panel-heading">
      <h2 id="tickets-title">会话工单</h2><button type="button" class="secondary" :disabled="loading" @click="load">刷新</button>
    </div>
    <LoadFeedback :loading="loading" :error="error" @retry="load" />
    <p v-if="actionError" class="notice error" role="alert">{{ actionError }}</p>
    <p v-else-if="message" class="notice" role="status">{{ message }}</p>
    <div v-if="data?.tickets.length" class="filter-strip" role="group" aria-label="按工单状态筛选">
      <button v-for="group in columns" :key="group.key" type="button" class="filter-button" :aria-pressed="category === group.key" @click="selectCategory(group.key)">
        {{ group.label }} <span>{{ group.tickets.length }}</span>
      </button>
    </div>
    <p v-if="data?.tickets.length === 0" class="empty-note">暂无工单。实训启动后可刷新查看派单结果。</p>
    <p v-else-if="data && !visibleTickets.length" class="empty-note">该状态暂无工单。</p>
    <ul v-else-if="data" class="business-list">
      <li v-for="ticket in visibleTickets" :key="ticket.id">
        <strong>{{ ticket.code }} · {{ ticket.title }}</strong>
        <p>{{ ticket.priority }} · {{ !manager && ticket.status === 'pending' ? '待领取' : stateLabel(ticket.status) }}<template v-if="ticket.type === 'bug'"> · 缺陷修复</template><template v-else-if="ticket.type === 'change'"> · 需求变更</template></p>
        <div class="action-row">
          <button type="button" class="secondary" :aria-expanded="detailId === ticket.id"
            :aria-controls="detailId === ticket.id ? `ticket-detail-${ticket.id}` : undefined" @click="toggleDetail(ticket.id)">
            {{ detailId === ticket.id ? '收起' : '查看' }} {{ ticket.code }} 详情
          </button>
          <button v-if="!manager && ['pending', 'rework'].includes(ticket.status)" type="button" class="secondary"
            :disabled="Boolean(updating)" @click="claim(ticket)">{{ updating === ticket.id ? '正在领取…' : '领取工单' }}</button>
          <RouterLink v-if="!manager && ticket.status === 'in_progress'" :to="{ path: '/workspace', query: { session: sessionId } }">进入工作区</RouterLink>
          <RouterLink v-if="!manager && ticket.status === 'in_progress'" :to="{ path: '/quality', query: { session: sessionId, ticket: ticket.id } }">提交该工单验收</RouterLink>
        </div>
        <section v-if="detailId === ticket.id" :id="`ticket-detail-${ticket.id}`" class="ticket-detail inline-ticket-detail"
          :aria-labelledby="`ticket-detail-title-${ticket.id}`">
          <h3 :id="`ticket-detail-title-${ticket.id}`" tabindex="-1">{{ ticket.code }} 工单详情</h3>
          <LoadFeedback :loading="detail.loading.value" :error="detail.error.value" @retry="open(ticket.id)" />
          <div v-if="detail.data.value?.ticket">
            <p class="preserve-lines">{{ detail.data.value.ticket.description }}</p>
            <ul v-if="detail.data.value.ticket.acceptance_criteria?.length" class="ticket-criteria">
              <li v-for="(criterion, index) in detail.data.value.ticket.acceptance_criteria" :key="index">{{ criterion }}</li>
            </ul>
            <div v-if="parentTicket" class="action-row">
              <span>父工单</span>
              <button class="secondary" type="button" @click="openParent(parentTicket.id)">{{ parentTicket.code }} · {{ parentTicket.title }}</button>
            </div>
            <p v-if="detail.data.value.ticket.requirement_id">关联需求 {{ detail.data.value.ticket.code }} · {{ detail.data.value.ticket.title }}</p>
            <details v-if="manager && detail.data.value.ticket.requirement_id">
              <summary>需求编号</summary>
              <p>{{ detail.data.value.ticket.requirement_id }}</p>
            </details>
            <p v-if="detail.data.value.ticket.source_event_id" class="ticket-source">
              <RouterLink :to="{ path: '/agents', query: { session: sessionId, event: detail.data.value.ticket.source_event_id } }">查看工单来源事件</RouterLink>
            </p>
            <p v-else class="ticket-source">暂无来源事件记录。</p>
            <TicketIntervention v-if="manager" :key="detail.data.value.ticket.id" :ticket="detail.data.value.ticket" @saved="showIntervention" />
          </div>
        </section>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.inline-ticket-detail { min-width: 0; padding: .9rem 1rem; border: 1px solid var(--divider); border-radius: 10px; background: var(--canvas); }
.inline-ticket-detail h3 { scroll-margin-top: 4.5rem; }
.ticket-criteria { margin: .55rem 0 0; padding-left: 1.25rem; }
.ticket-criteria li + li { margin-top: .15rem; }
.ticket-source { margin-top: .65rem; }
</style>
