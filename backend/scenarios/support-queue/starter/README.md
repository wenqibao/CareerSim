# 客户服务工单中心

工作区中的 src/supportQueue.js 实现客服受理队列。用公开测试确认原有受理和关闭流程，根据工单逐项补充校验及排序。

## 约定

- createSupportQueue() 创建队列。
- accept({ code, title, priority }) 返回是否成功受理。
- close(code) 返回是否成功关闭。
- listOpen() 返回待办记录，每条包含 code、title、priority。
