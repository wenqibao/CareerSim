// 基线隐藏验收：回归保护。任何修复都不得破坏正常查询路径。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createWeatherStore } from '../../src/weatherStore.js';

function weather(city, temperature, condition = 'sunny') {
  return { city, name: city, temperature, condition, updatedAt: '2026-12-04T09:00:00.000Z' };
}

test('R1 正常查询返回城市、名称与天气字段', async () => {
  const store = createWeatherStore({
    client: {
      async fetchWeather(city) {
        return weather(city, 23, 'rain');
      },
    },
  });
  await store.query('shanghai');
  assert.equal(store.state.city, 'shanghai');
  assert.equal(store.state.weather.name, 'shanghai');
  assert.equal(store.state.weather.condition, 'rain');
});

test('R2 查询成功后 loading 复位且无错误', async () => {
  const store = createWeatherStore({
    client: {
      async fetchWeather(city) {
        return weather(city, 19);
      },
    },
  });
  await store.query('beijing');
  assert.equal(store.state.loading, false);
  assert.equal(store.state.error, null);
});

test('R3 顺序完成的多次查询以最后一次为准', async () => {
  const store = createWeatherStore({
    client: {
      async fetchWeather(city) {
        return weather(city, 11);
      },
    },
  });
  await store.query('shanghai');
  await store.query('shenzhen');
  assert.equal(store.state.city, 'shenzhen');
});
