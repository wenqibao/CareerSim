// 基线隐藏验收：错误处理（DEV-002）。学员不可见。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWeatherStore } from '../../src/weatherStore.js';

function weather(city, temperature, condition = 'sunny') {
  return { city, name: city, temperature, condition, updatedAt: '2026-12-04T09:00:00.000Z' };
}

function codedError(code, message = code) {
  const error = new Error(message);
  error.code = code;
  return error;
}

test('H4 查询不存在的城市时提示城市不存在并保留当前内容', async () => {
  const calls = [];
  const client = {
    async fetchWeather(city) {
      calls.push(city);
      if (city === 'atlantis') throw codedError('CITY_NOT_FOUND');
      return weather(city, 12);
    },
  };
  const store = createWeatherStore({ client });
  await store.query('beijing');
  await store.query('atlantis');
  assert.equal(store.state.city, 'beijing');
  assert.equal(store.state.loading, false);
  assert.ok(store.state.error, '应记录错误状态');
  assert.match(store.state.error.message, /城市不存在/);
  assert.equal(store.state.error.code, 'CITY_NOT_FOUND');
});

test('H5 接口异常时给出可重试提示并复位加载状态', async () => {
  const client = {
    async fetchWeather() {
      throw codedError('UPSTREAM_ERROR');
    },
  };
  const store = createWeatherStore({ client });
  await store.query('shanghai');
  assert.equal(store.state.loading, false);
  assert.ok(store.state.error, '应记录错误状态');
  assert.match(store.state.error.message, /稍后重试|暂时不可用/);
  assert.equal(store.state.error.retryable, true);
});

test('H6 重试上一次查询成功后清除错误并更新城市', async () => {
  let failing = true;
  const client = {
    async fetchWeather(city) {
      if (failing) throw codedError('UPSTREAM_ERROR');
      return weather(city, 15);
    },
  };
  const store = createWeatherStore({ client });
  await store.query('chengdu');
  assert.ok(store.state.error, '首次查询应失败');
  assert.equal(typeof store.retryLast, 'function', '应提供 retryLast 重试入口');
  failing = false;
  await store.retryLast();
  assert.equal(store.state.error, null);
  assert.equal(store.state.city, 'chengdu');
  assert.equal(store.state.weather.temperature, 15);
});
