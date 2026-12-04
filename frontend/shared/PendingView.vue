<script setup>
defineProps({ summary: { type: String, required: true } })
</script>

<template>
  <p class="workspace-summary">{{ summary }}</p>
  <section class="pending" aria-labelledby="pending-title">
    <h2 id="pending-title">等待业务接口联调</h2>
    <p>本页尚未接入业务数据。</p>
  </section>
</template>
