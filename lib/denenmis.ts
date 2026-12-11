// 🔴 "Denenip tutmamış" kontrolü: reklam analizinde Almanya'da satıcıların deneyip kısa sürede bıraktığı ürün TİPLERİ.
// Aynı tip ürün (dil/marka farkı olsa da: "VEVOR Dog Blow Dryer" = "Hundefön") otomatik eklenmez, son analizde seçilmez.
import { db } from './db';

export async function tutmayanlar(ulke = 'DE'): Promise<string[]> {
  const { data } = await db().from('taramalar').select('ozet').eq('platform', 'analiz').eq('ulke', ulke).eq('durum', 'bitti')
    .gte('basladi', new Date(Date.now() - 120 * 86_400_000).toISOString()).limit(500);
  const adlar: string[] = (data || []).filter((t: any) => t.ozet?.sonuc?.karar === 'tutmamis').map((t: any) => String(t.ozet?.sorgu || '').slice(0, 120)).filter(Boolean);
  return Array.from(new Set<string>(adlar)).slice(0, 80);
}

// Ürün adları listesinden hangileri "tutmamış" bir ürünle AYNI ürün tipi? (ucuz model, tek çağrı)
export async function tutmayanEslestir(adlar: string[], ulke = 'DE'): Promise<Map<number, string>> {
  const sonuc = new Map<number, string>();
  const liste = await tutmayanlar(ulke).catch(() => []);
  if (!liste.length || !adlar.length) return sonuc;
  const { claudeJson } = await import('./ai');
  try {
    const r = await claudeJson<{ eslesme: { no: number; benzer: string }[] }>(
      'İki ürün listesi var. A listesindeki her ürün için, B listesinde AYNI ÜRÜN TİPİ (aynı işi yapan aynı tür ürün; dil, marka, model, renk farkı önemsiz; ör. "VEVOR Dog Blow Dryer" ile "Hundefön 2000 W" aynı tiptir, "Hundebürste" farklıdır) varsa eşleştir. Emin değilsen eşleştirme.',
      `A:\n${adlar.map((a, i) => `${i}. ${a}`).join('\n')}\n\nB (Almanya'da denenip tutmamış):\n${liste.map(b => `- ${b}`).join('\n')}`,
      { type: 'object', properties: { eslesme: { type: 'array', items: { type: 'object', properties: { no: { type: 'integer' }, benzer: { type: 'string' } }, required: ['no', 'benzer'] } } }, required: ['eslesme'] },
      1500, process.env.ANTHROPIC_HIZLI_MODEL || 'claude-haiku-5-5');
    for (const e of r.eslesme || []) if (adlar[e.no] != null) sonuc.set(e.no, e.benzer);
  } catch { /* kontrol yapılamadı: engelleme yok */ }
  return sonuc;
}
