# Geliştirme Süreci ve Teknik Kayıtlar (`samu-obs-lite`)

Bu doküman, `samu-obs-lite` projesinin her geliştirme adımını, keşfedilen teknik detayları ve doğrulama sonuçlarını adım adım kaydetmek için tutulmaktadır.

---

## Adım 1: OBS HTTP ve HTML Yapısının İncelenmesi (Keşif)

**Amaç:** `obs.samsun.edu.tr` giriş akışının gerçek endpoint'lerini, form alanlarını, çerez/oturum mekanizmasını ve güvenlik sorusunun yapısını doğrulamak.

**Bulgular:**
- **Ana Sayfa (`https://obs.samsun.edu.tr`):** Proliz tabanlı ASP.NET WebForms arayüzü. Öğrenci girişi doğrudan `https://obs.samsun.edu.tr/oibs/std/login.aspx` adresine yönlendiriyor.
- **Öğrenci Giriş Sayfası (`GET /oibs/std/login.aspx`):**
  - Sunucunun set ettiği çerezler:
    - `ASP.NET_SessionId` (`HttpOnly; SameSite=Lax`)
    - `__RequestVerificationToken_L29pYnM1` (`HttpOnly`)
  - `<form method="post" action="./login.aspx" id="form1">` içinde yer alan zorunlu gizli alanlar:
    - `__VIEWSTATE`
    - `__VIEWSTATEGENERATOR`
    - `__RequestVerificationToken`
    - ASP.NET postback alanları: `__EVENTTARGET` (`btnLogin`), `__EVENTARGUMENT` (`""`)
  - Kullanıcı giriş alanları:
    - `txtParamT01`: Kullanıcı Adı (Öğrenci No / T.C.)
    - `txtParamT02`: Şifre
    - `txtParamT1`: Gizli şifre alanı (`btnDoTxtClassOp` -> `strnew('txtParamT02', 'txtParamT1')` çağrısı ile `txtParamT02` değeri buraya kopyalanıyor)
    - `txtSecCode`: Güvenlik sorusu (toplama işlemi) cevabı
    - `txt_scrWidth`, `txt_scrHeight`: Ekran boyut alanları
- **Güvenlik Sorusu (CAPTCHA):**
  - Sayfada `<img id="imgCaptchaImg" src="../captcha/CaptchaImg.aspx" />` üzerinden `https://obs.samsun.edu.tr/oibs/captcha/CaptchaImg.aspx` adresinden `image/jpeg` formatında çekiliyor.
  - Doğru oturum doğrulaması için `CaptchaImg.aspx` isteğinin `login.aspx` ile alınan `ASP.NET_SessionId` çerezini taşıması gerekiyor.
  - Güvenlik sorusu otomatik olarak çözülmeyecek/atlanmayacak; görsel doğrudan kullanıcı arayüzünde gösterilip kullanıcının manuel girişiyle gönderilecek.

---

## Adım 2: Repo İskeleti ve Wrangler CLI Kurulumu

**Amaç:** Proje klasör yapısını oluşturmak, süreç dokümantasyonunu başlatmak ve Cloudflare Worker dağıtımı için `wrangler` CLI aracını kurmak.

**Yapılanlar:**
- `.gitignore`, `README.md`, `docs/PROCESS.md` oluşturuldu.
- Statik ön yüz iskeleti (`index.html`, `app.js`, `parser.js`) Tailwind CSS CDN bağlantısıyla oluşturuldu.
- `worker/package.json` tanımlandı ve `npm --prefix worker install` ile `wrangler` (`4.171.0`) kuruldu.
- `npx --prefix worker wrangler --version` ile kurulum doğrulandı.

**Durum:** Tamamlandı, `f7329a3` commit'i ile `origin/main` dalına pushlandı.

---

## Adım 3: Cloudflare Worker (CORS & Durumsuz Oturum Proxy)

**Amaç:** Tarayıcıdan `obs.samsun.edu.tr` adresine atılan isteklerdeki CORS kısıtını aşmak ve tarayıcı `fetch()` API'sinin kısıtladığı `Cookie` / `Set-Cookie` başlıklarını güvenli bir şekilde durumsuz (stateless) olarak taşımak.

