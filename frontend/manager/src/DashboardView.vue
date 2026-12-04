<script setup>
import { onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import { usePortal } from '../../shared/portal.js'
import { useRequest } from '../../shared/useRequest.js'
import { dateLabel, stateLabel } from '../../shared/businessLabels.js'
import LoadFeedback from '../../shared/LoadFeedback.vue'

const { auth } = usePortal()
const { data, error, loading, load } = useRequest(() => auth.api('GET', '/manager/dashboard'))
const views = [
  { to: '/students', title: '学员与进度', text: '按学员查看授权会话、训练进度与实训证据。' },
  { to: '/tickets', title: '工单调度', text: '查看工单优先级、返工与人工干预记录。' },
  { to: '/agents', title: 'Agent 运行监管', text: '追踪同一会话的事件、工具调用和异常。' },
  { to: '/quality', title: '质量验收', text: '对照提交版本查看测试与回归结果。' },
]
const metrics = [
  ['students', '学员'], ['sessions_running', '进行中会话'], ['sessions_completed', '已结束会话'],
  ['tickets_total', '工单总数'], ['tickets_rework', '待返工'], ['test_pass_rate', '测试通过率'],
  ['agent_runs_total', 'Agent 运行'], ['agent_runs_failed', 'Agent 失败'], ['pending_events', '待处理事件'],
]
onMounted(load)
</script>

<template>
  <p class="workspace-summary">按会话查看训练、工单和质量证据。</p>
  <LoadFeedback :loading="loading" :error="error" @retry="load" />
  <dl v-if="data" class="dashboard-grid metrics">
    <div v-for="[key, label] in metrics" :key="key" class="work-panel">
      <dt>{{ label }}</dt>
      <dd>{{ data.metrics[key] == null ? '暂无数据' : data.metrics[key] + (key === 'test_pass_rate' ? '%' : '') }}</dd>
    </div>
  </dl>
  <div v-if="data" class="work-panel">
    <div class="panel-heading"><h2>最近事件</h2><button type="button" class="secondary" :disabled="loading" @click="load">刷新</button></div>
    <p v-if="data.recent_events.length === 0">暂无事件。</p>
    <ul v-else class="business-list">
      <li v-for="event in data.recent_events" :key="event.id">
        <RouterLink :to="{ path: '/agents', query: { session: event.session_id } }">{{ event.type }}</RouterLink>
        <p>{{ stateLabel(event.status) }} · {{ dateLabel(event.created_at) }}</p>
      </li>
    </ul>
  </div>
  <ul class="dashboard-grid" aria-label="监管入口">
    <li v-for="view in views" :key="view.to" class="work-panel">
      <h2><RouterLink :to="view.to">{{ view.title }}</RouterLink></h2>
      <p>{{ view.text }}</p>
    </li>
  </ul>
</template>
