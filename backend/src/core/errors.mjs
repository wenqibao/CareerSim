// 统一错误类型：HTTP 状态码 + 机器可读错误码（合同见 contracts/API_CONTRACT.md）。
export class ApiError extends Error {
  constructor(status, code, message, details = null) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }

  toPayload(requestId) {
    return {
      code: this.code,
      message: this.message,
      data: null,
      details: this.details,
      request_id: requestId,
    };
  }
}

export const err = {
  unauthorized: (message = '未认证或令牌已失效', code = 'AUTH_REQUIRED') => new ApiError(401, code, message),
  forbidden: (message = '无权访问该资源', code = 'AUTH_FORBIDDEN') => new ApiError(403, code, message),
  notFound: (message = '资源不存在', code = 'RESOURCE_NOT_FOUND') => new ApiError(404, code, message),
  conflict: (message = '状态冲突', code = 'STATE_CONFLICT', details = null) =>
    new ApiError(409, code, message, details),
  invalid: (message = '参数异常', code = 'VALIDATION_FAILED', details = null) =>
    new ApiError(422, code, message, details),
  internal: (message = '服务内部错误', code = 'INTERNAL_ERROR') => new ApiError(500, code, message),
  unavailable: (message = '服务暂不可用', code = 'SERVICE_UNAVAILABLE') => new ApiError(503, code, message),
};
