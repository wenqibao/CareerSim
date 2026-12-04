// 城市目录：仅包含系统支持的查询城市。
export const CITIES = {
  shanghai: { id: 'shanghai', name: '上海', region: '华东' },
  beijing: { id: 'beijing', name: '北京', region: '华北' },
  guangzhou: { id: 'guangzhou', name: '广州', region: '华南' },
  shenzhen: { id: 'shenzhen', name: '深圳', region: '华南' },
  chengdu: { id: 'chengdu', name: '成都', region: '西南' },
  hangzhou: { id: 'hangzhou', name: '杭州', region: '华东' },
  wuhan: { id: 'wuhan', name: '武汉', region: '华中' },
};

export function getCity(cityId) {
  if (!cityId) return null;
  return CITIES[String(cityId).trim().toLowerCase()] ?? null;
}

export function listCities() {
  return Object.values(CITIES);
}
