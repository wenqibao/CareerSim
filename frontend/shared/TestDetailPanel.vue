<script setup>
import { onMounted } from 'vue'
import { usePortal } from './portal.js'
import { useRequest } from './useRequest.js'
import LoadFeedback from './LoadFeedback.vue'
import TestRunDetails from './TestRunDetails.vue'

const props = defineProps({
  id: { type: String, required: true },
  runId: { type: String, required: true },
  statusLabel: { type: Function, required: true },
  tickets: Array,
  submissions: Array,
  manager: Boolean,
})
defineEmits(['close'])
const { auth } = usePortal()
const { data, loading, error, load } = useRequest(() => auth.api('GET', '/test-runs/' + encodeURIComponent(props.runId)))
onMounted(load)
</script>

<template>
  <section :id="id" class="ticket-detail test-details" :aria-labelledby="`${id}-title`">
    <div class="panel-heading">
      <h3 :id="`${id}-title`" tabindex="-1">测试详情</h3>
      <button type="button" class="secondary" @click="$emit('close')">关闭详情</button>
    </div>
    <LoadFeedback :loading="loading" :error="error" @retry="load" />
    <TestRunDetails v-if="data?.run" :run="data.run" :manager="manager"
      :status-label="statusLabel" :tickets="tickets" :submissions="submissions" />
  </section>
</template>

<style scoped>
.test-details { min-width: 0; padding: 1rem; border: 1px solid var(--divider); border-radius: 12px; }
.test-details > .panel-heading { margin-bottom: .65rem; }
.test-details h3 { scroll-margin-top: 4.5rem; margin-bottom: 0; }
</style>
