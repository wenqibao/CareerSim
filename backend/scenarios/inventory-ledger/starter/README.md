# 仓储库存台账

你负责维护库内库存记录。入口在 src/inventoryLedger.js。先运行公开测试，按当前工单逐步修复，再提交验收。

## 约定

- createInventoryLedger(items) 接受 { sku, quantity, reorderPoint } 记录。
- getStock(sku) 返回当前可用库存。
- adjustStock(sku, delta) 返回 { ok, quantity }，拒绝时返回 { ok: false, reason }。
- listLowStock() 返回 { sku, quantity } 数组，排序规则见变更工单。
