'use client';
// Yeni sürüm yayına girince açık kalan eski sayfadaki butonlar hata verebilir: sayfayı bir kez kendiliğinden yenile.
import { useEffect } from 'react';

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    try {
      const k = 'vr-yenilendi';
      const son = Number(sessionStorage.getItem(k) || 0);
      if (Date.now() - son > 30_000) { sessionStorage.setItem(k, String(Date.now())); window.location.reload(); }
    } catch { /* depolama yoksa elle yenile */ }
  }, [error]);
  return (
    <html lang="tr">
      <body style={{ fontFamily: 'system-ui, sans-serif', padding: 24, background: '#EEF1F8', color: '#1A2238' }}>
        <h2>Sayfa yenileniyor…</h2>
        <p>Uygulamanın yeni sürümü yayına girdi. Sayfa kendiliğinden yenilenmezse aşağıdaki butona bas. Başlattığın işlem büyük ihtimalle arka planda sürüyor.</p>
        <button onClick={() => { try { reset(); } catch { /* */ } window.location.reload(); }} style={{ padding: '12px 18px', borderRadius: 10, border: 0, background: '#1A2238', color: '#fff', fontSize: 16 }}>Sayfayı yenile</button>
      </body>
    </html>
  );
}
