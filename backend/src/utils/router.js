import express from 'express';

// 路由註冊表：供測試比對「實際註冊的路由」與 openapi.yaml 是否同步（手冊 3-3）。
export const routeRegistry = [];

export function createRouter(prefix) {
  const router = express.Router();
  const api = { router };
  for (const method of ['get', 'post', 'put', 'patch', 'delete']) {
    api[method] = (path, ...handlers) => {
      routeRegistry.push({ method, path: `${prefix}${path === '/' ? '' : path}` });
      router[method](path, ...handlers);
      return api;
    };
  }
  return api;
}
