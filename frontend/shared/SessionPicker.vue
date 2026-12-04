<script setup>
import { computed, onMounted } from 'vue'
import { usePortal } from './portal.js'
import { useRequest } from './useRequest.js'
import { useTrainingSession } from './useTrainingSession.js'
import LoadFeedback from './LoadFeedback.vue'

const { auth, portal } = usePortal()
const { sessionId, chooseSession } = useTrainingSession()
const manager = portal.role === 'manager'
const { data, loading, error, load } = useRequest(() => auth.api('GET', manager ? '/manager/sessions' : '/sessions'))
const choices = computed(() => data.value?.sessions ?? [])
onMounted(load)
</script>

<template>
  <div class="session-strip">
    <label for="training-session">实训会话</label>
    <select id="training-session" :value="sessionId" :disabled="loading" @change="chooseSession($event.target.value)">
      <option value="">选择会话</option>
      <option v-if="sessionId && !choices.some(item => item.id === sessionId)" :value="sessionId">{{ sessionId }}</option>
      <option v-for="item in choices" :key="item.id" :value="item.id">
        {{ [item.student_name, item.project_name, item.id].filter(Boolean).join(' · ') }}
      </option>
    </select>
    <LoadFeedback :loading="loading" :error="error" @retry="load" />
    <p v-if="data && choices.length === 0">暂无实训会话。</p>
  </div>
</template>
