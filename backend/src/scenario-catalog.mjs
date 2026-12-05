const delivery = {
  code: 'DELIVER-001',
  title: '完成验收并整理交付记录',
  type: 'delivery',
  priority: 'P2',
  description: '汇总已验收工单、验证记录和能力报告。',
  acceptance: ['必需工单全部通过', '生成能力评价报告'],
  suite: 'none',
  order: 90,
};

export const additionalScenarios = [
  {
    project: {
      code: 'INVENTORY-LEDGER',
      name: '仓储库存台账维护',
      description: '维护入库和出库状态，修复非法库存变动，并为仓管补充低库存提醒。',
      domain: 'operations',
      scenarioKey: 'inventory-ledger',
      mode: 'baseline',
    },
    templates: [
      {
        code: 'DEV-001', type: 'development', priority: 'P0', suite: 'errors', order: 10,
        title: '防止异常出库导致负库存',
        description: '出库前校验商品、变动数量及结余。拒绝的操作必须保持原库存和记录不变。',
        acceptance: ['合法入库和出库正常更新库存', '库存不足以及非整数、零值和未知商品均不入账', '失败的变动不影响下一次操作'],
      },
      {
        code: 'CHG-001', type: 'change', priority: 'P1', suite: 'change', order: 30,
        title: '新增低库存清单',
        description: '返回库存达到或低于补货阈值的商品，先按剩余库存升序，再按 SKU 升序。',
        acceptance: ['阈值包含临界库存', '库存变化即时反映在清单中', '同库存数量按 SKU 升序'],
      },
      delivery,
    ],
  },
  {
    project: {
      code: 'SUPPORT-QUEUE',
      name: '客户服务工单中心维护',
      description: '规范客服受理流程和重复提交处理，再为客服主管增加待办工单优先级视图。',
      domain: 'customer-service',
      scenarioKey: 'support-queue',
      mode: 'baseline',
    },
    templates: [
      {
        code: 'DEV-001', type: 'development', priority: 'P0', suite: 'errors', order: 10,
        title: '修复空工单与重复受理',
        description: '按清理后的工单编号和主题受理请求。业务优先级仅接受 P1、P2、P3，重复编号保留首次记录。',
        acceptance: ['对工单编号和主题去除首尾空格', '空字段和非法优先级不得入队', '工单编号只能受理一次，关闭后仍不可重复受理'],
      },
      {
        code: 'CHG-001', type: 'change', priority: 'P1', suite: 'change', order: 30,
        title: '按优先级呈现待办队列',
        description: '待办清单只显示未关闭工单。P1 最优先，同级按受理顺序排列。',
        acceptance: ['关闭后不再出现在待办', '跨优先级正确排序', '同级保持受理顺序'],
      },
      delivery,
    ],
  },
];
