import { all } from '../db/index.mjs';

const MASK = '隐藏用例';

// 会话内隐藏用例的原始名称（仅供后端脱敏使用，不得直接返回给学员）
export function hiddenCaseNames(sessionId) {
  if (!sessionId) return [];
  const rows = all(
    `SELECT DISTINCT tr.case_name AS name
       FROM test_results tr
       JOIN test_runs r ON r.id = tr.run_id
      WHERE r.session_id = ? AND tr.hidden = 1 AND tr.case_name IS NOT NULL`,
    sessionId,
  );
  return rows.map((r) => r.name).filter(Boolean);
}

// 把文本中出现的隐藏用例名替换为统一占位；保留失败类别、公开用例与诊断建议
export function redactHidden(text, sessionId) {
  if (text === null || text === undefined) return text;
  let out = String(text);
  for (const name of hiddenCaseNames(sessionId)) {
    if (!name) continue;
    out = out.split(name).join(MASK);
    // 去掉比较常见的"编号 + 名称"变体（如 H1 xxx），避免残留可反推标识
    const code = /^([A-Z]\d+)\s/.exec(name);
    if (code) out = out.split(`${code[1]} `).join('');
  }
  return out;
}

export function redactDeep(value, sessionId) {
  if (typeof value === 'string') return redactHidden(value, sessionId);
  if (Array.isArray(value)) return value.map((v) => redactDeep(v, sessionId));
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = redactDeep(v, sessionId);
    return out;
  }
  return value;
}
