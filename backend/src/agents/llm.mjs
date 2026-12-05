// 模型适配层：兼容 OpenAI Chat Completions + function calling 的任意网关。
// 未配置 LLM 时返回 mode='rule'，由规则决策器驱动，并在运行记录中如实标注。
import { config } from '../config.mjs';

export function llmMode() {
  return config.llm.mode;
}

export function llmEnabled() {
  return config.llm.enabled;
}

export class LlmError extends Error {
  constructor(message, cause) {
    super(message);
    this.name = 'LlmError';
    this.cause = cause;
  }
}

export async function chatWithTools({ messages, tools, timeoutMs = config.llm.timeoutMs, toolChoice = 'auto' }) {
  if (!config.llm.enabled) throw new LlmError('LLM 未配置');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const endpoint = new URL(`${config.llm.baseUrl}/chat/completions`);
    if (endpoint.username || endpoint.password || endpoint.search || endpoint.hash
      || !(endpoint.protocol === 'https:' || (endpoint.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname)))) {
      throw new LlmError('模型地址必须为 HTTPS，或本机 HTTP 网关，并且不含账号或查询参数。');
    }
    const response = await fetch(endpoint, {
      method: 'POST',
      redirect: 'error',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.llm.apiKey}`,
      },
      body: JSON.stringify({
        model: config.llm.model,
        ...(endpoint.hostname === 'api.deepseek.com' ? { thinking: { type: 'disabled' } } : {}),
        messages,
        tools: tools.map((tool) => ({
          type: 'function',
          function: {
            name: tool.name,
            description: tool.description,
            parameters: tool.parameters ?? { type: 'object', properties: {} },
          },
        })),
        tool_choice: toolChoice,
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const explanations = { 400: '请求格式或工具调用参数不兼容', 401: 'API Key 无效', 402: '额度不足', 403: '账号无访问权限', 404: '接口地址或模型不存在', 429: '触发服务商限流' };
      throw new LlmError(`模型服务返回 ${response.status}（${explanations[response.status] ?? '服务暂不可用'}）`);
    }
    const payload = await response.json();
    const message = payload?.choices?.[0]?.message;
    if (!message) throw new LlmError('模型响应缺少对话结果，请检查网关兼容性。');
    const toolCalls = (message.tool_calls ?? []).map((call) => ({
      id: call.id,
      name: call.function?.name,
      arguments: safeParseArgs(call.function?.arguments),
    }));
    return { content: message.content ?? '', toolCalls };
  } catch (error) {
    if (error instanceof LlmError) throw error;
    throw new LlmError(controller.signal.aborted ? '模型服务请求超时。' : '无法访问模型服务或解析其响应。', error);
  } finally {
    clearTimeout(timer);
  }
}

let lastCheck = null;
let pendingCheck = null;

export function modelConfiguration() {
  return { configured: config.llm.enabled, model: config.llm.enabled ? config.llm.model : null, missing: config.llm.missing, last_check: lastCheck };
}

export async function checkModelConnection() {
  if (!config.llm.enabled) return { ok: false, message: '请先补齐模型地址、API Key 和模型名称。' };
  if (pendingCheck) return pendingCheck;
  if (lastCheck && Date.now() - Date.parse(lastCheck.checked_at) < 15000) return lastCheck;
  pendingCheck = (async () => {
    let result;
    try {
      const name = 'check_connection';
      const response = await chatWithTools({
        messages: [{ role: 'user', content: '请调用 check_connection 工具验证连接。' }],
        tools: [{ name, description: '确认模型可以返回函数调用' }],
        toolChoice: { type: 'function', function: { name } },
        timeoutMs: Math.min(15000, config.llm.timeoutMs),
      });
      result = response.toolCalls.some(call => call.name === name)
        ? { ok: true, message: '模型服务已返回有效的工具调用。' }
        : { ok: false, message: '模型返回了响应，但没有返回指定工具调用。' };
    } catch (error) {
      result = { ok: false, message: error instanceof LlmError ? error.message : '模型连通测试失败。' };
    }
    lastCheck = { ...result, checked_at: new Date().toISOString() };
    return lastCheck;
  })();
  try { return await pendingCheck; } finally { pendingCheck = null; }
}

function safeParseArgs(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}
