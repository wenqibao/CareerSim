<script setup>
import { computed, onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import { usePortal } from '../../shared/portal.js'
import { useRequest } from '../../shared/useRequest.js'
import { dateLabel, eventLabel, stateLabel } from '../../shared/businessLabels.js'
import LoadFeedback from '../../shared/LoadFeedback.vue'
import WorkspaceIcon from '../../shared/WorkspaceIcon.vue'

const { auth } = usePortal()
const { data, error, loading, load } = useRequest(() => auth.api('GET', '/manager/dashboard'))
const metrics = [
  { key: 'students', title: '在册学员', icon: 'users', to: '/students' },
  { key: 'sessions_running', title: '进行中会话', icon: 'layers', to: '/projects' },
  { key: 'tickets_rework', title: '待返工工单', icon: 'ticket', to: '/tickets' },
  { key: 'test_pass_rate', title: '测试通过率', icon: 'check', to: '/quality', percent: true },
]
const activity = [
  ['sessions_completed', '已结束会话'], ['tickets_total', '工单总数'], ['test_runs_total', '测试运行'],
  ['agent_runs_total', 'Agent 运行'], ['agent_runs_failed', 'Agent 失败'], ['pending_events', '待处理事件'],
]
const closeRate = computed(() => {
  const current = data.value?.metrics
  return current?.tickets_total ? Math.round(100 * current.tickets_done / current.tickets_total) : null
})
onMounted(load)
</script>

<template>
  <section class="hero-card" aria-labelledby="manager-overview">
    <h2 id="manager-overview">实训运营概览</h2>
    <p>统一查看学员进度、返工风险和最新运行事件。</p>
    <RouterLink to="/projects" class="action-link">分配实训项目 <WorkspaceIcon name="arrow" /></RouterLink>
  </section>

  <LoadFeedback :loading="loading" :error="error" @retry="load" />
  <template v-if="data">
    <dl class="dashboard-grid metrics" aria-label="关键指标">
      <div v-for="item in metrics" :key="item.key" class="work-panel">
        <span class="icon-tile metric-icon"><WorkspaceIcon :name="item.icon" /></span>
        <dt>{{ item.title }}</dt>
        <dd :class="{ small: data.metrics[item.key] == null }">{{ data.metrics[item.key] == null ? '暂无数据' : data.metrics[item.key] + (item.percent ? '%' : '') }}</dd>
        <RouterLink :to="item.to" class="metric-note">查看详情</RouterLink>
      </div>
    </dl>

    <div class="home-grid">
      <section class="work-panel" aria-labelledby="recent-events-title">
        <div class="panel-heading"><h2 id="recent-events-title">最近事件</h2><button type="button" class="secondary" :disabled="loading" @click="load">刷新</button></div>
        <p v-if="!data.recent_events.length" class="empty-note">暂无事件。</p>
        <ol v-else class="business-list event-list">
          <li v-for="event in data.recent_events.slice(0, 6)" :key="event.id">
            <RouterLink :to="{ path: '/agents', query: { session: event.session_id, event: event.id } }">{{ eventLabel(event.type) }}</RouterLink>
            <p>{{ dateLabel(event.created_at) }} · {{ stateLabel(event.status) }}</p>
          </li>
        </ol>
        <RouterLink to="/agents">查看 Agent 运行监管</RouterLink>
      </section>
      <section class="work-panel" aria-labelledby="manager-activity">
        <div class="panel-heading"><h2 id="manager-activity">工作概览</h2><WorkspaceIcon name="chart" /></div>
        <template v-if="closeRate != null">
          <p class="metric-value">{{ closeRate }}%</p>
          <div class="progress-track" role="progressbar" aria-label="工单完成率" :aria-valuenow="closeRate"><span :style="{ width: closeRate + '%' }"></span></div>
          <p>工单完成 {{ data.metrics.tickets_done }} / {{ data.metrics.tickets_total }}</p>
        </template>
        <p v-else class="empty-note">创建训练并派单后可查看工单完成率。</p>
        <dl class="stat-pairs">
          <div v-for="[key, label] in activity" :key="key"><dt>{{ label }}</dt><dd>{{ data.metrics[key] ?? '—' }}</dd></div>
        </dl>
      </section>
    </div>
  </template>
</template>
