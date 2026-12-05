// 项目与任务模板：模板即“标准需求”，Agent 只能从模板/需求生成可交付工单。
import { all, get } from '../db/index.mjs';
import { safeJsonParse } from '../core/util.mjs';
import { err } from '../core/errors.mjs';

export function mapProject(row) {
  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    description: row.description,
    domain: row.domain,
    scenario_key: row.scenario_key,
    mode: row.mode,
    status: row.status,
    created_at: row.created_at,
  };
}

export function mapTemplate(row) {
  if (!row) return null;
  return {
    id: row.id,
    project_id: row.project_id,
    code: row.code,
    title: row.title,
    type: row.type,
    priority: row.priority,
    description: row.description,
    acceptance_criteria: safeJsonParse(row.acceptance_criteria, []),
    acceptance_suite: row.acceptance_suite,
    order_index: row.order_index,
  };
}

export function listProjects() {
  return all("SELECT * FROM projects WHERE status = 'active' ORDER BY created_at, rowid").map(mapProject);
}

export function getProject(projectId) {
  return mapProject(get('SELECT * FROM projects WHERE id = ?', projectId));
}

export function getProjectByCode(code) {
  return mapProject(get('SELECT * FROM projects WHERE code = ?', code));
}

export function getTemplates(projectId) {
  return all('SELECT * FROM task_templates WHERE project_id = ? ORDER BY order_index ASC', projectId).map(mapTemplate);
}

export function getTemplateByCode(projectId, code) {
  return mapTemplate(get('SELECT * FROM task_templates WHERE project_id = ? AND code = ?', projectId, code));
}

export function requireProject(projectId) {
  const project = getProject(projectId);
  if (!project) throw err.notFound('项目不存在');
  return project;
}
