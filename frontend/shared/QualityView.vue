<script setup>
import { computed, nextTick, onScopeDispose, ref, watch } from 'vue'
import { RouterLink, useRoute } from 'vue-router'
import { usePortal } from './portal.js'
import { useTrainingSession } from './useTrainingSession.js'
import { useRequest } from './useRequest.js'
import { dateLabel, stateLabel } from './businessLabels.js'
import LoadFeedback from './LoadFeedback.vue'
import SessionPicker from './SessionPicker.vue'
import TestDetailPanel from './TestDetailPanel.vue'

const { auth, portal } = usePortal()
const manager = portal.role === 'manager'
const route = useRoute()
const { sessionId, sessionPath } = useTrainingSession()
const { data, loading, error, load, reset } = useRequest(() => manager
  ? auth.api('GET', '/manager/test-runs', { params: { session_id: sessionId.value } })
  : auth.api('GET', sessionPath('/test-runs')))
const submissions = useRequest(() => auth.api('GET', sessionPath('/submissions')))
const runsById = computed(() => new Map((data.value?.runs ?? []).map(run => [run.id, run])))

function submissionStatus(entry) {
  const test = runsById.value.get(entry.test_run_id)
  if (test?.status === 'failed' && ['submitted', 'accepting'].includes(entry.status)) return '验收未通过'
  return stateLabel(entry.status)
}
const tickets = useRequest(() => auth.api('GET', sessionPath('/tickets')))
const testRecords = computed(() => {
  const entries = submissions.data.value?.submissions ?? []
  const submissionsById = new Map(entries.map(entry => [entry.id, entry]))
  const submissionsByRun = new Map(entries.filter(entry => entry.test_run_id).map(entry => [entry.test_run_id, entry]))
  const ticketsById = new Map((tickets.data.value?.tickets ?? []).map(ticket => [ticket.id, ticket]))
  return (data.value?.runs ?? []).map(run => {
    const submission = submissionsById.get(run.submission_id) ?? submissionsByRun.get(run.id)
    const relatedTicketId = run.ticket_id ?? submission?.ticket_id
    return { run, panelId: `test-detail-${run.id}`, relatedTicketId, ticket: ticketsById.get(relatedTicketId) }
  })
})
const activePanelId = ref('')
const starting = ref(false)
const polling = ref(false)
const coolingDown = ref(false)
const jobId = ref('')
const jobState = ref('')
const jobKind = ref('')
const actionError = ref('')
const ticketId = ref('')
const summary = ref('')
const eligibleTickets = computed(() => (tickets.data.value?.tickets ?? []).filter(ticket =>
  ticket.status === 'in_progress' && (!ticket.assignee_id || ticket.assignee_id === auth.user?.id),
))
const busy = computed(() => starting.value || polling.value || ['queued', 'running'].includes(jobState.value))
const canSubmit = computed(() => !busy.value
  && !tickets.loading.value && !tickets.error.value
  && eligibleTickets.value.some(ticket => ticket.id === ticketId.value)
  && summary.value.trim().length >= 4)
const testStates = {
  passed: '通过', failed: '失败', timeout: '超时', infra_error: '基础设施错误',
  pass: '通过', fail: '失败', skip: '已跳过',
  queued: '排队中', running: '运行中', succeeded: '执行结束',
}
function testStateLabel(status) { return testStates[status] ?? stateLabel(status) }
let sequence = 0
let cooldownTimer

function clearCooldown() {
  clearTimeout(cooldownTimer)
  coolingDown.value = false
}

function startCooldown() {
  clearCooldown()
  coolingDown.value = true
  cooldownTimer = setTimeout(clearCooldown, 2000)
}

function refreshRecords() {
  return Promise.all([load(), submissions.load(), tickets.load()])
}

watch(sessionId, id => {
  sequence += 1
  reset()
  submissions.reset()
  tickets.reset()
  activePanelId.value = ''
  jobId.value = ''
  jobState.value = ''
  jobKind.value = ''
  actionError.value = ''
  starting.value = false
  polling.value = false
  ticketId.value = typeof route.query.ticket === 'string' ? route.query.ticket : ''
  summary.value = ''
  clearCooldown()
  if (id) refreshRecords()
}, { immediate: true })
onScopeDispose(() => { sequence += 1; clearCooldown() })

function toggleDetails(panelId) {
  if (activePanelId.value === panelId) return closeDetails()
  return showDetails(panelId)
}

function closeDetails() {
  const trigger = document.getElementById(`${activePanelId.value}-toggle`)
  activePanelId.value = ''
  trigger?.focus()
}

