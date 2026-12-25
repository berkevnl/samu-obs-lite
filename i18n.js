// Basit çeviri altyapısı. Anahtarlar Türkçe kaynak metinlerdir; İngilizce karşılık
// bulunmazsa Türkçe metin gösterilir. {değişken} biçimindeki yer tutucular desteklenir.
import { getPref, setPref } from "./prefs.js";

const EN = {
  "Samsun Üniversitesi OBS için açık kaynaklı, sade bir alternatif.": "An open-source, simple alternative to the Samsun University OBS portal.",
  "Koyu tema": "Dark theme",
  "Açık tema": "Light theme",
  "Çıkış Yap": "Log out",
  "Dil seçimi": "Language",
  "Üniversitenin resmî sitesi değildir.": "This is not the university's official website.",
  "Öğrenci Girişi": "Student sign-in",
  "OBS bilgilerinle giriş yap.": "Sign in with your OBS details.",
  "Şifren tarayıcıda saklanmaz. Bilgiler yalnızca OBS'ye iletilir, oturum sekme kapanınca silinir.": "Your password is not stored in the browser. Details are sent only to OBS, and the session ends when you close the tab.",
  "Öğrenci numarası": "Student number",
  "Şifre": "Password",
  "Güvenlik sorusu": "Security question",
  "Görseldeki iki sayının toplamını yaz.": "Type the sum of the two numbers in the image.",
  "Sonuç": "Answer",
  "Güvenlik sorusunu yenile": "Refresh the security question",
  "Yenile": "Refresh",
  "Giriş Yap": "Sign in",
  "Giriş yapılıyor...": "Signing in...",
  "OBS Güvenlik Sorusu": "OBS security question",
  "Profil fotoğrafınız": "Your profile photo",
  "Öğrenci": "Student",
  "AGNO": "GPA",
  "Kayıt tarihi": "Registration date",
  "Aktif dönem": "Current term",
  "{n}. sınıf": "Year {n}",
  "Yükleniyor…": "Loading…",
  "OBS verisi yok": "No OBS data",
  "Ders ve başarı": "Courses & grades",
  "Program ve takvim": "Schedule & calendar",
  "Bilgiler": "Information",
  "Not Listesi": "Grades",
  "Dönem notlarını ve harf notlarını gör.": "View term grades and letter grades.",
  "Alınan Dersler": "Enrolled courses",
  "Kayıtlı derslerini, kredi ve AKTS bilgilerini gör.": "See your enrolled courses, credits and ECTS.",
  "Devamsızlık Durumu": "Attendance",
  "Derslere katılımını ve devamsızlığını kontrol et.": "Check your attendance in each course.",
  "Ders Programım": "My timetable",
  "Haftalık derslerini gün ve saate göre gör.": "See your weekly classes by day and time.",
  "Bölüm Ders Programı": "Department timetable",
  "Program ve sınıf seçerek bölümün çizelgesine bak.": "Choose a program and year to view the department timetable.",
  "Sınav Takvimi": "Exam schedule",
  "Sınav günlerini, saatlerini ve derslikleri gör.": "See exam dates, times and rooms.",
  "Akademik Takvim": "Academic calendar",
  "Dönem başlangıçlarını ve önemli tarihleri gör.": "See term start dates and important dates.",
  "Duyurular": "Announcements",
  "Haberler": "News",
  "Tümünü gör": "View all",
  "samsun.edu.tr içeriği alınamadı.": "Could not load content from samsun.edu.tr.",
  "Bölümün OBS'den okunamadığı için sınav takvimi bulunamadı.": "The exam schedule could not be found because your department could not be read from OBS.",
  "Bölümün ({department}) internet sitesi tanımlı olmadığı için sınav takvimi bulunamadı.": "The exam schedule could not be found because no website is defined for your department ({department}).",
  "Sınıfın OBS'den okunamadığı için sınav takvimi bulunamadı.": "The exam schedule could not be found because your year could not be read from OBS.",
  "Bölümün sitesinde henüz sınav takvimi duyurulmadı.": "No exam schedule has been announced on your department's website yet.",
  "Duyuruyu bölüm sitesinde aç": "Open the announcement on the department site",
  "Sınav takvimini indir": "Download the exam schedule",
  "Duyuruda okunabilir bir sınav tablosu (Excel) bulunamadı. Duyuruyu bölüm sitesinden açabilirsin.": "No readable exam table (Excel) was found in the announcement. You can open it on the department site.",
  "Bu sınav takvimi alınamadı. Duyuruyu bölüm sitesinden açabilirsin.": "This exam schedule could not be loaded. You can open the announcement on the department site.",
  "Bu tabloda {n}. sınıf için sınav bulunamadı.": "No exams for year {n} were found in this table.",
  "{n} dk": "{n} min",
  "Tarih belirtilmemiş": "Date not specified",
  "Bugün": "Today",
  "Sınav": "Exam",
  "Ödev/Proje": "Assignment/Project",
  "Yarın": "Tomorrow",
  "{n} gün sonra": "in {n} days",
  "Geçti": "Past",
  "Tür": "Type",
  "Gözetmen": "Proctor",
  "Gösterilecek içerik bulunamadı.": "Nothing to show.",
  "Danışman Bilgileri": "Advisor details",
  "Akademik danışmanının adını ve bölümünü gör.": "See your academic advisor's name and department.",
  "Staj Bilgileri": "Internship info",
  "OBS’deki staj kaydını ve durumunu gör.": "See your internship record and status in OBS.",
  "Dönem:": "Term:",
  "Veriler yükleniyor...": "Loading data...",
  "Lütfen tüm alanları doldurun.": "Please fill in all fields.",
  "Giriş başarısız. Kullanıcı adı, şifre veya güvenlik kodunu kontrol edin.": "Sign-in failed. Check your student number, password or security answer.",
  "Giriş isteği sırasında hata oluştu.": "An error occurred during sign-in.",
  "Öğrenci numarası veya şifre geçersiz.": "Student number or password is incorrect.",
  "Güvenlik sorusu hatalı.": "Security answer is incorrect.",
  "Öğrenci Numarası": "Student number",
  "Oturum süresi doldu, lütfen tekrar giriş yapın.": "Your session expired. Please sign in again.",
  "OBS bağlantısı başlatılamadı.": "Could not connect to OBS.",
  "Güvenlik kodu yüklenemedi (HTTP {status}).": "Could not load the security question (HTTP {status}).",
  "OBS giriş sayfası alınamadı (HTTP {status}).": "Could not load the OBS sign-in page (HTTP {status}).",
  "{title} içeriği sayfada bulunamadı.": "No {title} content was found on the page.",
  "{title} yüklenirken hata oluştu: {msg}": "Error loading {title}: {msg}",
  "Bu dönem için not kaydı bulunamadı.": "No grade records for this term.",
  "Bu dönem için alınan ders bulunamadı.": "No enrolled courses for this term.",
  "Bu sayfada gösterilecek kayıt bulunamadı.": "No records to show on this page.",
  "OBS sayfasında görüntülenecek staj kaydı bulunmuyor.": "There is no internship record to show in OBS.",
  "Bu dönem için haftalık ders programı bulunamadı.": "No weekly timetable found for this term.",
  "Ders adı belirtilmemiş": "Course name not provided",
  "Ders yok": "No classes",
  "Henüz sınav notu girilmedi": "No exam grades entered yet",
  "Şube": "Section",
  "{n} ders": "{n} courses",
  "{n} ders, {m} gün": "{n} classes, {m} days",
  "{n} bilgi": "{n} details",
  "{n} kayıt": "{n} records",
  "Staj kaydı": "Internship record",
  "Ortalama": "Average",
  "Sınıf ort.": "Class avg.",
  "Sınıf ortalamalarının bir kısmı alınamadı.": "Some class averages could not be loaded.",
  "Toplam Ders": "Total courses",
  "Toplam Kredi": "Total credits",
  "Toplam AKTS": "Total ECTS",
  "Sonuçlanan": "Completed",
  "Kredi": "Credit",
  "AKTS": "ECTS",
  "Başlangıç": "Start",
  "Bitiş": "End",
  "Derslik": "Room",
  "Öğretim elemanı": "Instructor",
  "Ad Soyad": "Full name",
  "Fakülte": "Faculty",
  "Bölüm": "Department",
  "Program": "Program",
  "Telefon": "Phone",
  "E-posta": "Email",
  "Sınıf": "Year",
  "Sınav Tipi": "Exam type",
  "Vize": "Midterm",
  "Pazartesi": "Monday",
  "Salı": "Tuesday",
  "Çarşamba": "Wednesday",
  "Perşembe": "Thursday",
  "Cuma": "Friday",
  "Cumartesi": "Saturday",
  "Pazar": "Sunday",
  "Ders Programı": "Timetable",
  "Ana sayfa": "Home",
  "Hizmetler": "Services",
  "Transkript": "Transcript",
  "OBS’nin oluşturduğu transkript belgesini aç ve indir.": "Open and download the transcript generated by OBS.",
  "Belgeyi aç": "Open document",
  "İndir": "Download",
  "Transkript bağlantısı OBS menüsünde bulunamadı.": "The transcript link was not found in the OBS menu.",
  "OBS bölüm ders programını döndürmedi. Lütfen tekrar dene.": "OBS did not return the department timetable. Please try again.",
  "OBS transkript belgesi döndürmedi.": "OBS did not return a transcript document.",
};

