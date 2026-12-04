<script setup>
import { watch } from 'vue'
import { RouterLink } from 'vue-router'
import { usePortal } from '../../shared/portal.js'
import { useTrainingSession } from '../../shared/useTrainingSession.js'
import { useRequest } from '../../shared/useRequest.js'
import { stateLabel } from '../../shared/businessLabels.js'
import LoadFeedback from '../../shared/LoadFeedback.vue'
import SessionPicker from '../../shared/SessionPicker.vue'

const { auth } = usePortal()
const { sessionId, sessionPath } = useTrainingSession()
const { data, loading, error, load, reset } = useRequest(() => auth.api('GET', sessionPath('/progress')))
watch(sessionId, id => { reset(); if (id) load() }, { immediate: true })
</script>

<template>
  <p class="workspace-summary">查看实训进度，继续处理当前工单。</p>
  <SessionPicker />
  <RouterLink to="/training">前往岗位实训中心</RouterLink>
  <section v-if="sessionId" class="work-panel ticket-detail">
    <h2>会话进度</h2>
    <LoadFeedback :loading="loading" :error="error" @retry="load" />
    <div v-if="data">
      <p>会话状态 {{ stateLabel(data.session.status) }}</p>
      <p>已完成 {{ data.progress.required_done }} / {{ data.progress.required_total }} 个必做工单</p>
      <RouterLink :to="{ path: '/tickets', query: { session: sessionId } }">查看会话工单</RouterLink>
    </div>
  </section>
</template>
