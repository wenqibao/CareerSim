// 天气接口客户端：对接企业内网天气网关（演示环境为本地可控模拟接口）。
import { getCity } from './cityCatalog.js';

export class WeatherClient {
  constructor({ endpoint = '/api/mock/weather', fetcher = null } = {}) {
    this.endpoint = endpoint;
    this.fetcher = fetcher ?? globalThis.fetch;
  }

  async fetchWeather(cityId) {
    const city = getCity(cityId);
    if (!city) {
      const error = new Error(`unknown city: ${cityId}`);
      error.code = 'CITY_NOT_FOUND';
      throw error;
    }
    let response;
    try {
      response = await this.fetcher(`${this.endpoint}?city=${encodeURIComponent(city.id)}`);
    } catch (cause) {
      const error = new Error('upstream unreachable');
      error.code = 'UPSTREAM_ERROR';
      error.cause = cause;
      throw error;
    }
    if (!response || !response.ok) {
      const error = new Error(`upstream status ${response?.status}`);
      error.code = 'UPSTREAM_ERROR';
      throw error;
    }
    const payload = await response.json();
    return {
      city: city.id,
      name: city.name,
      temperature: payload.temperature,
      condition: payload.condition,
      updatedAt: payload.updatedAt,
    };
  }
}

export default WeatherClient;