const DICTIONARIES = { en: EN, tr: {} };

let lang = getPref("samu_lang", "tr") === "en" ? "en" : "tr";

export function getLang() {
  return lang;
}

export function t(key, vars) {
  let text = DICTIONARIES[lang][key] || key;
  if (vars) {
    for (const [name, value] of Object.entries(vars)) {
      text = text.replaceAll(`{${name}}`, String(value));
    }
  }
  return text;
}

export function setLang(next) {
  lang = next === "en" ? "en" : "tr";
  setPref("samu_lang", lang);
  document.documentElement.lang = lang;
}

// data-i18n: metin, data-i18n-placeholder / -title / -label: öznitelikler.
// Kaynak (Türkçe) metin ilk çağrıda saklanır, böylece dil değişince yeniden çevrilebilir.
export function applyStaticTranslations(root = document) {
  document.documentElement.lang = lang;
  for (const el of root.querySelectorAll("[data-i18n]")) {
    el.dataset.i18nSrc ??= el.textContent.trim();
    el.textContent = t(el.dataset.i18nSrc);
  }
  const attributeMap = [
    ["data-i18n-placeholder", "placeholder"],
    ["data-i18n-title", "title"],
    ["data-i18n-label", "aria-label"],
  ];
  for (const [attr, prop] of attributeMap) {
    for (const el of root.querySelectorAll(`[${attr}]`)) {
      el.setAttribute(prop, t(el.getAttribute(attr)));
    }
  }
}
