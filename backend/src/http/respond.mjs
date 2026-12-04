// 请求上下文与标准响应封装：{ code, message, data, request_id }。
import { err } from '../core/errors.mjs';
import { config } from '../config.mjs';

export function createContext({ req, res, params, query, body, user, token, requestId }) {
  const ctx = {
    req,
    res,
    params,
    query,
    body: body ?? {},
    user,
    token,
    requestId,
    config,
    ok(data = null, status = 200) {
      return respond(res, status, { code: 0, message: 'ok', data, request_id: requestId });
    },
    accepted(data = null) {
      return respond(res, 202, { code: 0, message: 'accepted', data, request_id: requestId });
    },
    created(data = null) {
      return respond(res, 201, { code: 0, message: 'created', data, request_id: requestId });
    },
    fail(status, code, message, details = null) {
      return respond(res, status, { code, message, data: null, details, request_id: requestId });
    },
    requireBody(field) {
      if (body == null || body[field] === undefined || body[field] === null || body[field] === '') {
        throw err.invalid(`缺少必填字段: ${field}`);
      }
      return body[field];
    },
  };
  return ctx;
}

export function respond(res, status, payload) {
  const text = JSON.stringify(payload);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
  });
  res.end(text);
}
