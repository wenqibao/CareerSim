// 天气查询状态仓库：负责发起查询并把结果写入 UI 状态。
// 约定（前端与测试共同依赖，修改需走变更流程）：
//   createWeatherStore({ client }) -> { state, query(cityId), clearError(), retryLast() }
//   state = { city, weather, loading, error, history }
//   query() 始终 resolve，业务错误记录在 state.error 上，不抛给调用方。
import { WeatherClient } from './weatherClient.js';

export function createWeatherStore({ client = new WeatherClient() } = {}) {
  const state = {
    city: null,
    weather: null,
    loading: false,
    error: null,
    history: [],
  };

  async function query(cityId) {
    state.loading = true;
    state.error = null;
    try {
      const weather = await client.fetchWeather(cityId);
      state.city = weather.city;
      state.weather = weather;
      state.loading = false;
      return state;
    } catch (error) {
      state.error = {
        code: error.code ?? 'UNKNOWN',
        message: '加载失败',
        retryable: true,
      };
      return state;
    }
  }

  function clearError() {
    state.error = null;
  }

  return { state, query, clearError };
}

export default createWeatherStore;
