const scenarios = {
  'weather-console': {
    boundary: '城市不存在、上游超时和正常返回',
    fault: '快速切换城市后旧请求晚到，或接口失败后加载状态未复位',
    change: '最近查询只记录成功结果，按时间排序、去重并限制数量',
  },
  'inventory-ledger': {
    boundary: '出库后恰好为零、超量出库和未知货号',
    fault: '非法出库后库存被错误修改或下一笔合法出库受到影响',
    change: '刚到补货阈值的商品进入低库存清单，同数量按货号排序',
  },
  'support-queue': {
    boundary: '空主题、重复编号和关闭工单再次受理',
    fault: '重复受理覆盖原工单或同优先级待办排序不稳定',
    change: '只显示未关闭工单，先按优先级，再按受理顺序',
  },
};

const generic = { boundary: '正常输入、边界输入和异常输入', fault: '一条能稳定重现的业务故障', change: '一条带边界和排序约束的变更需求' };

export function buildTrainingRecommendations(dimensions, evidence, scenarioKey) {
  const scenario = scenarios[scenarioKey] ?? generic;
  const evidenceCount = value => Number.isFinite(value) ? value : 0;
  const tests = evidenceCount(evidence.self_test_runs);
  const bugs = evidenceCount(evidence.bug_tickets);
  const mentors = evidenceCount(evidence.mentor_messages);
  const exercises = {
    requirement_understanding: {
      title: '把需求拆成可验收的业务规则',
      evidence: `本轮完成 ${evidenceCount(evidence.tickets_done)} 项必做工单，建议练习需求变更的边界拆解。`,
      actions: [`将「${scenario.change}」拆成正常路径、边界路径和回归影响三条检查。`, '在提交说明中逐条写出输入、预期结果和实际结果。'],
      success: '每条验收标准都能对应一条可执行检查，且原有业务路径保持通过。',
    },
    code_development: {
      title: '提交小范围、可复验的修复',
      evidence: `当前报告记录了 ${evidenceCount(evidence.submissions)} 次提交，可继续提高改动边界与代码可验证性。`,
      actions: [`从「${scenario.fault}」入手，先用最短步骤复现，再定位负责该状态的业务函数。`, '只修改需要修复的业务文件，提交前查看代码差异并运行公开测试。'],
      success: '验收通过，且能逐项解释改动为什么有效、哪些行为保持原样。',
    },
    fault_diagnosis: {
      title: '练习从失败证据定位根因',
      evidence: bugs ? `本轮登记 ${bugs} 张缺陷工单，可继续验证根因和修复路径。` : '本轮没有缺陷返工记录，尚缺少可以评价故障定位的证据。',
      actions: [`复盘「${scenario.fault}」，记录复现步骤、实际状态与预期状态。`, '一次只调整一个变量，验证排查假设，再用同一步骤复测修复结果。'],
      success: '留下可复现的失败、找到根因的依据，以及相同输入在修复后通过的证据。',
    },
    test_validation: {
      title: '先写边界检查，再运行回归自测',
      evidence: `本轮实际运行了 ${tests} 次公开自测。`,
      actions: [`为「${scenario.boundary}」分别写出输入、预期结果和回归关注点。`, '修改前后各运行一次公开自测，把两次结果及一条边界复验记录写进提交说明。'],
      success: '可追溯地比较修复前后的结果，至少有一条异常、一个边界和一条正常路径得到验证。',
    },
    ai_collaboration: {
      title: '让导师帮助验证假设，再独立复测',
      evidence: mentors ? `本轮产生 ${mentors} 条导师回复，可继续提高采纳与复测质量。` : '本轮没有可用于评价 AI 协同的导师回复。',
      actions: [`用 L2 求助描述「${scenario.fault}」的现象、测试结果和你自己的初步假设。`, '选一条导师建议独立验证，在提交说明里写明采纳或放弃的理由。'],
      success: '保存一条有具体上下文的求助，以及一条独立验证导师建议的结果。',
    },
    engineering_norms: {
      title: '把提交说明写成可复核的变更记录',
      evidence: `本轮记录 ${evidenceCount(evidence.submissions)} 次提交，提交说明可作为工程交付证据。`,
      actions: ['提交前核对工单与代码差异，去除无关改动。', `按「问题、根因、修改、验证」补齐说明，并纳入「${scenario.boundary}」相关检查。`],
      success: '另一名学员能仅凭说明重现问题、定位文件并重复验证结果。',
    },
  };
  const evaluated = dimensions.filter(dimension => dimension.evaluated && Number.isFinite(dimension.score))
    .sort((a, b) => a.score - b.score);
  const selected = evaluated.filter(dimension => dimension.score < 90).slice(0, 2);
  const missing = dimensions.filter(dimension => !dimension.evaluated)
    .sort((a, b) => b.weight - a.weight);
  selected.push(...missing.slice(0, 3 - selected.length));
  if (selected.length < 2) selected.push(...evaluated.filter(dimension => !selected.includes(dimension)).slice(0, 2 - selected.length));

  const recommendations = selected.map(dimension => {
    const exercise = exercises[dimension.key];
    const focus = !dimension.evaluated ? '补充证据' : dimension.score < 90 ? '优先强化' : '进阶复练';
    return {
      key: dimension.key, dimension: dimension.name, focus, title: exercise.title,
      reason: `${dimension.name}${dimension.evaluated ? `本轮得分 ${dimension.score} 分。` : '本轮未评估。'}${exercise.evidence}`,
      actions: exercise.actions, success: exercise.success,
    };
  });
  if (recommendations.length < 3) recommendations.push({
    key: 'scenario_transfer', dimension: '跨场景应用', focus: '进阶复练', title: '把验证流程迁移到另一实训',
    reason: '使用不同业务场景可以检验是否真正掌握了从需求、修复到交付的流程。',
    actions: ['在项目目录选择另一行业的实训，完成一张开发工单与一张变更工单。', '复用本次的复现记录、边界检查和回归自测步骤。'],
    success: '新项目的两张工单分别通过验收，并且保留可追溯的测试证据。',
  });
  return recommendations;
}
