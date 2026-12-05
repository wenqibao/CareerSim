<script setup>
import { onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import { usePortal } from '../../shared/portal.js'
import { useRequest } from '../../shared/useRequest.js'
import LoadFeedback from '../../shared/LoadFeedback.vue'

const { auth } = usePortal()
const { data, loading, error, load } = useRequest(() => auth.api('GET', '/meta/config'))
onMounted(load)
</script>

<template>
  <div class="home-grid">
    <section class="work-panel" aria-labelledby="runtime-config">
      <div class="panel-heading"><h2 id="runtime-config">运行配置</h2><button class="secondary" :disabled="loading" @click="load">刷新</button></div>
      <LoadFeedback :loading="loading" :error="error" @retry="load" />
      <dl v-if="data" class="stat-pairs">
        <div><dt>Agent 运行模式</dt><dd>{{ { rule: '规则模式', model: '模型模式' }[data.model_mode] ?? '未报告' }}</dd></div>
        <div><dt>评价规则版本</dt><dd>{{ data.rules_version }}</dd></div>
        <div><dt>API 版本</dt><dd>{{ data.api_version }}</dd></div>
        <div v-if="data.isolation_mode">
          <dt>测试执行环境</dt>
          <dd>{{ data.isolation_mode === 'container' ? (data.isolation_ready ? '容器隔离' : '容器未就绪') : '本机权限模式' }}</dd>
        </div>
        <div><dt>测试超时</dt><dd>{{ data.test_timeout_ms / 1000 }} 秒</dd></div>
      </dl>
    </section>
    <section class="work-panel" aria-labelledby="export-title">
      <h2 id="export-title">报告管理</h2>
      <p>按会话查看能力报告及对应验收证据。</p>
      <RouterLink to="/skills" class="action-link">查看岗位能力分析</RouterLink>
    </section>
  </div>
</template>
