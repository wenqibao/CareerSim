import QualityView from '../../shared/QualityView.vue'
import EvaluationView from '../../shared/EvaluationView.vue'
import TicketsView from '../../shared/TicketsView.vue'
import EventsView from '../../shared/EventsView.vue'
import StudentHome from './StudentHome.vue'
import TrainingView from './TrainingView.vue'
import WorkspaceView from './WorkspaceView.vue'
import HistoryView from './HistoryView.vue'
import { mountPortal } from '../../shared/bootstrap.js'

mountPortal({
  role: 'student',
  name: '学生端',
  title: '岗位实训工作台',
  description: '从领取工单到工程交付，在同一个工作区推进你的实训任务。',
  otherName: '经理端',
  otherOrigin: import.meta.env.VITE_MANAGER_ORIGIN,
  pages: [
    { path: '/', icon: 'home', component: StudentHome, title: '工作台', summary: '查看当前实训、待办工单和工程进度。' },
    { path: '/training', icon: 'folder', component: TrainingView, title: '岗位实训中心', summary: '选择项目与训练模式，开始新的岗位实训。' },
    { path: '/tickets', icon: 'ticket', component: TicketsView, title: '工单中心', summary: '领取、跟进和提交同一会话的工单。' },
    { path: '/workspace', icon: 'code', component: WorkspaceView, title: '项目工作区', summary: '编辑项目文件并查看保存记录与代码差异。' },
    { path: '/agents', icon: 'agents', component: EventsView, title: 'Agent 协作', summary: '查看导师消息和会话事件。' },
    { path: '/quality', icon: 'check', component: QualityView, title: '测试验收', summary: '运行公开测试，核对提交版本与验收结果。' },
    { path: '/growth', icon: 'chart', component: EvaluationView, title: '能力成长', summary: '查看证据、能力覆盖和后续训练建议。' },
    { path: '/history', icon: 'clock', component: HistoryView, title: '历史与资料', summary: '查看已参加的实训和账号资料。' },
  ],
})
