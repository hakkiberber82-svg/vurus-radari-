// 🆕 Doymuşluk süzgeci: Almanya'da yıllardır her yerde satılan klasik ürünleri (tüy toplama rulosu, su pınarı,
// havlama tasması, cam örtüsü…) daha puanlamadan eler. Hedef: "bunu ilk kez görüyorum" dedirten ürünler.
export async function doymuslariBul(adlar: string[]): Promise<Set<number>> {
  const sonuc = new Set<number>();
  if (!adlar.length) return sonuc;
  const { claudeJson } = await import('./ai');
  for (let i = 0; i < adlar.length; i += 40) {
    const parca = adlar.slice(i, i + 40);
    try {
      const r = await claudeJson<{ doymus: number[] }>(
        'Almanya e-ticaret pazarını çok iyi bilen bir ürün avcısısın. Görevin DOYMUŞ ürünleri işaretlemek: Almanya\'da yıllardır Amazon.de, Temu, Lidl/Aldi, Rossmann, dm, Action gibi her yerde ucuza satılan, herkesin bildiği klasik ürünler (ör. tüy toplama rulosu, kedi su pınarı, havlama önleyici tasma, köpek topu, ön cam örtüsü, katlanır çanta, telefon tutucu, LED şerit, kablo düzenleyici, silikon fırça). Yeni, az bilinen, ilk görüşte "vay bu ne" dedirten ürünleri İŞARETLEME. Emin değilsen işaretleme.',
        parca.map((a, j) => `${j}. ${a.slice(0, 140)}`).join('\n'),
        { type: 'object', properties: { doymus: { type: 'array', items: { type: 'integer' } } }, required: ['doymus'] },
        800, process.env.ANTHROPIC_HIZLI_MODEL || 'claude-haiku-5-5');
      for (const n of r.doymus || []) if (Number.isInteger(n) && n >= 0 && n < parca.length) sonuc.add(i + n);
    } catch { /* süzgeç opsiyonel */ }
  }
  return sonuc;
}
