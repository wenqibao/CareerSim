// Agent 运行时：感知状态 → 决策 → 校验权限 → 执行工具 → 记录结果 → 产生后续事件。
// 两种决策模式：
//   model  — 调用已配置的模型（function calling）
//   rule   — 规则决策器，依据真实数据库状态选择下一步动作（如实标注 mode=rule）
// 两种模式共享同一套工具、权限与审计，模型无权绕过工具直接改数据。
import { config } from '../config.mjs';
import { get, getDb, run } from '../db/index.mjs';
import { newId, nowIso, safeJsonParse, truncate } from '../core/util.mjs';
import { describeToolCall } from './trace.mjs';
import { err } from '../core/errors.mjs';
import { getAgent } from './registry.mjs';
import { TOOLS, toolSpec, agentSay } from './tools.mjs';
import { llmMode, llmEnabled, chatWithTools } from './llm.mjs';
import { planFor } from './planners.mjs';

const MAX_TOOL_ERRORS = 3;

export function mapAgentRun(row) {
  if (!row) return null;
  return {
    id: row.id,
    session_id: row.session_id,
    agent: row.agent,
    trigger_event_id: row.trigger_event_id,
    trigger_type: row.trigger_type,
    mode: row.mode,
    status: row.status,
    steps: row.steps,
    input_summary: row.input_summary,
    output_summary: row.output_summary,
    error: row.error,
    started_at: row.started_at,
    finished_at: row.finished_at,
  };
}

export function listToolCalls(runId) {
  return queryCalls(runId);
}

function queryCalls(runId) {
  return getDb()
    .prepare('SELECT * FROM tool_calls WHERE run_id = ? ORDER BY created_at ASC, rowid ASC')
    .all(runId)
    .map((row) => ({
      id: row.id,
      tool_name: row.tool_name,
      args: safeJsonParse(row.args, {}),
      result: safeJsonParse(row.result, {}),
      ok: Boolean(row.ok),
      error: row.error,
      duration_ms: row.duration_ms,
      created_at: row.created_at,
    }));
}

export function getAgentRun(id) {
  const row = get('SELECT * FROM agent_runs WHERE id = ?', id);
  if (!row) return null;
  const calls = queryCalls(row.id);
  const failures = calls.filter((c) => !c.ok).length;
  return {
    ...mapAgentRun(row),
    tool_calls: calls.map((call, index) => ({ ...call, ...describeToolCall(call, index) })),
    tool_error_count: failures,
    partial: failures > 0,
    messages: getDb()
      .prepare('SELECT * FROM agent_messages WHERE run_id = ? ORDER BY created_at ASC')
      .all(row.id)
      .map((m) => ({ id: m.id, agent: m.agent, role: m.role, content: m.content, visibility: m.visibility, meta: safeJsonParse(m.meta, {}) })),
  };
}

function createRun({ sessionId, agent, trigger, inputSummary }) {
  const id = newId('run');
  run(
    `INSERT INTO agent_runs
       (id, session_id, agent, trigger_event_id, trigger_type, mode, status, steps, input_summary, started_at)
     VALUES (?, ?, ?, ?, ?, ?, 'running', 0, ?, ?)`,
    id,
    sessionId,
    agent.key,
    trigger.eventId ?? null,
    trigger.type,
    llmMode(),
    truncate(inputSummary, 500),
    nowIso(),
  );
  return id;
}

