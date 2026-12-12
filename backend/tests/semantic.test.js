import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreSegments, scoreSemantic, DIM } from '../src/providers/embedding.provider.js';

const unit = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };

test('語意評分：以餘弦相似度排序；維度不符（舊模型留下的資料）不會被當成相關', () => {
  const q = unit([1, 0, 0, 0]);
  const segs = [
    { text: '遞迴', embedding: unit([0.9, 0.1, 0, 0]) },
    { text: '排序', embedding: unit([0, 1, 0, 0]) },
    { text: '舊向量', embedding: new Array(DIM).fill(0.1) },
  ];
  const r = scoreSemantic('遞迴', q, segs);
  assert.ok(r[0].score > 0.9 && r[1].score < 0.2);
  assert.equal(r[2].score <= 0.1, true, '維度不同只剩關鍵詞加分');
});

test('scoreSegments 依向量維度自動選擇：128 維用內建演算法，其他維度用語意評分', () => {
  const q = unit([1, 0, 0, 0]);
  const r = scoreSegments('x', q, [{ text: 'x', embedding: q }]);
  assert.ok(r[0].score > 0.99);
});
