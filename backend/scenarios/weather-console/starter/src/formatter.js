// 展示层格式化：温度与天气文案（前后端共用口径）。
export function formatTemperature(value) {
  if (typeof value !== 'number' || Number.isNaN(value)) return '--';
  return `${Math.round(value)}°C`;
}

export function formatCondition(condition) {
  const map = {
    sunny: '晴',
    cloudy: '多云',
    rain: '雨',
    snow: '雪',
  };
  return map[condition] ?? '未知';
}

export function formatWeather(weather) {
  if (!weather) return '';
  return `${weather.name ?? ''} ${formatCondition(weather.condition)} ${formatTemperature(weather.temperature)}`.trim();
}
