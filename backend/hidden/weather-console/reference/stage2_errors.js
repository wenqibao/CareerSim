// 阶段性参考实现 2/3：竞态 + 错误处理已修复，最近查询记录尚未实现。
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
  let lastQueryCity = null;

  function toErrorState(error) {
    const code = error?.code ?? 'UNKNOWN';
    if (code === 'CITY_NOT_FOUND') return { code, message: '城市不存在', retryable: false };
    if (code === 'UPSTREAM_ERROR') return { code, message: '天气服务暂时不可用，请稍后重试', retryable: true };
    return { code, message: '查询失败，请稍后重试', retryable: true };
  }

  async function query(cityId) {
    const token = (requestSeq += 1);
    lastQueryCity = cityId;
    state.loading = true;
    state.error = null;
    try {
      const weather = await client.fetchWeather(cityId);
      if (token !== requestSeq) return state;
      state.city = weather.city;
      state.weather = weather;
      state.error = null;
      state.loading = false;
      return state;
    } catch (error) {
      if (token !== requestSeq) return state;
      state.loading = false;
      state.error = toErrorState(error);
      return state;
    }
  }

  function clearError() {
    state.error = null;
  }

  function retryLast() {
    return query(lastQueryCity ?? state.city);
  }

  return { state, query, clearError, retryLast };
}

export default createWeatherStore;
