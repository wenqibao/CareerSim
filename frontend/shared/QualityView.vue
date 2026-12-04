<script setup>
import { onScopeDispose, ref, watch } from 'vue'
import { usePortal } from './portal.js'
import { useTrainingSession } from './useTrainingSession.js'
import { useRequest } from './useRequest.js'
import { dateLabel } from './businessLabels.js'
import LoadFeedback from './LoadFeedback.vue'
import SessionPicker from './SessionPicker.vue'

const { auth, portal } = usePortal()
const manager = portal.role === 'manager'
const { sessionId, sessionPath } = useTrainingSession()
const { data, loading, error, load, reset } = useRequest(() => manager
  ? auth.api('GET', '/manager/test-runs', { params: { session_id: sessionId.value } })
  : auth.api('GET', sessionPath('/test-runs')))
const submissions = useRequest(() => auth.api('GET', sessionPath('/submissions')))
const detail = useRequest(id => auth.api('GET', '/test-runs/' + encodeURIComponent(id)))
const detailId = ref('')
const starting = ref(false)
const polling = ref(false)
const coolingDown = ref(false)
const jobId = ref('')
const jobState = ref('')
const actionError = ref('')
const testStates = {
  passed: '通过', failed: '失败', timeout: '超时', infra_error: '基础设施错误',
  queued: '排队中', running: '运行中', succeeded: '执行结束',
}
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

watch(sessionId, id => {
  sequence += 1
  reset()
  detail.reset()
  submissions.reset()
  detailId.value = ''
  jobId.value = ''
  jobState.value = ''
  actionError.value = ''
  starting.value = false
  polling.value = false
  clearCooldown()
  if (id) { load(); submissions.load() }
}, { immediate: true })
onScopeDispose(() => { sequence += 1; clearCooldown() })

async function inspect(id) {
  detail.reset()
  detailId.value = id
  await detail.load(id)
}

async function observeJob(id, version) {
  polling.value = true
  try {
    for (let attempt = 0; attempt < 40 && version === sequence; attempt += 1) {
      const { job } = await auth.api('GET', '/jobs/' + encodeURIComponent(id))
      if (version !== sequence) return
      jobState.value = job.status
      if (job.status === 'failed') {
        actionError.value = '公开测试任务执行失败，请联系实训管理员。'
        await load()
        return
      }
      if (job.status === 'succeeded') {
        await load()
        if (version === sequence && job.result?.run_id) await inspect(job.result.run_id)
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

async function publicTest() {
  if (starting.value || polling.value || coolingDown.value || !sessionId.value) return
  const version = ++sequence
  starting.value = true
  actionError.value = ''
  jobId.value = ''
  jobState.value = ''
  try {
    const result = await auth.api('POST', sessionPath('/test-runs'), { data: { suite: 'public' } })
    if (version !== sequence) return
    startCooldown()
    jobId.value = result.job_id
    jobState.value = result.status
    starting.value = false
    await observeJob(jobId.value, version)
  } catch (failure) {
    if (version !== sequence) return
    if (failure.code === 'TEST_RUN_THROTTLED') {
      startCooldown()
      actionError.value = '测试运行过于频繁，请稍后再试。'
    } else {
      actionError.value = failure.message
    }
  } finally {
    if (version === sequence) starting.value = false
  }
}

function resume() {
  actionError.value = ''
  return observeJob(jobId.value, ++sequence)
}
</script>

<template>
  <SessionPicker />
  <section v-if="sessionId" class="work-panel">
    <div class="panel-heading">
      <h2>会话测试记录</h2>
      <div class="action-row">
        <button v-if="!manager" class="secondary" type="button" :disabled="starting || polling || coolingDown || ['queued','running'].includes(jobState)" @click="publicTest">{{ coolingDown && !polling ? '冷却中…' : '运行公开测试' }}</button>
        <button class="secondary" type="button" :disabled="loading" @click="load">刷新记录</button>
      </div>
    </div>
    <p v-if="starting || jobState" role="status">异步任务 {{ starting ? '正在提交' : (testStates[jobState] ?? jobState) }}</p>
    <p v-if="actionError" class="notice error" role="alert">{{ actionError }}</p>
    <button v-if="jobId && !polling && !['succeeded','failed'].includes(jobState)" class="secondary" type="button" @click="resume">继续查询任务</button>
    <LoadFeedback :loading="loading" :error="error" @retry="load" />
    <p v-if="data?.runs.length === 0">暂无测试记录。</p>
    <ul v-else-if="data" class="business-list">
      <li v-for="run in data.runs" :key="run.id">
        <strong>{{ run.kind === 'public' ? '公开测试' : '提交验收' }} · {{ testStates[run.status] ?? run.status }}</strong>
        <p>通过 {{ run.passed }} / {{ run.total }} · {{ dateLabel(run.started_at) }}</p>
        <p v-if="run.submission_id">提交 {{ run.submission_id }}</p>
        <button type="button" class="secondary" @click="inspect(run.id)">查看测试详情</button>
      </li>
    </ul>
    <section v-if="detailId" class="ticket-detail">
      <h2>测试详情</h2>
      <LoadFeedback :loading="detail.loading.value" :error="detail.error.value" @retry="inspect(detailId)" />
      <template v-if="detail.data.value?.run">
        <p>{{ testStates[detail.data.value.run.status] ?? detail.data.value.run.status }} · 通过 {{ detail.data.value.run.passed }} / {{ detail.data.value.run.total }}</p>
        <p v-if="detail.data.value.run.error_kind">错误分类 {{ detail.data.value.run.error_kind }}</p>
        <ul v-if="detail.data.value.run.results?.length" class="business-list">
          <li v-for="(result, index) in detail.data.value.run.results" :key="result.id ?? index">
            <strong>{{ result.case_name }}</strong>
            <p>{{ testStates[result.status] ?? result.status }}</p>
            <p v-if="result.message && (manager || !result.hidden)">{{ result.message }}</p>
          </li>
        </ul>
        <pre v-if="manager && detail.data.value.run.output_excerpt" class="test-output">{{ detail.data.value.run.output_excerpt }}</pre>
      </template>
    </section>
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
        <p>{{ entry.id }} · {{ dateLabel(entry.created_at) }} · {{ entry.status }} · 第 {{ entry.attempt }} 次提交</p>
        <p>工作区版本 {{ entry.workspace_version }}</p>
        <button v-if="entry.test_run_id" type="button" class="secondary" @click="inspect(entry.test_run_id)">查看关联测试</button>
      </li>
    </ul>
  </section>
</template>
