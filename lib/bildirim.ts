// İsteğe bağlı Telegram bildirimi: TELEGRAM_BOT_TOKEN ve TELEGRAM_CHAT_ID tanımlıysa çalışır.
export async function telegramGonder(metin: string): Promise<void> {
  const t = process.env.TELEGRAM_BOT_TOKEN, c = process.env.TELEGRAM_CHAT_ID;
  if (!t || !c) return;
  try {
    await fetch(`https://api.telegram.org/bot${t}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: c, text: metin.slice(0, 4000), disable_web_page_preview: true }),
    });
  } catch { /* bildirim hatası taramayı durdurmaz */ }
}
