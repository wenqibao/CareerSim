const states = {
  created: '待开始', running: '运行中', completed: '已结束',
  pending: '待处理', in_progress: '进行中', in_review: '待验收', accepting: '验收中',
  rework: '待返工', done: '已完成', archived: '已归档',
  submitted: '已提交', accepted: '验收通过', rejected: '需返工',
  queued: '排队中', processing: '处理中', failed: '失败', succeeded: '成功', idle: '空闲', terminated: '已终止',
}

export function stateLabel(state) {
  return states[state] ?? state ?? '未知'
}

export function dateLabel(iso) {
  return iso ? new Date(iso).toLocaleString('zh-CN', { hour12: false }) : '—'
}

const projectDomains = {
  software: '软件工程',
  operations: '仓储运营',
  'customer-service': '客户服务',
}

const events = {
  SESSION_STARTED: '实训开始',
  TICKET_ASSIGNED: '工单已派发',
  CODE_SUBMITTED: '代码已提交',
  TEST_FAILED: '测试未通过',
  BUG_CREATED: '缺陷已登记',
  TICKET_ACCEPTED: '工单验收通过',
  REQUIREMENT_CHANGE_READY: '需求待确认',
  REQUIREMENT_CHANGED: '需求已变更',
  TRAINING_COMPLETED: '实训已结项',
  PROFILE_UPDATED: '能力画像已更新',
  STUDENT_HELP_REQUESTED: '已发起导师求助',
}

export function projectDomainLabel(domain) {
  return projectDomains[domain] ?? '岗位实训'
}

export function trainingModeLabel(mode) {
  return mode === 'assessment' ? '考核' : '训练'
}

export function trainingSessionLabel(session, manager) {
  return [
    manager ? session.student_name : null,
    session.project_name ?? '实训项目',
    session.mode ? trainingModeLabel(session.mode) : null,
    dateLabel(session.created_at),
    stateLabel(session.status),
  ].filter(Boolean).join(' · ')
}

export function eventLabel(type) {
  return events[type] ?? '业务事件'
}