async function showDetails(panelId) {
  activePanelId.value = panelId
  await nextTick()
  if (activePanelId.value !== panelId) return
  const heading = document.getElementById(`${panelId}-title`)
  heading?.focus({ preventScroll: true })
  heading?.scrollIntoView({ block: 'nearest' })
}

async function observeJob(id, version) {
  polling.value = true
  try {
    for (let attempt = 0; attempt < 40 && version === sequence; attempt += 1) {
      const { job } = await auth.api('GET', '/jobs/' + encodeURIComponent(id))
      if (version !== sequence) return
      jobState.value = job.status
      if (['failed', 'succeeded'].includes(job.status)) {
        if (job.status === 'failed') actionError.value = '任务执行失败。请查看测试与提交记录。'
        const refreshes = [load()]
        if (jobKind.value === 'submission') refreshes.push(submissions.load(), tickets.load())
        await Promise.all(refreshes)
        const runId = job.result?.run_id
        if (version === sequence && runsById.value.has(runId)) await showDetails(`test-detail-${runId}`)
        return
      }
      await new Promise(resolve => setTimeout(resolve, 750))
    }
    if (version === sequence) actionError.value = '等待超时，任务可能仍在运行。可以继续查询。'
  } catch (failure) {
    if (version === sequence) actionError.value = failure.message
  } finally {
    if (version === sequence) polling.value = false
  }
}

async function startJob(kind, path, payload) {
  if (busy.value || !sessionId.value) return
  const version = ++sequence
  starting.value = true
  actionError.value = ''
  jobId.value = ''
  jobState.value = ''
  jobKind.value = kind
  try {
    const result = await auth.api('POST', sessionPath(path), { data: payload })
    if (version !== sequence) return
    if (kind === 'public') startCooldown()
    jobId.value = result.job_id
    jobState.value = result.status ?? 'queued'
    if (kind === 'submission') {
      ticketId.value = ''
      summary.value = ''
      submissions.load()
    }
    starting.value = false
    await observeJob(jobId.value, version)
  } catch (failure) {
    if (version !== sequence) return
    if (failure.code === 'TEST_RUN_THROTTLED') {
      startCooldown()
      actionError.value = '测试运行过于频繁，请稍后再试。'
    } else {
      actionError.value = failure.message
      if (kind === 'submission') tickets.load()
    }
  } finally {
    if (version === sequence) starting.value = false
  }
}

function publicTest() {
  if (!coolingDown.value) return startJob('public', '/test-runs', { suite: 'public' })
}

function submitSnapshot() {
  if (canSubmit.value) return startJob('submission', '/submissions', {
    ticket_id: ticketId.value,
    summary: summary.value.trim(),
  })
}

function resume() {
  actionError.value = ''
  return observeJob(jobId.value, ++sequence)
}
</script>

