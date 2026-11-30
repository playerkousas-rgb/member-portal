import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'https://member.test/warrants' });
globalThis.window = dom.window;
globalThis.self = dom.window;
globalThis.document = dom.window.document;
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true });
globalThis.localStorage = dom.window.localStorage;
globalThis.HTMLElement = dom.window.HTMLElement;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const React = await import('react');
const { render, screen, cleanup } = await import('@testing-library/react');
const userEvent = (await import('@testing-library/user-event')).default;
const { api } = await import('../lib/api.ts');
const WarrantsPage = (await import('../app/warrants/page.tsx')).default;

afterEach(() => { cleanup(); });

test('姓名及旅團查詢：精確顯示待領狀態及委任資料', async (t) => {
  t.mock.method(api, 'listPublicWarrants', async () => ({
    ok: true,
    data: [
      { name: '陳大文', position: '童軍團長', troop: '港島第五十旅', expiryDate: '2027-01-01', status: 'collection' },
      { name: '陳大文', position: '副旅長', troop: '港島第八十一旅', expiryDate: '2027-01-01', status: 'presentation' },
    ],
  }));
  const user = userEvent.setup();
  render(React.createElement(WarrantsPage));
  await user.type(screen.getByLabelText('姓名 *'), '陳大文');
  await user.type(screen.getByLabelText('旅團／單位（選填）'), '第五十旅');
  await user.click(screen.getByRole('button', { name: '查詢委任書狀況' }));
  assert.ok(await screen.findByText('待領取'));
  assert.ok(screen.getByText('童軍團長'));
  assert.ok(screen.getByText('港島第五十旅'));
  assert.ok(screen.getByText('委任到期日期：01/01/2027'));
  assert.equal(screen.queryByText(/委任日期/), null);
  assert.equal(screen.queryByText('待頒發'), null, '旅團篩選應排除另一同名記錄');
});

test('查無紀錄明確說明只有已過期或未有發出兩種原因', async (t) => {
  t.mock.method(api, 'listPublicWarrants', async () => ({ ok: true, data: [] }));
  const user = userEvent.setup();
  render(React.createElement(WarrantsPage));
  await user.type(screen.getByLabelText('姓名 *'), '不存在姓名');
  await user.click(screen.getByRole('button', { name: '查詢委任書狀況' }));
  assert.ok(await screen.findByText('查無有效委任紀錄'));
  assert.ok(screen.getByText(/只代表委任書已過期，或根本未有發出/));
});
