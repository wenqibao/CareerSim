// 变更隐藏验收：最近查询记录（CHG 需求）。学员不可见。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWeatherStore } from '../../src/weatherStore.js';

function weather(city, temperature) {
  return { city, name: city, temperature, condition: 'sunny', updatedAt: '2026-12-04T09:00:00.000Z' };
}

function client() {
  return {
    async fetchWeather(city) {
      return weather(city, 20);
    },
  };
}

test('C1 记录最近查询城市，最新在前且去重', async () => {
  const store = createWeatherStore({ client: client() });
  await store.query('shanghai');
  await store.query('beijing');
  await store.query('shanghai');
  assert.deepEqual(store.state.history, ['shanghai', 'beijing']);
});

test('C2 最近查询记录最多保留 5 条', async () => {
  const store = createWeatherStore({ client: client() });
  for (const city of ['shanghai', 'beijing', 'guangzhou', 'shenzhen', 'chengdu', 'hangzhou', 'wuhan']) {
    await store.query(city);
  }
  assert.equal(store.state.history.length, 5);
  assert.deepEqual(store.state.history, ['wuhan', 'hangzhou', 'chengdu', 'shenzhen', 'guangzhou']);
});

test('C3 查询失败不写入最近查询记录', async () => {
  let failing = false;
  const store = createWeatherStore({
    client: {
      async fetchWeather(city) {
        if (failing) {
          const error = new Error('boom');
          error.code = 'UPSTREAM_ERROR';
          throw error;
        }
        return weather(city, 20);
      },
    },
  });
  await store.query('beijing');
  failing = true;
  await store.query('shanghai');
  assert.deepEqual(store.state.history, ['beijing']);
});
