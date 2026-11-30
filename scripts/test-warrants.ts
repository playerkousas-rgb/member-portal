import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { sanitizePublicWarrants, findWarrants, normalizeWarrantSearch, warrantStatusLabel } from '../lib/warrants';

const source = readFileSync(new URL('../app/api/proxy/route.ts', import.meta.url), 'utf8');

const rows = sanitizePublicWarrants([
  {
    name: ' 陳 大文 ', position: '童軍團長', troop: '港島第五十旅',
    appointmentDate: '2026-01-01', expiryDate: '2027-01-01', status: 'collection',
    number: 'H/SCOUT/123/2026', recipient: 'private data', completedBy: 'secret', id: 'private-id',
  },
  { name: '陳大文', position: '副旅長', troop: '港島第八十一旅', status: 'presentation' },
  { name: '陳大文', position: '團長', status: 'completed' },
  { name: '缺姓名', status: 'collection' },
]);

assert.equal(rows.length, 2, '只接受待領及待頒且有姓名和職銜的記錄');
assert.deepEqual(Object.keys(rows[0]).sort(), [
  'expiryDate', 'name', 'position', 'status', 'troop',
].sort(), '清洗後不可包含委任編號、收件人或內部欄位');
assert.equal(normalizeWarrantSearch(' 陳　大文 '), '陳大文');
assert.deepEqual(findWarrants(rows, '陳大文').map((row) => row.status), ['collection', 'presentation']);
assert.equal(findWarrants(rows, '陳大文', '第五十旅').length, 1, '旅團可輔助篩選同名資料');
assert.equal(findWarrants(rows, '陳大文', '不存在旅團').length, 0);
assert.equal(findWarrants(rows, '陳大').length, 0, '姓名必須完全相符，避免錯配');
assert.equal(warrantStatusLabel('collection'), '待領取');
assert.equal(warrantStatusLabel('presentation'), '待頒發');
assert.deepEqual(sanitizePublicWarrants({ data: rows }), [], '非陣列資料安全回空清單');

assert.match(source, /'listPublicWarrants'/, 'proxy 需公開 allowlist 明確啟用此唯讀 action');
assert.match(source, /if \(action === 'listPublicWarrants'\) return sanitizePublicWarrants\(data\)/, 'proxy 必須對回應欄位做白名單清洗');

console.log('warrant lookup tests passed');
