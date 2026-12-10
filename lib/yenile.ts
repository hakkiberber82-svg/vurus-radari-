import { db } from '@/lib/db';

// 🔄 Mağazadaki tüm ürünleri yeni sayfa formatıyla sırayla yeniden üretir.
// Sıra ayarlar tablosunda tutulur; her ürün bitince /api/ekle bir sonrakini başlatır (aynı anda tek ürün → OpenAI/CJ limitine takılmaz).
const ANAHTAR = 'yenile_kuyruk';
type Kuyruk = { liste: { anahtar: string; mod: 'yayinla' | 'taslak' }[]; toplam: number; basla: string; su_an?: string };

function taban() {
  return (process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : '')).replace(/\/$/, '');
}

export async function kuyrukDurumu(): Promise<Kuyruk | null> {
  const { data } = await db().from('ayarlar').select('deger').eq('anahtar', ANAHTAR).maybeSingle();
  try { return data?.deger ? JSON.parse(data.deger) : null; } catch { return null; }
}

export async function magazadakiUrunSayisi() {
  const { count } = await db().from('ai_taslak').select('anahtar', { count: 'exact', head: true }).not('shopify_id', 'is', null).eq('durum', 'yayinda');
  return count || 0;
}

export async function yenilemeBaslat(): Promise<{ ok: boolean; mesaj: string }> {
  const d = db();
  const { data } = await d.from('ai_taslak').select('anahtar,durum').not('shopify_id', 'is', null).eq('durum', 'yayinda');
  const liste = (data || []).map((r: any) => ({ anahtar: String(r.anahtar), mod: 'yayinla' as 'yayinla' | 'taslak' }));
  if (!liste.length) return { ok: false, mesaj: 'Mağazada yayında olan Vuruş Radarı ürünü yok.' };
  await d.from('ayarlar').upsert({ anahtar: ANAHTAR, deger: JSON.stringify({ liste, toplam: liste.length, basla: new Date().toISOString() } as Kuyruk) }, { onConflict: 'anahtar' });
  await sonrakiniBaslat();
  return { ok: true, mesaj: `🔄 ${liste.length} ürün sırayla yenileniyor (ürün başı ~3 dk, toplam ~${Math.ceil(liste.length * 3)} dk, maliyet ~${(liste.length * 0.3).toFixed(1)} $). Sayfayı yenileyerek takip edebilirsin.` };
}

export async function yenilemeDurdur() {
  await db().from('ayarlar').delete().eq('anahtar', ANAHTAR);
}

// Sıradaki ürünü arka planda başlatır; liste bitince kuyruğu siler.
export async function sonrakiniBaslat() {
  const d = db();
  const k = await kuyrukDurumu();
  if (!k) return;
  const s = k.liste.shift();
  if (!s) { await d.from('ayarlar').delete().eq('anahtar', ANAHTAR); return; }
  k.su_an = s.anahtar;
  await d.from('ayarlar').update({ deger: JSON.stringify(k) }).eq('anahtar', ANAHTAR);
  await d.from('urunler').update({ son_islem: '🔄 Yeni formata geçiriliyor (sayfa + görseller)…' }).eq('anahtar', s.anahtar);
  try {
    await fetch(`${taban()}/api/ekle?secret=${encodeURIComponent(process.env.CRON_SECRET || '')}&anahtar=${encodeURIComponent(s.anahtar)}&mod=${s.mod}&kuyruk=1`, { method: 'POST', signal: AbortSignal.timeout(4000) });
  } catch { /* arka planda sürer */ }
}
