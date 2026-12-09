// Problem çözücü radar: analiz edilmemiş ürünleri 20'şerli gruplar halinde yapay zekâya puanlatır.
import { db } from './db';
import { problemAnaliziUret } from './ai';

export async function problemAnalizi(ulke = 'DE', maks = 60): Promise<string> {
  if (!process.env.ANTHROPIC_API_KEY) return 'Problem analizi: ANTHROPIC_API_KEY yok';
  const d = db();
  const { data: urunler, error } = await d.from('urunler').select('anahtar,ad,asama')
    .eq('ulke', ulke).or('problem_tarih.is.null,problem_analiz->>urun_adi.is.null').in('asama', ['peron', 'isiniyor', 'izleniyor', 'abd']).is('kural_disi', null)
    .order('puan', { ascending: false }).limit(maks);
  if (error) return `Problem analizi: ${error.message} (migration_problem.sql çalıştırıldı mı?)`;
  if (!urunler?.length) return 'Problem analizi: yeni ürün yok';
  let say = 0;
  for (let i = 0; i < urunler.length; i += 20) {
    const grup = urunler.slice(i, i + 20);
    const { data: rk } = await d.from('reklamlar').select('urun_anahtari,metin').in('urun_anahtari', grup.map((u: any) => u.anahtar)).not('metin', 'is', null).limit(200);
    const reklam = new Map<string, string[]>();
    for (const r of rk || []) { const l = reklam.get(r.urun_anahtari) || []; if (l.length < 2) l.push(String(r.metin)); reklam.set(r.urun_anahtari, l); }
    let sonuc;
    try { sonuc = await problemAnaliziUret(grup.map((u: any, k: number) => ({ no: k + 1, ad: String(u.ad || u.anahtar), reklamlar: reklam.get(u.anahtar) || [] }))); }
    catch { continue; }
    for (const s of sonuc) {
      const u = grup[Number(s.no) - 1];
      if (!u) continue;
      const puan = Math.max(0, Math.min(100, Math.round(Number(s.puan) || 0)));
      await d.from('urunler').update({
        problem_puan: s.siradan ? Math.min(puan, 40) : puan, problem: (s.problem || '').slice(0, 200) || null, hedef_kitle: (s.hedef_kitle || '').slice(0, 120) || null,
        problem_analiz: s, problem_tarih: new Date().toISOString(),
      }).eq('anahtar', u.anahtar);
      say++;
    }
  }
  return `Problem analizi: ${say} ürün puanlandı`;
}

// ABD/TikTok adaylarını Almanya analizine göndermeden önce süz: sadece gerçek bir derdi çözen ürünler geçer.
// Giyim, iç çamaşırı gibi sıradan ürünler (doymuş pazar) elenir. Dönen dizi adayın problem sonucu (yoksa null).
export async function problemSuz<T>(adaylar: T[], ad: (a: T) => string, metin: (a: T) => string[] = () => []): Promise<{ aday: T; p: import('./ai').ProblemSonuc }[]> {
  if (!process.env.ANTHROPIC_API_KEY || !adaylar.length) return [];
  const esik = Number(process.env.PROBLEM_ESIK ?? 60);
  const sonuc: { aday: T; p: import('./ai').ProblemSonuc }[] = [];
  for (let i = 0; i < adaylar.length; i += 20) {
    const grup = adaylar.slice(i, i + 20);
    let r: import('./ai').ProblemSonuc[] = [];
    try { r = await problemAnaliziUret(grup.map((a, k) => ({ no: k + 1, ad: ad(a), reklamlar: metin(a).slice(0, 2) }))); } catch { continue; }
    for (const x of r) {
      const a = grup[Number(x.no) - 1];
      const puan = x.siradan ? Math.min(Number(x.puan) || 0, 40) : Number(x.puan) || 0;
      if (a && puan >= esik && x.riskli !== true) sonuc.push({ aday: a, p: { ...x, puan } });
    }
  }
  return sonuc;
}
export const problemAlanlari = (p: import('./ai').ProblemSonuc) => ({
  problem_puan: Math.max(0, Math.min(100, Math.round(p.puan))), problem: (p.problem || '').slice(0, 200) || null,
  hedef_kitle: (p.hedef_kitle || '').slice(0, 120) || null, problem_analiz: p, problem_tarih: new Date().toISOString(),
});
