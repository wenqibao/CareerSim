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
