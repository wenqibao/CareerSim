<script setup>
import { computed, ref } from 'vue'
import { usePortal } from './portal.js'

const props = defineProps({ ticket: { type: Object, required: true } })
const emit = defineEmits(['saved'])
const { auth } = usePortal()
const priorities = ['P0', 'P1', 'P2', 'P3']
const priority = ref(props.ticket.priority)
const note = ref('')
const reason = ref('')
const saving = ref(false)
const error = ref('')
const canSave = computed(() => (priority.value !== props.ticket.priority || note.value.trim()) && reason.value.trim())

async function save() {
  if (!canSave.value || saving.value) return
  saving.value = true
  error.value = ''
  try {
    const data = { reason: reason.value.trim() }
    if (priority.value !== props.ticket.priority) data.priority = priority.value
    if (note.value.trim()) data.note = note.value.trim()
    const { ticket } = await auth.api('PATCH', '/manager/tickets/' + encodeURIComponent(props.ticket.id), { data })
    note.value = ''
    reason.value = ''
    priority.value = ticket.priority
    emit('saved', ticket)
  } catch (failure) {
    error.value = failure.message
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <form class="assignment-form ticket-detail" @submit.prevent="save">
    <h3>工单干预</h3>
    <label for="intervention-priority">调整优先级</label>
    <select id="intervention-priority" v-model="priority" :disabled="saving">
      <option v-for="item in priorities" :key="item">{{ item }}</option>
    </select>
    <label for="intervention-note">追加说明</label>
    <textarea id="intervention-note" v-model="note" rows="2" maxlength="800" :disabled="saving"></textarea>
    <label for="intervention-reason">操作原因（必填）</label>
    <input id="intervention-reason" v-model="reason" maxlength="300" required :disabled="saving">
    <button class="secondary" :disabled="!canSave || saving">{{ saving ? '正在保存…' : '保存干预' }}</button>
    <p v-if="error" class="notice error" role="alert">{{ error }}</p>
  </form>
</template>
