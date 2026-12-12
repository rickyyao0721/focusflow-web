import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeSegments } from '../src/providers/geminiTranscribe.provider.js';

test('轉錄結果整理：時間字串轉秒、排序、補齊結束時間、丟棄空白與超出長度的片段', () => {
  const r = normalizeSegments([
    { start: '00:20', end: '00:35', text: ' 第二段 ' },
    { start: '00:00', end: '00:25', text: '第一段（結束時間與下一段重疊）' },
    { start: '01:05', text: '無結束時間' },
    { start: '00:50', end: '00:55', text: '   ' },
    { start: '99:00', end: '99:10', text: '超出影片長度' },
    { start: 'bad', text: '壞時間' },
  ], 120);
  assert.deepEqual(r.map((x) => [x.startSec, x.text]), [[0, '第一段（結束時間與下一段重疊）'], [20, '第二段'], [65, '無結束時間']]);
  assert.equal(r[0].endSec, 20, '重疊時截到下一段開始');
  assert.ok(r.every((x) => x.endSec > x.startSec));
  assert.deepEqual(normalizeSegments('not array'), []);
});
