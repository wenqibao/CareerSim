import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'

export function useTrainingSession() {
  const route = useRoute()
  const router = useRouter()
  const sessionId = computed(() => typeof route.query.session === 'string' ? route.query.session : '')
  const sessionPath = (suffix = '') => '/sessions/' + encodeURIComponent(sessionId.value) + suffix
  function chooseSession(id) {
    return router.replace({ query: { ...route.query, session: id || undefined } })
  }
  return { sessionId, sessionPath, chooseSession }
}
