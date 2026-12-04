<script setup>
import { onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { usePortal } from '../../shared/portal.js'
import { useRequest } from '../../shared/useRequest.js'
import { stateLabel } from '../../shared/businessLabels.js'
import LoadFeedback from '../../shared/LoadFeedback.vue'

const { auth } = usePortal()
const { data, error, loading, load } = useRequest(() => auth.api('GET', '/manager/students'))
const activeId = ref('')
const detail = useRequest(id => auth.api('GET', '/manager/students/' + encodeURIComponent(id)))
function open(id) {
  activeId.value = id
  detail.reset()
  return detail.load(id)
}
onMounted(load)
</script>

<template>
  <LoadFeedback :loading="loading" :error="error" @retry="load" />
  <div v-if="data" class="business-grid">
    <section class="work-panel">
      <h2>学员列表</h2>
      <p v-if="data.students.length === 0">暂无学员。</p>
      <ul v-else class="business-list">
        <li v-for="student in data.students" :key="student.id">
          <strong>{{ student.display_name }}</strong>
          <p>会话 {{ student.sessions_total }} · 近期评分 {{ student.latest_score ?? '未评估' }}</p>
          <button class="secondary" type="button" @click="open(student.id)">查看 {{ student.display_name }} 详情</button>
        </li>
      </ul>
    </section>
    <section v-if="activeId" class="work-panel">
      <h2>学员详情</h2>
      <LoadFeedback :loading="detail.loading.value" :error="detail.error.value" @retry="open(activeId)" />
      <div v-if="detail.data.value">
        <strong>{{ detail.data.value.student.display_name }}</strong>
        <p v-if="detail.data.value.sessions.length === 0">该学员暂无实训会话。</p>
        <ul v-else class="business-list">
          <li v-for="session in detail.data.value.sessions" :key="session.id">
            <RouterLink :to="{ path: '/tickets', query: { session: session.id } }">{{ session.id }}</RouterLink>
            <p>{{ stateLabel(session.status) }} · 工单完成 {{ session.progress.required_done }} / {{ session.progress.required_total }}</p>
          </li>
        </ul>
      </div>
    </section>
  </div>
</template>
