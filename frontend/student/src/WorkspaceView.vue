<script setup>
import { computed, defineAsyncComponent, ref, watch } from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, RouterLink } from 'vue-router'
import { usePortal } from '../../shared/portal.js'
import { useRequest } from '../../shared/useRequest.js'
import { useTrainingSession } from '../../shared/useTrainingSession.js'
import LoadFeedback from '../../shared/LoadFeedback.vue'
import SessionPicker from '../../shared/SessionPicker.vue'
import WorkspaceIcon from '../../shared/WorkspaceIcon.vue'

const CodeEditor = defineAsyncComponent(() => import('./CodeEditor.vue'))
const { auth } = usePortal()
const { sessionId, sessionPath } = useTrainingSession()
const files = useRequest(() => auth.api('GET', sessionPath('/files')))
const diff = useRequest(() => auth.api('GET', sessionPath('/diff')))
const workContext = useRequest(async () => {
  const [progress, tests] = await Promise.all([
    auth.api('GET', sessionPath('/progress')), auth.api('GET', sessionPath('/test-runs')),
  ])
  return {
    tickets: progress.tickets.filter(ticket => ['in_progress', 'rework'].includes(ticket.status)),
    tests: tests.runs.slice(0, 3),
  }
})
const opened = ref(null)
const draft = ref('')
const fileLoading = ref(false)
const savePending = ref(false)
const error = ref('')
const feedback = ref('')
const conflict = ref(false)
const latestFile = ref(null)
let fileRequest = 0
const dirty = computed(() => opened.value && draft.value !== opened.value.content)

function confirmLeaving() {
  return !dirty.value || window.confirm('当前文件还有未保存的改动。要离开工作区吗？')
}

onBeforeRouteLeave(to => to.path === '/login' || confirmLeaving())
onBeforeRouteUpdate((to, from) => to.query.session === from.query.session || confirmLeaving())

watch(sessionId, id => {
  fileRequest += 1
  files.reset()
  diff.reset()
  workContext.reset()
  opened.value = null
  fileLoading.value = false
  error.value = ''
  feedback.value = ''
  conflict.value = false
  latestFile.value = null
  if (id) { files.load(); workContext.load() }
}, { immediate: true })

function filePath(id) {
  return sessionPath('/files/' + encodeURIComponent(id))
}

async function selectFile(id) {
  if (savePending.value) return
  const currentRequest = ++fileRequest
  fileLoading.value = true
  error.value = ''
  feedback.value = ''
  try {
    const { file } = await auth.api('GET', filePath(id))
    if (currentRequest !== fileRequest) return
    opened.value = file
    draft.value = file.content
    conflict.value = false
    latestFile.value = null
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
    const details = failure.fileConflict
    latestFile.value = conflict.value && Number.isInteger(details?.expected_version)
      && typeof details.current_content === 'string'
      ? { version: details.expected_version, content: details.current_content }
      : null
    error.value = conflict.value ? '文件已在其他窗口更新。你的草稿仍保存在编辑器中。' : failure.message
  } finally {
    savePending.value = false
  }
}

function resolveConflict(keepDraft) {
  if (!latestFile.value) return
  const { version, content } = latestFile.value
  opened.value = { ...opened.value, version, content }
  if (!keepDraft) draft.value = content
  latestFile.value = null
  conflict.value = false
  error.value = ''
  diff.reset()
  files.load()
  feedback.value = keepDraft ? '草稿已保留。确认内容后再保存。' : '已载入服务端版本。'
}
</script>

