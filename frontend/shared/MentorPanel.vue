<script setup>
import { computed, onMounted, onScopeDispose, ref } from 'vue'
import { usePortal } from './portal.js'
import { useRequest } from './useRequest.js'
import { stateLabel, dateLabel } from './businessLabels.js'
import LoadFeedback from './LoadFeedback.vue'

const props = defineProps({ sessionId: { type: String, required: true } })
const emit = defineEmits(['answered'])
const { auth } = usePortal()
const prefix = '/sessions/' + encodeURIComponent(props.sessionId)
const context = useRequest(async () => {
  const [session, tickets] = await Promise.all([
    auth.api('GET', prefix),
    auth.api('GET', prefix + '/tickets'),
  ])
  return { session: session.session, tickets: tickets.tickets }
})
const { data, loading, error, load } = useRequest(() => auth.api('GET', prefix + '/messages'))
const thread = computed(() => data.value?.messages.filter(item => item.agent === 'mentor' || item.role === 'student') ?? [])
const ticketId = ref('')
const question = ref('')
const level = ref('L2')
const jobState = ref('')
const jobId = ref('')
const pending = ref(false)
const message = ref('')
const levels = computed(() => context.data.value?.session.mode === 'assessment'
  ? ['L1', 'L2'] : ['L1', 'L2', 'L3', 'L4'])
const canAsk = computed(() => context.data.value?.session.status === 'running'
  && context.data.value.tickets.some(ticket => ticket.id === ticketId.value)
  && question.value.trim().length >= 4 && question.value.trim().length <= 800
  && levels.value.includes(level.value))
const jobActive = computed(() => ['queued', 'running'].includes(jobState.value))
let disposed = false

onMounted(() => { context.load(); load() })
onScopeDispose(() => { disposed = true })

async function follow(id) {
  const deadline = Date.now() + 60000
  while (!disposed && Date.now() < deadline) {
    const { job } = await auth.api('GET', '/jobs/' + encodeURIComponent(id))
    if (disposed) return
    jobState.value = job.status
    if (job.status === 'succeeded' || job.status === 'failed') {
      await load()
      if (job.status === 'failed') message.value = '导师任务失败，请稍后重试。'
      if (!disposed) emit('answered')
      return
    }
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  if (!disposed) message.value = '导师任务仍在处理，可以继续查询。'
}

async function ask() {
  if (pending.value || jobActive.value || !canAsk.value) return
  pending.value = true
  message.value = ''
  jobId.value = ''
  jobState.value = ''
  try {
    const accepted = await auth.api('POST', prefix + '/mentor/messages', {
      data: { message: question.value.trim(), ticket_id: ticketId.value, level: level.value },
    })
    if (disposed) return
    jobId.value = accepted.job_id
    jobState.value = accepted.status
    question.value = ''
    load()
    await follow(jobId.value)
  } catch (failure) {
    if (!disposed) message.value = failure.code === 'HELP_THROTTLED'
      ? '求助过于频繁，请先参考已有指导。' : failure.message
  } finally {
    if (!disposed) pending.value = false
  }
}

async function resume() {
  if (pending.value || !jobId.value) return
  pending.value = true
  message.value = ''
  try {
    await follow(jobId.value)
  } catch (failure) {
    if (!disposed) message.value = failure.message
  } finally {
    if (!disposed) pending.value = false
  }
}
</script>

<template>
  <section class="work-panel ticket-detail" aria-labelledby="mentor-request-title">
    <h2 id="mentor-request-title">导师求助</h2>
    <LoadFeedback :loading="context.loading.value" :error="context.error.value" @retry="context.load" />
    <form v-if="context.data.value?.session.status === 'running'" class="assignment-form" @submit.prevent="ask">
      <label for="mentor-ticket">关联工单</label>
      <select id="mentor-ticket" v-model="ticketId" required :disabled="pending">
        <option value="">选择本会话工单</option>
        <option v-for="ticket in context.data.value.tickets" :key="ticket.id" :value="ticket.id">{{ ticket.code }} · {{ ticket.title }}</option>
      </select>
      <label for="mentor-level">提示级别</label>
      <select id="mentor-level" v-model="level" :disabled="pending">
        <option v-for="item in levels" :key="item" :value="item">{{ item }}</option>
      </select>
      <label for="mentor-question">问题说明</label>
      <textarea id="mentor-question" v-model="question" rows="3" minlength="4" maxlength="800" required :disabled="pending"></textarea>
      <button class="secondary" :disabled="!canAsk || pending || jobActive">发送求助</button>
    </form>
    <p v-else-if="context.data.value">开始实训后可以提交导师求助。</p>
    <p v-if="jobState" role="status">导师任务 {{ stateLabel(jobState) }}</p>
    <p v-if="message" class="notice" role="status">{{ message }}</p>
    <button v-if="jobId && !pending && jobActive" class="secondary" type="button" @click="resume">继续查询导师任务</button>
    <div class="panel-heading ticket-detail">
      <h3>会话消息</h3><button class="secondary" type="button" :disabled="loading" @click="load">刷新消息</button>
    </div>
    <LoadFeedback :loading="loading" :error="error" @retry="load" />
    <p v-if="data && thread.length === 0">暂无导师消息。</p>
    <ol v-if="thread.length" class="business-list">
      <li v-for="item in thread" :key="item.id">
        <strong>{{ item.role === 'student' ? '学员求助' : '导师回复' }}</strong>
        <p>{{ dateLabel(item.created_at) }}{{ item.meta?.hint_level ? ' · ' + item.meta.hint_level : '' }}{{ item.meta?.agent_mode === 'rule' ? ' · 规则模式' : '' }}</p>
        <p class="preserve-lines">{{ item.content }}</p>
      </li>
    </ol>
  </section>
</template>
