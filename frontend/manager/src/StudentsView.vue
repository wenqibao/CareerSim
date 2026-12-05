<script setup>
import { computed, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { usePortal } from '../../shared/portal.js'
import { useRequest } from '../../shared/useRequest.js'
import { stateLabel, trainingModeLabel } from '../../shared/businessLabels.js'
import LoadFeedback from '../../shared/LoadFeedback.vue'

const { auth } = usePortal()
const { data, error, loading, load } = useRequest(() => auth.api('GET', '/manager/students'))
const catalog = useRequest(() => auth.api('GET', '/projects'))
const projectNames = computed(() => new Map((catalog.data.value?.projects ?? []).map(project => [project.id, project.name])))
const activeId = ref('')
const query = ref('')
const filtered = computed(() => {
  const search = query.value.trim().toLowerCase()
  return (data.value?.students ?? []).filter(student =>
    [student.display_name, student.username].some(value => value?.toLowerCase().includes(search)),
  )
})
const detail = useRequest(id => auth.api('GET', '/manager/students/' + encodeURIComponent(id)))
function open(id) {
  activeId.value = id
  detail.reset()
  return detail.load(id)
}
onMounted(() => {
  load()
  catalog.load()
})
</script>

<template>
  <LoadFeedback :loading="loading" :error="error" @retry="load" />
  <div v-if="data" class="business-grid">
    <section class="work-panel">
      <div class="panel-heading">
        <h2>学员列表</h2>
        <input v-model="query" type="search" aria-label="搜索学员" placeholder="搜索姓名或账号">
      </div>
      <p v-if="!filtered.length" class="empty-note">{{ data.students.length ? '没有匹配的学员。' : '暂无学员。' }}</p>
      <div v-else class="table-scroll">
        <table class="data-table">
          <thead><tr><th scope="col">学员</th><th scope="col">会话</th><th scope="col">近期评分</th><th scope="col">详情</th></tr></thead>
          <tbody>
            <tr v-for="student in filtered" :key="student.id">
              <td><strong>{{ student.display_name }}</strong></td>
              <td>{{ student.sessions_total }}</td>
              <td>{{ student.latest_score ?? '未评估' }}</td>
              <td><button class="secondary" type="button" @click="open(student.id)">查看 {{ student.display_name }} 详情</button></td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
    <section v-if="activeId" class="work-panel">
      <h2>学员详情</h2>
      <LoadFeedback :loading="detail.loading.value" :error="detail.error.value" @retry="open(activeId)" />
      <div v-if="detail.data.value">
        <strong>{{ detail.data.value.student.display_name }}</strong>
        <p v-if="detail.data.value.sessions.length === 0">该学员暂无实训会话。</p>
        <ul v-else class="business-list">
          <li v-for="session in detail.data.value.sessions" :key="session.id">
            <strong>{{ session.project_name ?? projectNames.get(session.project_id) ?? '实训项目' }}</strong>
            <p>{{ trainingModeLabel(session.mode) }} · {{ stateLabel(session.status) }} · 工单完成 {{ session.progress.required_done }} / {{ session.progress.required_total }}</p>
            <div class="action-row">
              <RouterLink class="action-link" :to="{ path: '/tickets', query: { session: session.id } }">工单</RouterLink>
              <RouterLink class="action-link" :to="{ path: '/quality', query: { session: session.id } }">测试</RouterLink>
              <RouterLink class="action-link" :to="{ path: '/skills', query: { session: session.id } }">评价证据</RouterLink>
            </div>
          </li>
        </ul>
      </div>
    </section>
  </div>
</template>