<template>
  <SessionPicker />
  <div v-if="sessionId" class="editor-grid">
    <section class="work-panel" aria-labelledby="files-heading">
      <div class="binding-title"><WorkspaceIcon name="folder" /><h2 id="files-heading">项目文件</h2></div>
      <LoadFeedback :loading="files.loading.value" :error="files.error.value" @retry="files.load" />
      <p v-if="files.data.value?.files.length === 0">暂无文件，开始实训后工作区会初始化。</p>
      <ul v-else-if="files.data.value" class="file-list">
        <li v-for="file in files.data.value.files" :key="file.id">
          <button type="button" class="secondary" :disabled="savePending || (dirty && file.id !== opened?.id)"
            :aria-pressed="file.id === opened?.id" :title="file.path" @click="file.id !== opened?.id && selectFile(file.id)">
            <span class="file-path">{{ file.path }}</span>
          </button>
        </li>
      </ul>
    </section>
    <section class="work-panel editor-space" aria-labelledby="editor-heading">
      <div class="panel-heading"><h2 id="editor-heading">代码工作区</h2><span v-if="opened" class="badge" :data-tone="dirty ? 'warn' : 'muted'">{{ opened.read_only ? '只读' : dirty ? '有未保存修改' : '已保存' }}</span></div>
      <p v-if="fileLoading" role="status">正在读取文件…</p>
      <p v-if="error" class="notice error" role="alert">{{ error }}</p>
      <p v-else-if="feedback" class="notice" role="status">{{ feedback }}</p>
      <p v-if="!opened && !fileLoading" class="empty-note">从项目文件中选择源码。</p>
      <div v-if="opened">
        <p class="preserve-lines">{{ opened.path }} · 版本 {{ opened.version }}{{ opened.read_only ? ' · 只读' : '' }}</p>
        <CodeEditor :key="opened.id" v-model="draft" :language="opened.language"
          :read-only="opened.read_only || savePending || fileLoading" />
        <div class="action-row">
          <button v-if="!opened.read_only" class="primary" type="button" :disabled="!dirty || savePending || conflict || fileLoading" @click="save">
            {{ savePending ? '正在保存…' : '保存代码' }}
          </button>
          <button v-if="dirty && !latestFile" type="button" class="secondary" :disabled="savePending || fileLoading"
            @click="selectFile(opened.id)">{{ conflict ? '丢弃草稿并重新读取' : '放弃未保存更改' }}</button>
        </div>
        <section v-if="latestFile" class="conflict-panel" aria-labelledby="conflict-heading">
          <h3 id="conflict-heading">对比文件版本</h3>
          <div class="business-grid">
            <div>
              <h4>我的草稿</h4>
              <pre class="test-output">{{ draft }}</pre>
            </div>
            <div>
              <h4>服务端版本 {{ latestFile.version }}</h4>
              <pre class="test-output">{{ latestFile.content }}</pre>
            </div>
          </div>
          <div class="action-row">
            <button type="button" class="secondary" @click="resolveConflict(true)">保留草稿并继续编辑</button>
            <button type="button" class="secondary" @click="resolveConflict(false)">放弃草稿，载入服务端版本</button>
          </div>
        </section>
      </div>
    </section>
    <section class="work-panel" aria-labelledby="mentor-heading">
      <div class="binding-title"><WorkspaceIcon name="layers" /><h2 id="mentor-heading">当前工单</h2></div>
      <p v-if="workContext.data.value?.tickets.length === 0" class="empty-note">暂无进行中或待返工工单。</p>
      <ul v-else-if="workContext.data.value" class="business-list">
        <li v-for="ticket in workContext.data.value.tickets" :key="ticket.id"><strong>{{ ticket.code }} · {{ ticket.title }}</strong></li>
      </ul>
      <div class="editor-shortcuts">
        <RouterLink :to="{ path: '/tickets', query: { session: sessionId } }"><WorkspaceIcon name="ticket" />查看同会话工单</RouterLink>
        <RouterLink :to="{ path: '/agents', query: { session: sessionId } }"><WorkspaceIcon name="agents" />导师求助与需求通知</RouterLink>
        <RouterLink v-if="!dirty && !savePending" :to="{ path: '/quality', query: { session: sessionId } }"><WorkspaceIcon name="check" />前往提交验收</RouterLink>
      </div>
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
    <section class="work-panel editor-logs" aria-labelledby="workspace-tests">
      <div class="panel-heading">
        <h2 id="workspace-tests">最近测试</h2>
        <RouterLink v-if="!dirty && !savePending" class="action-link" :to="{ path: '/quality', query: { session: sessionId } }">查看测试日志</RouterLink>
      </div>
      <LoadFeedback :loading="workContext.loading.value" :error="workContext.error.value" @retry="workContext.load" />
      <p v-if="workContext.data.value?.tests.length === 0" class="empty-note">暂无测试记录。</p>
      <ul v-else-if="workContext.data.value" class="business-list">
        <li v-for="run in workContext.data.value.tests" :key="run.id"><strong>{{ run.kind === 'public' ? '公开测试' : '提交验收' }}</strong><p>通过 {{ run.passed }} / {{ run.total }}</p></li>
      </ul>
    </section>
  </div>
</template>
