<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { RouterLink } from 'vue-router'
import { usePortal } from '../../shared/portal.js'
import { useRequest } from '../../shared/useRequest.js'
import { useTrainingSession } from '../../shared/useTrainingSession.js'
import LoadFeedback from '../../shared/LoadFeedback.vue'
import SessionPicker from '../../shared/SessionPicker.vue'

const CodeEditor = defineAsyncComponent(() => import('./CodeEditor.vue'))
const { auth } = usePortal()
const { sessionId, sessionPath } = useTrainingSession()
const files = useRequest(() => auth.api('GET', sessionPath('/files')))
const diff = useRequest(() => auth.api('GET', sessionPath('/diff')))
const opened = ref(null)
const draft = ref('')
const activeFile = ref('')
const fileLoading = ref(false)
const savePending = ref(false)
const error = ref('')
const feedback = ref('')
const conflict = ref(false)
let fileRequest = 0
const dirty = computed(() => opened.value && draft.value !== opened.value.content)

watch(sessionId, id => {
  fileRequest += 1
  files.reset()
  diff.reset()
  opened.value = null
  activeFile.value = ''
  fileLoading.value = false
  error.value = ''
  feedback.value = ''
  conflict.value = false
  if (id) files.load()
}, { immediate: true })

function filePath(id) {
  return sessionPath('/files/' + encodeURIComponent(id))
}

async function selectFile(id) {
  if (savePending.value) return
  const currentRequest = ++fileRequest
  activeFile.value = id
  fileLoading.value = true
  error.value = ''
  feedback.value = ''
  try {
    const { file } = await auth.api('GET', filePath(id))
    if (currentRequest !== fileRequest) return
    opened.value = file
    draft.value = file.content
    conflict.value = false
  } catch (failure) {
    if (currentRequest === fileRequest) error.value = failure.message
  } finally {
    if (currentRequest === fileRequest) fileLoading.value = false
  }
}

async function save() {
  if (savePending.value || !dirty.value || opened.value.read_only || conflict.value) return
  const currentRequest = fileRequest
  savePending.value = true
  error.value = ''
  feedback.value = ''
  try {
    const { file } = await auth.api('PUT', filePath(opened.value.id), {
      data: { content: draft.value, base_version: opened.value.version },
    })
    if (currentRequest !== fileRequest) return
    opened.value = file
    draft.value = file.content
    diff.reset()
    feedback.value = '已保存至版本 ' + file.version
    await files.load()
  } catch (failure) {
    if (currentRequest !== fileRequest) return
    conflict.value = failure.code === 'FILE_VERSION_CONFLICT'
    error.value = conflict.value ? '服务端已有更新。草稿保留在编辑器，可复制后重新读取。' : failure.message
  } finally {
    savePending.value = false
  }
}
</script>

<template>
  <p class="workspace-summary">在同一实训会话中查看项目文件、修改代码与核对差异。</p>
  <SessionPicker />
  <div v-if="sessionId" class="editor-grid">
    <section class="work-panel" aria-labelledby="files-heading">
      <h2 id="files-heading">项目文件</h2>
      <LoadFeedback :loading="files.loading.value" :error="files.error.value" @retry="files.load" />
      <p v-if="files.data.value?.files.length === 0">暂无文件，开始实训后工作区会初始化。</p>
      <ul v-else-if="files.data.value" class="file-list">
        <li v-for="file in files.data.value.files" :key="file.id">
          <button type="button" class="secondary" :disabled="savePending || (dirty && file.id !== opened?.id)"
            :aria-pressed="file.id === opened?.id" @click="file.id !== opened?.id && selectFile(file.id)">{{ file.path }}</button>
        </li>
      </ul>
      <RouterLink :to="{ path: '/tickets', query: { session: sessionId } }">查看同会话工单</RouterLink>
    </section>
    <section class="work-panel editor-space" aria-labelledby="editor-heading">
      <h2 id="editor-heading">代码工作区</h2>
      <p v-if="fileLoading" role="status">正在读取文件…</p>
      <p v-if="error" class="notice error" role="alert">{{ error }}</p>
      <p v-else-if="feedback" class="notice" role="status">{{ feedback }}</p>
      <p v-if="!opened && !fileLoading">从项目文件中选择源码。</p>
      <div v-if="opened">
        <p class="preserve-lines">{{ opened.path }} · 版本 {{ opened.version }}{{ opened.read_only ? ' · 只读' : '' }}</p>
        <CodeEditor :key="opened.id" v-model="draft" :language="opened.language"
          :read-only="opened.read_only || savePending || fileLoading" />
        <div class="action-row">
          <button v-if="!opened.read_only" class="secondary" type="button" :disabled="!dirty || savePending || conflict || fileLoading" @click="save">
            {{ savePending ? '正在保存…' : '保存代码' }}
          </button>
          <button v-if="dirty" type="button" class="secondary" :disabled="savePending || fileLoading"
            @click="selectFile(opened.id)">{{ conflict ? '丢弃草稿并重新读取' : '放弃未保存更改' }}</button>
        </div>
      </div>
    </section>
    <section class="work-panel" aria-labelledby="mentor-heading">
      <h2 id="mentor-heading">技术导师与需求通知</h2>
      <RouterLink :to="{ path: '/agents', query: { session: sessionId } }">查看 Agent 与事件</RouterLink>
    </section>
    <section class="work-panel editor-logs" aria-labelledby="diff-heading">
      <div class="panel-heading">
        <h2 id="diff-heading">代码差异</h2>
        <button class="secondary" type="button" :disabled="diff.loading.value" @click="diff.load">查看已保存差异</button>
      </div>
      <LoadFeedback :loading="diff.loading.value" :error="diff.error.value" @retry="diff.load" />
      <p v-if="diff.data.value?.files.length === 0">工作区尚未形成已保存差异。</p>
      <details v-for="file in diff.data.value?.files ?? []" :key="file.file_id" open>
        <summary>{{ file.path }} · +{{ file.added }} / −{{ file.removed }}</summary>
        <pre>{{ file.patch }}</pre>
      </details>
    </section>
  </div>
</template>
