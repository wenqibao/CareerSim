import axios from 'axios'

const client = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL,
  timeout: 10000,
})

export class ApiError extends Error {
  constructor(kind, message, metadata = {}) {
    super(message)
    this.kind = kind
    Object.assign(this, metadata)
  }
}

const messages = {
  401: ['unauthorized', '身份验证失败，请核对账号密码或重新登录。'],
  403: ['forbidden', '当前账号没有执行该操作的权限。'],
  404: ['missing', '接口或资源不可用，请检查服务配置。'],
  409: ['conflict', '服务端记录已变化，请刷新后重试。'],
  422: ['invalid', '服务端未接受提交内容，请检查输入。'],
}

export async function request(method, url, { data, token, params, timeout } = {}) {
  if (!client.defaults.baseURL) {
    throw new ApiError('configuration', '尚未配置实训服务地址。')
  }

  const headers = token ? { Authorization: 'Bearer ' + token } : undefined
  let response
  try {
    response = await client.request({ method, url, data, headers, params, ...(timeout && { timeout }) })
  } catch (error) {
    const status = error.response?.status
    const detail = messages[status]
    const envelope = error.response?.data
    const metadata = { status, code: envelope?.code, requestId: envelope?.request_id }
    if (status === 409 && envelope?.code === 'FILE_VERSION_CONFLICT') {
      metadata.fileConflict = envelope.details
    }
    if (status === 409 && ['SESSION_ALREADY_EXISTS', 'SESSION_DELETE_BUSY'].includes(envelope?.code)) {
      throw new ApiError('conflict', envelope.message, metadata)
    }
    if (detail) throw new ApiError(...detail, metadata)
    if (status) throw new ApiError('server', '实训服务暂不可用，请稍后重试。')
    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
      throw new ApiError('timeout', '连接实训服务超时，请重试。')
    }
    throw new ApiError('network', '无法连接实训服务，请稍后重试。')
  }

  if (response.status === 204) return null
  if (response.data?.code !== 0 || !Object.hasOwn(response.data, 'data')) {
    throw new ApiError('contract', '实训服务返回了无法识别的响应。')
  }
  return response.data.data
}

export function logIn(credentials) {
  return request('POST', '/auth/login', { data: credentials })
}

export function currentUser(token) {
  return request('GET', '/auth/me', { token })
}

export function logOut(token) {
  return request('POST', '/auth/logout', { token })
}
