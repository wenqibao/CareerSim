// 规则决策器：在没有配置模型时驱动 Agent。决策依据真实数据库状态与工具返回，
// 不是固定剧本：每一步的下一步取决于上一步的真实结果（工单目录、测试结果、文件差异等）。

const called = (state, name) => state.calls.some((c) => c.tool === name);
const resultOf = (state, name) => state.results[name] ?? null;

function firstDevelopmentTemplate(catalog) {
  const templates = catalog?.templates ?? [];
  const existing = new Set(catalog?.existing_ticket_codes ?? []);
  return templates.find((t) => t.type === 'development' && !existing.has(t.code)) ?? null;
}

function customerPlan(state) {
  if (!called(state, 'get_project_state')) return { tool: 'get_project_state' };
  if (!called(state, 'get_available_requirements')) return { tool: 'get_available_requirements' };
  const available = resultOf(state, 'get_available_requirements') ?? {};
  const active = available.active_requirements ?? [];
  const template = (available.templates ?? [])[0];
  if (active.length === 0 && template && !called(state, 'create_requirement')) {
    return {
      tool: 'create_requirement',
      args: {
        code: template.code,
        title: template.title,
        description: template.acceptance?.length
          ? `本次需求：${template.title}。验收要点：${template.acceptance.join('；')}`
          : template.title,
        acceptance_criteria: template.acceptance ?? [],
      },
    };
  }
  if (!called(state, 'send_business_feedback')) {
    const created = resultOf(state, 'create_requirement');
    return {
      tool: 'send_business_feedback',
      args: {
        message: created
          ? `【业务侧说明】变更 ${created.code} 已进入项目需求池，属于本期模板范围，验收以需求要点为准；不影响已通过功能的回归。`
          : '【业务侧说明】当前没有需要下发的新变更，已通过功能请保持回归稳定。',
      },
    };
  }
  return { done: true, message: '需求变更已发布并通知项目经理' };
}

