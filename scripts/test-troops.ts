/**
 * 「區內旅團」公開名錄測試（node:test）。
 * 行法：npm run test:troops
 *
 * 覆蓋：
 *  1. proxy GET allowlist 有 listDistrictTroops，且只含公開唯讀 action
 *  2. sanitizeUnit／sanitizeTroop 欄位白名單（內部欄位 sections/note/active 唔流出）
 *  3. sectionCounts 只限五個支部 key；v4.31.0 只顯示已開設支部；偽網址清空
 *  4. units:[] 與舊版缺 units 欄分開處理，避免重新顯示已關閉／隱藏團
 *  5. unitDetailFields／dialogFields：空欄隱藏、團無資料時回落旅層級
 *  6. TroopDialog SSR：地點欄位、外連 rel="noopener noreferrer"、回落提示、無內部欄位外洩
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  hasOpenSectionCount, openSectionsForTroop, SECTION_META, safePublicUrl, sanitizeTroop, sanitizeTroopsDirectory, sanitizeUnit,
  troopUnitsForDisplay, unitDetailFields, troopFallbackFields, dialogFields,
} from '../lib/troops';
import TroopDialog from '../components/TroopDialog';
import TroopSectionChips from '../components/TroopSectionChips';
import type { DistrictTroop, DistrictUnit } from '../lib/types';
import {
  countTroopCategories, filterAndSortTroops, isTroopFilter, isTroopSort,
  troopCategory, troopCategoryMeta, troopNumber,
} from '../lib/troopCategory';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PROXY_ROUTE = path.join(HERE, '..', 'app', 'api', 'proxy', 'route.ts');

/** 直接讀 proxy 原始碼抽出 GET_ACTIONS，同 check-member-alignment 用同一 regex，守住安全邊界。 */
function readProxyGetAllowlist(): string[] {
  const src = readFileSync(PROXY_ROUTE, 'utf8');
  const block = (src.match(/GET_ACTIONS\s*=\s*new Set\(\[([\s\S]*?)\]\)/) || [])[1] || '';
  return [...block.matchAll(/'([A-Za-z0-9_]+)'/g)].map((m) => m[1]);
}

test('proxy allowlist：名錄 action 獲放行，白名單同預期公開清單精確一致（管理 action 同已停用 listActivityNotices 唔可以混入）', () => {
  const allow = readProxyGetAllowlist();
  assert.deepEqual(
    [...allow].sort(),
    [
      'getConfig',
      'getPublicInfo',
      'getSystem',
      'listAnnouncements',
      'listCourseLinks',
      'listDistrictTroops',
      'listItems',
      'listPublicWarrants',
      'listVenues',
    ].sort(),
  );
  assert.ok(allow.every((name) => name.startsWith('get') || name.startsWith('list')));
});

test('safePublicUrl：只接受 http(s)，偽造協議一律清空', () => {
  assert.equal(safePublicUrl('https://example.com/a'), 'https://example.com/a');
  assert.equal(safePublicUrl('javascript:alert(1)'), '');
  assert.equal(safePublicUrl('data:text/html,<script>'), '');
  assert.equal(safePublicUrl('not a url'), '');
  assert.equal(safePublicUrl(null), '');
});

test('SECTION_META：對齊官網五個支部，順序固定', () => {
  assert.deepEqual(SECTION_META.map((s) => s.key), ['gh', 'cub', 'scout', 'venture', 'rover']);
  assert.deepEqual(SECTION_META.map((s) => s.label), ['小童軍', '幼童軍', '童軍', '深資童軍', '樂行童軍']);
});

test('v4.31.0 開設支部判斷：零／空白隱藏，常規團、空團及海團顯示', () => {
  for (const value of ['', ' ', '0', '00', '0+0', null, undefined]) {
    assert.equal(hasOpenSectionCount(value), false, `${String(value)} 應視為未開設`);
  }
  for (const value of ['1', '2', '10', '1+A1', '1+A1+S1', 'A1', 'S1']) {
    assert.equal(hasOpenSectionCount(value), true, `${value} 應視為已開設`);
  }
});

