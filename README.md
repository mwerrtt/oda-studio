# Oda Studio

Odanı gerçek ölçüleriyle kur, eşyalarını yerleştir, yürüyüş yollarını ve güneşi denetle, sonra 3D içinde gez. Tarayıcıda çalışır, üyelik istemez, ilk açılıştan sonra internetsiz de açılır.

**Dene: [oda-studio-gold.vercel.app](https://oda-studio-gold.vercel.app)**

![Örnek odanın 3D görünümü: yatak, gardırop, çalışma masası ve kitaplık](docs/3d.webp)

## Neler yapabilirsin

### Odanı santimiyle çiz

Dikdörtgen, L, T veya U biçimiyle başla. Duvarı sürükle ya da uzunluğunu yaz; duvara dayalı eşyalar onunla birlikte gider. Listede 18 hazır eşya var, listede olmayanı kendi ölçüleriyle eklersin.

![Plan ekranı: solda eşya listesi, ortada ölçülü oda planı](docs/plan.webp)

### Sığıyor mu, geçiliyor mu, gör

Denetim çakışan eşyaları, önü kapanan kapı ve pencereyi ve ulaşılamayan eşyayı bulur. Plandaki yeşil alan yürüyebildiğin yerdir. "Düzenleri bul" aynı eşyalarla başka yerleşimler önerir; yerinde kalmasını istediğin eşyayı kilitlersin.

![Düzen ekranı: yürünebilir alan yeşil, solda önerilen yerleşimler](docs/duzen.webp)

### İçinde yürü

Odanın içinde göz hizasından dolaş; eşyalara ve duvarlara çarparsın. Saati ve mevsimi değiştirip güneşin nereye düştüğüne bak.

![Odanın içinde yürüyüş](docs/gez.webp)

### Telefonda da kullan

| Plan | 3D | Gez |
| --- | --- | --- |
| ![Telefonda plan](docs/telefon-plan.webp) | ![Telefonda 3D](docs/telefon-3d.webp) | ![Telefonda gezinti](docs/telefon-gez.webp) |

### Paylaş, yazdır, sakla

Odayı bağlantıyla gönder, ölçekli planı yazdır veya PDF yap, 3D görüntüyü ya da proje dosyasını indir. Açık ve koyu tema var.

![Koyu temada 3D görünüm](docs/3d-koyu.webp)

## Kısayollar

| Tuş | İş |
| --- | --- |
| `1` `2` `3` | Plan, 3D, Gez |
| Ok tuşları | Seçili eşyayı 1 cm taşı (Shift ile 10 cm) |
| `R` | Sağa çevir (Shift ile 15°) |
| `L` | Kilitle veya kilidi aç |
| `Ctrl D` | Çoğalt |
| `Delete` | Sil |
| `Ctrl Z` | Geri al (Shift ile yinele) |
| `F` | Odayı ekrana sığdır |
| Alt + sürükle | Yapıştırma olmadan taşı |

Mac'te Ctrl yerine ⌘ kullan.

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

Vite, TypeScript, React, Three.js ve zustand.

| Yol | İçerik |
| --- | --- |
| `src/core` | Geometri, oda biçimleri, kurallar, düzen araması, güneş hesabı, kayıt biçimi. Arayüzden bağımsız, testli. |
| `src/state` | Uygulama durumu, geri alma, tarayıcı kaydı, eski sürümden taşıma. |
| `src/engine` | Three.js sahnesi: modeller, dokular, ışık, gezinti. Yalnızca 3D açılınca yüklenir. |
| `src/ui` | Plan editörü (SVG), paneller, baskı sayfası. |
| `src/ai` | Yardımcının sohbet döngüsü ve odaya uyguladığı araçlar. |
| `server`, `api` | Yardımcının sunucu ucu. `api/assistant.ts` Vercel girişidir. |
| `tests` | `npm test` |
| `docs` | Bu sayfadaki görseller. |

## Kurallar nasıl çalışır

Denetim çakışmayı, oda sınırını, kapı ve pencere önünü, her eşyanın kullanım boşluğunu ve kapıdan her eşyaya seçilen genişlikte yol olup olmadığını kontrol eder. Yol, 10 cm'lik bir ızgarada hesaplanır. Düzen araması rastgele örnekleme kullanır; bulduğu her düzen bu kurallardan geçer ama mümkün olan en iyi düzen olduğu garanti değildir.

Güneş, Türkiye'nin ortası (39° kuzey) ve yerel güneş saati için hesaplanır; saat dilimi farkı yüzünden duvar saatinden yaklaşık bir saat sapabilir. Çevredeki binalar hesaba katılmaz.

Ölçüler planlama içindir. Mimari proje, yapı veya erişilebilirlik standardı doğrulaması değildir.

## Kayıtlar

Projeler yalnızca kullanıcının tarayıcısında durur (`localStorage`). Bağlantıyla paylaşımda oda, adresin `#` kısmına yazılır ve sunucuya gitmez. Eski v1-v7 kayıtları ve favoriler ilk açılışta proje olarak içe alınır.
