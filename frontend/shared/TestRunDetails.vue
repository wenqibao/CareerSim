<script setup>
import { computed } from 'vue'
import { RouterLink } from 'vue-router'
import { dateLabel, stateLabel } from './businessLabels.js'

const props = defineProps({
  run: { type: Object, required: true },
  tickets: { type: Array, default: () => [] },
  submissions: { type: Array, default: () => [] },
  manager: Boolean,
  statusLabel: { type: Function, required: true },
})

const runCases = computed(() => props.run.results ?? [])
const hiddenCases = computed(() => runCases.value.filter(item => item.hidden))
const visibleCases = computed(() => props.manager ? runCases.value : runCases.value.filter(item => !item.hidden))
const hiddenFailures = computed(() => hiddenCases.value.filter(item => item.status === 'fail').length)
const hiddenPasses = computed(() => hiddenCases.value.filter(item => item.status === 'pass').length)
const hiddenSkipped = computed(() => hiddenCases.value.filter(item => item.status === 'skip').length)
const totalSkipped = computed(() => runCases.value.filter(item => item.status === 'skip').length)
const submission = computed(() => props.submissions.find(item => item.id === props.run.submission_id || item.test_run_id === props.run.id))
const ticket = computed(() => props.tickets.find(item => item.id === (props.run.ticket_id ?? submission.value?.ticket_id)))
const parentTicket = computed(() => props.tickets.find(item => item.id === ticket.value?.parent_ticket_id))
const scope = computed(() => {
  if (!ticket.value) return []
  return [...new Set([...(parentTicket.value?.acceptance_criteria ?? []), ...(ticket.value.acceptance_criteria ?? [])])]
})
const bugs = computed(() => ticket.value && ticket.value.type !== 'bug'
  ? props.tickets.filter(item => item.type === 'bug' && item.parent_ticket_id === ticket.value.id) : [])
const kind = computed(() => props.run.kind === 'public' ? '公开测试' : '提交验收')
const scopeTitle = computed(() => ticket.value?.title || (props.run.kind === 'public' ? '工作区公开用例' : '工单验收套件'))
const done = computed(() => !['queued', 'running'].includes(props.run.status))
const nextStep = computed(() => {
  const { status, kind: runKind } = props.run
  if (status === 'timeout') return '本次执行超过时限。复测前先检查循环、重复请求和异步操作能否正常结束。'
  if (status === 'infra_error') return '执行环境异常，结果未形成验收结论。可重新运行。若反复出现，请联系经理检查测试环境。'
  if (status === 'failed') {
    return runKind === 'public'
      ? '优先查看下方失败用例的实际输出。修复并保存代码后，再运行公开测试对比。'
      : '对照工单标准核对受影响的业务行为。已有返工工单时，先查看返工说明，再修改代码并运行公开自测。'
  }
  return ''
})

function duration(value) {
  if (!Number.isFinite(value) || value <= 0) return '—'
  return value < 1000 ? `${value} ms` : `${Math.round(value / 100) / 10} 秒`
}

function tone(result) {
  if (['passed', 'pass'].includes(result)) return undefined
  return ['failed', 'fail', 'timeout', 'infra_error'].includes(result) ? 'warn' : 'muted'
}
</script>