test('1745 只開設童軍：標籤只顯示童軍，零／空白不畫佔位；缺團數可按 units 推算', () => {
  const troop = sanitizeTroop({
    troop: '1745', label: '港島第1745旅',
    sectionCounts: { gh: '0', cub: '', scout: '1', venture: '0', rover: '' },
    units: [{ section: 'scout', unitCode: '', label: '童軍團' }],
  });
  assert.deepEqual(openSectionsForTroop(troop).map((item) => item.key), ['scout']);
  const html = renderToStaticMarkup(createElement(TroopSectionChips, { troop }));
  assert.equal((html.match(/class="section-chip on"/g) || []).length, 1);
  assert.ok(html.includes('<b>童軍</b>'));
  for (const other of ['小童軍', '幼童軍', '深資童軍', '樂行童軍']) assert.ok(!html.includes(other));

  const unitsOnly = sanitizeTroop({ troop: '82', units: [{ section: 'cub', label: '幼童軍團' }] });
  assert.deepEqual(openSectionsForTroop(unitsOnly).map((item) => item.key), ['cub']);
  const closed = sanitizeTroop({ troop: '82', sectionCounts: { cub: '0' }, units: [{ section: 'cub', label: '舊團' }] });
  assert.deepEqual(openSectionsForTroop(closed), [], '明確零團不被異常 units 覆蓋');
  assert.equal(renderToStaticMarkup(createElement(TroopSectionChips, { troop: closed })), '');
});

test('sanitizeUnit：只保留 8 個公開欄位，非法支部清走，內部旗標唔流出', () => {
  const clean = sanitizeUnit({
    troop: '101', section: 'scout', unitCode: 'A1', label: '空童軍團',
    meetingTime: '星期六 14:00', location: '校本部',
    instagramUrl: 'https://ig.test/x', facebookUrl: '', websiteUrl: '',
    active: true, publicVisible: true, note: '內部備註',
  });
  assert.deepEqual(Object.keys(clean).sort(),
    ['facebookUrl', 'instagramUrl', 'label', 'location', 'meetingTime', 'section', 'unitCode', 'websiteUrl'].sort());
  assert.equal(clean.section, 'scout');
  assert.equal(clean.unitCode, 'A1');
  assert.equal(clean.location, '校本部');
  assert.ok(!JSON.stringify(clean).includes('內部備註'));
  assert.equal(sanitizeUnit({ section: 'hack', label: 'x' }).section, '');
  assert.equal(sanitizeUnit({ section: 'scout', instagramUrl: 'javascript:alert(1)' }).instagramUrl, '');
});

test('sanitizeTroop：旅層級 7 欄＋sectionCounts 五支部白名單＋units 巢狀清洗', () => {
  const clean = sanitizeTroop({
    troop: '101', label: '港島第101旅', organizer: '筲箕灣東官立中學',
    meetingTime: '', instagramUrl: '', facebookUrl: '', websiteUrl: '',
    sectionCounts: { scout: '1+A1', venture: '1+A1+S1', gh: '', hack: '999' },
    units: [
      { section: 'scout', unitCode: '', label: '童軍團', meetingTime: '星期六', location: '學校',
        instagramUrl: 'https://ig.test', facebookUrl: '', websiteUrl: '', note: 'secret' },
      { section: 'hack', unitCode: '', label: '假支部', meetingTime: '', location: '',
        instagramUrl: '', facebookUrl: '', websiteUrl: '' },
    ],
    note: '內部備註', active: true, publicVisible: true,
  });
  assert.equal(clean.troop, '101');
  assert.deepEqual(Object.keys(clean.sectionCounts || {}).sort(), ['scout', 'venture']);
  assert.equal(clean.sectionCounts?.scout, '1+A1');
  assert.equal(clean.units?.length, 1, '非法支部嘅團被過濾');
  assert.equal(clean.units?.[0].location, '學校');
  const serialized = JSON.stringify(clean);
  for (const banned of ['secret', '內部備註', '"active"', 'publicVisible', 'hack']) {
    assert.ok(!serialized.includes(banned), `公開輸出唔應包含 ${banned}`);
  }
});

test('sanitizeTroopsDirectory：上游結構異常都安全降解，空列被過濾', () => {
  const dir = sanitizeTroopsDirectory({
    districtCode: ' SKW ', districtName: '筲箕灣區',
    troops: [
      { troop: '17', label: '第十七旅', units: 'nope' },
      { troop: '', label: '' },
      { label: '冇旅號嘅旅', sectionCounts: { cub: '2' } },
      null,
    ],
  });
  assert.equal(dir.districtCode, 'SKW');
  assert.equal(dir.troops.length, 2);
  assert.deepEqual(dir.troops[0].units, [], '新版明確帶 units 欄但格式無效時，不應合成假團');
  assert.equal(Object.hasOwn(dir.troops[1], 'units'), false, '舊版回應缺 units 欄時保留缺席狀態');
  assert.equal(dir.troops[1].sectionCounts?.cub, '2');
  assert.deepEqual(sanitizeTroopsDirectory(null).troops, []);
  assert.deepEqual(sanitizeTroopsDirectory({}).troops, []);
});

