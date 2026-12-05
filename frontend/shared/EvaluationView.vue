<script setup>
import { computed, watch } from 'vue'
import { usePortal } from './portal.js'
import { useTrainingSession } from './useTrainingSession.js'
import { useRequest } from './useRequest.js'
import { dateLabel } from './businessLabels.js'
import LoadFeedback from './LoadFeedback.vue'
import SessionPicker from './SessionPicker.vue'
import EvaluationRadar from './EvaluationRadar.vue'

const { auth, portal } = usePortal()
const { sessionId, sessionPath } = useTrainingSession()
const { data, loading, error, load, reset } = useRequest(() => portal.role === 'manager'
  ? auth.api('GET', '/manager/reports', { params: { session_id: sessionId.value } })
  : auth.api('GET', sessionPath('/evaluation')))
const summaryLabels = {
  tickets_total: '工单', tickets_done: '已完成必做工单', bug_tickets: '缺陷工单', bugs_closed: '已关闭缺陷',
  submissions: '提交', test_runs: '测试运行', self_test_runs: '公开自测', mentor_messages: '导师消息',
}
const report = computed(() => data.value?.report)
const recommendations = computed(() => data.value?.recommendations ?? [])
const evaluation = computed(() => data.value?.evaluation)
const coverage = computed(() => report.value?.coverage ?? evaluation.value?.coverage)
const metrics = computed(() => report.value?.evidence ?? evaluation.value?.evidence_summary)
const dimensions = computed(() => {
  const live = evaluation.value?.dimensions ?? []
  if (!report.value) return live
  return Object.entries(report.value.scores ?? {})
    .filter(([key, entry]) => key !== 'total_score' && entry && typeof entry === 'object')
    .map(([key, entry]) => ({ key, name: live.find(item => item.key === key)?.name ?? key, ...entry }))
})
const showRadar = computed(() => dimensions.value.length >= 3
  && dimensions.value.every(dimension => dimension.evaluated && Number.isFinite(dimension.score)))

watch(sessionId, id => { reset(); if (id) load() }, { immediate: true })
</script>

<template>
  <SessionPicker />
  <section v-if="sessionId" class="work-panel">
    <div class="panel-heading">
      <h2>会话能力与证据覆盖</h2>
      <button type="button" class="secondary" :disabled="loading" @click="load">刷新</button>
    </div>
    <LoadFeedback :loading="loading" :error="error" @retry="load" />
    <template v-if="evaluation">
      <p v-if="!report" class="notice" role="status">正式报告待生成。以下为当前证据覆盖。</p>
      <p v-else>报告版本 {{ report.rules_version }} · {{ dateLabel(report.created_at) }}</p>
      <div class="report-overview">
        <div><span class="metric-label">综合得分</span><p class="metric-value">{{ report ? (report.scores?.total_score ?? '未评估') : '待评价' }}</p></div>
        <p v-if="coverage">已评估 {{ coverage.evaluated }} / {{ coverage.total }} 个维度</p>
      </div>
      <div class="evidence-grid">
        <EvaluationRadar v-if="showRadar" :dimensions="dimensions" />
        <p v-else class="empty-note">维度全部有数据后显示雷达图。</p>
        <ul class="business-list">
          <li v-for="dimension in dimensions" :key="dimension.key">
            <div class="row-heading">
              <strong>{{ dimension.name }}</strong>
              <p v-if="dimension.evaluated && dimension.score != null">{{ dimension.score }} 分</p>
              <p v-else>未评估</p>
            </div>
            <div v-if="dimension.evaluated && Number.isFinite(dimension.score)" class="progress-track" role="progressbar" :aria-label="dimension.name" :aria-valuenow="dimension.score">
              <span :style="{ width: Math.min(100, Math.max(0, dimension.score)) + '%' }"></span>
            </div>
            <p v-if="dimension.evidence?.length">证据 {{ dimension.evidence.join('、') }}</p>
          </li>
        </ul>
      </div>
      <div v-if="metrics" class="ticket-detail">
        <h3>评价依据</h3>
        <dl class="dashboard-grid metrics">
          <template v-for="(label, key) in summaryLabels" :key="key">
            <div v-if="typeof metrics[key] === 'number'" class="work-panel">
              <dt>{{ label }}</dt><dd>{{ metrics[key] }}</dd>
            </div>
          </template>
        </dl>
      </div>
      <p v-if="report?.summary" class="preserve-lines">{{ report.summary }}</p>
      <div v-if="report" class="ticket-detail">
        <h3>后续训练建议</h3>
        <p v-if="!recommendations.length">暂无后续训练建议。</p>
        <ol v-else class="business-list training-recommendations">
          <li v-for="item in recommendations" :key="item.key">
            <div class="row-heading"><h4>{{ item.title }}</h4><span class="badge">{{ item.focus }} · {{ item.dimension }}</span></div>
            <p>{{ item.reason }}</p>
            <ul><li v-for="action in item.actions" :key="action">{{ action }}</li></ul>
            <p><strong>验收标准</strong> {{ item.success }}</p>
          </li>
        </ol>
      </div>
    </template>
  </section>
</template>

<style scoped>
.training-recommendations h4 { margin: 0; }
.training-recommendations ul { margin: .45rem 0; padding-left: 1.3rem; }
.training-recommendations ul li { padding: .12rem 0; }
</style>
