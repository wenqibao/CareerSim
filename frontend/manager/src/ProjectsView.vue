<script setup>
import { onMounted, ref } from 'vue'
import { usePortal } from '../../shared/portal.js'
import { useRequest } from '../../shared/useRequest.js'
import LoadFeedback from '../../shared/LoadFeedback.vue'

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
async function assign() {
  if (assigning.value || !projectId.value || !studentId.value) return
  assigning.value = true
  errorMessage.value = ''
  created.value = ''
  try {
    const { session } = await auth.api('POST', '/manager/sessions', {
      data: { student_id: studentId.value, project_id: projectId.value, mode: mode.value },
    })
    created.value = session.id
  } catch (failure) {
    errorMessage.value = failure.message
  } finally {
    assigning.value = false
  }
}
onMounted(load)
</script>

<template>
  <LoadFeedback :loading="loading" :error="error" @retry="load" />
  <form v-if="data" class="work-panel assignment-form" @submit.prevent="assign">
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
    <button class="secondary" :disabled="assigning || !projectId || !studentId">{{ assigning ? '正在分配…' : '分配项目' }}</button>
    <p v-if="errorMessage" class="notice error" role="alert">{{ errorMessage }}</p>
    <p v-else-if="created" class="notice" role="status">已创建实训会话 {{ created }}</p>
  </form>
</template>
