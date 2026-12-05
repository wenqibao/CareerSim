import { onScopeDispose, ref, shallowRef } from 'vue'

export function useRequest(loader) {
  const data = shallowRef(null)
  const loading = ref(false)
  const error = ref('')
  let version = 0

  function reset() {
    version += 1
    data.value = null
    loading.value = false
    error.value = ''
  }

  async function load(...args) {
    const requestVersion = ++version
    loading.value = true
    error.value = ''
    try {
      const result = await loader(...args)
      if (requestVersion === version) data.value = result
    } catch (failure) {
      if (requestVersion === version) error.value = failure.message
    } finally {
      if (requestVersion === version) loading.value = false
    }
  }

  onScopeDispose(reset)
  return { data, loading, error, load, reset }
}