**Yapılanlar:**
- `worker/wrangler.toml` yapılandırması (`samu-obs-lite-proxy`) oluşturuldu.
- `worker/src/index.js` içinde durumsuz proxy yazıldı:
  - Yalnızca `https://obs.samsun.edu.tr` hedeflerine `GET`, `POST`, `OPTIONS` istekleri iletilir (açık proxy engeli).
  - Sağlık kontrolü için `/__health` endpoint'i eklendi.
  - İstek gövdesi, şifre veya çerezler loglanmaz ve kaydedilmez.
  - Tarayıcı `X-OBS-Cookie` başlığı ile gönderilen çerezler hedefe `Cookie` olarak iletilir; yanıttaki `Set-Cookie` ve yönlendirme (`302` vb.) zinciri Worker içinde takip edilip güncel çerezler `X-OBS-Set-Cookie`, son gidilen yol ise `X-OBS-Final-Url` başlığıyla tarayıcıya döndürülür.
  - `Access-Control-Allow-Origin: *` ve `Access-Control-Expose-Headers` başlıkları eklendi.
- `wrangler deploy --dry-run` (5.87 KiB / gzip 1.89 KiB) ve `/__health` + `OPTIONS` CORS doğrulamaları başarıyla geçti.

**Durum:** Canlı Worker (`https://samu-obs-lite-proxy.berkevnl.workers.dev`) `/__health` ve `/oibs/std/login.aspx` testlerinden geçti; `dfa62a2` commit'i `origin/main` dalına pushlandı.

---

## Adım 4: Giriş Akışı, Güvenlik Sorusu ve `sessionStorage` Oturum Yönetimi

**Amaç:** OBS giriş sayfasındaki gizli tokenları (`__VIEWSTATE`, `__VIEWSTATEGENERATOR`, `__RequestVerificationToken`) ve toplama sorusu görselini (`CaptchaImg.aspx`) Worker üzerinden çekip kullanıcının manuel giriş yapmasını sağlamak; dönen oturum çerezlerini yalnızca `sessionStorage` içinde tutmak ve giriş sonrası sayfa/menü yollarını doğrulamak.

