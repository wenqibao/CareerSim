<script setup>
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { usePortal } from './portal.js'
import { useRequest } from './useRequest.js'
import { stateLabel, dateLabel, eventLabel } from './businessLabels.js'
import LoadFeedback from './LoadFeedback.vue'

const props = defineProps({ sessionId: { type: String, required: true } })
const { auth, portal } = usePortal()
const { data, loading, error, load } = useRequest(() => portal.role === 'manager'
  ? auth.api('GET', '/manager/agent-runs', { params: { session_id: props.sessionId } })
  : auth.api('GET', '/sessions/' + encodeURIComponent(props.sessionId) + '/agent-runs'))
const detail = useRequest(id => auth.api('GET', '/agent-runs/' + encodeURIComponent(id)))
const selected = ref('')
const runDetail = computed(() => detail.data.value?.run)
const toolFailureCount = computed(() => {
  const run = runDetail.value
  if (!run) return 0
  return Number.isInteger(run.tool_error_count)
    ? run.tool_error_count
    : run.tool_calls.filter(call => call.ok === false).length
})
const hasToolFailures = computed(() => runDetail.value?.partial === true || toolFailureCount.value > 0)
const names = { pm: '项目经理 Agent', customer: '客户需求 Agent', mentor: '技术导师 Agent', qa: '测试工程师 Agent', evaluator: '岗位能力评估 Agent' }
const modes = { rule: '规则模式', model: '模型模式' }

function open(id) {
  selected.value = id
  detail.reset()
  return detail.load(id)
}

onMounted(load)
</script>

<template>
  <section class="work-panel ticket-detail" aria-labelledby="agent-runs-title">
    <div class="panel-heading">
      <h2 id="agent-runs-title">Agent 运行与工具调用</h2>
      <button class="secondary" type="button" :disabled="loading" @click="load">刷新运行记录</button>
    </div>
    <LoadFeedback :loading="loading" :error="error" @retry="load" />
    <p v-if="data?.runs.length === 0">此会话暂无 Agent 运行记录。</p>
    <ul v-else-if="data" class="business-list">
      <li v-for="run in data.runs" :key="run.id">
        <strong>{{ names[run.agent] ?? run.agent }}</strong>
        <p>{{ run.status === 'succeeded' ? '运行已结束' : stateLabel(run.status) }} · {{ modes[run.mode] ?? run.mode }} · {{ dateLabel(run.started_at) }}</p>
        <p>{{ eventLabel(run.trigger_type) }} · {{ run.steps }} 步</p>
        <button class="secondary" type="button" @click="open(run.id)">查看{{ names[run.agent] ?? run.agent }}运行详情</button>
      </li>
    </ul>
    <section v-if="selected" class="ticket-detail" aria-labelledby="agent-run-detail-title">
      <h3 id="agent-run-detail-title">工具调用明细</h3>
      <LoadFeedback :loading="detail.loading.value" :error="detail.error.value" @retry="open(selected)" />
      <div v-if="runDetail">
        <p v-if="hasToolFailures" class="notice error" role="status">
          {{ toolFailureCount > 0 ? `工具调用失败 ${toolFailureCount} 次，请查看明细。` : '该运行存在工具调用失败，请查看明细。' }}
        </p>
        <RouterLink v-if="runDetail.trigger_event_id" :to="{ path: '/agents', query: { session: sessionId, event: runDetail.trigger_event_id } }">查看本次运行的触发事件</RouterLink>
        <p v-if="runDetail.tool_calls.length === 0">该运行暂无工具调用。</p>
        <ol v-else class="business-list">
          <li v-for="call in runDetail.tool_calls" :key="call.id">
            <strong>{{ call.tool_name }}</strong>
            <p>{{ call.ok ? '成功' : '失败' }} · {{ call.duration_ms }} ms · {{ dateLabel(call.created_at) }}</p>
          </li>
        </ol>
      </div>
    </section>
  </section>
</template>
