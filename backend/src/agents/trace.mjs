import { safeJsonParse } from '../core/util.mjs';

function objectFromLog(value) {
  const parsed = typeof value === 'string' ? safeJsonParse(value, {}) : value;
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
}

const labels = {
  get_project_state: '读取项目状态', get_available_requirements: '查看可用需求',
  get_student_profile: '查看学员画像', get_task_catalog: '读取项目任务模板',
  read_project_file: '读取工作区文件', get_code_diff: '检查代码差异',
  get_test_summary: '查看测试摘要', get_student_actions: '读取实训操作记录', search_knowledge: '检索项目知识库',
  create_requirement: '登记需求变更', clarify_requirement: '确认需求细节', send_business_feedback: '发送业务反馈',
  create_ticket: '创建并分配工单', assign_ticket: '分配工单', update_ticket: '更新工单优先级',
  create_rework_ticket: '登记返工安排', recommend_next_task: '给出后续任务建议', send_notification: '发送工单通知',
  provide_hint: '发布导师指导', get_submission: '读取提交快照', select_test_suite: '选择验收套件',
  run_tests: '执行测试', get_test_output: '读取测试结果', analyze_failure: '分析失败原因',
  create_bug_ticket: '登记缺陷工单', submit_review: '提交验收结论',
  get_training_history: '读取实训历史', get_test_evidence: '收集测试证据', calculate_skill_scores: '计算能力得分',
  update_skill_profile: '更新学员画像', generate_skill_report: '生成能力报告', recommend_training: '给出后续训练建议',
};

const runStates = { passed: '通过', failed: '未通过', timeout: '超时', infra_error: '执行环境异常' };
const counts = (value, label) => Array.isArray(value) ? `${label} ${value.length} 项` : '';
const numeric = value => Number.isFinite(value);

export function describeToolCall(call, index) {
  const args = objectFromLog(call.args);
  const result = objectFromLog(call.result);
  const data = result.data ? objectFromLog(result.data) : result;
  const details = [];
  const code = data.code ?? args.code ?? args.template_code;
  if (typeof code === 'string' && /^[A-Z]+-\d{1,6}$/.test(code)) details.push(`业务编号 ${code}`);
  if (/^P[0-3]$/.test(data.priority ?? '')) details.push(`优先级 ${data.priority}`);
  switch (call.tool_name) {
    case 'get_task_catalog': details.push(counts(data.templates, '任务模板'), counts(data.open_tickets, '未完工单')); break;
    case 'get_available_requirements': details.push(counts(data.requirements, '现有需求')); break;
    case 'read_project_file':
      if (typeof data.path === 'string' && /^[\w./-]{1,120}$/.test(data.path)) details.push(data.path);
      if (numeric(data.version)) details.push(`版本 ${data.version}`);
      break;
    case 'get_code_diff': details.push(counts(data.files, '有差异的文件')); break;
    case 'get_student_actions': details.push(counts(data.actions, '操作记录')); break;
    case 'search_knowledge': details.push(counts(data.matches, '匹配资料')); break;
    case 'get_submission':
      if (numeric(data.submission?.attempt)) details.push(`第 ${data.submission.attempt} 次提交`);
      details.push(counts(data.files, '快照文件'));
      break;
    case 'provide_hint': if (/^L[1-4]$/.test(args.level ?? '')) details.push(`${args.level} 指导`); break;
    case 'select_test_suite': details.push('已按工单验收条件选定套件'); break;
    case 'run_tests': case 'get_test_output': case 'get_test_summary': {
      const test = data.run ?? data;
      if (runStates[test.status]) details.push(runStates[test.status]);
      if (numeric(test.total) && numeric(test.failed)) details.push(`共 ${test.total} 项，失败 ${test.failed} 项`);
      if (numeric(test.passed)) details.push(`通过 ${test.passed} 项`);
      break;
    }
    case 'analyze_failure': if (numeric(data.failed)) details.push(`归类 ${data.failed} 项失败`); break;
    case 'create_bug_ticket': if (data.parent_status === 'rework') details.push('父工单已进入返工'); break;
    case 'submit_review':
      if (data.status === 'done') details.push('验收通过，工单已完成');
      if (data.status === 'rework') details.push('验收未通过，工单待返工');
      break;
    case 'get_training_history': details.push(counts(data.tickets, '工单'), counts(data.submissions, '提交')); break;
    case 'get_test_evidence': details.push(counts(data.runs, '可核对的测试运行')); break;
    case 'recommend_training': details.push(counts(data.recommendations, '有验收标准的训练建议')); break;
    case 'recommend_next_task': if (typeof data.next?.title === 'string') details.push(data.next.title); break;
    case 'calculate_skill_scores': case 'update_skill_profile': case 'generate_skill_report':
      if (numeric(data.total_score)) details.push(`综合得分 ${data.total_score}`);
      if (numeric(data.coverage?.evaluated) && numeric(data.coverage?.total)) details.push(`覆盖 ${data.coverage.evaluated}/${data.coverage.total} 个维度`);
      break;
  }
  const outcome = details.filter(Boolean).join(' · ');
  return {
    step: index + 1, action: labels[call.tool_name] ?? '调用业务工具',
    outcome: call.ok ? (outcome || (data.sent ? '消息已发送' : '操作已完成')) : '操作未完成，请查看本次运行状态',
  };
}

const KNOWLEDGE_EXCERPT_CHARS = 400;
const KNOWLEDGE_MAX_MATCHES = 5;

// 学员可见的知识命中：仅保留已审核资料的文件名与摘录，保留顺序与真实命中数。
// 搜索结果来自项目 knowledge 目录（公开资料），不包含隐藏验收用例。
export function shareKnowledgeMatches(result) {
  const data = result.data ? objectFromLog(result.data) : objectFromLog(result);
  const matches = Array.isArray(data.matches)
    ? data.matches.filter((item) => item && typeof item.file === 'string' && !/hidden/i.test(item.file))
    : [];
  return {
    result: {
      matches: matches.slice(0, KNOWLEDGE_MAX_MATCHES).map((item) => ({
        file: item.file.split(/[\\/]/).pop().slice(0, 120),
        snippet: typeof item.snippet === 'string' ? item.snippet.slice(0, KNOWLEDGE_EXCERPT_CHARS) : '',
      })),
      total: matches.length,
    },
  };
}

export function sharedToolCall(call) {
  const { id, tool_name, step, action, outcome, ok, duration_ms, created_at } = call;
  const result = objectFromLog(call.result);
  const testCases = result.data?.results ?? result.results;
  // 兼容旧工具记录的逐用例状态字段。仅保留状态与统一提示。
  const reviewSummary = tool_name === 'get_test_output' && Array.isArray(testCases)
    ? { result: { results: testCases.map(item => ({
      name: '验收用例', status: ['pass', 'fail', 'skip'].includes(item.status) ? item.status : 'unknown',
      message: item.status === 'fail' ? '隐藏用例或验收细节请查看可共享的测试记录。' : '',
    })) } } : {};
  // 知识检索：学员需要能核对命中的资料名与摘录（ISS-B-026）
  const knowledgeSummary = tool_name === 'search_knowledge' && ok ? shareKnowledgeMatches(result) : {};
  return { id, tool_name, step, action, outcome, ok, duration_ms, created_at, ...reviewSummary, ...knowledgeSummary };
}
