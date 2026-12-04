# samu-obs-lite

Samsun Üniversitesi Öğrenci Bilgi Sistemi (OBS) verilerini tarayıcı tarafında çekip minimalist bir arayüzle sunan, veritabanı ve harici sunucu gerektirmeyen statik web uygulaması.

## Mimari

- **Frontend (`index.html`, `app.js`, `parser.js`):** GitHub Pages uyumlu statik HTML + Tailwind CSS + Vanilla ES6+ JavaScript. HTML ayrıştırma `DOMParser` ile tarayıcıda yapılır, oturum bilgileri yalnızca `sessionStorage` içinde geçici tutulur.
- **CORS Proxy (`worker/`):** İstekleri `obs.samsun.edu.tr` sunucusuna ileten durumsuz (stateless) Cloudflare Worker.

## Süreç Dokümantasyonu

Tüm geliştirme ve keşif adımları [docs/PROCESS.md](docs/PROCESS.md) dosyasında adım adım kayıt altına alınmaktadır.

> **Sorumluluk Reddi:** Bu proje Samsun Üniversitesi ile resmi bir bağı olmayan, bağımsız bir açık kaynak geliştirmesidir.
