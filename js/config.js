/**
 * Konfigurasi Frontend NaviSos (GAS-PRO-API + GitHub Pages)
 * ----------------------------------------------------------------------------
 * PENTING:
 * 1. Deploy gas-backend/Kode.gs sebagai Web App di script.google.com
 *    (Execute as: Me, Who has access: Anyone).
 * 2. Salin URL Web App (.../exec) lalu tempelkan pada GAS_URL di bawah ini
 *    sebelum melakukan git push ke GitHub Pages.
 */
window.NAVISOS_CONFIG = {
  GAS_URL: 'https://script.google.com/macros/s/AKfycbz5pdUWkGv7j6L72jrsTz1AE7zPnWcDySmKfmTUASixMw064SJ6QsnTuO46qSAw8Ydp/exec',
  STORAGE_PREFIX: 'navisos_pro_v2_',
  DEFAULT_CENTER: {
    lat: -3.32190,
    lng: 114.98765,
    zoom: 12
  },
  DEFAULT_BRAND: {
    APP_NAME: 'NaviSos',
    APP_SUBTITLE: 'Navigasi Sosial Kecamatan Mataraman',
    LOGO_URL: ''
  }
};
