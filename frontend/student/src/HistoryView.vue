<script setup>
import { onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import { usePortal } from '../../shared/portal.js'
import { useRequest } from '../../shared/useRequest.js'
import { stateLabel, dateLabel, trainingModeLabel } from '../../shared/businessLabels.js'
import LoadFeedback from '../../shared/LoadFeedback.vue'

const { auth } = usePortal()
const { data, loading, error, load } = useRequest(async () => {
  const [account, sessions, catalog] = await Promise.all([
    auth.api('GET', '/students/me/profile'), auth.api('GET', '/sessions'), auth.api('GET', '/projects'),
  ])
  return { account, sessions: sessions.sessions, projects: catalog.projects }
})
onMounted(load)
</script>

<template>
  <LoadFeedback :loading="loading" :error="error" @retry="load" />
  <div v-if="data" class="home-grid">
    <section class="work-panel" aria-labelledby="history-title">
      <h2 id="history-title">实训记录</h2>
      <p v-if="!data.sessions.length" class="empty-note">暂无实训会话。</p>
      <ul v-else class="business-list">
        <li v-for="session in data.sessions" :key="session.id">
          <div class="row-heading">
            <strong>{{ session.project_name ?? data.projects.find(project => project.id === session.project_id)?.name ?? '实训项目' }}</strong>
            <span class="badge">{{ stateLabel(session.status) }}</span>
          </div>
          <p>{{ trainingModeLabel(session.mode) }} · {{ dateLabel(session.created_at) }}</p>
          <div class="action-row">
            <RouterLink :to="{ path: '/tickets', query: { session: session.id } }" class="action-link">查看工单</RouterLink>
            <RouterLink :to="{ path: '/growth', query: { session: session.id } }" class="action-link">查看能力报告</RouterLink>
          </div>
        </li>
      </ul>
    </section>
    <section class="work-panel" aria-labelledby="profile-title">
      <h2 id="profile-title">账号资料</h2>
      <dl class="stat-pairs">
        <div><dt>姓名</dt><dd>{{ data.account.student.display_name }}</dd></div>
        <div><dt>账号</dt><dd>{{ data.account.student.username }}</dd></div>
        <div><dt>能力画像</dt><dd>{{ data.account.profile ? '已生成' : '待生成' }}</dd></div>
      </dl>
    </section>
  </div>
</template>
