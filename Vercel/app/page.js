'use client';
import { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { Html5Qrcode } from 'html5-qrcode';

const LOGO_LOCAL = '/VKM LOGO.png';
const LOGO_FALLBACK = 'https://lh3.googleusercontent.com/d/1XAFp_h5DcJzjLW63Wq0oiQfGGHSL18sG=s0';
const OFFLINE_QUEUE_KEY = 'vkm_absensi_offline_queue_v1';
const QR_OFFLINE_SEEN_KEY = 'vkm_qr_offline_seen_v1';
const CACHE_DATA_KEY = 'vkm_absensi_cache_v1';
const HOLD_DURATION_MS = 3000;
const HOLD_SECONDS_MAX = 3;

const createTxId = () => `tx-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

export default function Home() {
  const router = useRouter();

  const [metode, setMetode] = useState('cari');
  const [nama, setNama] = useState('');
  const [daftarUmat, setDaftarUmat] = useState([]);
  const [kegiatanHariIni, setKegiatanHariIni] = useState(null);
  const [status, setStatus] = useState('');
  const [statusType, setStatusType] = useState('');
  const [loadingId, setLoadingId] = useState(null);
  const [hadirSet, setHadirSet] = useState(new Set());
  const [qrInput, setQrInput] = useState('');
  const [loadingQr, setLoadingQr] = useState(false);

  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [cameraReady, setCameraReady] = useState(false);
  const [scanCount, setScanCount] = useState(0);
  const [lastScan, setLastScan] = useState(null);

  const [logoScale, setLogoScale] = useState(1);
  const [logoSrc, setLogoSrc] = useState(LOGO_LOCAL);
  const [holdSeconds, setHoldSeconds] = useState(0);

  const [geoConfig, setGeoConfig] = useState(null);
  const [pendingQueue, setPendingQueue] = useState([]);
  const [syncingQueue, setSyncingQueue] = useState(false);

  const html5QrCodeRef = useRef(null);
  const fallbackStreamRef = useRef(null);
  const isScanningRef = useRef(false);
  const recentQrScanRef = useRef(new Map());
  const namaInputRef = useRef(null);
  const qrInputRef = useRef(null);
  const holdTimerRef = useRef(null);
  const holdIntervalRef = useRef(null);
  const holdStartRef = useRef(0);
  const holdingRef = useRef(false);
  const holdTriggeredRef = useRef(false);
  const cameraStartRef = useRef(null);

  const getTodayKey = () => {
    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    const actId = kegiatanHariIni?.id || 'NO_ACTIVITY';
    return `${y}-${m}-${d}__${actId}`;
  };

  const readSeenQrSet = () => {
    try {
      const raw = JSON.parse(localStorage.getItem(QR_OFFLINE_SEEN_KEY) || '{}');
      const list = Array.isArray(raw[getTodayKey()]) ? raw[getTodayKey()] : [];
      return new Set(list);
    } catch {
      return new Set();
    }
  };

  const markSeenQr = (cleanId) => {
    try {
      const raw = JSON.parse(localStorage.getItem(QR_OFFLINE_SEEN_KEY) || '{}');
      const key = getTodayKey();
      const nextSet = new Set(Array.isArray(raw[key]) ? raw[key] : []);
      nextSet.add(cleanId);
      const keys = Object.keys(raw).sort().slice(-3);
      const trimmed = {};
      for (const k of keys) trimmed[k] = raw[k];
      trimmed[key] = Array.from(nextSet);
      localStorage.setItem(QR_OFFLINE_SEEN_KEY, JSON.stringify(trimmed));
    } catch {}
  };

  const readQueue = () => {
    try {
      const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  };

  const writeQueue = (items) => {
    try {
      localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(items));
    } catch {}
    setPendingQueue(items);
  };

  const enqueueOffline = (payload) => {
    const current = readQueue();
    if (current.some((item) => item.client_tx_id === payload.client_tx_id)) return;
    writeQueue([...current, { ...payload, queuedAt: new Date().toISOString() }]);
  };

  const clearOfflineQueueToday = () => {
    if (!confirm('Hapus semua data absensi tertunda di perangkat ini?')) return;
    writeQueue([]);
    try {
      const raw = JSON.parse(localStorage.getItem(QR_OFFLINE_SEEN_KEY) || '{}');
      delete raw[getTodayKey()];
      localStorage.setItem(QR_OFFLINE_SEEN_KEY, JSON.stringify(raw));
    } catch {}
    setStatus('🗑️ Antrean offline hari ini sudah dibersihkan.');
    setStatusType('');
  };

  const syncOfflineQueue = async () => {
    const current = readQueue();
    if (current.length === 0 || syncingQueue) return;
    setSyncingQueue(true);
    const remaining = [];
    let syncedCount = 0;

    for (const item of current) {
      try {
        const res = await fetch('/api/proxy', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            action: item.action,
            client_tx_id: item.client_tx_id,
            data: item.data,
          }),
        });
        const data = await res.json();
        const isDuplicateMsg =
          typeof data?.message === 'string' && data.message.toLowerCase().includes('sudah');
        if (res.ok && (data?.success || isDuplicateMsg)) {
          syncedCount += 1;
        } else {
          remaining.push(item);
        }
      } catch {
        remaining.push(item);
      }
    }

    writeQueue(remaining);
    setSyncingQueue(false);
    if (syncedCount > 0) {
      setStatus(`✅ ${syncedCount} data absensi tertunda berhasil disinkronkan.`);
      setStatusType('success');
    }
  };

  useEffect(() => {
    setPendingQueue(readQueue());
    try {
      const cached = JSON.parse(localStorage.getItem(CACHE_DATA_KEY) || 'null');
      if (cached?.kegiatanHariIni) setKegiatanHariIni(cached.kegiatanHariIni);
      if (Array.isArray(cached?.daftarUmat)) setDaftarUmat(cached.daftarUmat);
    } catch {}

    muatDataAwal();
    muatGeoConfig();
    syncOfflineQueue();

    const onOnline = () => syncOfflineQueue();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  useEffect(() => {
    return () => {
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
      if (holdIntervalRef.current) clearInterval(holdIntervalRef.current);
      if (cameraStartRef.current) clearTimeout(cameraStartRef.current);
      stopCameraInternal();
    };
  }, []);

  useEffect(() => {
    if (cameraActive) {
      const timer = setTimeout(() => {
        startCameraInternal();
      }, 300);
      cameraStartRef.current = timer;
    } else {
      stopCameraInternal();
    }
    return () => {
      if (cameraStartRef.current) clearTimeout(cameraStartRef.current);
    };
  }, [cameraActive]);

  const muatDataAwal = async () => {
    let nextKegiatan = null;
    let nextUmat = null;
    try {
      const resKeg = await fetch('/api/proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'getKegiatanHariIni' }),
      });
      const kegData = await resKeg.json();
      if (resKeg.ok && kegData.success && kegData.data) {
        nextKegiatan = kegData.data;
        setKegiatanHariIni(kegData.data);
      }

      const resUmat = await fetch('/api/proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'getDaftarUmat' }),
      });
      const umatData = await resUmat.json();
      if (resUmat.ok && umatData.success) {
        nextUmat = umatData.data || [];
        setDaftarUmat(nextUmat);
      }

      if (nextKegiatan || nextUmat) {
        try {
          localStorage.setItem(
            CACHE_DATA_KEY,
            JSON.stringify({
              kegiatanHariIni: nextKegiatan ?? kegiatanHariIni,
              daftarUmat: nextUmat ?? daftarUmat,
            })
          );
        } catch {}
      }
    } catch (error) {
      console.error('Gagal memuat data awal:', error);
    }
  };

  const muatGeoConfig = async () => {
    try {
      const res = await fetch('/api/proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'getGeofencingConfig' }),
      });
      const data = await res.json();
      if (res.ok && data.success) setGeoConfig(data.data);
    } catch (error) {
      console.error('Gagal memuat geo config:', error);
    }
  };

  const stopHoldTracking = (resetScale = true) => {
    holdingRef.current = false;
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (holdIntervalRef.current) {
      clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
    setHoldSeconds(0);
    if (resetScale) setLogoScale(1);
  };

  const startHoldTracking = (e) => {
    if (e && 'button' in e && e.button !== 0) return;
    if (holdingRef.current) return;

    holdingRef.current = true;
    holdTriggeredRef.current = false;
    holdStartRef.current = Date.now();
    setHoldSeconds(0);
    setLogoScale(1.14);

    if (holdIntervalRef.current) clearInterval(holdIntervalRef.current);
    holdIntervalRef.current = setInterval(() => {
      const elapsed = Math.min(
        HOLD_SECONDS_MAX,
        Math.floor((Date.now() - holdStartRef.current) / 1000)
      );
      setHoldSeconds(elapsed);
    }, 200);

    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    holdTimerRef.current = setTimeout(() => {
      holdTriggeredRef.current = true;
      setHoldSeconds(HOLD_SECONDS_MAX);
      setLogoScale(1.3);
      stopHoldTracking(false);
      try {
        window.location.assign('/admin');
      } catch {
        router.push('/admin');
      }
    }, HOLD_DURATION_MS);
  };

  const umatTersaring =
    nama.length >= 2
      ? daftarUmat.filter((u) => u.nama.toLowerCase().includes(nama.toLowerCase())).slice(0, 10)
      : [];

  const resetSetelahSukses = (delay = 1500) => {
    setTimeout(() => {
      setNama('');
      setStatus('');
      setStatusType('');
      setLoadingId(null);
      if (namaInputRef.current) namaInputRef.current.focus();
    }, delay);
  };

  const validasiLokasi = async () => {
    if (!geoConfig || !geoConfig.enabled) return { allowed: true };
    if (!navigator.geolocation) return { allowed: false, message: 'Browser tidak mendukung geolokasi.' };
    try {
      const position = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 15000,
          maximumAge: 0,
        });
      });
      const geoRes = await fetch('/api/proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'cekGeofencing',
          data: { userLat: position.coords.latitude, userLng: position.coords.longitude },
        }),
      });
      const geoData = await geoRes.json();
      return {
        allowed: Boolean(geoData.allowed),
        message: geoData.message,
        lat: position.coords.latitude,
        lng: position.coords.longitude,
      };
    } catch (geoError) {
      let msg = 'Gagal memvalidasi lokasi. ';
      if (geoError.code === 1) msg += 'Izin lokasi ditolak.';
      else if (geoError.code === 2) msg += 'Lokasi tidak tersedia.';
      else if (geoError.code === 3) msg += 'Timeout.';
      else msg += 'Coba lagi.';
      return { allowed: false, message: msg };
    }
  };

  const handleHadir = async (umat) => {
    if (!kegiatanHariIni || !kegiatanHariIni.valid) {
      setStatus('⚠️ Tidak ada kegiatan aktif hari ini.');
      setStatusType('error');
      return;
    }
    if (hadirSet.has(umat.id) || loadingId === umat.id) return;
    setLoadingId(umat.id);
    setStatus('');
    setStatusType('');

    let userLat = null;
    let userLng = null;
    if (geoConfig && geoConfig.enabled) {
      setStatus('📍 Memvalidasi lokasi...');
      const geoResult = await validasiLokasi();
      if (!geoResult.allowed) {
        setStatus('❌ ' + geoResult.message);
        setStatusType('error');
        setLoadingId(null);
        return;
      }
      userLat = geoResult.lat;
      userLng = geoResult.lng;
    }

    const clientTxId = createTxId();
    const dataPayload = {
      idUmat: umat.id,
      nama: umat.nama,
      noWa: umat.noWa || '',
      idKegiatan: kegiatanHariIni.id,
      namaKegiatan: kegiatanHariIni.nama,
      metode: 'Manual_Input',
    };
    if (userLat !== null) {
      dataPayload.userLat = userLat;
      dataPayload.userLng = userLng;
    }

    try {
      const response = await fetch('/api/proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'simpanAbsensi', client_tx_id: clientTxId, data: dataPayload }),
      });
      const result = await response.json();
      if (response.ok && result.success) {
        setHadirSet((prev) => new Set(prev).add(umat.id));
        setStatus('✅ ' + result.message);
        setStatusType('success');
        resetSetelahSukses();
      } else {
        if (result.message && result.message.toLowerCase().includes('sudah')) {
          setHadirSet((prev) => new Set(prev).add(umat.id));
        }
        setStatus('❌ ' + (result.message || 'Gagal menyimpan absensi.'));
        setStatusType('error');
        setLoadingId(null);
      }
    } catch {
      const alreadyQueued = readQueue().some(
        (item) => item.action === 'simpanAbsensi' && item.data?.idUmat === umat.id
      );
      if (alreadyQueued) {
        setStatus(`ℹ️ ${umat.nama} sudah tercatat di antrean offline hari ini.`);
        setStatusType('error');
        setLoadingId(null);
        return;
      }
      enqueueOffline({ action: 'simpanAbsensi', client_tx_id: clientTxId, data: dataPayload });
      setHadirSet((prev) => new Set(prev).add(umat.id));
      setStatus('📥 Koneksi terputus. Absensi disimpan di antrean lokal dan akan otomatis sinkron.');
      setStatusType('success');
      resetSetelahSukses(2000);
    }
  };

  const processQrScan = async (idUmatScan, source = 'camera') => {
    if (isScanningRef.current) return;
    isScanningRef.current = true;
    const cleanId = idUmatScan ? idUmatScan.trim() : '';
    if (!cleanId) {
      isScanningRef.current = false;
      return;
    }

    const now = Date.now();
    const lastTime = recentQrScanRef.current.get(cleanId) || 0;
    if (source === 'camera' && now - lastTime < 8000) {
      isScanningRef.current = false;
      return;
    }
    recentQrScanRef.current.set(cleanId, now);

    if (!kegiatanHariIni || !kegiatanHariIni.valid) {
      setStatus('⚠️ Tidak ada kegiatan aktif.');
      setStatusType('error');
      isScanningRef.current = false;
      return;
    }

    setLoadingQr(true);
    setStatus('Memverifikasi... 🙏');
    setStatusType('');

    let userLat = null;
    let userLng = null;
    if (geoConfig && geoConfig.enabled) {
      const geoResult = await validasiLokasi();
      if (!geoResult.allowed) {
        setStatus('❌ ' + geoResult.message);
        setStatusType('error');
        setLoadingQr(false);
        isScanningRef.current = false;
        return;
      }
      userLat = geoResult.lat;
      userLng = geoResult.lng;
    }

    const clientTxId = createTxId();
    const dataPayload = { idUmatScan: cleanId };
    if (userLat !== null) {
      dataPayload.userLat = userLat;
      dataPayload.userLng = userLng;
    }

    try {
      const response = await fetch('/api/proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'prosesCheckinQR', client_tx_id: clientTxId, data: dataPayload }),
      });
      const result = await response.json();
      if (response.ok && result.success) {
        setScanCount((prev) => prev + 1);
        setLastScan({ nama: result.nama, id: cleanId, time: new Date() });
        setStatus('✅ ' + result.message);
        setStatusType('success');
        setQrInput('');
        setTimeout(() => {
          setStatus('');
          setStatusType('');
          isScanningRef.current = false;
          if (source === 'manual' && qrInputRef.current) qrInputRef.current.focus();
        }, 500);
      } else {
        setStatus('❌ ' + (result.message || 'QR tidak dikenali.'));
        setStatusType('error');
        setTimeout(() => {
          isScanningRef.current = false;
        }, 1000);
      }
    } catch {
      const seenSet = readSeenQrSet();
      const alreadyQueued = readQueue().some(
        (item) => item.action === 'prosesCheckinQR' && item.data?.idUmatScan === cleanId
      );
      if (seenSet.has(cleanId) || alreadyQueued) {
        setStatus(`ℹ️ ID ${cleanId} sudah tercatat di antrean offline hari ini.`);
        setStatusType('error');
        setQrInput('');
        setTimeout(() => {
          isScanningRef.current = false;
        }, 1000);
        return;
      }
      enqueueOffline({ action: 'prosesCheckinQR', client_tx_id: clientTxId, data: dataPayload });
      markSeenQr(cleanId);
      setScanCount((prev) => prev + 1);
      setLastScan({ nama: cleanId, id: cleanId, time: new Date() });
      setStatus('📥 Koneksi terputus. Check-in QR disimpan di antrean lokal.');
      setStatusType('success');
      setQrInput('');
      setTimeout(() => {
        isScanningRef.current = false;
      }, 1000);
    } finally {
      setLoadingQr(false);
    }
  };

  const cleanupScannerInstance = async () => {
    if (html5QrCodeRef.current) {
      try {
        await html5QrCodeRef.current.stop();
        html5QrCodeRef.current.clear();
      } catch {}
      html5QrCodeRef.current = null;
    }
  };

  const startCameraInternal = async () => {
    setCameraError('');
    setCameraReady(false);

    if (typeof Html5Qrcode === 'undefined') {
      setCameraError('❌ Library QR scanner gagal dimuat. Refresh halaman.');
      setCameraActive(false);
      return;
    }

    const readerElement = document.getElementById('qr-reader');
    if (!readerElement) {
      setCameraError('Elemen kamera belum siap.');
      setCameraActive(false);
      return;
    }

    await cleanupScannerInstance();

    const attempts = [
      { facingMode: { exact: 'environment' } },
      { facingMode: 'environment' },
    ];

    for (const constraints of attempts) {
      try {
        await cleanupScannerInstance();
        const html5QrCode = new Html5Qrcode('qr-reader');
        html5QrCodeRef.current = html5QrCode;
        await Promise.race([
          html5QrCode.start(
            constraints,
            { fps: 20, qrbox: { width: 200, height: 200 }, aspectRatio: 1.0 },
            (decodedText) => {
              processQrScan(decodedText, 'camera');
            },
            () => {}
          ),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout')), 5000)),
        ]);
        setCameraReady(true);
        setStatus('📷 Kamera aktif. Arahkan QR Code ke kamera.');
        setStatusType('');
        return;
      } catch {}
    }

    try {
      await cleanupScannerInstance();
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      fallbackStreamRef.current = stream;
      const videoElement = document.createElement('video');
      videoElement.srcObject = stream;
      videoElement.autoplay = true;
      videoElement.playsInline = true;
      videoElement.style.width = '100%';
      videoElement.style.borderRadius = '12px';
      readerElement.innerHTML = '';
      readerElement.appendChild(videoElement);
      setCameraReady(true);
      setStatus('📷 Kamera aktif (mode fallback).');
      setStatusType('');
    } catch (err3) {
      setCameraError(
        'Tidak dapat mengakses kamera: ' + (err3.name || 'Unknown') + '. Cek izin kamera di pengaturan browser.'
      );
      setCameraActive(false);
    }
  };

  const stopCameraInternal = async () => {
    if (fallbackStreamRef.current) {
      fallbackStreamRef.current.getTracks().forEach((track) => track.stop());
      fallbackStreamRef.current = null;
    }
    await cleanupScannerInstance();
    const readerElement = document.getElementById('qr-reader');
    if (readerElement) readerElement.innerHTML = '';
    setCameraReady(false);
  };

  const handleMulaiScan = () => {
    setCameraError('');
    setCameraActive(true);
  };
  const handleStopScan = () => {
    setCameraActive(false);
  };

  const handleQrManualSubmit = async (e) => {
    e.preventDefault();
    if (!qrInput.trim()) {
      setStatus('⚠️ Masukkan ID Umat.');
      setStatusType('error');
      return;
    }
    await processQrScan(qrInput, 'manual');
  };

  return (
    <main style={styles.container}>
      <div style={styles.card}>
        <div style={styles.header}>
          <img
            src={logoSrc}
            alt="Logo Vihara Karuna Mukti"
            draggable={false}
            onError={() => {
              if (logoSrc !== LOGO_FALLBACK) setLogoSrc(LOGO_FALLBACK);
            }}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={startHoldTracking}
            onPointerUp={() => stopHoldTracking(!holdTriggeredRef.current)}
            onPointerCancel={() => stopHoldTracking(!holdTriggeredRef.current)}
            style={{
              ...styles.logo,
              touchAction: 'none',
              transform: `scale(${logoScale})`,
              transition: 'transform 0.2s ease-out',
              cursor: 'pointer',
              position: 'relative',
              zIndex: 2,
            }}
          />
          {holdSeconds > 0 && (
            <div style={styles.holdHint}>
              Membuka Panel Panitia... {holdSeconds}/{HOLD_SECONDS_MAX} dtk
            </div>
          )}
          <h1 style={styles.headerTitle}>Absensi Kehadiran</h1>
          <p style={styles.headerSubtitle}>Vihara Karuna Mukti, Bandung</p>
        </div>

        <div style={styles.body}>
          {pendingQueue.length > 0 && (
            <div style={styles.queueBanner}>
              <span>📥 <strong>{pendingQueue.length}</strong> data absensi menunggu sinkronisasi</span>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={syncOfflineQueue}
                  disabled={syncingQueue}
                  style={styles.btnSync}
                >
                  {syncingQueue ? 'Menyinkronkan...' : 'Sinkronkan'}
                </button>
                <button
                  type="button"
                  onClick={clearOfflineQueueToday}
                  disabled={syncingQueue}
                  style={styles.btnClearQueue}
                >
                  Reset
                </button>
              </div>
            </div>
          )}

          <div style={styles.infoBox}>
            <div style={styles.infoLabel}>📅 KEGIATAN HARI INI</div>
            {kegiatanHariIni && kegiatanHariIni.valid ? (
              <>
                <div style={styles.infoNama}>{kegiatanHariIni.nama}</div>
                <div style={styles.infoDetail}>
                  {kegiatanHariIni.tanggal} | {kegiatanHariIni.waktu}
                </div>
              </>
            ) : (
              <>
                <div style={styles.infoNama}>🧘‍♂️ Tidak Ada Kegiatan Rutin</div>
                <div style={styles.infoDetail}>Nikmati hari Anda dengan tenang.</div>
                <div style={styles.infoJadwal}>🗓️ Jadwal: Minggu (08:00 - Puja Bakti) & Rabu (17:00 - Meditasi)</div>
              </>
            )}
          </div>

          <div style={styles.toggleContainer}>
            <button
              onClick={() => {
                setMetode('cari');
                setStatus('');
                setStatusType('');
              }}
              style={metode === 'cari' ? styles.toggleActive : styles.toggle}
            >
              🔍 Cari Nama
            </button>
            <button
              onClick={() => {
                setMetode('scan');
                setStatus('');
                setStatusType('');
                setQrInput('');
              }}
              style={metode === 'scan' ? styles.toggleActive : styles.toggle}
            >
              📷 Scan QR
            </button>
          </div>

          {metode === 'cari' && (
            <div style={styles.section}>
              <input
                ref={namaInputRef}
                id="cari-nama-umat"
                name="cariNama"
                type="text"
                value={nama}
                onChange={(e) => {
                  setNama(e.target.value);
                  setStatus('');
                  setStatusType('');
                }}
                placeholder="Ketik minimal 2 huruf..."
                style={styles.input}
                autoFocus
              />
              {umatTersaring.length > 0 && (
                <div style={styles.resultList}>
                  {umatTersaring.map((u) => {
                    const sudahHadir = hadirSet.has(u.id);
                    const isLoading = loadingId === u.id;
                    return (
                      <div key={u.id} style={sudahHadir ? styles.resultCardHadir : styles.resultCard}>
                        <div style={styles.resultInfo}>
                          <div style={styles.resultNama}>{u.nama}</div>
                          <div style={styles.resultId}>{u.id}</div>
                        </div>
                        {sudahHadir ? (
                          <span style={styles.badgeHadir}>✓ HADIR</span>
                        ) : (
                          <button
                            onClick={() => handleHadir(u)}
                            disabled={isLoading}
                            style={isLoading ? styles.btnHadirDisabled : styles.btnHadir}
                          >
                            {isLoading ? '...' : 'HADIR'}
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              {nama.length >= 2 && umatTersaring.length === 0 && (
                <p style={styles.noResult}>
                  Nama tidak ditemukan. Silakan <strong>Daftar Umat Baru</strong>.
                </p>
              )}
              {nama.length < 2 && <p style={styles.hint}>Ketik minimal 2 huruf untuk menampilkan daftar nama</p>}
            </div>
          )}

          {metode === 'scan' && (
            <div style={styles.section}>
              {scanCount > 0 && (
                <div style={styles.scanCounter}>
                  📊 <strong>{scanCount}</strong> umat check-in via QR
                </div>
              )}
              {lastScan && (
                <div style={styles.lastScanCard}>
                  <div style={styles.lastScanInfo}>
                    <div style={styles.lastScanNama}>✅ {lastScan.nama}</div>
                    <div style={styles.lastScanId}>
                      ID: {lastScan.id} • {lastScan.time.toLocaleTimeString('id-ID')}
                    </div>
                  </div>
                </div>
              )}
              {cameraError && (
                <div style={styles.errorBanner}>
                  <p style={styles.status}>⚠️ {cameraError}</p>
                </div>
              )}
              {!cameraActive ? (
                <div style={styles.cameraPlaceholder}>
                  <div style={styles.cameraIcon}>📷</div>
                  <p style={styles.cameraText}>
                    Buka kamera HP untuk scan QR Code ID Umat.
                    <br />
                    <span style={{ fontSize: '13px', color: '#5B7060' }}>
                      Data tersimpan otomatis saat QR terdeteksi.
                    </span>
                  </p>
                  <button onClick={handleMulaiScan} style={styles.btnCamera}>
                    🎥 Mulai Scan dengan Kamera
                  </button>
                </div>
              ) : (
                <div style={styles.cameraWrapper}>
                  <div
                    id="qr-reader"
                    style={{ width: '100%', borderRadius: '12px', overflow: 'hidden', minHeight: '200px', backgroundColor: '#000' }}
                  />
                  {cameraReady && <div style={styles.cameraHint}>🙏 Arahkan QR Code ID Umat ke kamera</div>}
                  {!cameraReady && <div style={styles.cameraHintLoading}>⏳ Memulai kamera...</div>}
                  <button onClick={handleStopScan} style={styles.btnStopCamera}>
                    ⏹️ Hentikan Kamera
                  </button>
                </div>
              )}
              {!cameraActive && (
                <div style={styles.manualSection}>
                  <div style={styles.dividerText}>— atau masukkan ID manual —</div>
                  <form onSubmit={handleQrManualSubmit}>
                    <input
                      ref={qrInputRef}
                      id="manual-id-qr"
                      name="manualIdQr"
                      type="text"
                      value={qrInput}
                      onChange={(e) => {
                        setQrInput(e.target.value);
                        setStatus('');
                        setStatusType('');
                      }}
                      placeholder="Contoh: VKM-001"
                      style={styles.input}
                    />
                    <p style={styles.hint}>Tekan Enter untuk submit otomatis</p>
                    <button
                      type="submit"
                      disabled={loadingQr || !qrInput.trim()}
                      style={loadingQr || !qrInput.trim() ? styles.buttonDisabled : styles.button}
                    >
                      {loadingQr ? 'Memverifikasi...' : '✨ Check-in via ID'}
                    </button>
                  </form>
                </div>
              )}
            </div>
          )}

          {status && (
            <div
              style={
                statusType === 'success'
                  ? styles.successBanner
                  : statusType === 'error'
                  ? styles.errorBanner
                  : styles.statusBox
              }
            >
              <p style={styles.status}>{status}</p>
            </div>
          )}
          <div style={styles.divider} />
          <a href="/daftar" style={styles.daftarLink}>
            👤+ Daftar Umat Baru
          </a>
          <div style={styles.footer}>
            <p style={styles.footerQuote}>"Appamādo amatapada"</p>
            <p style={styles.footerText}>Kewaspadaan adalah jalan menuju keabadian.</p>
          </div>
        </div>
      </div>
    </main>
  );
}

const styles = {
  container: { minHeight: '100vh', backgroundColor: '#F4F7F5', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px', fontFamily: 'system-ui, -apple-system, sans-serif' },
  card: { backgroundColor: '#FFFFFF', borderRadius: '16px', maxWidth: '520px', width: '100%', boxShadow: '0 4px 20px rgba(91, 112, 96, 0.15)', overflow: 'hidden' },
  header: { backgroundColor: '#5B7060', padding: '32px 24px', textAlign: 'center' },
  logo: { width: '80px', height: '80px', marginBottom: '12px', filter: 'brightness(0) invert(1)', userSelect: 'none', WebkitUserSelect: 'none', WebkitTapHighlightColor: 'transparent', WebkitTouchCallout: 'none' },
  holdHint: { color: '#FDF6E3', fontSize: '12px', marginBottom: '8px', opacity: 0.92 },
  headerTitle: { color: '#FFFFFF', fontSize: '28px', fontWeight: '700', margin: '0 0 8px 0' },
  headerSubtitle: { color: '#D4E0D8', fontSize: '15px', margin: 0, fontStyle: 'italic' },
  body: { padding: '24px' },
  queueBanner: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', backgroundColor: '#FDF6E3', border: '1px solid #D4AF37', borderRadius: '10px', padding: '12px 14px', marginBottom: '16px', color: '#5B7060', fontSize: '14px', flexWrap: 'wrap' },
  btnSync: { padding: '8px 14px', backgroundColor: '#5B7060', color: '#FFFFFF', border: 'none', borderRadius: '8px', cursor: 'pointer', fontSize: '13px', fontWeight: '700' },
  btnClearQueue: { padding: '8px 12px', backgroundColor: '#FFFFFF', color: '#C0392B', border: '1px solid #C0392B', borderRadius: '8px', cursor: 'pointer', fontSize: '13px', fontWeight: '600' },
  infoBox: { backgroundColor: '#FDF6E3', border: '2px solid #D4AF37', borderRadius: '12px', padding: '20px', marginBottom: '24px' },
  infoLabel: { color: '#6F6143', fontSize: '12px', fontWeight: '700', letterSpacing: '1px', marginBottom: '8px' },
  infoNama: { color: '#5B7060', fontSize: '24px', fontWeight: '700', marginBottom: '4px' },
  infoDetail: { color: '#5B7060', fontSize: '15px', fontWeight: '500' },
  infoJadwal: { color: '#5B7060', fontSize: '13px', marginTop: '8px', fontStyle: 'italic' },
  toggleContainer: { display: 'flex', gap: '8px', marginBottom: '24px', backgroundColor: '#F0F4F1', borderRadius: '12px', padding: '4px' },
  toggle: { flex: 1, padding: '14px', backgroundColor: 'transparent', color: '#5B7060', border: 'none', borderRadius: '10px', cursor: 'pointer', fontSize: '15px', fontWeight: '600' },
  toggleActive: { flex: 1, padding: '14px', backgroundColor: '#5B7060', color: '#FFFFFF', border: 'none', borderRadius: '10px', cursor: 'pointer', fontSize: '15px', fontWeight: '600', boxShadow: '0 2px 8px rgba(91, 112, 96, 0.3)' },
  section: { marginBottom: '20px' },
  input: { width: '100%', padding: '16px', fontSize: '16px', border: '2px solid #E8DFC8', borderRadius: '12px', outline: 'none', boxSizing: 'border-box', backgroundColor: '#FDF8EE', fontFamily: 'inherit', color: '#3D4A42' },
  hint: { color: '#5B7060', fontSize: '13px', marginTop: '8px', marginBottom: 0 },
  noResult: { color: '#5B7060', fontSize: '14px', fontStyle: 'italic', marginTop: '12px', textAlign: 'center' },
  resultList: { display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '14px' },
  resultCard: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: '14px 16px', backgroundColor: '#FDF8EE', border: '2px solid #E8DFC8', borderRadius: '12px' },
  resultCardHadir: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', padding: '14px 16px', backgroundColor: '#E8F5E9', border: '2px solid #5B7060', borderRadius: '12px' },
  resultInfo: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 },
  resultNama: { color: '#3D4A42', fontSize: '16px', fontWeight: '700', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  resultId: { color: '#5B7060', fontSize: '13px' },
  btnHadir: { padding: '12px 22px', backgroundColor: '#5B7060', color: '#FFFFFF', border: 'none', borderRadius: '10px', cursor: 'pointer', fontSize: '14px', fontWeight: '800', letterSpacing: '0.5px', boxShadow: '0 2px 6px rgba(91, 112, 96, 0.35)', flexShrink: 0 },
  btnHadirDisabled: { padding: '12px 22px', backgroundColor: '#A8B5AD', color: '#FFFFFF', border: 'none', borderRadius: '10px', cursor: 'wait', fontSize: '14px', fontWeight: '800', flexShrink: 0 },
  badgeHadir: { padding: '12px 18px', backgroundColor: '#5B7060', color: '#FFFFFF', borderRadius: '10px', fontSize: '14px', fontWeight: '800', letterSpacing: '0.5px', flexShrink: 0 },
  button: { width: '100%', padding: '18px', fontSize: '17px', fontWeight: '700', color: '#FFFFFF', backgroundColor: '#5B7060', border: 'none', borderRadius: '12px', cursor: 'pointer', marginTop: '8px' },
  buttonDisabled: { width: '100%', padding: '18px', fontSize: '17px', fontWeight: '700', color: '#FFFFFF', backgroundColor: '#A8B5AD', border: 'none', borderRadius: '12px', cursor: 'not-allowed', marginTop: '8px' },
  successBanner: { backgroundColor: '#E8F5E9', borderLeft: '4px solid #2E7D32', borderRadius: '10px', padding: '14px', marginTop: '16px' },
  errorBanner: { backgroundColor: '#FFEBEE', borderLeft: '4px solid #C0392B', borderRadius: '10px', padding: '14px', marginTop: '16px' },
  statusBox: { backgroundColor: '#F0F4F1', borderRadius: '10px', padding: '14px', marginTop: '16px', borderLeft: '4px solid #D4AF37' },
  status: { margin: 0, fontSize: '15px', fontWeight: '500', color: '#5B7060', lineHeight: '1.5', textAlign: 'center' },
  divider: { height: '1px', backgroundColor: '#E8ECE9', margin: '24px 0' },
  daftarLink: { display: 'block', width: '100%', padding: '18px', fontSize: '17px', fontWeight: '700', color: '#8B6914', backgroundColor: '#FDF8EE', border: '2px solid #D4AF37', borderRadius: '12px', textAlign: 'center', textDecoration: 'none', boxSizing: 'border-box' },
  footer: { textAlign: 'center', paddingTop: '20px', marginTop: '24px', borderTop: '1px solid #E8ECE9' },
  footerQuote: { color: '#5B7060', fontSize: '14px', fontStyle: 'italic', margin: '0 0 4px 0' },
  footerText: { color: '#5B7060', fontSize: '13px', margin: 0 },
  scanCounter: { backgroundColor: '#E8F5E9', border: '1px solid #5B7060', borderRadius: '10px', padding: '12px 16px', marginBottom: '16px', color: '#5B7060', fontSize: '14px', fontWeight: '600', textAlign: 'center' },
  lastScanCard: { backgroundColor: '#FDF8EE', border: '2px solid #D4AF37', borderRadius: '12px', padding: '14px 16px', marginBottom: '16px' },
  lastScanInfo: { display: 'flex', flexDirection: 'column', gap: '2px' },
  lastScanNama: { color: '#5B7060', fontSize: '16px', fontWeight: '700' },
  lastScanId: { color: '#5B7060', fontSize: '13px' },
  cameraPlaceholder: { backgroundColor: '#F0F4F1', border: '2px dashed #5B7060', borderRadius: '12px', padding: '32px 20px', textAlign: 'center', marginBottom: '16px' },
  cameraIcon: { fontSize: '48px', marginBottom: '12px' },
  cameraText: { color: '#5B7060', fontSize: '15px', fontWeight: '600', marginBottom: '16px', lineHeight: '1.5' },
  btnCamera: { width: '100%', padding: '18px', fontSize: '17px', fontWeight: '700', color: '#FFFFFF', backgroundColor: '#5B7060', border: 'none', borderRadius: '12px', cursor: 'pointer', boxShadow: '0 4px 12px rgba(91, 112, 96, 0.3)' },
  cameraWrapper: { marginBottom: '16px' },
  cameraHint: { textAlign: 'center', color: '#5B7060', fontSize: '14px', fontWeight: '600', marginTop: '12px', marginBottom: '12px', padding: '10px', backgroundColor: '#E8F5E9', borderRadius: '8px' },
  cameraHintLoading: { textAlign: 'center', color: '#5B7060', fontSize: '14px', fontWeight: '600', marginTop: '12px', marginBottom: '12px', padding: '10px', backgroundColor: '#F0F4F1', borderRadius: '8px' },
  btnStopCamera: { width: '100%', padding: '14px', fontSize: '15px', fontWeight: '600', color: '#C0392B', backgroundColor: '#FFFFFF', border: '2px solid #C0392B', borderRadius: '10px', cursor: 'pointer' },
  manualSection: { marginTop: '20px' },
  dividerText: { textAlign: 'center', color: '#5B7060', fontSize: '13px', fontStyle: 'italic', marginBottom: '12px' },
};
