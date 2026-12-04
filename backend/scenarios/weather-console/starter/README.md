# 企业天气查询系统（维护中）

这是运维中心正在维护的天气查询服务前端状态层。产品已上线，历史代码经过多次交接，
当前版本存在用户反馈的问题；请按工单要求完成维护，不要重写整个模块。

## 目录

```
src/cityCatalog.js    城市目录（支持的城市名单）
src/weatherClient.js  天气网关客户端（对接企业内网接口）
src/weatherStore.js   查询状态仓库（UI 状态唯一来源）
src/formatter.js      展示格式化（温度/天气文案）
tests/public/         公开测试（只读，执行时使用受信任副本）
```

## 模块约定（改动需走变更流程）

```js
const store = createWeatherStore({ client });
store.state;        // { city, weather, loading, error, history }
await store.query('beijing');
store.clearError();
store.retryLast();  // 重试上一次查询
```

- `query()` 始终 resolve，业务错误记录在 `state.error`，不把异常抛给视图层。
- `state.error` 至少包含 `code`、`message`、`retryable`。
- 隐藏验收用例覆盖异步竞态、错误处理与回归保护，实现细节不外泄。

## 提交要求

1. 只修改 `src/` 下与工单相关的文件，保持公开接口不变。
2. 提交说明写清改了什么、为什么、如何验证（会进入工程规范评价）。
3. `tests/` 为受信任资产，修改不会生效。
