'use client';
import { useState, useEffect } from 'react';

const ADMIN_PIN = '123456';
const NAMA_BULAN = ['Januari','Februari','Maret','April','Mei','Juni','Juli','Agustus','September','Oktober','November','Desember'];
const BULAN_SHORT = ['Jan','Feb','Mar','Apr','Mei','Jun','Jul','Ags','Sep','Okt','Nov','Des'];
const DONUT_COLORS = ['#5B7060', '#D4AF37', '#8FA99B', '#C7B26A', '#46584C', '#B7C9BD'];
const TAHUN_MULAI = 2026;
const TAHUN_OPTIONS = (() => { const akhir = new Date().getFullYear() + 3; const l = []; for (let y = TAHUN_MULAI; y <= akhir; y++) l.push(y); return l; })();

function LineArea({ a, b }) {
  const W = 900, H = 260, P = 16;
  const max = Math.max(1, ...a, ...b);
  const n = Math.max(a.length, 1);
  const x = (i) => P + (i * (W - 2 * P)) / Math.max(n - 1, 1);
  const y = (v) => H - P - (v / max) * (H - 2 * P);
  const ptsA = a.map((v, i) => x(i) + ',' + y(v)).join(' ');
  const ptsB = b.map((v, i) => x(i) + ',' + y(v)).join(' ');
  const area = P + ',' + (H - P) + ' ' + ptsA + ' ' + x(a.length - 1) + ',' + (H - P);
  return (
    <svg viewBox={'0 0 ' + W + ' ' + H} style={{ width: '100%', height: '260px', display: 'block' }}>
      {[0.25, 0.5, 0.75, 1].map((f) => (
        <line key={f} x1={P} x2={W - P} y1={H - P - f * (H - 2 * P)} y2={H - P - f * (H - 2 * P)} stroke="#E8ECE9" strokeWidth="1" />
      ))}
      <polygon points={area} fill="rgba(91,112,96,0.12)" />
      <polyline points={ptsB} fill="none" stroke="#9DB5A6" strokeWidth="2" strokeDasharray="6 6" />
      <polyline points={ptsA} fill="none" stroke="#46584C" strokeWidth="3" strokeLinejoin="round" />
    </svg>
  );
}

function Donut({ items }) {
  const total = items.reduce((s, it) => s + it.value, 0) || 1;
  const R = 70, C = 2 * Math.PI * R;
  let acc = 0;
  return (
    <svg viewBox="0 0 200 200" style={{ width: '220px', height: '220px', display: 'block', margin: '0 auto' }}>
      <circle cx="100" cy="100" r={R} fill="none" stroke="#EEF2EF" strokeWidth="30" />
      {items.map((it, i) => {
        const frac = it.value / total;
        const dash = frac * C;
        const off = -acc * C;
        acc += frac;
        return <circle key={i} cx="100" cy="100" r={R} fill="none" stroke={it.color} strokeWidth="30" strokeDasharray={dash + ' ' + C} strokeDashoffset={off} transform="rotate(-90 100 100)" />;
      })}
    </svg>
  );
}

function Bars({ items }) {
  const counts = items.map((it) => it.count);
  const max = Math.max(1, ...counts);
  const nonZero = counts.filter((c) => c > 0);
  const minNZ = nonZero.length ? Math.min(...nonZero) : null;
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: '16px', height: '220px', padding: '0 8px' }}>
      {items.map((it, i) => {
        const isMax = it.count === max && it.count > 0;
        const isMin = minNZ !== null && nonZero.length > 1 && it.count === minNZ && it.count > 0;
        const color = isMax ? '#D4AF37' : isMin ? '#9DB5A6' : '#5B7060';
        return (
          <div key={i} style={{ flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', height: '100%' }}>
            <div style={{ textAlign: 'center', fontSize: '14px', fontWeight: '700', color: '#5B7060', marginBottom: '6px' }}>{it.count}</div>
            <div style={{ height: Math.max((it.count / max) * 100, 2) + '%', backgroundColor: color, borderRadius: '6px 6px 0 0' }} />
          </div>
        );
      })}
    </div>
  );
}

