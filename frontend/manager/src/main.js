import QualityView from '../../shared/QualityView.vue'
import EvaluationView from '../../shared/EvaluationView.vue'
import TicketsView from '../../shared/TicketsView.vue'
import EventsView from '../../shared/EventsView.vue'
import StudentsView from './StudentsView.vue'
import ProjectsView from './ProjectsView.vue'
import DashboardView from './DashboardView.vue'
import SettingsView from './SettingsView.vue'
import { mountPortal } from '../../shared/bootstrap.js'

mountPortal({
  role: 'manager',
  name: '经理端',
  title: '实训管理平台',
  description: '按学员和会话查看工单、测试与 Agent 轨迹，跟进实训进度。',
  otherName: '学生端',
  otherOrigin: import.meta.env.VITE_STUDENT_ORIGIN,
  pages: [
    { path: '/', icon: 'home', component: DashboardView, title: '管理驾驶舱', summary: '掌握整体训练进度和待关注事项。' },
    { path: '/students', icon: 'users', component: StudentsView, title: '学员管理', summary: '按学员查看实训进度和证据。' },
    { path: '/projects', icon: 'folder', component: ProjectsView, title: '实训项目管理', summary: '核对项目模板和验收条件，为学员分配训练。' },
    { path: '/tickets', icon: 'ticket', component: TicketsView, title: '工单调度', summary: '查看工单状态，记录有原因的管理干预。' },
    { path: '/agents', icon: 'agents', component: EventsView, title: 'Agent 运行监管', summary: '核对事件来源、工具调用和运行结果。' },
    { path: '/quality', icon: 'check', component: QualityView, title: '质量验收', summary: '查看同一会话的提交、测试和返工记录。' },
    { path: '/skills', icon: 'chart', component: EvaluationView, title: '岗位能力分析', summary: '查看能力画像、证据来源和覆盖范围。' },
    { path: '/settings', icon: 'settings', component: SettingsView, title: '报告与设置', summary: '查看报告入口和当前运行配置。' },
  ],
})
