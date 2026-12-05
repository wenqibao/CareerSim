<script setup>
import { onMounted, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { usePortal } from '../../shared/portal.js'
import { useRequest } from '../../shared/useRequest.js'
import LoadFeedback from '../../shared/LoadFeedback.vue'
import { projectDomainLabel } from '../../shared/businessLabels.js'

const { auth } = usePortal()
const { data, error, loading, load } = useRequest(async () => {
  const [catalog, roster] = await Promise.all([
    auth.api('GET', '/projects'), auth.api('GET', '/manager/students'),
  ])
  return { projects: catalog.projects, students: roster.students }
})
const studentId = ref('')
const projectId = ref('')
const mode = ref('training')
const assigning = ref(false)
const errorMessage = ref('')
const created = ref('')
const template = useRequest(id => auth.api('GET', '/projects/' + encodeURIComponent(id)))

watch(projectId, id => {
  template.reset()
  if (id) template.load(id)
})
async function assign() {
  if (assigning.value || !projectId.value || !studentId.value) return
  assigning.value = true
  errorMessage.value = ''
  created.value = ''
  try {
    const { session } = await auth.api('POST', '/manager/sessions', {
      data: { student_id: studentId.value, project_id: projectId.value, mode: mode.value },
    })
    created.value = {
      id: session.id,
      project: data.value.projects.find(project => project.id === projectId.value)?.name,
    }
  } catch (failure) {
    errorMessage.value = failure.message
  } finally {
    assigning.value = false
  }
}
onMounted(async () => {
  await load()
  if (data.value?.projects.length === 1) projectId.value = data.value.projects[0].id
})
</script>

<template>
  <LoadFeedback :loading="loading" :error="error" @retry="load" />
  <div v-if="data" class="home-grid">
  <form class="work-panel assignment-form project-assignment" @submit.prevent="assign">
    <h2>分配实训项目</h2>
    <p v-if="data.projects.length === 0 || data.students.length === 0">没有可分配的项目或学员。</p>
    <label for="assign-project">项目</label>
    <select id="assign-project" v-model="projectId" required>
      <option value="">选择项目</option>
      <option v-for="project in data.projects" :key="project.id" :value="project.id">{{ project.name }}</option>
    </select>
    <label for="assign-student">学员</label>
    <select id="assign-student" v-model="studentId" required>
      <option value="">选择学员</option>
      <option v-for="student in data.students" :key="student.id" :value="student.id">{{ student.display_name }}</option>
    </select>
    <label for="assign-mode">模式</label>
    <select id="assign-mode" v-model="mode"><option value="training">训练</option><option value="assessment">考核</option></select>
    <button class="primary" :disabled="assigning || !projectId || !studentId">{{ assigning ? '正在分配…' : '分配项目' }}</button>
    <p v-if="errorMessage" class="notice error" role="alert">{{ errorMessage }}</p>
    <div v-else-if="created" class="notice" role="status">
      已为学员分配「{{ created.project }}」。
      <RouterLink :to="{ path: '/tickets', query: { session: created.id } }">查看实训工单</RouterLink>
    </div>
  </form>
  <section class="work-panel" aria-labelledby="project-template-title">
    <div class="panel-heading"><h2 id="project-template-title">任务模板与验收条件</h2></div>
    <p v-if="!projectId" class="empty-note">先选择项目，再查看相应模板。</p>
    <LoadFeedback :loading="template.loading.value" :error="template.error.value" @retry="template.load(projectId)" />
    <template v-if="template.data.value">
      <p class="badge">{{ projectDomainLabel(template.data.value.project.domain) }}</p>
      <h3>{{ template.data.value.project.name }}</h3>
      <p>{{ template.data.value.project.description }}</p>
      <p v-if="!template.data.value.templates.length" class="empty-note">暂无任务模板。</p>
      <ul v-else class="business-list">
        <li v-for="task in template.data.value.templates" :key="task.id">
          <details>
            <summary><strong>{{ task.code }} · {{ task.title }}</strong></summary>
            <p>{{ task.description }}</p>
            <ul><li v-for="criterion in task.acceptance_criteria" :key="criterion">{{ criterion }}</li></ul>
          </details>
        </li>
      </ul>
    </template>
  </section>
  </div>
</template>