**Yapılanlar:**
- [index.html](file:///C:/Users/berke/Desktop/Okul/Repositories/samu-obs-lite/index.html) güncellendi: Öğrenci giriş formu, güvenlik kodu görseli + yenileme butonu ve giriş sonrası oturum/menü keşif paneli eklendi.
- [app.js](file:///C:/Users/berke/Desktop/Okul/Repositories/samu-obs-lite/app.js) yazıldı:
  - Worker adresi (`https://samu-obs-lite-proxy.berkevnl.workers.dev`) üzerinden `GET /oibs/std/login.aspx` ve `GET /oibs/captcha/CaptchaImg.aspx` çağrıları `X-OBS-Cookie` başlığıyla eşlendi.
  - `POST /oibs/std/login.aspx` form verileri (`txtParamT01`, `txtParamT02`, `txtParamT1`, `txtSecCode`, `__EVENTTARGET=btnLogin` ve gizli ASP.NET alanları) ile gönderildi; şifre hiçbir yerde saklanmaz.
  - Giriş başarılıysa oturum çerezleri (`obs_cookies`) ve son yol (`obs_last_url`) yalnızca `sessionStorage`'da saklanır; giriş sonrası sayfadan menü linkleri ve `iframe` yolları çıkarılır.
  - Hatalı giriş durumunda `#lblSonuclar` mesajı gösterilir, tokenlar ve güvenlik kodu görseli yenilenir.

**Durum:** Giriş akışı ve `/oibs/std/not_listesi_op.aspx` keşfi doğrulandı; `d055ae4` commit'i `origin/main` dalına pushlandı.

---

## Adım 5: `DOMParser` ile Not Verilerinin Ayıklanması (`parser.js`)

**Amaç:** `/oibs/std/not_listesi_op.aspx` sayfasından dönen HTML içindeki dönem seçeneklerini (`#cmbDonemler`) ve not tablosunu (`#grd_not_listesi`) tarayıcıdaki `DOMParser` ile yapılandırılmış JSON formatına dönüştürmek.

**Yapılanlar:**
- [parser.js](file:///C:/Users/berke/Desktop/Okul/Repositories/samu-obs-lite/parser.js) yazıldı:
  - `#grd_not_listesi` satırlarından şube (`branch`), ders kodu (`code`), ders adı (`name`), sonuç durumu (`resultStatus`), sınav notları (`exams`: `[{ label, score }]`), ortalama (`average`), harf notu (`letterGrade`) ve geçme durumu (`passStatus`) ayıklanıyor.
  - `#cmbDonemler` seçenekleri ve dönem değiştirme için gereken ASP.NET form durum alanları (`__VIEWSTATE`, `__VIEWSTATEGENERATOR`, `__VIEWSTATEENCRYPTED`, `tabTAB_ClientState`) okunuyor.
- [app.js](file:///C:/Users/berke/Desktop/Okul/Repositories/samu-obs-lite/app.js) ve [index.html](file:///C:/Users/berke/Desktop/Okul/Repositories/samu-obs-lite/index.html) güncellendi: Giriş sonrası doğrudan `/oibs/std/not_listesi_op.aspx` çekilip dönem seçici + ayıklanmış JSON çıktısı ekranda gösteriliyor.
- **Not:** `not_listesi_op.aspx` HTML'inde AKTS ve GANO alanları yer almıyor; ilk fazda buradaki tüm not verilerini gösterip AKTS/GANO için gerekiyorsa sonraki adımda transkript/özet sayfası incelenecek.

**Durum:** `parser.js` ile mevcut ve geçmiş dönem notlarının ayrıştırılması kullanıcı tarafından doğrulandı; `419504d` commit'i `origin/main` dalına pushlandı.

---

## Adım 6: Tailwind CSS ile Ders ve Not Verilerinin Arayüzde Gösterimi

**Amaç:** Ham JSON önizlemesini kaldırıp ayıklanan ders, sınav notu, ortalama, harf notu ve geçme durumu bilgilerini sade bir Tailwind CSS arayüzüyle kendi sayfamızda listelemek.

**Yapılanlar:**
- [index.html](file:///C:/Users/berke/Desktop/Okul/Repositories/samu-obs-lite/index.html) ve [app.js](file:///C:/Users/berke/Desktop/Okul/Repositories/samu-obs-lite/app.js) güncellendi:
  - Dönem seçici (`#semester-select`), ders sayısı rozeti ve yükleniyor durumu eklendi.
  - Her ders için kart bileşeni (`createCourseCard`) yazıldı: ders kodu, şube, ders adı, sonuç/geçme durumu, ortalama, harf notu rozeti ve sınav notları (`Vize`, `Final` vb.) güvenli DOM (`textContent`) ile basılıyor.
  - Giriş ve oturum kapatma (`sessionStorage` temizleme) akışı korundu.

**Durum:** Kart tabanlı not listesi arayüzü ve dönem geçişi doğrulandı; `04c1318` commit'i `origin/main` dalına pushlandı.

---

## Adım 7: Kategori Seçim Ekranı ve Yeni OBS Sayfalarının Eklenmesi

**Amaç:** Giriş sonrasında doğrudan not listesi açmak yerine ana kategori ekranı sunmak; buradan **Not Listesi** modülüne geçiş sağlamak ve **Alınan Dersler**, **Devamsızlık Durumu** gibi diğer OBS kategorilerini eklemek için menü/HTML keşfini kolaylaştırmak.

**Yapılanlar (İlk Parça — Kategori Merkezi):**
- [index.html](file:///C:/Users/berke/Desktop/Okul/Repositories/samu-obs-lite/index.html) ve [app.js](file:///C:/Users/berke/Desktop/Okul/Repositories/samu-obs-lite/app.js) güncellendi:
  - Giriş sonrasında `#category-hub` açılıyor; **Not Listesi** kartına tıklanınca `/oibs/std/not_listesi_op.aspx` yükleniyor ve `"← Kategoriler"` butonuyla ana kategori ekranına dönülebiliyor.
  - Diğer kategorilerin yol ve HTML yapısını kolayca alıp paylaşabilmek için kategori ekranının altına açılır/kapanır **"Yeni Sayfa Keşfet"** paneli eklendi.

**Durum:** Kategori merkezi doğrulandı; `3cceeb4` commit'i `origin/main` dalına pushlandı.

**Eklenen Modül — Alınan Dersler (`/oibs/std/ogr_alinan_dersler.aspx`):**
- [parser.js](file:///C:/Users/berke/Desktop/Okul/Repositories/samu-obs-lite/parser.js) içine `parseEnrolledCoursesHtml` eklendi (`code`, `name`, `branch`, `credit`, `akts`, `tu`, `instructor`, `program`, `grade` ve dönem özeti `totalCourses`, `totalCredits`, `totalAkts`, `gradedCourses`).
- [app.js](file:///C:/Users/berke/Desktop/Okul/Repositories/samu-obs-lite/app.js) içinde ortak kategori kayıt yapısı (`CATEGORIES`) ve ortak dönem değiştirme akışı kuruldu; [index.html](file:///C:/Users/berke/Desktop/Okul/Repositories/samu-obs-lite/index.html) kategori merkezine **Alınan Dersler** kartı eklendi.

**Durum:** Lokal commit için hazır; kullanıcının **Alınan Dersler** testi ve sıradaki kategorinin yol/HTML paylaşımı bekleniyor.