<template>
  <div class="run-description">
    <header class="row-heading run-header">
      <div><p>{{ kind }}</p><h3>{{ scopeTitle }}</h3></div>
      <span class="badge" :data-tone="tone(run.status)">{{ statusLabel(run.status) }}</span>
    </header>

    <dl v-if="done" class="run-counts" aria-label="执行概况">
      <div><dt>执行用例</dt><dd>{{ run.total }}</dd></div>
      <div><dt>通过</dt><dd>{{ run.passed }}</dd></div>
      <div :data-failed="run.failed > 0"><dt>未通过</dt><dd>{{ run.failed }}</dd></div>
      <div v-if="totalSkipped"><dt>跳过</dt><dd>{{ totalSkipped }}</dd></div>
      <div><dt>执行耗时</dt><dd>{{ duration(run.duration_ms) }}</dd></div>
    </dl>
    <dl class="run-meta">
      <div v-if="run.started_at"><dt>开始时间</dt><dd>{{ dateLabel(run.started_at) }}</dd></div>
      <div v-if="ticket"><dt>关联工单</dt><dd>{{ ticket.code }}<template v-if="parentTicket"> · 父工单 {{ parentTicket.code }} {{ parentTicket.title }}</template></dd></div>
      <div v-if="submission"><dt>提交记录</dt><dd>第 {{ submission.attempt }} 次提交 · {{ dateLabel(submission.created_at) }}</dd></div>
      <div v-if="run.workspace_version || submission?.workspace_version"><dt>测试版本</dt><dd><code>{{ run.workspace_version || submission.workspace_version }}</code></dd></div>
    </dl>
    <p v-if="submission?.summary" class="submission-note preserve-lines"><strong>提交说明</strong> {{ submission.summary }}</p>

    <section v-if="scope.length" class="run-scope" aria-label="工单验收标准">
      <h3>验收标准</h3>
      <p>以下标准来自关联工单，执行结果见下方测试记录。</p>
      <ul><li v-for="criterion in scope" :key="criterion">{{ criterion }}</li></ul>
    </section>

    <section v-if="nextStep" class="test-next notice" :class="{ error: run.status === 'failed' }" aria-label="下一步">
      <h3>下一步</h3>
      <p>{{ nextStep }}</p>
      <ul v-if="bugs.length" class="business-list">
        <li v-for="bug in bugs" :key="bug.id"><strong>{{ bug.code }} · {{ bug.title }}</strong><p>{{ stateLabel(bug.status) }}</p></li>
      </ul>
      <div class="action-row">
        <RouterLink :to="{ path: '/tickets', query: { session: run.session_id } }">查看关联工单和返工</RouterLink>
        <RouterLink v-if="!manager" :to="{ path: '/workspace', query: { session: run.session_id } }">打开项目工作区</RouterLink>
      </div>
    </section>

    <section v-if="!manager && hiddenCases.length" class="run-results" aria-label="工单验收结果">
      <h3>工单验收结果</h3>
      <p>共 {{ hiddenCases.length }} 项，{{ hiddenPasses }} 项通过，{{ hiddenFailures }} 项未通过<span v-if="hiddenSkipped">，{{ hiddenSkipped }} 项跳过</span>。</p>
      <details>
        <summary>查看逐项执行记录</summary>
        <div class="table-scroll"><table class="data-table" aria-label="验收用例执行记录">
          <thead><tr><th scope="col">记录</th><th scope="col">结果</th><th scope="col">耗时</th></tr></thead>
          <tbody>
            <tr v-for="(item, index) in hiddenCases" :key="item.id ?? index">
              <th scope="row">第 {{ index + 1 }} 项</th><td><span class="badge" :data-tone="tone(item.status)">{{ statusLabel(item.status) }}</span></td><td>{{ duration(item.duration_ms) }}</td>
            </tr>
          </tbody>
        </table></div>
      </details>
    </section>

    <section v-if="visibleCases.length" class="run-results" :aria-label="manager ? '逐项用例结果' : '公开用例结果'">
      <h3>{{ manager ? '逐项用例结果' : '公开用例结果' }}</h3>
      <ul class="business-list">
        <li v-for="(item, index) in visibleCases" :key="item.id ?? index">
          <div class="row-heading"><strong>{{ item.case_name }}</strong><span class="badge" :data-tone="tone(item.status)">{{ statusLabel(item.status) }}</span></div>
          <p v-if="item.duration_ms > 0">耗时 {{ duration(item.duration_ms) }}</p>
          <details v-if="item.message" :open="item.status === 'fail'">
            <summary>诊断输出</summary><pre class="test-output preserve-lines">{{ item.message }}</pre>
          </details>
        </li>
      </ul>
    </section>
    <p v-if="!runCases.length" class="empty-note">本轮暂无逐项用例结果。</p>
    <details v-if="manager && run.output_excerpt" class="run-results">
      <summary>执行器原始输出</summary>
      <pre class="test-output">{{ run.output_excerpt }}</pre>
    </details>
  </div>
</template>

<style scoped>
.run-description { display: grid; grid-template-columns: minmax(0, 1fr); gap: 1rem; min-width: 0; }
.run-header h3 { font-size: 1.18rem; margin: .2rem 0 0; overflow-wrap: anywhere; }
.run-counts { display: grid; grid-template-columns: repeat(auto-fit, minmax(7rem, 1fr)); gap: .55rem; }
.run-counts > div { background: var(--canvas); border: 1px solid var(--divider); border-radius: 10px; padding: .65rem .8rem; }
.run-counts dt, .run-meta dt { font-size: .79rem; color: var(--muted); }
.run-counts dd { margin: .2rem 0 0; font-size: 1rem; font-weight: 700; font-variant-numeric: tabular-nums; }
.run-counts [data-failed='true'] dd { color: var(--warning); }
.run-meta { display: flex; gap: .65rem 1.5rem; flex-wrap: wrap; }
.run-meta dd { margin: .2rem 0 0; font-size: .86rem; overflow-wrap: anywhere; }
.run-scope, .run-results { padding-top: .75rem; border-top: 1px solid var(--divider); }
.run-scope ul { padding-left: 1.3rem; margin-top: .45rem; }
.run-scope li + li { margin-top: .3rem; }
.run-results details, .test-next .action-row { margin-top: .5rem; }
.run-results .test-output { max-width: 100%; margin-top: .45rem; overflow-wrap: anywhere; }
.run-results th[scope='row'] { font-weight: 550; text-align: left; }
</style>
