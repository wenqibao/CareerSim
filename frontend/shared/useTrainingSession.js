import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'

export function useTrainingSession() {
  const route = useRoute()
  const router = useRouter()
  const sessionId = computed(() => typeof route.query.session === 'string' ? route.query.session : '')
  const sessionPath = (suffix = '') => '/sessions/' + encodeURIComponent(sessionId.value) + suffix
  function chooseSession(id) {
    const query = { ...route.query, session: id || undefined }
    if (id !== sessionId.value) {
      delete query.event
      delete query.ticket
    }
    return router.replace({ query })
  }
  return { sessionId, sessionPath, chooseSession }
}
