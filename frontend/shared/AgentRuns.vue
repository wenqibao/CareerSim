<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { usePortal } from './portal.js'
import { useRequest } from './useRequest.js'
import { stateLabel, dateLabel, eventLabel } from './businessLabels.js'
import LoadFeedback from './LoadFeedback.vue'

const props = defineProps({
  sessionId: { type: String, required: true },
  eventType: { type: String, default: '' },
})
const { auth, portal } = usePortal()
const { data, loading, error, load } = useRequest(() => portal.role === 'manager'
  ? auth.api('GET', '/manager/agent-runs', { params: { session_id: props.sessionId } })
  : auth.api('GET', '/sessions/' + encodeURIComponent(props.sessionId) + '/agent-runs'))
const detail = useRequest(id => auth.api('GET', '/agent-runs/' + encodeURIComponent(id)))
const selected = ref('')
const detailHeading = ref(null)
const modeFilter = ref('')
const visibleRuns = computed(() => (data.value?.runs ?? []).filter(run =>
  (!props.eventType || run.trigger_type === props.eventType) && (!modeFilter.value || run.mode === modeFilter.value),
))
const runDetail = computed(() => detail.data.value?.run)
const sharedMessages = computed(() => (runDetail.value?.messages ?? []).filter(message => message.visibility === 'shared'))
const toolFailureCount = computed(() => {
  const run = runDetail.value
  if (!run) return 0
  return Number.isInteger(run.tool_error_count)
    ? run.tool_error_count
    : run.tool_calls.filter(call => call.ok === false).length
})
const hasToolFailures = computed(() => runDetail.value?.partial === true || toolFailureCount.value > 0)
const names = { pm: '项目经理 Agent', customer: '客户需求 Agent', mentor: '技术导师 Agent', qa: '测试工程师 Agent', evaluator: '岗位能力评估 Agent' }
const modes = { rule: '规则模式', model: '大模型模式' }

function closeDetail() {
  selected.value = ''
  detail.reset()
}

watch(visibleRuns, runs => {
  if (selected.value && !runs.some(run => run.id === selected.value)) closeDetail()
})

async function open(id) {
  if (selected.value === id) return closeDetail()
  selected.value = id
  detail.reset()
  const loadingDetail = detail.load(id)
  await nextTick()
  if (selected.value !== id) return
  const heading = detailHeading.value?.[0]
  heading?.focus({ preventScroll: true })
  await loadingDetail
  await nextTick()
  if (selected.value === id) heading?.scrollIntoView({ block: 'start' })
}

onMounted(load)
defineExpose({ reload: load })
</script>

<template>
  <section class="work-panel ticket-detail" aria-labelledby="agent-runs-title">
    <div class="panel-heading">
      <h2 id="agent-runs-title">Agent 运行与工具调用</h2>
      <button class="secondary" type="button" :disabled="loading" @click="load">刷新运行记录</button>
    </div>
    <LoadFeedback :loading="loading" :error="error" @retry="load" />
    <div v-if="data?.runs.length" class="inline-fields run-mode-filter">
      <label for="agent-run-mode">运行模式</label>
      <select id="agent-run-mode" v-model="modeFilter">
        <option value="">全部模式</option>
        <option value="model">大模型模式</option>
        <option value="rule">规则模式</option>
      </select>
    </div>
    <p v-if="eventType" class="badge">触发事件 {{ eventLabel(eventType) }}</p>
    <p v-if="data && !visibleRuns.length" role="status">
      {{ eventType || modeFilter ? '当前筛选条件下暂无 Agent 运行记录。' : '此会话暂无 Agent 运行记录。' }}
    </p>
    <ul v-else-if="data" class="business-list">
      <li v-for="run in visibleRuns" :key="run.id">
        <strong>{{ names[run.agent] ?? run.agent }}</strong>
        <p>{{ run.status === 'succeeded' ? '运行已结束' : stateLabel(run.status) }} · {{ modes[run.mode] ?? run.mode }} · {{ dateLabel(run.started_at) }}</p>
        <p>{{ eventLabel(run.trigger_type) }} · {{ run.steps }} 步</p>
        <button class="secondary" type="button" :aria-expanded="selected === run.id" @click="open(run.id)">{{ selected === run.id ? '收起运行详情' : '查看' + (names[run.agent] ?? run.agent) + '运行详情' }}</button>
        <section v-if="selected === run.id" class="ticket-detail trace-detail" aria-labelledby="agent-run-detail-title">
          <h3 id="agent-run-detail-title" ref="detailHeading" tabindex="-1">工具调用明细</h3>
          <LoadFeedback :loading="detail.loading.value" :error="detail.error.value" @retry="detail.load(selected)" />
          <div v-if="runDetail">
            <p>{{ modes[runDetail.mode] ?? runDetail.mode }} · 触发于{{ eventLabel(runDetail.trigger_type) }} · {{ runDetail.tool_calls.length }} 次工具调用</p>
            <p v-if="runDetail.output_summary" class="preserve-lines">{{ runDetail.output_summary }}</p>
            <p v-if="runDetail.error" class="notice error" role="status">{{ runDetail.error }}</p>
            <p v-if="hasToolFailures" class="notice error" role="status">工具调用失败 {{ toolFailureCount }} 次。</p>
            <RouterLink v-if="runDetail.trigger_event_id" :to="{ path: '/agents', query: { session: sessionId, event: runDetail.trigger_event_id } }">查看本次运行的触发事件</RouterLink>
            <p v-if="runDetail.tool_calls.length === 0">该运行暂无工具调用。</p>
            <ol v-else class="business-list trace-list">
              <li v-for="(call, index) in runDetail.tool_calls" :key="call.id">
                <div class="row-heading"><strong>{{ call.step ?? index + 1 }}. {{ call.action ?? call.tool_name }}</strong><span class="badge" :data-tone="call.ok ? 'muted' : 'warn'">{{ call.ok ? '成功' : '失败' }}</span></div>
                <p v-if="call.outcome">{{ call.outcome }}</p>
                <p>{{ dateLabel(call.created_at) }} · {{ call.duration_ms }} ms</p>
                <details v-if="portal.role === 'manager'">
                  <summary>审计信息</summary>
                  <p>工具名称 {{ call.tool_name }}</p>
                  <p v-if="call.error">{{ call.error }}</p>
                </details>
              </li>
            </ol>
            <section v-if="sharedMessages.length" class="ticket-detail">
              <h4>本次运行发布的消息</h4>
              <ul class="business-list"><li v-for="message in sharedMessages" :key="message.id"><p class="preserve-lines">{{ message.content }}</p></li></ul>
            </section>
          </div>
        </section>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.trace-detail { padding: 1rem; border: 1px solid var(--divider); border-radius: 12px; background: var(--sidebar); }
.trace-detail h3 { scroll-margin-top: 5rem; }
.trace-list { margin-top: .65rem; }
.run-mode-filter { margin-bottom: .65rem; }
</style>