export default function PresentasiPage() {
  const [auth, setAuth] = useState(false);
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [filter, setFilter] = useState({ periode: 'bulan', bulan: new Date().getMonth() + 1, tahun: new Date().getFullYear(), jenisKegiatan: 'all' });
  const [statistik, setStatistik] = useState(null);
  const [statistikPrev, setStatistikPrev] = useState(null);
  const [ranking, setRanking] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined' && sessionStorage.getItem('vkm_pres_auth') === '1') setAuth(true);
  }, []);

  const muat = async (f) => {
    setLoading(true);
    try {
      const thn = f.tahun || new Date().getFullYear();
      const opts = { method: 'POST', headers: { 'Content-Type': 'application/json' } };
      const [r1, r2, r3] = await Promise.all([
        fetch('/api/proxy', { ...opts, body: JSON.stringify({ action: 'getStatistikKehadiran', data: f }) }),
        fetch('/api/proxy', { ...opts, body: JSON.stringify({ action: 'getStatistikKehadiran', data: { ...f, tahun: thn - 1 } }) }),
        fetch('/api/proxy', { ...opts, body: JSON.stringify({ action: 'getRankingUmat', data: { ...f, topN: 10 } }) })
      ]);
      const d1 = await r1.json();
      const d2 = await r2.json();
      const d3 = await r3.json();
      const pick = (d) => (d && d.data && d.data.success !== undefined ? d.data : d);
      setStatistik(pick(d1) && pick(d1).success ? pick(d1) : null);
      setStatistikPrev(pick(d2) && pick(d2).success ? pick(d2) : null);
      setRanking(pick(d3) && pick(d3).success ? pick(d3) : null);
    } catch (e) { setStatistik(null); setStatistikPrev(null); setRanking(null); }
    finally { setLoading(false); }
  };

  useEffect(() => { if (auth) muat(filter); }, [auth]);

  const handleLogin = (e) => {
    e.preventDefault();
    if (pin === ADMIN_PIN) { sessionStorage.setItem('vkm_pres_auth', '1'); setAuth(true); setPinError(''); }
    else setPinError('PIN salah.');
  };

  const handleKeluar = () => { sessionStorage.removeItem('vkm_pres_auth'); setAuth(false); };

  if (!auth) {
    return (
      <main style={S.bg}>
        <div style={S.loginCard}>
          <img src="https://lh3.googleusercontent.com/d/1XAFp_h5DcJzjLW63Wq0oiQfGGHSL18sG=s0" alt="Logo" style={{ width: '70px', height: '70px', marginBottom: '12px' }} />
          <h1 style={{ color: '#5B7060', fontSize: '24px', margin: '0 0 6px 0' }}>Laporan Pengurus</h1>
          <p style={{ color: '#8A9A90', fontSize: '14px', margin: '0 0 20px 0' }}>Vihara Karuna Mukti, Bandung</p>
          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <input type="password" value={pin} onChange={(e) => setPin(e.target.value)} placeholder="PIN Panitia" maxLength="6" style={S.input} autoFocus />
            {pinError && <p style={{ color: '#C0392B', fontSize: '13px', margin: 0 }}>{pinError}</p>}
            <button type="submit" style={S.btnPrimary}>Masuk</button>
          </form>
        </div>
      </main>
    );
  }

  const delta = (statistik && statistikPrev && filter.periode !== 'minggu' && statistikPrev.totalHadir > 0)
    ? Math.round(((statistik.totalHadir - statistikPrev.totalHadir) / statistikPrev.totalHadir) * 100) : null;

  const kpis = statistik ? [
    { label: 'Total Umat Terdaftar', value: statistik.totalUmat || 0, pill: 'database', type: 'neutral' },
    { label: 'Total Kehadiran', value: statistik.totalHadir || 0, pill: delta === null ? 'periode ini' : (delta >= 0 ? '+' + delta + '%' : delta + '%'), type: delta === null ? 'neutral' : (delta >= 0 ? 'up' : 'down') },
    { label: 'Tingkat Partisipasi', value: (statistik.partisipasiRate || 0) + '%', pill: (statistik.uniqueUmatHadir || 0) + ' umat aktif', type: 'neutral' },
    { label: 'Rata-rata per Sesi', value: statistik.avgPerSesi || 0, pill: (statistik.jumlahSesi || 0) + ' sesi', type: 'neutral' }
  ] : [];

  const donutItems = statistik && statistik.perKegiatan ? Object.entries(statistik.perKegiatan).map(([label, value], i) => ({ label, value, color: DONUT_COLORS[i % DONUT_COLORS.length] })) : [];
  const donutTotal = donutItems.reduce((s, it) => s + it.value, 0) || 1;
  const mingguItems = (statistik && statistik.perMingguKe) ? statistik.perMingguKe : [];
  const rankingList = (ranking && ranking.ranking) ? ranking.ranking : [];
  const wajahBaru = (ranking && ranking.umatBaru) ? ranking.umatBaru : [];
  const wajahSisa = (ranking && ranking.umatBaruSisa) ? ranking.umatBaruSisa : 0;

  return (
    <main style={S.bg}>
      <div style={S.wrap}>
        <div style={S.header}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
            <img src="https://lh3.googleusercontent.com/d/1XAFp_h5DcJzjLW63Wq0oiQfGGHSL18sG=s0" alt="Logo" style={{ width: '56px', height: '56px' }} />
            <div>
              <h1 style={S.title}>Laporan Kehadiran Umat</h1>
              <p style={S.subtitle}>Vihara Karuna Mukti, Bandung • {filter.periode === 'bulan' ? NAMA_BULAN[filter.bulan - 1] + ' ' + filter.tahun : filter.periode === 'tahun' ? 'Tahun ' + filter.tahun : '7 hari terakhir'} • {filter.jenisKegiatan === 'minggu' ? 'Puja Bakti' : filter.jenisKegiatan === 'rabu' ? 'Meditasi' : 'Semua Kegiatan'}</p>
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
            <select value={filter.periode} onChange={(e) => setFilter({ ...filter, periode: e.target.value })} style={S.select}><option value="minggu">Minggu Ini</option><option value="bulan">Bulan Ini</option><option value="tahun">Tahun Ini</option></select>
            {filter.periode === 'bulan' && (<select value={filter.bulan} onChange={(e) => setFilter({ ...filter, bulan: parseInt(e.target.value) })} style={S.select}>{NAMA_BULAN.map((n, i) => <option key={i} value={i + 1}>{n}</option>)}</select>)}
            <select value={filter.tahun} onChange={(e) => setFilter({ ...filter, tahun: parseInt(e.target.value) })} style={S.select}>{TAHUN_OPTIONS.map((y) => <option key={y} value={y}>{y}</option>)}</select>
            <select value={filter.jenisKegiatan} onChange={(e) => setFilter({ ...filter, jenisKegiatan: e.target.value })} style={S.select}><option value="all">Semua</option><option value="minggu">Puja Bakti</option><option value="rabu">Meditasi</option></select>
            <button onClick={() => muat(filter)} disabled={loading} style={S.btnPrimary}>{loading ? '⏳' : '🔄'} Muat</button>
            <button onClick={handleKeluar} style={S.btnGhost}>🚪 Keluar</button>
          </div>
        </div>

        {loading ? (
          <p style={{ color: '#8A9A90', textAlign: 'center', padding: '40px' }}>Memuat data...</p>
        ) : statistik ? (
          <div>
            <div style={S.kpiRow}>
              {kpis.map((k, i) => (
                <div key={i} style={S.kpiCard}>
                  <div style={S.kpiLabel}>{k.label}</div>
                  <div style={S.kpiValueRow}>
                    <div style={S.kpiValue}>{k.value}</div>
                    <span style={k.type === 'up' ? S.pillUp : k.type === 'down' ? S.pillDown : S.pillNeutral}>{k.pill}</span>
                  </div>
                </div>
              ))}
            </div>

            <div style={S.row}>
              <div style={{ ...S.card, flex: 2 }}>
                <div style={S.cardHead}>
                  <h2 style={S.cardTitle}>Tren Kehadiran Bulanan</h2>
                  <span style={S.cardSub}>{filter.tahun} (solid) vs {filter.tahun - 1} (putus-putus)</span>
                </div>
                <LineArea a={BULAN_SHORT.map((m) => (statistik.perBulan ? statistik.perBulan[m] || 0 : 0))} b={BULAN_SHORT.map((m) => (statistikPrev && statistikPrev.perBulan ? statistikPrev.perBulan[m] || 0 : 0))} />
                <div style={S.xLabels}>{BULAN_SHORT.map((m) => <span key={m}>{m}</span>)}</div>
              </div>
              <div style={{ ...S.card, flex: 1 }}>
                <div style={S.cardHead}><h2 style={S.cardTitle}>Komposisi Kegiatan</h2></div>
                {donutItems.length > 0 ? (
                  <div>
                    <Donut items={donutItems} />
                    <div style={S.donutLegend}>
                      {donutItems.map((it) => (
                        <div key={it.label} style={S.donutLegendItem}>
                          <span><span style={{ ...S.donutDot, backgroundColor: it.color }}></span>{it.label}</span>
                          <strong>{Math.round((it.value / donutTotal) * 100)}%</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p style={S.empty}>Belum ada data.</p>
                )}
              </div>
            </div>

            <div style={S.row}>
              <div style={{ ...S.card, flex: 1 }}>
                <div style={S.cardHead}>
                  <h2 style={S.cardTitle}>Kehadiran per Minggu</h2>
                  <span style={S.cardSub}>Minggu ke-1 s/d ke-5 • {NAMA_BULAN[filter.bulan - 1]} {filter.tahun}</span>
                </div>
                <Bars items={mingguItems} />
                <div style={S.xLabels}>{mingguItems.map((h) => <span key={h.label}>{h.label}</span>)}</div>
                <div style={{ display: 'flex', gap: '16px', marginTop: '12px', flexWrap: 'wrap', fontSize: '12px', color: '#8A9A90' }}>
                  <span><span style={{ display: 'inline-block', width: '10px', height: '10px', borderRadius: '3px', backgroundColor: '#D4AF37', marginRight: '6px' }}></span>Terbanyak</span>
                  <span><span style={{ display: 'inline-block', width: '10px', height: '10px', borderRadius: '3px', backgroundColor: '#9DB5A6', marginRight: '6px' }}></span>Paling sedikit</span>
                  <span><span style={{ display: 'inline-block', width: '10px', height: '10px', borderRadius: '3px', backgroundColor: '#5B7060', marginRight: '6px' }}></span>Biasa</span>
                </div>
              </div>
              <div style={{ ...S.card, flex: 2 }}>
                <div style={S.cardHead}>
                  <h2 style={S.cardTitle}>🏆 Ranking Kehadiran</h2>
                  <span style={S.cardSub}>Top 10 • {filter.periode === 'bulan' ? NAMA_BULAN[filter.bulan - 1] + ' ' + filter.tahun : filter.periode === 'tahun' ? 'Tahun ' + filter.tahun : '7 hari terakhir'}</span>
                </div>
                {rankingList.length > 0 ? (
                  <div style={{ overflowX: 'auto' }}>
                    <table style={S.table}>
                      <thead>
                        <tr><th style={S.th}>#</th><th style={S.th}>Nama Umat</th><th style={S.th}>Hadir</th><th style={S.th}>Persentase</th><th style={S.th}>Kategori</th></tr>
                      </thead>
                      <tbody>
                        {rankingList.map((u, i) => (
                          <tr key={i}>
                            <td style={{ ...S.td, fontSize: '16px' }}>{i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : '#' + u.peringkat}</td>
                            <td style={{ ...S.td, fontWeight: '600' }}>{u.nama}</td>
                            <td style={{ ...S.td, fontWeight: '700' }}>{u.count}x</td>
                            <td style={S.td}>{u.persentase}%</td>
                            <td style={S.td}><span style={S.badge}>{u.ikon} {u.label}</span></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p style={S.empty}>Belum ada data kehadiran di periode ini.</p>
                )}
              </div>
            </div>

            <div style={{ ...S.card, marginBottom: '18px', backgroundColor: '#FDFBF4', border: '1px solid #E8DFC8' }}>
              <div style={S.cardHead}>
                <h2 style={S.cardTitle}>🌱 Wajah Baru — Umat Terdaftar di Periode Ini</h2>
                <span style={S.cardSub}>{wajahBaru.length + wajahSisa} umat baru • mari sambut dengan hangat</span>
              </div>
              {wajahBaru.length > 0 ? (
                <div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '10px' }}>
                    {wajahBaru.map((u, i) => (
                      <div key={i} style={{ backgroundColor: '#FFFFFF', border: '1px solid #E8DFC8', borderRadius: '10px', padding: '10px 14px', fontSize: '14px', color: '#3D4A42' }}>
                        🌱 <strong>{u.nama}</strong> <span style={{ color: '#8A9A90', fontSize: '12px' }}>• daftar {u.tanggalDaftar}</span>
                      </div>
                    ))}
                  </div>
                  {wajahSisa > 0 && (
                    <p style={{ color: '#8A9A90', fontSize: '13px', fontStyle: 'italic', marginTop: '10px', marginBottom: 0 }}>… dan {wajahSisa} wajah baru lainnya. Selamat datang di keluarga besar Vihara Karuna Mukti! 🙏</p>
                  )}
                </div>
              ) : (
                <p style={S.empty}>Tidak ada umat baru terdaftar di periode ini.</p>
              )}
            </div>

            <p style={S.footer}>Disiapkan untuk rapat pengurus • Dibuat {new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })} • Vihara Karuna Mukti 🙏</p>
          </div>
        ) : (
          <p style={S.empty}>Klik "Muat" untuk menampilkan data.</p>
        )}
      </div>
    </main>
  );
}

const S = {
  bg: { minHeight: '100vh', backgroundColor: '#F4F7F5', padding: '28px', fontFamily: 'system-ui, -apple-system, sans-serif' },
  wrap: { maxWidth: '1280px', margin: '0 auto' },
  loginCard: { backgroundColor: '#FFFFFF', borderRadius: '16px', padding: '36px', maxWidth: '400px', margin: '80px auto', textAlign: 'center', boxShadow: '0 4px 20px rgba(91,112,96,0.12)' },
  input: { padding: '14px', fontSize: '16px', border: '2px solid #D1DBD4', borderRadius: '10px', outline: 'none', width: '100%', boxSizing: 'border-box' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '20px', flexWrap: 'wrap', marginBottom: '24px' },
  title: { color: '#3D4A42', fontSize: '30px', fontWeight: '700', margin: 0 },
  subtitle: { color: '#8A9A90', fontSize: '14px', margin: '4px 0 0 0' },
  select: { padding: '10px 12px', fontSize: '14px', border: '2px solid #D1DBD4', borderRadius: '10px', outline: 'none', backgroundColor: '#FFFFFF', color: '#3D4A42' },
  btnPrimary: { padding: '10px 18px', fontSize: '14px', fontWeight: '700', color: '#FFFFFF', backgroundColor: '#5B7060', border: 'none', borderRadius: '10px', cursor: 'pointer' },
  btnGhost: { padding: '10px 18px', fontSize: '14px', fontWeight: '600', color: '#5B7060', backgroundColor: '#FFFFFF', border: '2px solid #D1DBD4', borderRadius: '10px', cursor: 'pointer' },
  kpiRow: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '18px', marginBottom: '18px' },
  kpiCard: { backgroundColor: '#FFFFFF', borderRadius: '16px', padding: '22px 24px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' },
  kpiLabel: { color: '#8A9A90', fontSize: '14px', fontWeight: '500', marginBottom: '8px' },
  kpiValueRow: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px' },
  kpiValue: { color: '#3D4A42', fontSize: '38px', fontWeight: '700', lineHeight: 1 },
  pillUp: { backgroundColor: '#E8F5E9', color: '#2E7D32', fontSize: '13px', fontWeight: '700', padding: '5px 12px', borderRadius: '20px', whiteSpace: 'nowrap' },
  pillDown: { backgroundColor: '#FFEBEE', color: '#C0392B', fontSize: '13px', fontWeight: '700', padding: '5px 12px', borderRadius: '20px', whiteSpace: 'nowrap' },
  pillNeutral: { backgroundColor: '#F0F4F1', color: '#5B7060', fontSize: '13px', fontWeight: '700', padding: '5px 12px', borderRadius: '20px', whiteSpace: 'nowrap' },
  row: { display: 'flex', gap: '18px', marginBottom: '18px', flexWrap: 'wrap' },
  card: { backgroundColor: '#FFFFFF', borderRadius: '16px', padding: '24px', boxShadow: '0 1px 3px rgba(0,0,0,0.05)', minWidth: '300px', flex: 1, boxSizing: 'border-box' },
  cardHead: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: '16px', flexWrap: 'wrap', gap: '6px' },
  cardTitle: { color: '#3D4A42', fontSize: '18px', fontWeight: '700', margin: 0 },
  cardSub: { color: '#8A9A90', fontSize: '13px' },
  xLabels: { display: 'flex', justifyContent: 'space-between', color: '#8A9A90', fontSize: '12px', marginTop: '8px' },
  donutLegend: { display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '16px' },
  donutLegendItem: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '14px', color: '#5B7060' },
  donutDot: { width: '11px', height: '11px', borderRadius: '50%', display: 'inline-block', marginRight: '8px' },
  table: { width: '100%', borderCollapse: 'collapse' },
  th: { textAlign: 'left', color: '#8A9A90', fontSize: '13px', fontWeight: '600', padding: '10px 8px', borderBottom: '1px solid #E8ECE9' },
  td: { color: '#3D4A42', fontSize: '14px', padding: '12px 8px', borderBottom: '1px solid #F0F4F1' },
  badge: { display: 'inline-block', padding: '4px 12px', borderRadius: '20px', fontSize: '12px', fontWeight: '600', backgroundColor: '#F0F4F1', color: '#5B7060' },
  empty: { color: '#8A9A90', fontStyle: 'italic', padding: '20px', textAlign: 'center' },
  footer: { textAlign: 'center', color: '#8A9A90', fontSize: '13px', marginTop: '8px', fontStyle: 'italic' }
};
