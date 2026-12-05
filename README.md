# SAMÜ OBS Lite

Samsun Üniversitesi OBS için açık kaynaklı, sade bir alternatif. Öğrenci bilgilerini tarayıcıda çekip daha okunabilir bir arayüzde gösterir. Veritabanı ya da kendi sunucusu gerektirmez.

**Canlı sürüm:** https://berkevnl.github.io/samu-obs-lite/ (`ui/home-redesign` dalından yayınlanıyor)

## Özellikler

Giriş yaptıktan sonra ana sayfada kişisel özet (AGNO, kayıt tarihi, aktif dönem, öğrenim bilgisi) ve hizmet kategorileri görünür:

- **Ders ve başarı**
  - **Not Listesi:** Dönem seçimi, vize/final notları, harf notu (başarıya göre renkli) ve sınıf ortalaması.
  - **Alınan Dersler:** Toplam ders, kredi, AKTS ve sonuçlanan ders sayıları; ders kartları.
  - **Devamsızlık Durumu:** Ders bazında teorik ve uygulama devamsızlığı.
- **Program ve takvim**
  - **Ders Programım:** Haftalık ders programı, gün ve saate göre.
  - **Bölüm Ders Programı:** Program ve sınıf seçerek bölüm programına bakma.
  - **Sınav Takvimi** ve **Akademik Takvim.**
- **Bilgiler ve iletişim**
  - **Duyurular**, **Danışman Bilgileri** ve **Staj Bilgileri.**
- **Geliştirici aracı:** Menüdeki bir sayfanın yolunu girip ham HTML çıktısını görebilir ve kopyalayabilirsiniz.

Arayüz Türkçe ve İngilizce dillerinde çalışır. Açık ve koyu tema desteklenir.

## Gizlilik ve veri

- Şifre tarayıcıda saklanmaz. Giriş bilgileri yalnızca OBS'ye iletilir.
- OBS oturumu (çerezler ve kullanıcı bilgisi) yalnızca `sessionStorage` içinde tutulur. Sekme kapanınca ya da çıkış yapılınca silinir.
- Tema ve dil tercihleri çerezde (1 yıl) saklanır. Çıkış yapmak bu tercihleri silmez.
- İstekler, OBS'ye ulaşmak için bir Cloudflare Worker üzerinden geçer. Worker durumsuzdur: oturum bilgisi ya da veri saklamaz, yalnızca iletir.

## Mimari

- **Arayüz (`index.html`, `app.js`, `parser.js`, `i18n.js`, `prefs.js`):** Statik HTML, Tailwind CSS (CDN) ve ES modülleri. OBS sayfaları tarayıcıda `DOMParser` ile ayrıştırılır.
- **CORS proxy (`worker/`):** OBS'ye istekleri ileten, durumsuz bir Cloudflare Worker. Yalnızca `obs.samsun.edu.tr` hedefine izin verir ve dış yönlendirmeleri engeller.
- **Dil ve tema:** `i18n.js` içindeki sözlük ile çalışır. Türkçe metinler anahtar olarak kullanılır, İngilizce karşılıkları `EN` sözlüğünde tutulur.

## Yerelde çalıştırma

Statik bir sunucu yeterli. Repo kökünde:

```bash
python -m http.server 8000
```

Ardından tarayıcıda `http://localhost:8000/index.html` adresini açın.

## Worker'ı kendi hesabınızda yayınlama

Uygulama varsayılan olarak `app.js` içindeki `WORKER_BASE_URL` adresindeki Worker'ı kullanır. Kendi Worker'ınızı yayınlamak için:

```bash
cd worker
npm install
npx wrangler deploy
```

Yayınladıktan sonra çıkan adresi `app.js` içindeki `WORKER_BASE_URL` değerine yazın.

## Süreç dokümantasyonu

Geliştirme ve keşif adımları [docs/PROCESS.md](docs/PROCESS.md) dosyasında kayıt altına alınmıştır.

## Lisans

Ayrıntılar için [LICENSE](LICENSE) dosyasına bakın.

> **Sorumluluk reddi:** Bu proje Samsun Üniversitesi ile resmi bir bağı olmayan, bağımsız bir açık kaynak geliştirmesidir.
