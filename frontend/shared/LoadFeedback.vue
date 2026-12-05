<script setup>
defineProps({
  loading: Boolean,
  error: { type: String, default: '' },
})
defineEmits(['retry'])
</script>

<template>
  <div v-if="error" class="notice error" role="alert">
    {{ error }} <button type="button" class="secondary" @click="$emit('retry')">重试</button>
  </div>
  <p v-else-if="loading" role="status">正在加载…</p>
</template>
