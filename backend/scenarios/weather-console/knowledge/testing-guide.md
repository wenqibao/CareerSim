# 自测指南：如何在提交前验证

## 可用入口
- 测试验收中心 → 运行公开测试：执行受信任的公开用例，得到通过/失败结果
- 代码差异：确认只改了与工单相关的文件
- 工单验收条件：逐条对照，缺一不可

## 用可控 Promise 复现竞态

```js
const pending = [];
const client = {
  fetchWeather: (city) => new Promise((resolve) => pending.push({ city, resolve })),
};
```

先调用两次 `query`，再让第二次先 `resolve`，最后让第一次 `resolve`；
观察 `state.city` 是否仍是第二次的城市。

## 自测不是验收
公开测试通过不代表验收通过：隐藏用例覆盖竞态、错误分支与回归。
提交说明里写清你的验证过程与结论，经理端会看到真实测试记录。
