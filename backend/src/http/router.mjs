// HTTP 路由：无依赖的段匹配路由表，路由定义同时用于生成 OpenAPI 合同。
export function createRouter() {
  const routes = [];

  function add(def) {
    const segments = def.path.split('/').filter(Boolean);
    routes.push({ ...def, segments });
    return routes;
  }

  function match(method, path) {
    const target = path.split('/').filter(Boolean);
    for (const route of routes) {
      if (route.method !== method) continue;
      if (route.segments.length !== target.length) continue;
      const params = {};
      let matched = true;
      for (let i = 0; i < route.segments.length; i += 1) {
        const seg = route.segments[i];
        if (seg.startsWith(':')) {
          params[seg.slice(1)] = decodeURIComponent(target[i]);
        } else if (seg !== target[i]) {
          matched = false;
          break;
        }
      }
      if (matched) return { route, params };
    }
    return null;
  }

  return { add, match, routes };
}
