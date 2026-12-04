<script setup>
import { RouterLink } from 'vue-router'
</script>

<template>
  <p class="workspace-summary">在同一实训会话中查看项目文件、修改代码与跟进质量验收。</p>
  <div class="editor-grid">
    <section class="work-panel" aria-labelledby="files-heading">
      <h2 id="files-heading">项目文件</h2>
      <p>待接入实训会话和授权文件树。</p>
      <RouterLink to="/tickets">查看工单中心</RouterLink>
    </section>
    <section class="work-panel editor-space" aria-labelledby="editor-heading">
      <h2 id="editor-heading">代码工作区</h2>
      <p>会话和文件接口联通后，从文件树打开源码。</p>
    </section>
    <section class="work-panel" aria-labelledby="mentor-heading">
      <h2 id="mentor-heading">技术导师与需求通知</h2>
      <p>待接入导师消息与需求变更。</p>
      <RouterLink to="/agents">查看 Agent 协作</RouterLink>
    </section>
    <section class="work-panel editor-logs" aria-labelledby="test-heading">
      <h2 id="test-heading">测试日志</h2>
      <p>待接入本会话的公开测试记录。</p>
      <RouterLink to="/quality">查看测试验收</RouterLink>
    </section>
  </div>
</template>
