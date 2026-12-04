<script setup>
import { RouterLink } from 'vue-router'

const views = [
  { to: '/students', title: '学员与进度', text: '按学员查看授权会话、训练进度与实训证据。' },
  { to: '/tickets', title: '工单调度', text: '查看工单优先级、返工与人工干预记录。' },
  { to: '/agents', title: 'Agent 运行监管', text: '追踪同一会话的事件、工具调用和异常。' },
  { to: '/quality', title: '质量验收', text: '对照提交版本查看测试与回归结果。' },
]
</script>

<template>
  <p class="workspace-summary">按会话查看训练、工单和质量证据。</p>
  <p class="pending" role="status">驾驶舱统计待接入统一后端。</p>
  <ul class="dashboard-grid" aria-label="监管入口">
    <li v-for="view in views" :key="view.to" class="work-panel">
      <h2><RouterLink :to="view.to">{{ view.title }}</RouterLink></h2>
      <p>{{ view.text }}</p>
    </li>
  </ul>
</template>
