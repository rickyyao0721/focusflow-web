import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as yaml from 'js-yaml';
import { createApp, openapiPath } from '../src/app.js';
import { routeRegistry } from '../src/utils/router.js';

test('NFR-10 / 手冊 3-3：openapi.yaml 與實際註冊的路由同步（端點、方法、路徑參數）', () => {
  createApp();
  const spec = yaml.load(fs.readFileSync(openapiPath, 'utf8'));
  const specRoutes = new Set();
  for (const [p, methods] of Object.entries(spec.paths)) {
    for (const m of Object.keys(methods).filter((k) => ['get', 'post', 'put', 'patch', 'delete'].includes(k))) specRoutes.add(`${m} ${p}`);
  }
  const actual = new Set(routeRegistry.map((r) => `${r.method} ${r.path.replace(/:(\w+)/g, '{$1}')}`));
  const missingInSpec = [...actual].filter((x) => !specRoutes.has(x));
  const missingInCode = [...specRoutes].filter((x) => !actual.has(x));
  assert.deepEqual(missingInSpec, [], `路由未寫入 openapi.yaml: ${missingInSpec}`);
  assert.deepEqual(missingInCode, [], `openapi.yaml 有但未實作: ${missingInCode}`);
});
