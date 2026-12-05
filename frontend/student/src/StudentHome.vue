<script setup>
import { computed, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { usePortal } from '../../shared/portal.js'
import { useTrainingSession } from '../../shared/useTrainingSession.js'
import { useRequest } from '../../shared/useRequest.js'
import { stateLabel } from '../../shared/businessLabels.js'
import LoadFeedback from '../../shared/LoadFeedback.vue'
import SessionPicker from '../../shared/SessionPicker.vue'
import WorkspaceIcon from '../../shared/WorkspaceIcon.vue'

const { auth } = usePortal()
const { sessionId, sessionPath } = useTrainingSession()
const { data, loading, error, load, reset } = useRequest(() => auth.api('GET', sessionPath('/progress')))
const sessions = ref([])
const selected = computed(() => sessions.value.find(session => session.id === sessionId.value))
const progress = computed(() => data.value?.progress)
const openTickets = computed(() => (data.value?.tickets ?? []).filter(ticket => !['done', 'archived'].includes(ticket.status)))
const rework = computed(() => openTickets.value.filter(ticket => ticket.status === 'rework').length)
const percentage = computed(() => progress.value?.required_total
  ? Math.min(100, Math.max(0, Math.round(100 * progress.value.required_done / progress.value.required_total))) : null)
const links = [
  { to: '/workspace', icon: 'code', title: '项目工作区', text: '打开文件树、编辑代码和查看版本差异' },
  { to: '/agents', icon: 'agents', title: 'Agent 协作', text: '请导师给提示，追踪工单和事件' },
  { to: '/quality', icon: 'check', title: '测试验收', text: '运行公开测试或提交代码快照' },
  { to: '/growth', icon: 'chart', title: '能力成长', text: '查看维度得分和真实评价证据' },
]
watch(sessionId, id => { reset(); if (id) load() }, { immediate: true })
</script>

<template>
  <SessionPicker prefer-active @ready="sessions = $event" />

  <section class="hero-card" aria-labelledby="practice-highlight">
    <p class="eyebrow">当前实训</p>
    <h2 id="practice-highlight">{{ selected?.project_name ?? data?.session.project_name ?? (sessionId ? '继续岗位实训' : '开始你的岗位实训') }}</h2>
    <p v-if="data">会话状态 {{ stateLabel(data.session.status) }}，已完成 {{ progress.required_done }} / {{ progress.required_total }} 个必做工单。</p>
    <p v-else-if="!sessionId">从项目目录选择训练场景，或者在上方切换到已有的实训会话。</p>
    <div class="action-row">
      <RouterLink v-if="sessionId" :to="{ path: '/tickets', query: { session: sessionId } }" class="action-link">查看会话工单 <WorkspaceIcon name="arrow" /></RouterLink>
      <RouterLink to="/training" :class="sessionId ? 'hero-plain-link' : 'action-link'">前往岗位实训中心 <WorkspaceIcon v-if="!sessionId" name="arrow" /></RouterLink>
    </div>
  </section>

  <LoadFeedback :loading="loading" :error="error" @retry="load" />
  <div v-if="data" class="home-grid">
    <section class="work-panel" aria-labelledby="student-todo">
      <div class="panel-heading"><h2 id="student-todo">当前待办</h2><span class="badge">{{ openTickets.length }} 项</span></div>
      <p v-if="!openTickets.length" class="empty-note">暂无待办工单。</p>
      <ul v-else class="business-list">
        <li v-for="ticket in openTickets.slice(0, 4)" :key="ticket.id">
          <div class="row-heading">
            <strong>{{ ticket.code }} · {{ ticket.title }}</strong>
            <span class="badge" :data-tone="ticket.status === 'rework' ? 'warn' : 'muted'">{{ stateLabel(ticket.status) }}</span>
          </div>
        </li>
      </ul>
    </section>
    <section class="work-panel" aria-labelledby="student-progress">
      <div class="panel-heading"><h2 id="student-progress">实训进度</h2><WorkspaceIcon name="target" /></div>
      <template v-if="percentage != null">
        <p class="metric-value">{{ percentage }}%</p>
        <div class="progress-track" role="progressbar" aria-label="必做工单完成进度" :aria-valuenow="percentage"><span :style="{ width: percentage + '%' }"></span></div>
      </template>
      <p v-else class="empty-note">当前会话暂无必做工单。</p>
      <p>待返工 {{ rework }} 项</p>
    </section>
  </div>

  <ul class="feature-links" aria-label="常用实训入口">
    <li v-for="item in links" :key="item.to">
      <RouterLink class="work-panel feature-link" :to="{ path: item.to, query: { session: sessionId || undefined } }">
        <span class="icon-tile"><WorkspaceIcon :name="item.icon" /></span>
        <span class="feature-link-title"><strong>{{ item.title }}</strong><WorkspaceIcon name="arrow" /></span>
        <p>{{ item.text }}</p>
      </RouterLink>
    </li>
  </ul>
</template>
