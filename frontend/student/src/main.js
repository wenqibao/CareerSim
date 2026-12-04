import QualityView from '../../shared/QualityView.vue'
import EvaluationView from '../../shared/EvaluationView.vue'
import TicketsView from '../../shared/TicketsView.vue'
import EventsView from '../../shared/EventsView.vue'
import StudentHome from './StudentHome.vue'
import TrainingView from './TrainingView.vue'
import WorkspaceView from './WorkspaceView.vue'
import { mountPortal } from '../../shared/bootstrap.js'

mountPortal({
  role: 'student',
  name: '学生端',
  title: '岗位实训工作台',
  description: '从领取工单到工程交付，在同一个工作区推进你的实训任务。',
  otherName: '经理端',
  otherOrigin: import.meta.env.VITE_MANAGER_ORIGIN,
  pages: [
    { path: '/', component: StudentHome, title: '工作台', summary: '组织当前项目、待办工单、返工与实训进度。' },
    { path: '/training', component: TrainingView, title: '岗位实训中心', summary: '选择实训项目和训练模式。' },
    { path: '/tickets', component: TicketsView, title: '工单中心', summary: '查看工单来源、验收标准与返工关联。' },
    { path: '/workspace', component: WorkspaceView, title: '项目工作区', summary: '从同一会话读取授权文件，编辑代码并查看差异。' },
    { path: '/agents', component: EventsView, title: 'Agent 协作', summary: '查看会话的导师消息、事件时间线与工具轨迹。' },
    { path: '/quality', component: QualityView, title: '测试验收', summary: '按提交版本核对测试结果、失败日志与缺陷。' },
    { path: '/growth', component: EvaluationView, title: '能力成长', summary: '查看评价证据、能力覆盖和后续训练。' },
  ],
})