test('v4.31.0 空團語義：新版 units: [] 不合成假團；舊版缺欄先回落旅層級', () => {
  const latest = sanitizeTroop({
    troop: '1745', label: '港島第1745旅', meetingTime: '星期六', units: [],
  });
  assert.deepEqual(latest.units, []);
  assert.deepEqual(troopUnitsForDisplay(latest), []);

  const legacy = sanitizeTroop({
    troop: '17', label: '港島第17旅', meetingTime: '逢星期六 14:00',
  });
  assert.equal(Object.hasOwn(legacy, 'units'), false);
  const fallback = troopUnitsForDisplay(legacy);
  assert.equal(fallback.length, 1);
  assert.equal(fallback[0].section, '');
  assert.equal(fallback[0].label, '港島第17旅');
  assert.equal(fallback[0].meetingTime, '逢星期六 14:00');
});

test('欄位生成：空欄唔顯示；團無獨立資料時 dialogFields 回落旅層級並標示', () => {
  const troop: DistrictTroop = {
    troop: '17', label: '港島第17旅', organizer: '慈幼中學',
    meetingTime: '逢星期六 14:00', instagramUrl: 'https://ig.test/17',
    facebookUrl: '', websiteUrl: 'https://web.test',
  };
  const richUnit: DistrictUnit = {
    section: 'scout', unitCode: '', label: '童軍團',
    meetingTime: '逢星期日 09:00', location: '東區會所',
    instagramUrl: '', facebookUrl: 'https://fb.test/scout', websiteUrl: '',
  };
  const rich = dialogFields(troop, richUnit);
  assert.equal(rich.fallback, false);
  const labels = rich.fields.map((f) => f.label);
  assert.deepEqual(labels, ['主辦機構', '集會時間', '集會地點', 'Facebook']);
  assert.equal(rich.fields.find((f) => f.label === '集會地點')?.value, '東區會所');

  const emptyUnit: DistrictUnit = {
    section: 'cub', unitCode: '', label: '幼童軍團',
    meetingTime: '', location: '', instagramUrl: '', facebookUrl: '', websiteUrl: '',
  };
  const fallback = dialogFields(troop, emptyUnit);
  assert.equal(fallback.fallback, true);
  assert.deepEqual(fallback.fields.map((f) => f.label), ['主辦機構', '集會時間', 'Instagram', '網頁']);
  assert.equal(unitDetailFields(emptyUnit).length, 0);
  assert.ok(troopFallbackFields(troop).length >= 2);
});

test('TroopDialog：渲染團獨立資料（含地點），外連全部新分頁＋noopener noreferrer', () => {
  const troop: DistrictTroop = {
    troop: '101', label: '港島第101旅', organizer: '筲箕灣東官立中學',
    meetingTime: '', instagramUrl: '', facebookUrl: '', websiteUrl: '',
  };
  const unit: DistrictUnit = {
    section: 'scout', unitCode: 'A1', label: '空童軍團',
    meetingTime: '逢星期六 14:00–16:00', location: '校本部禮堂',
    instagramUrl: 'https://ig.test/skw101a1', facebookUrl: 'https://fb.test/skw101a1',
    websiteUrl: 'https://web.test/101a1',
  };
  const html = renderToStaticMarkup(
    createElement(TroopDialog, { troop, unit, districtName: '筲箕灣區', onClose: () => {} }),
  );
  assert.ok(html.includes('role="dialog"') && html.includes('aria-modal="true"'));
  assert.ok(html.includes('空童軍團'));
  assert.ok(html.includes('A1'));
  assert.ok(html.includes('校本部禮堂'));
  assert.ok(html.includes('筲箕灣東官立中學'));
  assert.equal((html.match(/target="_blank"/g) || []).length, 3);
  assert.equal((html.match(/rel="noopener noreferrer"/g) || []).length, 3);
  assert.ok(!html.includes('fallback-note'));
});

test('TroopDialog：團無資料時顯示回落提示同旅層級欄位；完全空白顯示 fallback 文案', () => {
  const troop: DistrictTroop = {
    troop: '42', label: '港島第42旅', organizer: '主辦 A',
    meetingTime: '', instagramUrl: '', facebookUrl: '', websiteUrl: '',
  };
  const emptyUnit: DistrictUnit = {
    section: 'gh', unitCode: '', label: '小童軍團',
    meetingTime: '', location: '', instagramUrl: '', facebookUrl: '', websiteUrl: '',
  };
  const html = renderToStaticMarkup(
    createElement(TroopDialog, { troop, unit: emptyUnit, onClose: () => {} }),
  );
  assert.ok(html.includes('此團暫未提供獨立資料'));
  assert.ok(html.includes('主辦 A'));
  assert.ok(!/<a /g.test(html));

  const blankTroop: DistrictTroop = {
    troop: '99', label: '第九十九旅', organizer: '',
    meetingTime: '', instagramUrl: '', facebookUrl: '', websiteUrl: '',
  };
  const blank = renderToStaticMarkup(
    createElement(TroopDialog, { troop: blankTroop, unit: emptyUnit, onClose: () => {} }),
  );
  assert.ok(blank.includes('暫時未有更詳細資料'));
});


