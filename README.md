# SAMÜ OBS Lite

[English](README.en.md) · **Türkçe**

Samsun Üniversitesi öğrenci bilgi sistemi (OBS) için açık kaynaklı, sade bir arayüz. Notlarınızı, derslerinizi, devamsızlık durumunuzu ve ders programınızı daha okunabilir bir ekranda görüntüler.

[![Lisans: MIT](https://img.shields.io/badge/Lisans-MIT-blue.svg)](LICENSE)

**Canlı sürüm:** https://berkevnl.github.io/samu-obs-lite/

---

## İçindekiler

- [Özellikler](#özellikler)
- [Nasıl çalışır](#nasıl-çalışır)
- [Gizlilik ve güvenlik](#gizlilik-ve-güvenlik)
- [Proje yapısı](#proje-yapısı)
- [Kurulum](#kurulum)
- [Yapılandırma](#yapılandırma)
- [Katkıda bulunma](#katkıda-bulunma)
- [Lisans](#lisans)

## Özellikler

Giriş yaptıktan sonra ana sayfada kişisel özet (AGNO, kayıt tarihi, aktif dönem, öğrenim bilgisi), [samsun.edu.tr](https://samsun.edu.tr/) üzerinden her girişte çekilen güncel haberler ve duyurular, ardından modüller listelenir.

| Kategori | Modül | Açıklama |
| --- | --- | --- |
| Ders ve başarı | Not Listesi | Dönem seçimi, vize ve final notları, harf notu ve sınıf ortalaması |
| | Alınan Dersler | Toplam ders, kredi, AKTS ve sonuçlanan ders sayıları, ders kartları |
| | Devamsızlık Durumu | Ders bazında teorik ve uygulama devamsızlığı |
| | Transkript | OBS'nin oluşturduğu orijinal PDF belgesini görüntüleme ve indirme |
| Program ve takvim | Ders Programım | Haftalık ders programı, gün ve saate göre |
| | Bölüm Ders Programı | Program ve sınıf seçerek bölüm programını görüntüleme |
| | Sınav Takvimi | Sınav tarihleri, saatleri ve derslikler |
| | Akademik Takvim | Dönem başlangıçları ve önemli tarihler |
| Bilgiler | Danışman Bilgileri | Akademik danışmanın adı ve bölümü |
| | Staj Bilgileri | Staj kaydı ve durumu |

Ek özellikler:
- **Çift dil:** Türkçe ve İngilizce arayüz. Tercih, çerezde saklanır.
- **Tema:** Açık ve koyu tema. Tercih, çerezde saklanır.
- **Duyarlı tasarım:** Masaüstü ve mobil cihazlarda çalışır.

## Nasıl çalışır

<p align="center">
  <img src="docs/architecture.svg" alt="Tarayıcı, Cloudflare Worker ve üniversite portalı arasındaki istek ve yanıt akışı" width="100%">
</p>

Veriler sunucuda saklanmaz. Worker yalnızca iletir, arayüz gelen sayfaları tarayıcıda ayrıştırıp gösterir.

- **Arayüz tarayıcıda çalışır.** Gelen sayfalar tarayıcıda `DOMParser` ile ayrıştırılır ve gerekli alanlar ekranda gösterilir.
- **Worker yalnızca iletir.** Tarayıcıdan gelen isteği OBS'ye iletir, yanıtı geri döndürür. Haber ve duyurular için ayrıca yalnızca üniversite ana sayfasını okur; bu isteğe oturum bilgisi eklenmez. Veri veya oturum bilgisi saklamaz.
- **Sunucu tarafı veritabanı yoktur.** Tüm veri anlık olarak alınır ve tarayıcıda kalır.

## Gizlilik ve güvenlik

- **Şifre saklanmaz.** Giriş bilgileri yalnızca giriş isteği sırasında kullanılır ve tarayıcıda tutulmaz.
- **Oturum bilgisi geçicidir.** `sessionStorage` içinde tutulur, sekme kapanınca ya da çıkış yapılınca silinir.
- **Tercihler kalıcıdır.** Tema ve dil tercihleri 1 yıl süreyle çerezde saklanır. Çıkış yapmak bu tercihleri silmez.
- **Worker kayıt tutmaz.** İstek ve yanıt gövdeleri kaydedilmez, loglanmaz ve önbelleğe alınmaz. Gözlemlenebilirlik (observability) kapalıdır.
- **Açık hedef kısıtı.** Worker yalnızca OBS'ye ve sabit üniversite ana sayfası adresine istek yapar, hedef dışına yönlendirmeleri engeller. Haber görselleri doğrudan üniversitenin sunucusundan yüklenir.

> Bu uygulama, Worker'ın kendisine güvenmenizi gerektirir. Kendi Worker'ınızı yayınlayarak bu zinciri tamamen kendi hesabınızda tutabilirsiniz (bkz. [Kurulum](#kurulum)).

## Proje yapısı

```
samu-obs-lite/
├── index.html       # Sayfa iskeleti ve giriş/modül görünümleri
├── style.css        # Tema renkleri ve tüm arayüz stilleri
├── coast.svg        # Giriş ekranı ve öğrenci kartının deseni
├── app.js           # Uygulama mantığı: giriş, oturum, modül yükleme, görüntüleme
├── parser.js        # Uzak sayfaları ayrıştıran fonksiyonlar
├── i18n.js          # Türkçe/İngilizce çeviri sözlüğü
├── prefs.js         # Çerez tabanlı tercih okuma ve yazma
├── worker/
│   ├── src/index.js # Cloudflare Worker proxy'si
│   ├── wrangler.toml# Worker yapılandırması
│   └── package.json # Worker bağımlılıkları ve komutları
├── README.md        # Türkçe dokümantasyon
├── README.en.md     # İngilizce dokümantasyon
└── LICENSE          # MIT lisansı
```

## Kurulum

### Gereksinimler

- Python 3 (yerel önizleme için) veya herhangi bir statik dosya sunucusu
- Node.js 18+ ve bir Cloudflare hesabı (yalnızca kendi Worker'ınızı yayınlamak için)

### Arayüzü yerelde çalıştırma

Repo kökünde statik bir sunucu başlatın:

```bash
python -m http.server 8000
```

Ardından tarayıcıda `http://localhost:8000/index.html` adresini açın.

### Kendi Worker'ınızı yayınlama

Varsayılan olarak uygulama `app.js` içindeki `WORKER_BASE_URL` adresindeki Worker'ı kullanır. Kendi Worker'ınızı kullanmak için:

```bash
cd worker
npm install
npx wrangler login
npx wrangler deploy
```

Yayınlanan adresi `app.js` içindeki `WORKER_BASE_URL` değerine yazın ve arayüzü yeniden yükleyin.

Yerelde Worker'ı test etmek için `npx wrangler dev` komutunu kullanabilirsiniz.

## Yapılandırma

| Ayar | Konum | Açıklama |
| --- | --- | --- |
| `WORKER_BASE_URL` | `app.js` | Arayüzün istek göndereceği Worker adresi |
| `name` | `worker/wrangler.toml` | Worker'ın Cloudflare üzerindeki adı |
| `[observability] enabled` | `worker/wrangler.toml` | Worker kayıtlarını etkinleştirir. Gizlilik için `false` bırakılmalıdır |
| `MAX_REDIRECTS` | `worker/src/index.js` | Worker'ın takip edeceği en fazla yönlendirme sayısı |

## Katkıda bulunma

1. Depoyu çatallayın (fork).
2. Yeni bir dal açın: `git checkout -b ozellik/kisa-aciklama`.
3. Değişikliklerinizi yapın ve Türkçe ile İngilizce metinleri birlikte güncelleyin. Çeviri anahtarları `i18n.js` içinde tutulur.
4. Commit mesajlarında [Conventional Commits](https://www.conventionalcommits.org/tr/) biçimini kullanın, örneğin `feat(parser): ...` veya `fix(worker): ...`.
5. Pull request açın ve yaptığınız değişikliği kısaca anlatın.

## Lisans

Bu proje [MIT lisansı](LICENSE) ile dağıtılmaktadır.

> **Sorumluluk reddi:** Bu proje Samsun Üniversitesi ile resmi bir bağı olmayan, bağımsız bir açık kaynak geliştirmesidir. Üniversitenin resmi bir ürünü değildir.
