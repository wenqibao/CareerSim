<script setup>
import { watch } from 'vue'
import { usePortal } from './portal.js'
import { useTrainingSession } from './useTrainingSession.js'
import { useRequest } from './useRequest.js'
import LoadFeedback from './LoadFeedback.vue'
import SessionPicker from './SessionPicker.vue'

const { auth, portal } = usePortal()
const { sessionId, sessionPath } = useTrainingSession()
const { data, loading, error, load, reset } = useRequest(() => portal.role === 'manager'
  ? auth.api('GET', '/manager/reports', { params: { session_id: sessionId.value } })
  : auth.api('GET', sessionPath('/evaluation')))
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
    <template v-if="data?.evaluation">
      <p v-if="!data.report" class="notice" role="status">正式报告待生成。以下为当前证据覆盖。</p>
      <p>综合得分 {{ data.report ? (data.evaluation.total_score ?? '未评估') : '待评价' }}</p>
      <p>已评估 {{ data.evaluation.coverage.evaluated }} / {{ data.evaluation.coverage.total }} 个维度</p>
      <ul class="business-list">
        <li v-for="dimension in data.evaluation.dimensions" :key="dimension.key">
          <strong>{{ dimension.name }}</strong>
          <p v-if="dimension.evaluated && dimension.score != null">{{ dimension.score }} 分</p>
          <p v-else>未评估</p>
        </li>
      </ul>
      <p v-if="data.report?.summary" class="preserve-lines">{{ data.report.summary }}</p>
    </template>
  </section>
</template>
