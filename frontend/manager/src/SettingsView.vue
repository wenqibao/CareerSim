<script setup>
import { onMounted } from 'vue'
import { RouterLink } from 'vue-router'
import { usePortal } from '../../shared/portal.js'
import { useRequest } from '../../shared/useRequest.js'
import LoadFeedback from '../../shared/LoadFeedback.vue'
import { dateLabel } from '../../shared/businessLabels.js'

const { auth } = usePortal()
const { data, loading, error, load } = useRequest(() => auth.api('GET', '/meta/config'))
const modelCheck = useRequest(() => auth.api('POST', '/meta/model-check', { timeout: 20000 }))
const missingLabels = { LLM_BASE_URL: '接口地址', LLM_API_KEY: 'API Key', LLM_MODEL: '模型名称' }
function refresh() {
  modelCheck.reset()
  return load()
}
onMounted(load)
</script>

<template>
  <div class="home-grid">
    <section class="work-panel" aria-labelledby="runtime-config">
      <div class="panel-heading"><h2 id="runtime-config">运行配置</h2><button class="secondary" :disabled="loading" @click="refresh">刷新</button></div>
      <LoadFeedback :loading="loading" :error="error" @retry="load" />
      <dl v-if="data" class="stat-pairs">
        <div><dt>评价规则版本</dt><dd>{{ data.rules_version }}</dd></div>
        <div><dt>API 版本</dt><dd>{{ data.api_version }}</dd></div>
        <div v-if="data.isolation_mode">
          <dt>测试执行环境</dt>
          <dd>{{ data.isolation_mode === 'container' ? (data.isolation_ready ? '容器隔离' : '容器未就绪') : '本机权限模式' }}</dd>
        </div>
        <div><dt>测试超时</dt><dd>{{ data.test_timeout_ms / 1000 }} 秒</dd></div>
      </dl>
    </section>
    <section class="work-panel" aria-labelledby="runtime-model">
      <div class="panel-heading"><h2 id="runtime-model">Agent 模型连接</h2>
        <button v-if="data?.model_config?.configured" class="secondary" :disabled="modelCheck.loading.value" @click="modelCheck.load">验证模型连接</button>
      </div>
      <template v-if="data?.model_config">
        <dl class="stat-pairs">
          <div><dt>当前运行模式</dt><dd>{{ data.model_mode === 'model' ? '大模型模式' : '规则模式' }}</dd></div>
          <div v-if="data.model_config.configured"><dt>模型名称</dt><dd>{{ data.model_config.model }}</dd></div>
          <div v-else><dt>待配置</dt><dd>{{ data.model_config.missing.map(key => missingLabels[key] ?? key).join('、') }}</dd></div>
        </dl>
        <p v-if="data.model_config.configured">配置会用于新触发的 Agent 运行。通过连接测试可确认服务商支持工具调用。</p>
        <p v-else>在后端 <code>backend/.env</code> 配置模型地址、API Key 和模型名称，重启后端后验证连接。</p>
        <LoadFeedback :loading="modelCheck.loading.value" :error="modelCheck.error.value" @retry="modelCheck.load" />
        <p v-if="modelCheck.data.value ?? data.model_config.last_check" class="notice" :class="{ error: !(modelCheck.data.value ?? data.model_config.last_check).ok }" role="status">
          {{ (modelCheck.data.value ?? data.model_config.last_check).message }} · {{ dateLabel((modelCheck.data.value ?? data.model_config.last_check).checked_at) }}
        </p>
      </template>
    </section>
    <section class="work-panel" aria-labelledby="export-title">
      <h2 id="export-title">报告管理</h2>
      <p>按会话查看能力报告及对应验收证据。</p>
      <RouterLink to="/skills" class="action-link">查看岗位能力分析</RouterLink>
    </section>
  </div>
</template>
