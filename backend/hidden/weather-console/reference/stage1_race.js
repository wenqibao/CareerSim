// 阶段性参考实现 1/3：只修异步竞态（用于验证测试套件能区分“部分修复”）。
// 错误处理仍保持初始缺陷，因此 errors 套件必须失败，change 套件未实现。
import { WeatherClient } from './weatherClient.js';

export function createWeatherStore({ client = new WeatherClient() } = {}) {
  const state = {
    city: null,
    weather: null,
    loading: false,
    error: null,
    history: [],
  };

  let requestSeq = 0;

  async function query(cityId) {
    const token = (requestSeq += 1);
    state.loading = true;
    state.error = null;
    try {
      const weather = await client.fetchWeather(cityId);
      if (token !== requestSeq) return state;
      state.city = weather.city;
      state.weather = weather;
      state.loading = false;
      return state;
    } catch (error) {
      if (token !== requestSeq) return state;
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
