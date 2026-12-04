// 基线隐藏验收：异步竞态（DEV-001）。学员不可见。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWeatherStore } from '../../src/weatherStore.js';

function weather(city, temperature, condition = 'sunny') {
  return { city, name: city, temperature, condition, updatedAt: '2026-12-04T09:00:00.000Z' };
}

function deferredClient() {
  const pending = [];
  return {
    pending,
    fetchWeather(city) {
      return new Promise((resolve, reject) => {
        pending.push({ city, resolve, reject });
      });
    },
  };
}

test('H1 连续切换城市时最终展示最后一次请求的城市', async () => {
  const client = deferredClient();
  const store = createWeatherStore({ client });
  const first = store.query('shanghai');
  const second = store.query('beijing');
  client.pending[1].resolve(weather('beijing', 10));
  await second;
  client.pending[0].resolve(weather('shanghai', 25));
  await first;
  assert.equal(store.state.city, 'beijing');
  assert.equal(store.state.weather.city, 'beijing');
});

test('H2 旧请求晚返回不得覆盖最新天气数据', async () => {
  const client = deferredClient();
  const store = createWeatherStore({ client });
  const first = store.query('guangzhou');
  const second = store.query('chengdu');
  client.pending[1].resolve(weather('chengdu', 18, 'cloudy'));
  await second;
  client.pending[0].resolve(weather('guangzhou', 30, 'rain'));
  await first;
  assert.equal(store.state.weather.city, 'chengdu');
  assert.equal(store.state.weather.temperature, 18);
  assert.equal(store.state.weather.condition, 'cloudy');
});

test('H3 旧请求失败不得影响最新查询结果', async () => {
  const client = deferredClient();
  const store = createWeatherStore({ client });
  const first = store.query('shanghai');
  const second = store.query('shenzhen');
  client.pending[1].resolve(weather('shenzhen', 27));
  await second;
  const failure = new Error('upstream status 500');
  failure.code = 'UPSTREAM_ERROR';
  client.pending[0].reject(failure);
  await first;
  assert.equal(store.state.city, 'shenzhen');
  assert.equal(store.state.error, null);
  assert.equal(store.state.loading, false);
});
