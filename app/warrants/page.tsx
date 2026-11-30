'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/api';
import { findWarrants } from '@/lib/warrants';
import type { PublicWarrant } from '@/lib/types';
import { useDistrict } from '@/lib/useDistrict';

function formatDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : value || '—';
}

export default function WarrantsPage() {
  const { withDistrict } = useDistrict();
  const [name, setName] = useState('');
  const [troop, setTroop] = useState('');
  const [matches, setMatches] = useState<PublicWarrant[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function search(fresh = false) {
    if (!name.trim()) {
      setError('請輸入委任書上的姓名。');
      setMatches(null);
      return;
    }

    setLoading(true);
    setError('');
    setMatches(null);
    const result = await api.listPublicWarrants(fresh ? { fresh: true } : undefined);
    if (result.ok) {
      setMatches(findWarrants(result.data || [], name, troop));
    } else {
      setError(result.error || '暫時未能讀取委任書資料，請稍後再試。');
    }
    setLoading(false);
  }

  return (
    <>
      <Link href={withDistrict('/')} className="backlink">← 返回服務平台</Link>
      <h1 className="page-title">查詢領袖委任書</h1>
      <p className="page-sub">輸入委任書上的姓名，查看目前待領取或待頒發的狀態。</p>

      <section className="panel">
        <form onSubmit={(event) => { event.preventDefault(); void search(); }}>
          <div className="field">
            <label htmlFor="warrant-name">姓名 <span className="req">*</span></label>
            <input
              id="warrant-name"
              autoComplete="name"
              maxLength={80}
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="請輸入委任書上的中文姓名"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="warrant-troop">旅團／單位（選填）</label>
            <input
              id="warrant-troop"
              maxLength={80}
              value={troop}
              onChange={(event) => setTroop(event.target.value)}
              placeholder="同名時可填旅團，例如：港島第五十旅"
            />
            <div className="helptext">姓名須與委任書資料一致；旅團可輸入部分名稱作篩選。</div>
          </div>
          <button className="btn" type="submit" disabled={loading}>
            {loading ? '查詢中…' : '查詢委任書狀況'}
          </button>
        </form>
      </section>

      {error && <div className="warning-banner" role="alert">⚠️ {error}</div>}

      {matches !== null && matches.length > 0 && (
        <section aria-live="polite">
          <h2 className="page-title" style={{ fontSize: 17, marginBottom: 12 }}>查詢結果（{matches.length}）</h2>
          {matches.map((warrant, index) => {
            const pendingCollection = warrant.status === 'collection';
            return (
              <article className="panel" key={`${warrant.name}-${warrant.position}-${warrant.expiryDate}-${index}`}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                  <div>
                    <h2 style={{ marginBottom: 4 }}>{warrant.name}</h2>
                    {warrant.troop && <p style={{ color: 'var(--muted)', fontSize: 13 }}>{warrant.troop}</p>}
                    <p>{warrant.position}</p>
                  </div>
                  <span
                    style={{
                      display: 'inline-block', borderRadius: 999, padding: '5px 12px', fontSize: 13, fontWeight: 800,
                      color: pendingCollection ? '#854d0e' : '#1e40af',
                      background: pendingCollection ? '#fef3c7' : '#dbeafe',
                    }}
                  >
                    {pendingCollection ? '待領取' : '待頒發'}
                  </span>
                </div>
                <p style={{ marginTop: 12, fontSize: 13 }}>委任到期日期：{formatDate(warrant.expiryDate)}</p>
              </article>
            );
          })}
          <button className="btn-ghost" type="button" onClick={() => void search(true)} disabled={loading}>
            更新查詢結果
          </button>
        </section>
      )}

      {matches !== null && matches.length === 0 && !error && (
        <section className="panel" aria-live="polite">
          <h2 style={{ marginBottom: 8 }}>查無有效委任紀錄</h2>
          <p style={{ fontSize: 13 }}>查無紀錄只代表委任書已過期，或根本未有發出。</p>
        </section>
      )}

      <p className="hint">
        資料由區管理系統同步；本頁只列出待領取及待頒發委任書。請按委任書上的姓名查詢，資料如有疑問請聯絡區會。
      </p>
    </>
  );
}