function recordToolCall({ runId, sessionId, agent, toolName, args, result, ok, error, durationMs }) {
  run(
    `INSERT INTO tool_calls
       (id, run_id, session_id, agent, tool_name, args, result, ok, error, duration_ms, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    newId('cal'),
    runId,
    sessionId,
    agent,
    toolName,
    JSON.stringify(truncate(JSON.stringify(args ?? {}), 2000)),
    JSON.stringify(truncate(JSON.stringify(result ?? {}), 4000)),
    ok ? 1 : 0,
    error ? truncate(String(error), 1000) : null,
    durationMs,
    nowIso(),
  );
}

export async function runAgent({ agentKey, session, trigger, payload = {} }) {
  const agent = getAgent(agentKey);
  if (!agent) throw err.notFound(`未知 Agent: ${agentKey}`);
  const runId = createRun({
    sessionId: session.id,
    agent,
    trigger,
    inputSummary: `${trigger.type} ${JSON.stringify(payload).slice(0, 200)}`,
  });

  const state = {
    session,
    agent: agentKey,
    runId,
    mode: llmMode(),
    trigger: { ...trigger, payload },
    calls: [],
    results: {},
    memory: {},
    lastMessage: '',
  };

  const deadline = Date.now() + config.agent.runTimeoutMs;
  let status = 'succeeded';
  let errorMessage = null;
  let step = 0;
  try {
    if (llmEnabled()) {
      await runModelLoop({ agent, state, deadline });
    } else {
      await runRuleLoop({ agent, state, deadline });
    }
  } catch (error) {
    status = error instanceof AgentTerminate ? 'terminated' : 'failed';
    errorMessage = truncate(error.message || String(error), 1500);
  }

  const finishedAt = nowIso();
  const row = get('SELECT steps FROM agent_runs WHERE id = ?', runId);
  step = Number(row?.steps ?? 0);
  const failedCalls = state.calls.filter((c) => !c.ok).length;
  const summaryPrefix = failedCalls > 0 ? `[工具调用失败 ${failedCalls} 次] ` : '';
  run(
    'UPDATE agent_runs SET status = ?, steps = ?, output_summary = ?, error = ?, finished_at = ? WHERE id = ?',
    status,
    step,
    truncate(`${summaryPrefix}${state.lastMessage || state.memory.summary || ''}`, 800),
    errorMessage,
    finishedAt,
    runId,
  );
  if (status === 'failed') {
    agentSay({ ...state, session, agent: agentKey }, `（Agent 运行失败：${errorMessage}）`, {}, 'internal');
  }
  return getAgentRun(runId);
}

class AgentTerminate extends Error {}

async function executeTool(agent, state, toolName, args) {
  if (!agent.tools.includes(toolName)) {
    throw new AgentTerminate(`工具越权调用被拒绝: ${toolName}（不在 ${agent.key} 白名单）`);
  }
  const tool = TOOLS[toolName];
  if (!tool) throw new AgentTerminate(`工具不存在: ${toolName}`);
  const started = Date.now();
  try {
    const result = await tool.run(state, args ?? {});
    recordToolCall({
      runId: state.runId,
      sessionId: state.session.id,
      agent: agent.key,
      toolName,
      args,
      result,
      ok: true,
      error: null,
      durationMs: Date.now() - started,
    });
    state.calls.push({ tool: toolName, args, ok: true, result });
    state.results[toolName] = result?.data ?? result;
    return { ok: true, result };
  } catch (error) {
    recordToolCall({
      runId: state.runId,
      sessionId: state.session.id,
      agent: agent.key,
      toolName,
      args,
      result: null,
      ok: false,
      error: error.message,
      durationMs: Date.now() - started,
    });
    state.calls.push({ tool: toolName, args, ok: false, error: error.message });
    if (error instanceof AgentTerminate) throw error;
    return { ok: false, error: error.message };
  }
}

async function runRuleLoop({ agent, state, deadline }) {
  const planner = planFor(agent.key);
  for (let i = 0; i < config.agent.maxSteps; i += 1) {
    if (Date.now() > deadline) throw new AgentTerminate('运行超时，已终止');
    const decision = await planner(state);
    run('UPDATE agent_runs SET steps = steps + 1 WHERE id = ?', state.runId);
    if (!decision || decision.done) {
      state.lastMessage = decision?.message ?? state.memory.summary ?? '';
      return;
    }
    const flat = JSON.stringify([decision.tool, decision.args ?? {}]);
    if (state.calls.filter((c) => JSON.stringify([c.tool, c.args ?? {}]) === flat).length >= 2) {
      throw new AgentTerminate(`重复调用同一工具，已终止: ${decision.tool}`);
    }
    const outcome = await executeTool(agent, state, decision.tool, decision.args ?? {});
    if (!outcome.ok) {
      const errors = state.calls.filter((c) => !c.ok).length;
      if (errors >= MAX_TOOL_ERRORS) throw new AgentTerminate('工具连续失败，已终止');
    }
  }
  throw new AgentTerminate('超过最大步数，已终止');
}

// 给模型的上下文：真实 ID 与当前状态，避免模型臆造工单/需求/学员 ID
function buildModelContext(session) {
  const db = getDb();
  const tickets = db
    .prepare('SELECT id, code, status, type, priority FROM tickets WHERE session_id = ? ORDER BY created_at ASC')
    .all(session.id);
  const requirements = db
    .prepare('SELECT id, code, title, status FROM requirements WHERE session_id = ?')
    .all(session.id);
  const latestRun = db
    .prepare('SELECT id, kind, suite, status, total, passed, failed FROM test_runs WHERE session_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(session.id);
  return {
    session: {
      id: session.id,
      student_id: session.student_id,
      manager_id: session.manager_id,
      project_id: session.project_id,
      mode: session.mode,
      phase: session.phase,
    },
    tickets: tickets.map((t) => ({ id: t.id, code: t.code, status: t.status, type: t.type, priority: t.priority })),
    requirements: requirements.map((r) => ({ id: r.id, code: r.code, title: r.title, status: r.status })),
    latest_test_run: latestRun ?? null,
  };
}

async function runModelLoop({ agent, state, deadline }) {
  const tools = agent.tools.map((name) => toolSpec(name)).filter(Boolean);
  const required = {
    SESSION_STARTED: 'create_ticket', STUDENT_HELP_REQUESTED: 'provide_hint', CODE_SUBMITTED: 'run_tests',
    TEST_FAILED: 'create_bug_ticket', REQUIREMENT_CHANGE_READY: 'create_requirement', TRAINING_COMPLETED: 'generate_skill_report',
  }[state.trigger.type];
  const messages = [
    { role: 'system', content: agent.systemPrompt },
    {
      role: 'user',
      content: JSON.stringify({
        trigger: state.trigger,
        context: buildModelContext(state.session),
        instruction:
          `使用提供的工具完成本轮职责。只能使用上下文及工具返回的真实 ID。${required ? `本轮必须成功调用 ${required}。` : ''}${state.trigger.type === 'CODE_SUBMITTED' ? '使用当前工单批准的验收套件，通过后调用 submit_review 提交结论。' : ''}完成后简要说明已执行的操作。`,
      }),
    },
  ];
  for (let i = 0; i < config.agent.maxSteps; i += 1) {
    if (Date.now() > deadline) throw new AgentTerminate('运行超时，已终止');
    const reply = await chatWithTools({ messages, tools, timeoutMs: Math.min(config.llm.timeoutMs, Math.max(1, deadline - Date.now())) });
    run('UPDATE agent_runs SET steps = steps + 1 WHERE id = ?', state.runId);
    if (!reply.toolCalls || reply.toolCalls.length === 0) {
      state.lastMessage = reply.content ?? '';
      if (required && !state.calls.some(call => call.tool === required && call.ok)) {
        throw new AgentTerminate('模型已响应，但没有完成本轮必需的业务操作。');
      }
      if (state.trigger.type === 'CODE_SUBMITTED' && state.results.run_tests?.status === 'passed'
        && !state.calls.some(call => call.tool === 'submit_review' && call.ok)) {
        throw new AgentTerminate('测试已通过，模型尚未提交验收结论。');
      }
      if (reply.content) agentSay(state, reply.content, {}, 'internal');
      return;
    }
    messages.push({
      role: 'assistant',
      content: reply.content ?? '',
      tool_calls: reply.toolCalls.map((call, index) => ({
        id: call.id ?? `call_${i}_${index}`,
        type: 'function',
        function: { name: call.name, arguments: JSON.stringify(call.arguments ?? {}) },
      })),
    });
    for (const [index, call] of reply.toolCalls.entries()) {
      const outcome = await executeTool(agent, state, call.name, call.arguments ?? {});
      messages.push({
        role: 'tool',
        tool_call_id: call.id ?? `call_${i}_${index}`,
        content: JSON.stringify(outcome.ok ? outcome.result : { error: outcome.error }),
      });
      if (state.calls.filter(tool => !tool.ok).length >= MAX_TOOL_ERRORS) throw new AgentTerminate('工具连续失败，已终止');
    }
  }
  throw new AgentTerminate('超过最大步数，已终止');
}
