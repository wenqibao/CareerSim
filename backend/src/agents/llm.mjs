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

export async function chatWithTools({ messages, tools, temperature = 0.2, timeoutMs = config.llm.timeoutMs }) {
  if (!config.llm.enabled) throw new LlmError('LLM 未配置');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${config.llm.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${config.llm.apiKey}`,
      },
      body: JSON.stringify({
        model: config.llm.model,
        temperature,
        messages,
        tools: tools.map((tool) => ({
          type: 'function',
          function: {
            name: tool.name,
            description: tool.description,
            parameters: tool.parameters ?? { type: 'object', properties: {} },
          },
        })),
        tool_choice: 'auto',
      }),
      signal: controller.signal,
    });
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new LlmError(`模型接口返回 ${response.status}: ${text.slice(0, 300)}`);
    }
    const payload = await response.json();
    const message = payload?.choices?.[0]?.message ?? {};
    const toolCalls = (message.tool_calls ?? []).map((call) => ({
      id: call.id,
      name: call.function?.name,
      arguments: safeParseArgs(call.function?.arguments),
    }));
    return { content: message.content ?? '', toolCalls };
  } catch (error) {
    if (error instanceof LlmError) throw error;
    throw new LlmError(`模型调用失败: ${error.message}`, error);
  } finally {
    clearTimeout(timer);
  }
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
