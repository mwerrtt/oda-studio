# Oda Studio

Odanı gerçek ölçüleriyle kur, eşyalarını yerleştir, yürüyüş yollarını ve güneşi denetle, 3D içinde gez. Tarayıcıda çalışır, üyelik istemez, ilk açılıştan sonra internetsiz de açılır.

## Çalıştırma

Node 22 veya üstü gerekir.

```bash
npm install
npm run dev        # http://localhost:5173
npm run check      # tip denetimi, testler ve yayın derlemesi
npm run preview    # yayın derlemesini yerelde aç
```

## Yayına alma (Vercel)

1. Klasörü bir GitHub deposuna gönder ve Vercel'de "Import" ile seç. Ayarlar `vercel.json` içinde hazır; başka bir şey seçmen gerekmez.
2. Yapay zekâ yardımcısını istiyorsan Vercel'de Settings > Environment Variables bölümüne `.env.example` içindeki değerleri gir ve yeniden yayınla. İstemiyorsan hiçbir şey yapma; yardımcı sekmesi sitede görünmez.

Yardımcı olmadan site tamamen durağandır: `npm run build` çıktısı olan `dist/` klasörü her statik barındırmada çalışır. Oradaki güvenlik başlıklarını `vercel.json` dosyasından aktar.

### Yardımcının güvenliği

- API anahtarı yalnızca sunucudadır, tarayıcıya hiç gitmez.
- `AI_ACCESS_CODE` veya `AI_PUBLIC=true` ayarlanmadan yardımcı açılmaz. Böylece yanlışlıkla herkese açılıp anahtarın bütçesini harcayamaz.
- Yalnızca sitenin kendisinden gelen istekler kabul edilir. IP başına 10 dakikada 60, günde toplam `AI_DAILY_LIMIT` istek sınırı vardır. Bu sayaçlar sunucu örneğinin belleğindedir, kesin tavan değildir: **Claude Console'da aylık harcama sınırı koy.**
- Kullanıcının yazdıkları, oda ölçüleri ve eklediği görseller Anthropic'e gönderilir; bu, yardımcı panelinde kullanıcıya söylenir. Siteyi herkese açacaksan KVKK aydınlatma metni eklemen gerekebilir.

## Yapı

| Yol | İçerik |
| --- | --- |
| `src/core` | Geometri, oda biçimleri, kurallar, düzen araması, güneş hesabı, kayıt biçimi. Arayüzden bağımsız, testli. |
| `src/state` | Uygulama durumu, geri alma, tarayıcı kaydı, eski sürümden taşıma. |
| `src/engine` | Three.js sahnesi: modeller, dokular, ışık, gezinti. Yalnızca 3D açılınca yüklenir. |
| `src/ui` | Plan editörü (SVG), paneller, baskı sayfası. |
| `src/ai` | Yardımcının sohbet döngüsü ve odaya uyguladığı araçlar. |
| `server`, `api` | Yardımcının sunucu ucu. `api/assistant.ts` Vercel girişidir. |
| `tests` | `npm test` |

## Kurallar nasıl çalışır

Denetim çakışmayı, oda sınırını, kapı ve pencere önünü, her eşyanın kullanım boşluğunu ve kapıdan her eşyaya seçilen genişlikte yol olup olmadığını kontrol eder. Yol, 10 cm'lik bir ızgarada hesaplanır. Düzen araması rastgele örnekleme kullanır; bulduğu her düzen bu kurallardan geçer ama mümkün olan en iyi düzen olduğu garanti değildir.

Güneş, Türkiye'nin ortası (39° kuzey) ve yerel güneş saati için hesaplanır; saat dilimi farkı yüzünden duvar saatinden yaklaşık bir saat sapabilir. Çevredeki binalar hesaba katılmaz.

Ölçüler planlama içindir. Mimari proje, yapı veya erişilebilirlik standardı doğrulaması değildir.

## Kayıtlar

Projeler yalnızca kullanıcının tarayıcısında durur (`localStorage`). Bağlantıyla paylaşımda oda, adresin `#` kısmına yazılır ve sunucuya gitmez. Eski v1-v7 kayıtları ve favoriler ilk açılışta proje olarak içe alınır.
