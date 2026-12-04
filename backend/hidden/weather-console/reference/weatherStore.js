// 参考实现：仅用于 A 角色端到端自测与 QA 缺陷基线对照，不得进入学员工作区。
import { WeatherClient } from './weatherClient.js';

const HISTORY_LIMIT = 5;

export function createWeatherStore({ client = new WeatherClient(), historyLimit = HISTORY_LIMIT } = {}) {
  const state = {
    city: null,
    weather: null,
    loading: false,
    error: null,
    history: [],
  };

  let requestSeq = 0;
  let lastQueryCity = null;

  function pushHistory(cityId) {
    const next = [cityId, ...state.history.filter((item) => item !== cityId)];
    state.history = next.slice(0, historyLimit);
  }

  function toErrorState(error) {
    const code = error?.code ?? 'UNKNOWN';
    if (code === 'CITY_NOT_FOUND') {
      return { code, message: '城市不存在', retryable: false };
    }
    if (code === 'UPSTREAM_ERROR') {
      return { code, message: '天气服务暂时不可用，请稍后重试', retryable: true };
    }
    return { code, message: '查询失败，请稍后重试', retryable: true };
  }

  async function query(cityId) {
    const token = (requestSeq += 1);
    lastQueryCity = cityId;
    state.loading = true;
    state.error = null;

    let weather;
    try {
      weather = await client.fetchWeather(cityId);
    } catch (error) {
      // 已过期的请求失败不影响最新状态
      if (token !== requestSeq) return state;
      state.loading = false;
      state.error = toErrorState(error);
      return state;
    }

    // 最新请求胜出：旧请求的晚到结果直接丢弃
    if (token !== requestSeq) return state;

    state.city = weather.city;
    state.weather = weather;
    state.error = null;
    state.loading = false;
    pushHistory(weather.city);
    return state;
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
