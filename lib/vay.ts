// 🔥 "Vay be" puanı: ürünü ilk gören müşteri "bunu istiyorum" der mi?
// Kriterler: 3 saniyede gösterilebilir mi, yeni/şaşırtıcı mı (herkes görmüş değil), fiyatına göre değer algısı, reklam videosu kolay mı, gerçek bir derdi çözüyor mu.
import { db } from './db';

const GUN = 86_400_000;
type Vay = { puan: number; neden: string; tarih: string };

export async function vayGuncelle(limit = 60): Promise<string> {
  const d = db();
  const sinir = new Date(Date.now() - 21 * GUN).toISOString();
  const { data } = await d.from('urunler').select('anahtar,ad,problem_puan,problem_analiz,puan_detay,kural_disi').gte('guncellendi', sinir).order('guncellendi', { ascending: false }).limit(400);
  const { podMu, ELE } = await import('./abd');
  const aday = (data || []).filter((u: any) => !u.kural_disi && !u.puan_detay?.vay && !podMu(u) && !ELE.test(String(u.ad || '')) && (u.problem_puan ?? 0) >= 50).slice(0, limit);
  if (!aday.length) return 'Vay puanı: yeni ürün yok.';
  const { claudeJson } = await import('./ai');
  let n = 0;
  for (let i = 0; i < aday.length; i += 20) {
    const parca = aday.slice(i, i + 20);
    const liste = parca.map((u: any, j: number) => `${j}. ${u.problem_analiz?.urun_adi_de || u.problem_analiz?.urun_adi || u.ad}${u.problem_analiz?.problem ? ` — dert: ${String(u.problem_analiz.problem).slice(0, 120)}` : ''}`).join('\n');
    try {
      const r = await claudeJson<{ sonuc: { i: number; puan: number; neden: string }[] }>(
        'Sen Almanya pazarında dropshipping için ürün seçen, çok seçici bir e-ticaret uzmanısın. Sıradan, her yerde satılan, Amazon\'da 10 €\'ya bulunan ürünlere düşük puan verirsin. Yüksek puan sadece ilk görüşte "vay be, bunu istiyorum" dedirten ürünlere.',
        `Her ürüne 0–100 "vay be" puanı ver. Kriterler (eşit ağırlık):
1) 3 saniyelik videoda etkisi gösterilebiliyor mu (önce/sonra, şaşırtıcı hareket, tatmin edici sonuç)
2) Yeni/şaşırtıcı mı (Alman müşteri bunu daha önce çok görmüş mü? görmüşse düşük)
3) Fiyatına göre değer algısı yüksek mi (25–60 € satılabilir mi)
4) Gerçek, sık yaşanan bir derdi çözüyor mu
5) Reklam videosu kolay çekilir mi
Neden: Türkçe, en fazla 15 kelime, somut.
Ürünler:
${liste}`,
        { type: 'object', properties: { sonuc: { type: 'array', items: { type: 'object', properties: { i: { type: 'integer' }, puan: { type: 'integer' }, neden: { type: 'string' } }, required: ['i', 'puan', 'neden'] } } }, required: ['sonuc'] },
        2500, process.env.ANTHROPIC_HIZLI_MODEL || 'claude-haiku-5-5',
      );
      for (const s of r.sonuc || []) {
        const u: any = parca[s.i];
        if (!u) continue;
        const vay: Vay = { puan: Math.max(0, Math.min(100, Math.round(s.puan))), neden: String(s.neden || '').slice(0, 160), tarih: new Date().toISOString() };
        await d.from('urunler').update({ puan_detay: { ...(u.puan_detay || {}), vay } }).eq('anahtar', u.anahtar);
        n++;
      }
    } catch (e) { console.error('Vay puanı parti hatası', e); }
  }
  return `Vay puanı: ${n} ürün puanlandı.`;
}
