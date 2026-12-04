// 公开测试：覆盖正常查询主流程。学员可读取本文件，但不可修改（执行时使用受信任副本）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWeatherStore } from '../../src/weatherStore.js';

function weather(city, temperature, condition = 'sunny') {
  return { city, name: city, temperature, condition, updatedAt: '2026-12-04T09:00:00.000Z' };
}

function immediateClient(record) {
  return {
    async fetchWeather(city) {
      return weather(city, record[city] ?? 20);
    },
  };
}

test('查询成功后返回城市与天气数据', async () => {
  const store = createWeatherStore({ client: immediateClient({ beijing: 8 }) });
  await store.query('beijing');
  assert.equal(store.state.city, 'beijing');
  assert.equal(store.state.weather.temperature, 8);
  assert.equal(store.state.error, null);
});

test('查询进行中 loading 为 true', async () => {
  let release;
  const client = {
    fetchWeather: () =>
      new Promise((resolve) => {
        release = () => resolve(weather('shanghai', 21));
      }),
  };
  const store = createWeatherStore({ client });
  const pending = store.query('shanghai');
  assert.equal(store.state.loading, true);
  release();
  await pending;
});

test('查询成功后 loading 复位', async () => {
  const store = createWeatherStore({ client: immediateClient({ guangzhou: 26 }) });
  await store.query('guangzhou');
  assert.equal(store.state.loading, false);
});
