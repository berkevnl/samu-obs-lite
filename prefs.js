// Kullanıcı tercihleri (tema, dil) çerezde tutulur. Oturum kapatılınca silinmez;
// OBS oturum bilgileri ise yalnızca sessionStorage'da yaşar.
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

export function getPref(name, fallback) {
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : fallback;
}

export function setPref(name, value) {
  document.cookie = `${name}=${encodeURIComponent(value)}; max-age=${ONE_YEAR_SECONDS}; path=/; SameSite=Lax`;
}