function pmPlan(state) {
  const trigger = state.trigger.type;
  const payload = state.trigger.payload ?? {};

  if (trigger === 'SESSION_STARTED') {
    if (!called(state, 'get_task_catalog')) return { tool: 'get_task_catalog' };
    const catalog = resultOf(state, 'get_task_catalog') ?? {};
    const next = firstDevelopmentTemplate(catalog);
    if (next && !called(state, 'create_ticket')) {
      return { tool: 'create_ticket', args: { template_code: next.code } };
    }
    if (!called(state, 'send_notification')) {
      const created = resultOf(state, 'create_ticket');
      return {
        tool: 'send_notification',
        args: {
          ticket_id: created?.ticket_id,
          message: created
            ? `【工单派发】${next.code} ${next.title} 已分配给你，优先级 ${next.priority}。领取后请在项目工作区定位问题。`
            : '【实训开始】暂无可派发工单，请检查项目模板。',
        },
      };
    }
    return { done: true, message: '首个工单已创建并派发' };
  }

  if (trigger === 'BUG_CREATED') {
    if (!called(state, 'create_rework_ticket')) {
      return {
        tool: 'create_rework_ticket',
        args: {
          ticket_id: payload.bug_ticket_id,
          reason: `缺陷 ${payload.code ?? ''} 由 QA 在真实测试中确认，父工单 ${payload.parent_code ?? ''} 已转返工。`,
        },
      };
    }
    if (!called(state, 'send_notification')) {
      return {
        tool: 'send_notification',
        args: {
          ticket_id: payload.bug_ticket_id,
          message: `【返工通知】${payload.code ?? '缺陷工单'} 已提为 P0，请按缺陷证据修复后重新提交验收。`,
        },
      };
    }
    return { done: true, message: '返工已安排' };
  }

  if (trigger === 'TICKET_ACCEPTED') {
    if (!called(state, 'get_task_catalog')) return { tool: 'get_task_catalog' };
    const catalog = resultOf(state, 'get_task_catalog') ?? {};
    const existing = new Set(catalog.existing_ticket_codes ?? []);
    const next = firstDevelopmentTemplate(catalog);
    if (next && !called(state, 'create_ticket')) {
      return { tool: 'create_ticket', args: { template_code: next.code } };
    }
    const openRequired = (catalog.open_tickets ?? []).filter((t) => t.type !== 'delivery');
    if (!next && openRequired.length === 0 && !existing.has('DELIVER-001') && !called(state, 'create_ticket')) {
      return { tool: 'create_ticket', args: { template_code: 'DELIVER-001' } };
    }
    if (!called(state, 'send_notification')) {
      const open = catalog.open_tickets ?? [];
      const created = resultOf(state, 'create_ticket');
      return {
        tool: 'send_notification',
        args: {
          ticket_id: created?.ticket_id,
          message: created
            ? `【进度更新】${payload.code ?? '工单'} 验收通过，已派发 ${created.code}。当前在办 ${open.length} 个工单。`
            : `【进度更新】${payload.code ?? '工单'} 验收通过。`,
        },
      };
    }
    return { done: true, message: '验收后进度已更新' };
  }

  if (trigger === 'REQUIREMENT_CHANGED') {
    if (!called(state, 'get_task_catalog')) return { tool: 'get_task_catalog' };
    const catalog = resultOf(state, 'get_task_catalog') ?? {};
    const existing = new Set(catalog.existing_ticket_codes ?? []);
    const code = payload.code ?? 'CHG-001';
    if (!existing.has(code) && !called(state, 'create_ticket')) {
      return { tool: 'create_ticket', args: { template_code: code, requirement_id: payload.requirement_id ?? null } };
    }
    if (!called(state, 'send_notification')) {
      const created = resultOf(state, 'create_ticket');
      const template = (catalog.templates ?? []).find((t) => t.code === code);
      return {
        tool: 'send_notification',
        args: {
          ticket_id: created?.ticket_id,
          message: created
            ? `【需求变更派发】客户提出 ${code} ${template?.title ?? ''}，已转为变更工单并排期，优先级 ${template?.priority ?? 'P1'}。`
            : `【需求变更】${code} 已在需求池，工单保持不变。`,
        },
      };
    }
    return { done: true, message: '需求变更已转为工单' };
  }

  if (trigger === 'PROFILE_UPDATED') {
    if (!called(state, 'get_student_profile')) return { tool: 'get_student_profile' };
    if (!called(state, 'recommend_next_task')) {
      const profile = resultOf(state, 'get_student_profile')?.profile;
      const scores = profile?.scores ?? {};
      const entries = Object.entries(scores).filter(([key]) => key !== 'total_score');
      const weakest = entries
        .filter(([, value]) => value && value.evaluated && value.score !== null)
        .sort((a, b) => a[1].score - b[1].score)[0];
      return {
        tool: 'recommend_next_task',
        args: {
          focus: weakest ? `${weakest[0]} 相关场景` : '综合调试与验证能力',
          reason: weakest ? `画像中该维度得分最低（${weakest[1].score}）` : '完成本轮实训后建议保持训练节奏',
        },
      };
    }
    return { done: true, message: '已基于画像给出后续训练建议' };
  }

  return { done: true, message: '本轮无需 PM 动作' };
}

function mentorPlan(state) {
  const payload = state.trigger.payload ?? {};
  const level = /^L[1-4]$/.test(String(payload.level ?? '')) ? payload.level : 'L2';
  if (!called(state, 'get_test_summary')) return { tool: 'get_test_summary' };
  if (!called(state, 'get_code_diff')) return { tool: 'get_code_diff' };
  if (!called(state, 'read_project_file')) {
    const diff = resultOf(state, 'get_code_diff') ?? {};
    const target = (diff.files ?? []).map((f) => f.path).find((p) => p.startsWith('src/') && p.endsWith('.js'))
      ?? diff.source_files?.[0];
    if (target) return { tool: 'read_project_file', args: { path: target } };
  }
  if (!called(state, 'search_knowledge')) {
    return { tool: 'search_knowledge', args: { query: String(payload.question ?? '错误处理 自测') } };
  }
  if (!called(state, 'provide_hint')) {
    const test = resultOf(state, 'get_test_summary') ?? {};
    const run = test.run;
    const diff = resultOf(state, 'get_code_diff') ?? {};
    const source = resultOf(state, 'read_project_file');
    const knowledge = (resultOf(state, 'search_knowledge')?.matches ?? [])[0];
    const lines = [];
    if (!run) {
      lines.push('你还没有运行过测试。先在测试验收中心跑一次公开测试，拿到真实失败信息再改代码。');
    } else if (run.failed === 0) {
      lines.push(`最近一次测试 ${run.passed}/${run.total} 通过。请对照当前工单验收条件核对边界情况，再提交验收。`);
    } else {
      const failedNames = (test.results ?? [])
        .filter((r) => r.status === 'fail')
        .map((r) => r.name)
        .slice(0, 3);
      lines.push(`最近一次测试 ${run.passed}/${run.total} 通过，失败用例：${failedNames.join('；') || '见测试详情'}。`);
      lines.push('先把失败用例的预期行为写成一句话，再反推代码里哪一步违反了它。');
    }
    if (source?.path) lines.push(`可以先检查 ${source.path}，对照工单要求验证输入和状态变化。`);
    if ((diff.files ?? []).length === 0) lines.push('当前工作区还没有代码差异，确认是否保存成功。');
    if (knowledge) lines.push(`参考知识：${knowledge.file} —— ${knowledge.snippet.slice(0, 180)}`);
    return { tool: 'provide_hint', args: { level, content: lines.join('\n'), ticket_id: payload.ticket_id } };
  }
  return { done: true, message: '已给出分级指导' };
}

