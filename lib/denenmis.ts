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
      'İki ürün listesi var. SADECE eşleşen A ürünlerini döndür (eşleşmeyenleri listeye HİÇ koyma). A listesindeki bir ürün için, B listesinde AYNI ÜRÜN TİPİ (aynı işi yapan aynı tür ürün; dil, marka, model, renk farkı önemsiz; ör. "VEVOR Dog Blow Dryer" ile "Hundefön 2000 W" aynı tiptir, "Hundebürste" farklıdır) varsa eşleştir. Emin değilsen eşleştirme. "benzer" alanına B listesindeki ürün adını AYNEN yaz.',
      `A:\n${adlar.map((a, i) => `${i}. ${a}`).join('\n')}\n\nB (Almanya'da denenip tutmamış):\n${liste.map(b => `- ${b}`).join('\n')}`,
      { type: 'object', properties: { eslesme: { type: 'array', items: { type: 'object', properties: { no: { type: 'integer' }, benzer: { type: 'string' } }, required: ['no', 'benzer'] } } }, required: ['eslesme'] },
      1500, process.env.ANTHROPIC_HIZLI_MODEL || 'claude-haiku-5-5');
    // Model bazen eşleşmeyen ürünler için de boş/"yok" döndürür: sadece B listesinde GERÇEKTEN olan bir ürünü gösteren eşleşme sayılır
    const norm = (x: string) => x.toLowerCase().replace(/\s+/g, ' ').trim();
    const B = liste.map(norm);
    for (const e of r.eslesme || []) {
      const b = norm(String(e.benzer || '').replace(/^[-–•\s]+/, ''));
      if (adlar[e.no] == null || b.length < 4 || /^(yok|none|keine?|kein|-|null|n\/a|eşleşme yok)$/.test(b)) continue;
      if (B.some(x => x === b || x.includes(b) || b.includes(x))) sonuc.set(e.no, e.benzer);
    }
    // Emniyet: adayların yarısından fazlası "tutmamış" çıkıyorsa eşleştirme güvenilmez, kimse elenmez
    if (sonuc.size > Math.max(2, adlar.length / 2)) { console.error('tutmayanEslestir: şüpheli eşleşme', sonuc.size, adlar.length); sonuc.clear(); }
  } catch { /* kontrol yapılamadı: engelleme yok */ }
  return sonuc;
}
