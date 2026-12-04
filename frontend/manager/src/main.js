import QualityView from '../../shared/QualityView.vue'
import EvaluationView from '../../shared/EvaluationView.vue'
import TicketsView from '../../shared/TicketsView.vue'
import EventsView from '../../shared/EventsView.vue'
import StudentsView from './StudentsView.vue'
import ProjectsView from './ProjectsView.vue'
import DashboardView from './DashboardView.vue'
import { mountPortal } from '../../shared/bootstrap.js'

mountPortal({
  role: 'manager',
  name: '经理端',
  title: '实训管理平台',
  description: '按学员和会话查看工单、测试与 Agent 轨迹，跟进实训进度。',
  otherName: '学生端',
  otherOrigin: import.meta.env.VITE_STUDENT_ORIGIN,
  pages: [
    { path: '/', component: DashboardView, title: '管理驾驶舱', summary: '查看学员、实训、工单、测试和 Agent 运行概况。' },
    { path: '/students', component: StudentsView, title: '学员管理', summary: '按学员查看训练进度、提交和评价证据。' },
    { path: '/projects', component: ProjectsView, title: '实训项目管理', summary: '查看模板和验收条件，为学员分配项目。' },
    { path: '/tickets', component: TicketsView, title: '工单调度', summary: '查看工单状态与优先级，提交有原因记录的管理操作。' },
    { path: '/agents', component: EventsView, title: 'Agent 运行监管', summary: '按学员和会话核对事件、工具调用和运行结果。' },
    { path: '/quality', component: QualityView, title: '质量验收', summary: '按会话核对真实提交、测试和返工记录。' },
    { path: '/skills', component: EvaluationView, title: '岗位能力分析', summary: '查看能力画像、证据来源与覆盖范围。' },
  ],
})
