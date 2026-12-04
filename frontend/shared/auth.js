import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { ApiError, currentUser, logIn, logOut, request } from './api.js'

function recognizedUser(user) {
  return user && ['student', 'manager'].includes(user.role)
    && typeof user.username === 'string'
    && typeof user.display_name === 'string'
}

function readSession(key) {
  try {
    return JSON.parse(sessionStorage.getItem(key))
  } catch {
    return null
  }
}

export function createAuthStore(role) {
  const key = 'careersim:' + role
  return defineStore('auth', () => {
    const active = ref(null)
    const user = ref(null)
    const notice = ref('')
    const signedIn = computed(() => Boolean(user.value && active.value))
    let expiryTimer

    function clear() {
      clearTimeout(expiryTimer)
      active.value = null
      user.value = null
      sessionStorage.removeItem(key)
    }

    function expire() {
      clear()
      notice.value = '登录已过期，请重新登录。'
    }

    function checkExpiry() {
      if (!active.value) return
      clearTimeout(expiryTimer)
      const remaining = active.value.expiresAt - Date.now()
      if (remaining <= 0) {
        expire()
        return
      }
      expiryTimer = setTimeout(checkExpiry, Math.min(remaining, 2147483647))
    }

    function establish(session, identity) {
      active.value = session
      user.value = identity
      sessionStorage.setItem(key, JSON.stringify(session))
      checkExpiry()
    }

    async function restore() {
      const session = readSession(key)
      if (!session) return
      if (typeof session.token !== 'string' || !session.token
        || !Number.isFinite(session.expiresAt) || session.expiresAt <= Date.now()) {
        expire()
        return
      }

      try {
        const result = await currentUser(session.token)
        const identity = result?.user ?? result
        if (!recognizedUser(identity)) {
          throw new ApiError('contract', '无法识别当前账号信息，请重新登录。')
        }
        if (identity.role !== role) {
          throw new ApiError('forbidden', '当前账号不属于这个工作端。')
        }
        establish(session, identity)
      } catch (error) {
        clear()
        notice.value = error.kind === 'unauthorized' ? '登录已失效，请重新登录。' : error.message
      }
    }

    async function login(username, password) {
      notice.value = ''
      const result = await logIn({ username, password })
      if (!recognizedUser(result?.user) || typeof result.access_token !== 'string'
        || !result.access_token || typeof result.token_type !== 'string' || result.token_type.toLowerCase() !== 'bearer'
        || !Number.isFinite(result.expires_in) || result.expires_in <= 0) {
        throw new ApiError('contract', '实训服务的登录响应缺少有效会话信息。')
      }
      if (result.user.role !== role) {
        let revoked = false
        try {
          await logOut(result.access_token)
          revoked = true
        } catch {
          notice.value = '本端未保留登录信息，服务端撤销结果未确认。'
        }
        return { otherRole: result.user.role, revoked }
      }
      establish({
        token: result.access_token,
        expiresAt: Date.now() + result.expires_in * 1000,
      }, result.user)
      return { otherRole: null }
    }

    async function logout() {
      const token = active.value?.token
      clear()
      notice.value = ''
      if (!token) return
      try {
        await logOut(token)
      } catch (error) {
        if (error.kind !== 'unauthorized') {
          notice.value = '本端已退出，服务端会话撤销未确认。'
        }
      }
    }

    async function api(method, path, options = {}) {
      const token = active.value?.token
      if (!token) throw new ApiError('unauthorized', '请先登录。')
      try {
        return await request(method, path, { ...options, token })
      } catch (error) {
        if (error.kind === 'unauthorized' && active.value?.token === token) expire()
        throw error
      }
    }

    return { user, notice, signedIn, restore, login, logout, api }
  })
}