/* ── 按主辦機構分類／篩選／排序（2026-11-14） ───────────────────────── */

function troop(t: string, organizer = ''): DistrictTroop {
  return {
    troop: t, label: `港島第${t}旅`, organizer,
    meetingTime: '', instagramUrl: '', facebookUrl: '', websiteUrl: '', units: [],
  };
}

test('分類：公開旅／機構旅／學校旅／未分類，按主辦機構文字判斷', () => {
  assert.equal(troopCategory(troop('196', '香港童軍總會港島第一九六旅（公開旅）')), 'open');
  assert.equal(troopCategory(troop('196', '香港童軍總會港島第一九六旅 (公開旅)')), 'open');
  for (const org of [
    '香港小童群益會康山兒童中心', '愛秩序灣居民協會', '東區撲滅罪行委員會',
    '鯉景灣物業管理有限公司', '太古城物業管理聯絡議會', '香港中華基督教青年會康怡會所',
    '協康會賽馬會家長資源中心',
  ]) {
    assert.equal(troopCategory(troop('82', org)), 'organization', `${org} 應為機構旅`);
  }
  for (const org of [
    '慈幼中學', '聖馬可中學', '筲箕灣官立中學', '太古小學',
    '中華基督教會基灣小學（愛蝶灣）', '佛教中華康山學校', '香港中國婦女會丘佐榮學校',
    '港島民生書院', '維多利亞幼稚園', '基督教康山中英文幼稚園',
  ]) {
    assert.equal(troopCategory(troop('17', org)), 'school', `${org} 應為學校旅`);
  }
  assert.equal(troopCategory(troop('999', '')), 'unknown');
  assert.equal(troopCategory(troop('998', '香港童軍總會（非公開旅）')), 'school');
  // 日後後台提供明確分類就優先採用，唔靠估。
  assert.equal(troopCategory(troop('17', '慈幼中學'), { troopType: 'open' }), 'open');
  assert.equal(troopCategory(troop('17', ''), { category: '機構旅' }), 'organization');
  assert.equal(troopCategoryMeta(troop('196', '（公開旅）')).recruit, true);
  assert.equal(troopCategoryMeta(troop('17', '慈幼中學')).recruit, false);
});

test('分類計數同篩選：唔改動傳入陣列、唔放回未公開／私隱欄位', () => {
  const rows = [
    troop('196', '香港童軍總會港島第一九六旅（公開旅）'),
    troop('82', '香港小童群益會康山兒童中心'),
    troop('17', '慈幼中學'),
    troop('999', ''),
  ];
  assert.deepEqual(countTroopCategories(rows), { all: 4, open: 1, organization: 1, school: 1, unknown: 1 });
  assert.deepEqual(filterAndSortTroops(rows, 'open').map((r) => r.troop), ['196']);
  assert.deepEqual(filterAndSortTroops(rows, 'organization').map((r) => r.troop), ['82']);
  assert.deepEqual(filterAndSortTroops(rows, 'school').map((r) => r.troop), ['17']);
  assert.deepEqual(filterAndSortTroops(rows, 'unknown').map((r) => r.troop), ['999']);
  assert.equal(rows.length, 4);
  assert.ok(!JSON.stringify(rows).includes('note'));
});

test('排序：按旅號用數字；公開旅／機構旅／學校旅優先，組內仍按旅號', () => {
  const rows = [
    troop('1095', '東區撲滅罪行委員會'),   // 機構旅
    troop('17', '慈幼中學'),               // 學校旅
    troop('196', '（公開旅）'),            // 公開旅
    troop('82', '愛秩序灣居民協會'),       // 機構旅
    troop('999', ''),                      // 未分類
  ];
  assert.deepEqual(filterAndSortTroops(rows, 'all', 'troop').map((r) => r.troop), ['17', '82', '196', '999', '1095']);
  assert.deepEqual(filterAndSortTroops(rows, 'all', 'openFirst').map((r) => r.troop), ['196', '82', '1095', '17', '999']);
  assert.deepEqual(filterAndSortTroops(rows, 'all', 'organizationFirst').map((r) => r.troop), ['82', '1095', '196', '17', '999']);
  assert.deepEqual(filterAndSortTroops(rows, 'all', 'schoolFirst').map((r) => r.troop), ['17', '82', '1095', '196', '999']);
  assert.equal(troopNumber(troop('1095')), 1095);
  assert.equal(troopNumber(troop('n/a')), Number.MAX_SAFE_INTEGER);
});

test('篩選／排序值驗證：localStorage 嘅無效值唔會當合法', () => {
  assert.equal(isTroopFilter('open'), true);
  assert.equal(isTroopFilter('hack'), false);
  assert.equal(isTroopSort('schoolFirst'), true);
  assert.equal(isTroopSort('hack'), false);
});
