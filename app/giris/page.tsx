import { girisYap } from '../actions';

export default async function Giris({ searchParams }: { searchParams: Promise<{ hata?: string }> }) {
  const sp = await searchParams;
  return (
    <div className="pn" style={{ maxWidth: 380, margin: '40px auto' }}>
      <h1>Giriş</h1>
      {sp.hata && <p className="uyari">Şifre yanlış.</p>}
      <form action={girisYap} className="satir">
        <input type="password" name="sifre" placeholder="Şifre" autoFocus required style={{ flex: 1 }} />
        <button type="submit">Gir</button>
      </form>
    </div>
  );
}