function qaPlan(state) {
  const payload = state.trigger.payload ?? {};
  if (state.trigger.type === 'CODE_SUBMITTED') {
    if (!called(state, 'get_submission')) {
      return { tool: 'get_submission', args: { submission_id: payload.submission_id } };
    }
    if (!called(state, 'select_test_suite')) {
      return { tool: 'select_test_suite', args: { ticket_id: payload.ticket_id } };
    }
    const suite = resultOf(state, 'select_test_suite')?.suite;
    if (!called(state, 'run_tests')) {
      return {
        tool: 'run_tests',
        args: { suite, ticket_id: payload.ticket_id, submission_id: payload.submission_id },
      };
    }
    const run = resultOf(state, 'run_tests') ?? {};
    if (!called(state, 'get_test_output')) return { tool: 'get_test_output', args: { run_id: run.run_id } };
    if (run.status === 'infra_error' || run.status === 'timeout') {
      return { done: true, message: `测试执行异常（${run.status}），不计入验收结论` };
    }
    if (called(state, 'submit_review')) {
      return { done: true, message: state.memory.reviewNote ?? '验收结论已提交' };
    }
    if (run.failed === 0 && run.total > 0) {
      return {
        tool: 'submit_review',
        args: {
          ticket_id: payload.ticket_id,
          run_id: run.run_id,
          decision: 'accept',
          note: `${run.passed}/${run.total} 个强制验收用例通过`,
        },
      };
    }
    return { done: true, message: `真实测试失败（失败 ${run.failed} 个用例），转缺陷分析` };
  }

  if (state.trigger.type === 'TEST_FAILED') {
    if (!called(state, 'analyze_failure')) {
      return { tool: 'analyze_failure', args: { run_id: payload.run_id } };
    }
    if (!called(state, 'create_bug_ticket')) {
      const analysis = resultOf(state, 'analyze_failure') ?? {};
      const category = (analysis.categories ?? [])[0];
      // 隐藏验收用例名称只进内部记录，不能出现在学员可见的工单标题/描述里
      const caseNames = (category?.cases ?? []).slice(0, 5).join('；');
      return {
        tool: 'create_bug_ticket',
        args: {
          parent_ticket_id: payload.ticket_id,
          summary: category?.cause ?? '测试失败',
          evidence: `验收发现 ${analysis.failed ?? 0} 个失败用例，影响文件 ${(analysis.affected_files ?? []).join('、') || '未识别'}`,
          detail: caseNames,
          run_id: payload.run_id,
        },
      };
    }
    return { done: true, message: '缺陷工单已创建并转返工' };
  }

  return { done: true, message: '本轮无需 QA 动作' };
}

function evaluatorPlan(state) {
  if (!called(state, 'get_training_history')) return { tool: 'get_training_history' };
  if (!called(state, 'get_test_evidence')) return { tool: 'get_test_evidence' };
  if (!called(state, 'calculate_skill_scores')) return { tool: 'calculate_skill_scores' };
  if (!called(state, 'update_skill_profile')) return { tool: 'update_skill_profile' };
  if (!called(state, 'generate_skill_report')) return { tool: 'generate_skill_report' };
  if (!called(state, 'recommend_training')) return { tool: 'recommend_training' };
  return { done: true, message: '能力画像与评价报告已生成' };
}

const PLANNERS = {
  customer: customerPlan,
  pm: pmPlan,
  mentor: mentorPlan,
  qa: qaPlan,
  evaluator: evaluatorPlan,
};

export function planFor(agentKey) {
  const planner = PLANNERS[agentKey];
  if (!planner) throw new Error(`no planner for ${agentKey}`);
  return planner;
}
