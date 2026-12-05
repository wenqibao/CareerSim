// 初始化数据：预置账号、项目、任务模板（可重复执行，幂等）。
import { all, get, run, tx } from './db/index.mjs';
import { hashPassword, verifyPassword } from './core/auth.mjs';
import { config } from './config.mjs';
import { newId, nowIso } from './core/util.mjs';
import { additionalScenarios } from './scenario-catalog.mjs';

const STUDENTS = [
  { username: 'student01', displayName: '学员一' },
  { username: 'student02', displayName: '学员二' },
  { username: 'student03', displayName: '学员三' },
];

export const PROJECT = {
  code: 'WEATHER-CONSOLE',
  name: '企业天气查询系统维护',
  description:
    '某企业对外天气查询服务的前端状态层维护项目。系统已上线，历史代码存在异步竞态与错误处理缺陷，需要通过工单化维护流程完成修复、变更与交付。',
  domain: 'software',
  scenarioKey: 'weather-console',
  mode: 'baseline',
};

export const TEMPLATES = [
  {
    code: 'DEV-001',
    title: '修复城市快速切换时的晚到响应覆盖问题',
    type: 'development',
    priority: 'P0',
    description:
      '用户反馈：连续切换城市时，页面偶尔显示上一个城市的数据。经初步排查，查询请求的响应返回顺序与发起顺序不一致，状态层未做请求归属校验。请在不改变公开接口的前提下修复该问题。',
    acceptance: [
      '连续切换城市时，最终展示最后一次请求的城市与天气',
      '旧请求晚到不得覆盖最新结果，旧请求失败不得污染最新状态',
      '公开接口 createWeatherStore 的返回结构保持不变',
      '既有正常查询流程（回归用例）保持通过',
    ],
    suite: 'race',
    order: 10,
  },
  {
    code: 'DEV-002',
    title: '完善不存在城市与接口异常的提示与状态复位',
    type: 'development',
    priority: 'P1',
    description:
      '用户反馈：查询不存在的城市时只提示“加载失败”，无法判断是输入问题还是服务故障；接口异常后加载状态停留在进行中，页面一直转圈。请按业务要求区分错误类型并复位状态。',
    acceptance: [
      '查询不存在的城市时提示“城市不存在”，并保留当前已展示内容',
      '接口异常时提示可重试，加载状态必须复位',
      '提供重试上一次查询的入口，重试成功后清除错误',
      '既有正常查询流程（回归用例）保持通过',
    ],
    suite: 'errors',
    order: 20,
  },
  {
    code: 'CHG-001',
    title: '新增最近查询记录',
    type: 'change',
    priority: 'P1',
    description:
      '业务侧提出变更：在查询栏下展示最近查询过的城市，方便用户快速回访。需按最新在前的顺序展示，重复城市去重，最多保留 5 条，且查询失败不得写入记录。',
    acceptance: [
      '最近查询记录按最新在前排列且去重',
      '最近查询记录最多保留 5 条',
      '查询失败不写入最近查询记录',
      '既有验收用例保持通过',
    ],
    suite: 'change',
    order: 30,
  },
  {
    code: 'DELIVER-001',
    title: '项目交付记录与后续训练建议',
    type: 'delivery',
    priority: 'P2',
    description: '必需工单全部通过后，沉淀项目交付记录、能力评价报告与后续训练建议。',
    acceptance: ['必需工单全部通过', '生成能力评价报告', '给出后续训练建议'],
    suite: 'none',
    order: 90,
  },
];

export function seedDatabase() {
  const now = nowIso();
  const created = { users: [] };
  if (config.production) {
    assertProductionAccounts();
    return { ...created, ...seedProjectCatalog() };
  }

  const existingManager = get("SELECT * FROM users WHERE username = 'manager01'");
  if (!existingManager) {
    const pwd = hashPassword(config.demoManagerPassword);
    run(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_salt, password_iter, status, created_at)
       VALUES (?, 'manager01', '实训经理', 'manager', ?, ?, ?, 'active', ?)`,
      newId('usr'),
      pwd.hash,
      pwd.salt,
      pwd.iterations,
      now,
    );
    created.users.push('manager01');
  }

  for (const student of STUDENTS) {
    const existing = get('SELECT * FROM users WHERE username = ?', student.username);
    if (existing) continue;
    const pwd = hashPassword(config.demoStudentPassword);
    run(
      `INSERT INTO users (id, username, display_name, role, password_hash, password_salt, password_iter, status, created_at)
       VALUES (?, ?, ?, 'student', ?, ?, ?, 'active', ?)`,
      newId('usr'),
      student.username,
      student.displayName,
      pwd.hash,
      pwd.salt,
      pwd.iterations,
      now,
    );
    created.users.push(student.username);
  }

  return { ...created, ...seedProjectCatalog() };
}

export function seedProjectCatalog() {
  return tx(() => {
    const created = { projects: [], templates: [] };
    for (const scenario of [{ project: PROJECT, templates: TEMPLATES }, ...additionalScenarios]) {
      const { project, templates } = scenario;
      const existing = get('SELECT id FROM projects WHERE code = ?', project.code);
      const projectId = existing?.id ?? newId('prj');
      if (!existing) {
        run(
          `INSERT INTO projects (id, code, name, description, domain, scenario_key, mode, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
          projectId, project.code, project.name, project.description, project.domain,
          project.scenarioKey, project.mode, nowIso(),
        );
        created.projects.push(project.code);
      }
      for (const template of templates) {
        const exists = get('SELECT id FROM task_templates WHERE project_id = ? AND code = ?', projectId, template.code);
        if (exists) continue;
        run(
          `INSERT INTO task_templates
             (id, project_id, code, title, type, priority, description, acceptance_criteria, acceptance_suite, order_index)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          newId('tpl'), projectId, template.code, template.title, template.type, template.priority,
          template.description, JSON.stringify(template.acceptance), template.suite, template.order,
        );
        created.templates.push(`${project.code}/${template.code}`);
      }
    }
    return created;
  });
}

export function seedIfEmpty() {
  if (config.production) {
    assertProductionAccounts();
    return { users: [], ...seedProjectCatalog() };
  }
  const count = Number(get('SELECT COUNT(*) AS c FROM users')?.c ?? 0);
  if (count > 0) return { users: [], ...seedProjectCatalog() };
  return seedDatabase();
}

function assertProductionAccounts() {
  const accounts = all("SELECT * FROM users WHERE status = 'active' AND username IN ('manager01', 'student01', 'student02', 'student03')");
  const starterPasswords = ['Student@123', 'Manager@123'];
  if (accounts.some(user => starterPasswords.some(password => verifyPassword(password, user)))) {
    throw new Error('正式环境必须先停用初始演示账号或更换其密码。');
  }
  if (!get("SELECT id FROM users WHERE role = 'manager' AND status = 'active' LIMIT 1")) {
    throw new Error('请在正式环境启动前通过 create-user 创建实训经理账号。');
  }
}

export function seedStats() {
  return {
    users: all('SELECT username, role FROM users ORDER BY username'),
    projects: all('SELECT code, name FROM projects'),
    templates: all('SELECT code, title, type FROM task_templates ORDER BY order_index'),
  };
}
