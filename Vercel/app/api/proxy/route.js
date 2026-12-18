const ALLOWED_ACTIONS = new Set([
  // Pendaftaran & absensi umat (app/daftar & app/page)
  'simpanPendaftaranUmat',
  'getKegiatanHariIni',
  'getDaftarUmat',
  'simpanAbsensi',
  'prosesCheckinQR',
  'cekGeofencing',

  // Panel panitia (app/admin)
  'getAllKegiatan',
  'aktifkanKegiatan',
  'nonaktifkanKegiatan',
  'getAbsensiHariIni',
  'kirimRingkasanTelegram',
  'getStatistikKehadiran',
  'getRankingUmat',
  'getGeofencingConfig',
  'setGeofencingConfig',
]);

const GAS_TIMEOUT_MS = Number(process.env.GAS_TIMEOUT_MS) || 12000;

export async function POST(request) {
  const reqId = crypto.randomUUID().slice(0, 8);

  try {
    let body;
    try {
      body = await request.json();
    } catch {
      return Response.json(
        { success: false, reqId, message: 'Format permintaan tidak valid.' },
        { status: 400 }
      );
    }

    const gasUrl = process.env.GAS_WEB_APP_URL;
    if (!gasUrl) {
      console.error(`[${reqId}] GAS_WEB_APP_URL not configured`);
      return Response.json(
        { success: false, reqId, message: 'Konfigurasi server belum lengkap.' },
        { status: 500 }
      );
    }

    const action = typeof body?.action === 'string' ? body.action.trim() : '';
    if (!action || !ALLOWED_ACTIONS.has(action)) {
      console.warn(`[${reqId}] Blocked action:`, action);
      return Response.json(
        { success: false, reqId, message: 'Aksi tidak diizinkan.' },
        { status: 400 }
      );
    }

    const clientTxId =
      typeof body?.client_tx_id === 'string' && body.client_tx_id.trim()
        ? body.client_tx_id.trim()
        : `srv-${reqId}`;

    const forwardPayload = {
      ...body,
      action,
      client_tx_id: clientTxId,
      reqId,
    };

    const response = await fetch(gasUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify(forwardPayload),
      signal: AbortSignal.timeout(GAS_TIMEOUT_MS),
    });

    const rawText = await response.text();
    let result;
    try {
      result = JSON.parse(rawText);
    } catch {
      console.error(`[${reqId}] Non-JSON response from GAS:`, rawText.slice(0, 200));
      return Response.json(
        {
          success: false,
          reqId,
          message: 'Respons server vihara tidak valid. Periksa izin atau kuota Apps Script.',
        },
        { status: 502 }
      );
    }

    if (!response.ok) {
      console.error(`[${reqId}] GAS HTTP status:`, response.status);
      return Response.json(
        {
          success: false,
          reqId,
          message: result?.message || `Server vihara mengembalikan status ${response.status}.`,
        },
        { status: response.status }
      );
    }

    if (result && typeof result === 'object' && !Array.isArray(result)) {
      return Response.json({ reqId, client_tx_id: clientTxId, ...result });
    }

    return Response.json({ success: true, reqId, client_tx_id: clientTxId, data: result });
  } catch (error) {
    const isTimeout = error?.name === 'TimeoutError' || error?.name === 'AbortError';
    console.error(`[${reqId}] Proxy error:`, error?.name || 'Unknown');

    return Response.json(
      {
        success: false,
        reqId,
        message: isTimeout
          ? 'Koneksi ke server vihara melewati batas waktu. Silakan coba lagi.'
          : 'Gagal terhubung ke server vihara.',
      },
      { status: isTimeout ? 504 : 500 }
    );
  }
}