<template>
  <SessionPicker />
  <section v-if="sessionId && !manager" class="work-panel" aria-labelledby="submit-title">
    <div class="panel-heading">
      <h2 id="submit-title">提交代码验收</h2>
      <button class="secondary" type="button" :disabled="tickets.loading.value" @click="tickets.load">刷新可提交工单</button>
    </div>
    <LoadFeedback :loading="tickets.loading.value" :error="tickets.error.value" @retry="tickets.load" />
    <p v-if="tickets.data.value && eligibleTickets.length === 0">暂无可提交工单。请先在工单中心领取或开始返工。</p>
    <form v-if="eligibleTickets.length" class="assignment-form" @submit.prevent="submitSnapshot">
      <p>验收使用已保存的工作区快照。提交前请保存代码。</p>
      <label for="snapshot-ticket">验收工单</label>
      <select id="snapshot-ticket" v-model="ticketId" required :disabled="busy">
        <option value="">选择进行中的工单</option>
        <option v-for="ticket in eligibleTickets" :key="ticket.id" :value="ticket.id">{{ ticket.code }} · {{ ticket.title }}</option>
      </select>
      <label for="snapshot-summary">提交说明（4–500 字符）</label>
      <textarea id="snapshot-summary" v-model="summary" rows="3" required maxlength="500" :disabled="busy"></textarea>
      <button type="submit" :disabled="!canSubmit">提交验收</button>
    </form>
    <RouterLink :to="{ path: '/tickets', query: { session: sessionId } }">查看工单和返工进度</RouterLink>
  </section>
  <section v-if="sessionId" class="work-panel" aria-labelledby="quality-records-title">
    <div class="panel-heading">
      <h2 id="quality-records-title">会话测试记录</h2>
      <div class="action-row">
        <button v-if="!manager" class="secondary" type="button" :disabled="busy || coolingDown" @click="publicTest">{{ coolingDown && !polling ? '冷却中…' : '运行公开测试' }}</button>
        <button class="secondary" type="button" :disabled="loading" @click="refreshRecords">刷新记录</button>
      </div>
    </div>
    <p v-if="starting || jobState" role="status">{{ jobKind === 'submission' ? '提交验收' : '公开测试' }}任务 · {{ starting ? '正在提交' : (testStates[jobState] ?? jobState) }}</p>
    <p v-if="actionError" class="notice error" role="alert">{{ actionError }}</p>
    <button v-if="jobId && !polling && !['succeeded','failed'].includes(jobState)" class="secondary" type="button" @click="resume">继续查询任务</button>
    <LoadFeedback :loading="loading" :error="error" @retry="refreshRecords" />
    <p v-if="data?.runs.length === 0">暂无测试记录。</p>
    <ul v-else-if="data" class="business-list">
      <li v-for="{ run, panelId, relatedTicketId, ticket } in testRecords" :key="run.id">
        <strong>{{ run.kind === 'public' ? '公开测试' : '提交验收' }} · {{ testStates[run.status] ?? run.status }}</strong>
        <p>通过 {{ run.passed }} / {{ run.total }} · {{ dateLabel(run.started_at) }}</p>
        <p class="run-ticket">
          <strong>关联工单</strong>
          <span v-if="ticket">{{ ticket.code }} · {{ ticket.title }}</span>
          <span v-else-if="relatedTicketId">{{ tickets.loading.value ? '正在加载工单信息…' : '工单信息暂不可用' }}</span>
          <span v-else-if="run.kind === 'public'">未关联（会话级公开测试）</span>
          <span v-else-if="submissions.loading.value">正在查询关联工单…</span>
          <span v-else-if="submissions.error.value">关联工单暂无法查询</span>
          <span v-else>未记录关联工单</span>
        </p>
        <button :id="`${panelId}-toggle`" type="button" class="secondary" :aria-expanded="activePanelId === panelId"
          :aria-controls="activePanelId === panelId ? panelId : undefined" @click="toggleDetails(panelId)">
          {{ activePanelId === panelId ? '收起测试详情' : '查看测试详情' }}
        </button>
        <TestDetailPanel v-if="activePanelId === panelId" :id="panelId" :run-id="run.id"
          :manager="manager" :status-label="testStateLabel" :tickets="tickets.data.value?.tickets"
          :submissions="submissions.data.value?.submissions" @close="closeDetails" />
      </li>
    </ul>
  </section>
  <section v-if="sessionId" class="work-panel ticket-detail" aria-labelledby="submissions-title">
    <div class="panel-heading">
      <h2 id="submissions-title">提交记录</h2>
      <button class="secondary" type="button" :disabled="submissions.loading.value" @click="submissions.load">刷新提交</button>
    </div>
    <LoadFeedback :loading="submissions.loading.value" :error="submissions.error.value" @retry="submissions.load" />
    <p v-if="submissions.data.value?.submissions.length === 0">暂无提交验收记录。</p>
    <ul v-else-if="submissions.data.value" class="business-list">
      <li v-for="entry in submissions.data.value.submissions" :key="entry.id">
        <strong>{{ entry.summary }}</strong>
        <p>{{ dateLabel(entry.created_at) }} · {{ submissionStatus(entry) }} · 第 {{ entry.attempt }} 次提交</p>
        <p>工作区版本 {{ entry.workspace_version }}</p>
        <button v-if="entry.test_run_id" :id="`submission-test-detail-${entry.id}-toggle`" type="button" class="secondary"
          :aria-expanded="activePanelId === `submission-test-detail-${entry.id}`"
          :aria-controls="activePanelId === `submission-test-detail-${entry.id}` ? activePanelId : undefined"
          @click="toggleDetails(`submission-test-detail-${entry.id}`)">
          {{ activePanelId === `submission-test-detail-${entry.id}` ? '收起关联测试' : '查看关联测试' }}
        </button>
        <TestDetailPanel v-if="entry.test_run_id && activePanelId === `submission-test-detail-${entry.id}`"
          :id="activePanelId" :key="entry.test_run_id" :run-id="entry.test_run_id"
          :manager="manager" :status-label="testStateLabel" :tickets="tickets.data.value?.tickets"
          :submissions="submissions.data.value.submissions" @close="closeDetails" />
      </li>
    </ul>
    <RouterLink :to="{ path: manager ? '/skills' : '/growth', query: { session: sessionId } }">查看同会话能力报告</RouterLink>
  </section>
</template>

<style scoped>
.run-ticket { display: flex; flex-wrap: wrap; gap: .25rem .55rem; }
</style>
