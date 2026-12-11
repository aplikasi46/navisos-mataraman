/**
 * ============================================================================
 * NaviSos (Navigasi Sosial) — Frontend SPA Controller (GAS-PRO-API)
 * ============================================================================
 * - Zero iframe, Zero google.script.run.
 * - Pure fetch() REST JSON ke Google Apps Script (text/plain;charset=utf-8).
 * - Zero-Latency Optimistic UI + localStorage cache (dengan in-memory fallback).
 * - Isolasi ketat ADMIN_DESA & Privasi mutlak NIK.
 * ============================================================================
 */
(function () {
  'use strict';

  const CFG = window.NAVISOS_CONFIG || {};
  const STORE_PREFIX = CFG.STORAGE_PREFIX || 'navisos_pro_v2_';
  const PAGE_SIZE = 10;

  const KELOMPOK_ORDER = [
    'Kelompok Anak',
    'Kelompok Lanjut Usia & Disabilitas',
    'Kelompok Ketunaan Sosial & Penyimpangan Perilaku',
    'Kelompok Kerentanan Sosial, Keluarga & Bencana'
  ];

  // Safe Storage (localStorage + in-memory fallback)
  const memStore = {};
  function storeGet(key) {
    try {
      const val = window.localStorage.getItem(STORE_PREFIX + key);
      return val !== null ? val : (memStore[key] || null);
    } catch (_) {
      return memStore[key] || null;
    }
  }
  function storeSet(key, val) {
    memStore[key] = val;
    try { window.localStorage.setItem(STORE_PREFIX + key, val); } catch (_) {}
  }
  function storeRemove(key) {
    delete memStore[key];
    try { window.localStorage.removeItem(STORE_PREFIX + key); } catch (_) {}
  }

  const KANTOR_KEC_COORDS = { lat: -3.32417864, lng: 114.96950095 };

  // Application State
  const AppState = {
    token: null,
    user: null,
    config: { ...(CFG.DEFAULT_BRAND || {}), KECAMATAN_LAT: KANTOR_KEC_COORDS.lat, KECAMATAN_LNG: KANTOR_KEC_COORDS.lng },
    desa: [],
    referensi: [],
    ppks: [],
    logs: [],
    users: [],
    currentSection: 'dashboard',
    dataPage: 1,
    masterTab: 'DESA',
    isMapFullscreen: false,
    mapPrefs: {
      main: { layer: 'osm', hideSymbols: false },
      picker: { layer: 'osm', hideSymbols: false }
    },
    pendingPhotoBase64: '',
    pendingPhotoRemoved: false,
    pendingLoginImgBase64: '',
    pendingPdfDoc: null,
    pendingPdfName: 'Laporan_NaviSos.pdf',
    confirmCallback: null,
    docEngine: {
      loaded: false,
      tab: 'BUAT',
      templates: [],
      pejabat: [],
      dokumen: []
    }
  };

  // Map & Chart Handles
  let mainMap = null;
  let mainCluster = null;
  let mainTileLayer = null;
  let mainAnchorMarker = null;
  let pickerMap = null;
  let pickerTileLayer = null;
  let pickerMarker = null;
  let pickerAccuracyCircle = null;
  let gpsWatchId = null;
  let charts = { donut: null, bar: null, area: null };

  // ==========================================================================
  // INITIALIZATION
  // ==========================================================================
  document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    bindEvents();
    refreshIcons();
    restoreSessionOrLoadPublic();
  });

  function refreshIcons() {
    if (window.lucide && typeof window.lucide.createIcons === 'function') {
      window.lucide.createIcons();
    }
  }

  function isGasConfigured() {
    return Boolean(
      CFG.GAS_URL &&
      CFG.GAS_URL.indexOf('PASTE_URL') === -1 &&
      CFG.GAS_URL.startsWith('https://')
    );
  }

  function saveBootstrapCache(payload) {
    if (!payload) return;
    if (payload.user) {
      storeSet('user', JSON.stringify(payload.user));
      if (payload.user.role) storeSet('userRole', payload.user.role);
    }
    const raw = JSON.stringify(payload);
    memStore.bootstrap = raw;
    try {
      window.localStorage.setItem(STORE_PREFIX + 'bootstrap', raw);
    } catch (_) {
      // Fallback ringan bila LOGIN_IMAGE_URL base64 melebihi kuota localStorage
      try {
        const slim = {
          ...payload,
          config: payload.config ? { ...payload.config, LOGIN_IMAGE_URL: '' } : undefined
        };
        window.localStorage.setItem(STORE_PREFIX + 'bootstrap', JSON.stringify(slim));
      } catch (__) {}
    }
  }

  async function restoreSessionOrLoadPublic() {
    const cachedPublic = storeGet('publicConfig');
    if (cachedPublic) {
      try {
        AppState.config = { ...AppState.config, ...JSON.parse(cachedPublic) };
        applyBranding();
      } catch (_) {}
    }

    const savedToken = storeGet('token');
    const savedBundle = storeGet('bootstrap');
    const savedUser = storeGet('user');
    const savedSection = storeGet('activeSection') || 'dashboard';

    if (savedToken && savedBundle) {
      try {
        const parsed = JSON.parse(savedBundle);
        AppState.token = savedToken;
        hydrateState(parsed);
        showAppShell();
        renderAll();
        navigateTo(savedSection, true);
        // Refresh diam-diam di latar belakang tanpa mengembalikan ke Login/Dashboard
        if (isGasConfigured()) {
          syncFromServer(true);
        }
        return;
      } catch (_) {
        clearSession();
      }
    } else if (savedToken) {
      // Token tersimpan namun bundle cache kosong: tetap tahan di halaman aplikasi (tanpa kedip Login)
      AppState.token = savedToken;
      if (savedUser) {
        try { AppState.user = JSON.parse(savedUser); } catch (_) {}
      }
      showAppShell();
      navigateTo(savedSection);
      if (isGasConfigured()) {
        await syncFromServer(true);
        if (AppState.token) {
          navigateTo(savedSection);
        }
      }
      return;
    }

    showLoginScreen();
    if (isGasConfigured()) {
      await refreshPublicConfigQuietly();
    }
  }

  async function refreshPublicConfigQuietly() {
    if (!isGasConfigured()) return;
    try {
      const res = await apiGet('getPublicConfig', { _ts: Date.now() });
      if (res && res.success && res.config) {
        if (res.config.LOGIN_IMAGE_URL === undefined && AppState.config.LOGIN_IMAGE_URL) {
          res.config.LOGIN_IMAGE_URL = AppState.config.LOGIN_IMAGE_URL;
        }
        AppState.config = { ...AppState.config, ...res.config };
        cachePublicConfig();
        applyBranding();
      }
    } catch (_) {}
  }

  // ==========================================================================
  // THEME ENGINE (Light & Dark Mode)
  // ==========================================================================
  function initTheme() {
    const saved = storeGet('theme') || 'light';
    applyTheme(saved);
  }

  function toggleTheme() {
    const current = document.documentElement.getAttribute('data-theme') || 'light';
    const next = current === 'dark' ? 'light' : 'dark';
    applyTheme(next);
    storeSet('theme', next);
    if (AppState.user) {
      renderCharts();
      ['main', 'picker'].forEach((t) => {
        if (AppState.mapPrefs[t].hideSymbols) applyMapTiles(t);
      });
    }
  }

  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.setAttribute('data-bs-theme', theme);
    const iconName = theme === 'dark' ? 'sun' : 'moon';
    ['#theme-toggle', '#login-theme-toggle', '#mobile-btn-theme'].forEach((sel) => {
      const btn = document.querySelector(sel);
      if (btn) {
        btn.innerHTML = `<i data-lucide="${iconName}" style="width:17px;height:17px;"></i>`;
      }
    });
    refreshIcons();
  }

  // ==========================================================================
  // REST API CLIENT (GAS-PRO-API: text/plain;charset=utf-8 anti-CORS)
  // ==========================================================================
  async function apiGet(action, params = {}) {
    if (!isGasConfigured()) {
      throw new Error('GAS_URL pada js/config.js belum diisi URL Web App Google Apps Script.');
    }
    const qs = new URLSearchParams({ action, ...params }).toString();
    const res = await fetch(`${CFG.GAS_URL}?${qs}`, { method: 'GET' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  async function apiPost(action, data = {}) {
    if (!isGasConfigured()) {
      throw new Error('GAS_URL di js/config.js belum diisi. Deploy Kode.gs terlebih dahulu.');
    }
    const res = await fetch(CFG.GAS_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action,
        token: AppState.token || '',
        data
      })
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    if (json && json.code === 'UNAUTHORIZED') {
      handleForceLogout(json.message || 'Sesi berakhir. Silakan login kembali.');
      throw new Error(json.message);
    }
    return json;
  }

  function setSyncIndicator(syncing) {
    const textEl = document.getElementById('sync-status-text');
    const pillEl = document.getElementById('sync-status-pill');
    if (!textEl || !pillEl) return;
    if (syncing) {
      textEl.textContent = 'Menyinkronkan...';
      pillEl.className = 'pill-badge pill-violet hide-mobile';
    } else {
      textEl.textContent = 'Tersinkron';
      pillEl.className = 'pill-badge pill-mint hide-mobile';
    }
  }

  async function syncFromServer(silent = false) {
    if (!AppState.token) return;
    setSyncIndicator(true);
    try {
      const res = await apiPost('bootstrap');
      if (!res.success) throw new Error(res.message);
      hydrateState(res);
      saveBootstrapCache(res);
      applyRoleGuards();
      renderAll();
      if (AppState.currentSection === 'peta' && mainMap) {
        renderMainMapMarkers();
      }
      if (!silent) showToast('Data berhasil disinkronkan dari server.', 'success');
    } catch (err) {
      if (!silent) showToast(err.message || 'Gagal menyinkronkan data.', 'error');
    } finally {
      setSyncIndicator(false);
    }
  }

  function hydrateState(payload) {
    if (payload.user) AppState.user = payload.user;
    if (payload.config) AppState.config = { ...AppState.config, ...payload.config };
    if (Array.isArray(payload.desa)) AppState.desa = payload.desa;
    if (Array.isArray(payload.referensi)) AppState.referensi = payload.referensi;
    if (Array.isArray(payload.ppks)) AppState.ppks = payload.ppks;
    if (Array.isArray(payload.logs)) AppState.logs = payload.logs;
    if (Array.isArray(payload.users)) AppState.users = payload.users;
  }

  // ==========================================================================
  // EVENT BINDINGS
  // ==========================================================================
  function bindEvents() {
    // Theme toggles
    document.getElementById('login-theme-toggle').addEventListener('click', toggleTheme);
    document.getElementById('theme-toggle').addEventListener('click', toggleTheme);
    document.getElementById('mobile-btn-theme').addEventListener('click', () => {
      toggleTheme();
      closeMobileDrawer();
    });

    // Login password eye toggle
    document.getElementById('toggle-login-password').addEventListener('click', () => {
      const pwd = document.getElementById('login-password');
      const icon = document.querySelector('#toggle-login-password i');
      const isHidden = pwd.type === 'password';
      pwd.type = isHidden ? 'text' : 'password';
      if (icon) icon.setAttribute('data-lucide', isHidden ? 'eye-off' : 'eye');
      refreshIcons();
    });

    // Login Submit
    document.getElementById('login-form').addEventListener('submit', handleLoginSubmit);

    // Logout buttons
    document.getElementById('sidebar-btn-logout').addEventListener('click', handleLogout);
    document.getElementById('mobile-btn-logout').addEventListener('click', handleLogout);

    // SPA Navigation buttons
    document.querySelectorAll('[data-nav]').forEach((el) => {
      el.addEventListener('click', () => {
        const target = el.getAttribute('data-nav');
        if (target === 'input') resetPPKSForm();
        navigateTo(target);
        closeMobileDrawer();
      });
    });

    // Mobile drawer
    document.getElementById('btn-mobile-more').addEventListener('click', openMobileDrawer);
    document.getElementById('btn-close-drawer').addEventListener('click', closeMobileDrawer);
    document.getElementById('mobile-drawer').addEventListener('click', (e) => {
      if (e.target.id === 'mobile-drawer') closeMobileDrawer();
    });

    // Refresh sync
    document.getElementById('btn-refresh-sync').addEventListener('click', () => syncFromServer(false));

    // Global Search -> jumps to Data PPKS or filters live
    const globalSearch = document.getElementById('global-search');
    globalSearch.addEventListener('input', (e) => {
      const dataSearch = document.getElementById('data-search');
      if (dataSearch) dataSearch.value = e.target.value;
      AppState.dataPage = 1;
      if (AppState.currentSection === 'data') renderDataTable();
    });
    globalSearch.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && AppState.currentSection !== 'data') {
        navigateTo('data');
      }
    });

    // Data PPKS filters & add
    ['data-search', 'data-filter-desa', 'data-filter-jenis', 'data-filter-bantuan'].forEach((id) => {
      document.getElementById(id).addEventListener('input', () => {
        AppState.dataPage = 1;
        renderDataTable();
      });
    });
    document.getElementById('data-filter-kelompok').addEventListener('change', () => {
      populateFilterJenisDropdown('data-filter-kelompok', 'data-filter-jenis', 'Semua 26 Jenis');
      AppState.dataPage = 1;
      renderDataTable();
    });
    document.getElementById('btn-add-ppks').addEventListener('click', () => {
      resetPPKSForm();
      navigateTo('input');
    });
    document.getElementById('btn-dash-add').addEventListener('click', () => {
      resetPPKSForm();
      navigateTo('input');
    });
    document.getElementById('btn-map-add').addEventListener('click', () => {
      resetPPKSForm();
      navigateTo('input');
    });
    document.getElementById('btn-empty-add').addEventListener('click', () => {
      resetPPKSForm();
      navigateTo('input');
    });

    // Filter Rincian PPKS Wilayah pada Dashboard
    document.getElementById('dash-rekap-filter')?.addEventListener('change', () => {
      renderDashWilayahRekap(false);
    });

    // Unified Map Controls (Peta Sebaran, Input Picker)
    document.querySelectorAll('[data-map-target][data-map-ctrl]').forEach((btn) => {
      btn.addEventListener('click', () => {
        handleMapControl(btn.getAttribute('data-map-target'), btn.getAttribute('data-map-ctrl'));
      });
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && AppState.isMapFullscreen) {
        setMainMapFullscreen(false);
      }
    });

    document.getElementById('map-select-desa').addEventListener('change', (e) => {
      const desaName = e.target.value;
      updateMainAnchorMarker(desaName, Boolean(desaName));
      if (desaName) flyMapToDesa(desaName);
      else flyMapToKecamatan();
      renderMainMapMarkers();
    });
    document.getElementById('map-filter-kelompok').addEventListener('change', () => {
      populateFilterJenisDropdown('map-filter-kelompok', 'map-filter-jenis', 'Semua Jenis PPKS');
      renderMainMapMarkers();
    });
    document.getElementById('map-filter-jenis').addEventListener('change', renderMainMapMarkers);
    document.getElementById('map-filter-bantuan').addEventListener('change', renderMainMapMarkers);
    document.getElementById('btn-map-reset').addEventListener('click', () => {
      if (AppState.user && AppState.user.role === 'ADMIN_DESA') {
        updateMainAnchorMarker(AppState.user.desaBinaan);
        flyMapToDesa(AppState.user.desaBinaan);
      } else {
        document.getElementById('map-select-desa').value = '';
        updateMainAnchorMarker('');
        flyMapToKecamatan();
      }
      document.getElementById('map-filter-kelompok').value = '';
      populateFilterJenisDropdown('map-filter-kelompok', 'map-filter-jenis', 'Semua Jenis PPKS');
      document.getElementById('map-filter-jenis').value = '';
      document.getElementById('map-filter-bantuan').value = '';
      renderMainMapMarkers();
    });

    // Input PPKS Form events
    document.getElementById('inp-kelompok').addEventListener('change', populateJenisDropdown);
    document.getElementById('btn-get-gps').addEventListener('click', handleGetCurrentGPS);
    document.getElementById('btn-calibrate-gps').addEventListener('click', handleCalibrateGPS);
    document.getElementById('inp-lat').addEventListener('change', syncMarkerFromInputs);
    document.getElementById('inp-lng').addEventListener('change', syncMarkerFromInputs);
    document.getElementById('btn-reset-form').addEventListener('click', resetPPKSForm);
    document.getElementById('ppks-form').addEventListener('submit', handlePPKSSubmit);

    // Photo dropzone & compression
    const dropzone = document.getElementById('photo-dropzone');
    const fileInput = document.getElementById('inp-foto-file');
    dropzone.addEventListener('click', () => fileInput.click());
    dropzone.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
    });
    dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.style.borderColor = 'var(--primary)'; });
    dropzone.addEventListener('dragleave', () => { dropzone.style.borderColor = ''; });
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.style.borderColor = '';
      if (e.dataTransfer.files && e.dataTransfer.files[0]) processPhotoFile(e.dataTransfer.files[0]);
    });
    fileInput.addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) processPhotoFile(e.target.files[0]);
    });
    document.getElementById('btn-remove-photo').addEventListener('click', clearPhotoPreview);

    // Master Referensi
    document.querySelectorAll('[data-master-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-master-tab]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        AppState.masterTab = btn.getAttribute('data-master-tab');
        renderMasterTable();
      });
    });
    document.getElementById('master-search').addEventListener('input', renderMasterTable);
    document.getElementById('btn-add-master').addEventListener('click', () => openMasterModal());
    document.getElementById('master-form').addEventListener('submit', handleMasterSubmit);

    // Log Aktivitas
    document.getElementById('log-filter-aksi').addEventListener('change', renderLogTable);
    document.getElementById('log-filter-desa').addEventListener('change', renderLogTable);
    document.getElementById('btn-log-reset').addEventListener('click', () => {
      document.getElementById('log-filter-aksi').value = '';
      if (AppState.user && AppState.user.role === 'ADMIN_KECAMATAN') {
        document.getElementById('log-filter-desa').value = '';
      }
      renderLogTable();
    });

    // Pengaturan (Admin Kecamatan Only)
    document.getElementById('config-form').addEventListener('submit', handleConfigSubmit);
    document.getElementById('btn-cfg-pick-login-img').addEventListener('click', () => {
      document.getElementById('cfg-login-img-file').click();
    });
    document.getElementById('cfg-login-img-file').addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) processLoginImageFile(e.target.files[0]);
    });
    document.getElementById('btn-cfg-clear-login-img').addEventListener('click', () => {
      AppState.pendingLoginImgBase64 = '';
      document.getElementById('cfg-login-img-file').value = '';
      document.getElementById('cfg-login-img-url').value = '';
      updateCfgLoginImgPreview('');
      showToast('Gambar dikembalikan ke default. Klik Simpan Konfigurasi untuk menerapkan.', 'info');
    });
    document.getElementById('cfg-login-img-url').addEventListener('input', (e) => {
      AppState.pendingLoginImgBase64 = '';
      updateCfgLoginImgPreview(e.target.value.trim());
    });
    document.getElementById('btn-add-user').addEventListener('click', () => openUserModal());
    document.getElementById('usr-role').addEventListener('change', (e) => {
      const roleVal = e.target.value;
      const noDesa = roleVal === 'ADMIN_KECAMATAN' || roleVal === 'TAMU';
      document.getElementById('wrap-usr-desa').classList.toggle('hidden', noDesa);
      document.getElementById('wrap-usr-coords').classList.toggle('hidden', roleVal === 'ADMIN_DESA');
      if (roleVal !== 'ADMIN_DESA' && !document.getElementById('usr-id').value) {
        fillDefaultUserModalCoords();
      }
    });
    document.getElementById('btn-usr-autofill-coords').addEventListener('click', () => {
      fillDefaultUserModalCoords();
      showToast('Koordinat default Kantor Kecamatan berhasil diisi.', 'info');
    });
    document.getElementById('user-form').addEventListener('submit', handleUserSubmit);

    // GAS Doc Engine Events
    document.querySelectorAll('[data-doc-tab]').forEach((btn) => {
      btn.addEventListener('click', () => switchDocEngineTab(btn.getAttribute('data-doc-tab')));
    });
    document.getElementById('btn-doc-refresh').addEventListener('click', () => loadDocEngine(true));
    document.getElementById('doc-select-wilayah').addEventListener('change', () => {
      renderDocWilayahSummary();
      renderDocSignerSlots();
    });
    document.getElementById('doc-select-kelompok')?.addEventListener('change', () => {
      populateFilterJenisDropdown('doc-select-kelompok', 'doc-select-jenis', 'Semua 26 Jenis PPKS');
      renderDocWilayahSummary();
    });
    document.getElementById('doc-select-jenis')?.addEventListener('change', renderDocWilayahSummary);
    document.getElementById('doc-select-template').addEventListener('change', () => {
      renderDocDynamicForm();
      renderDocSignerSlots();
    });
    document.getElementById('btn-doc-reset-form').addEventListener('click', resetDocGenerateForm);
    document.getElementById('btn-doc-save-draft').addEventListener('click', () => handleDocSaveOrPublish(false));
    document.getElementById('doc-generate-form').addEventListener('submit', (e) => {
      e.preventDefault();
      handleDocSaveOrPublish(true);
    });
    document.getElementById('doc-filter-status').addEventListener('change', renderDocArsipTable);
    document.getElementById('doc-search').addEventListener('input', renderDocArsipTable);
    document.getElementById('btn-de-create-starter').addEventListener('click', handleDeCreateStarterTemplates);
    document.getElementById('btn-de-add-template').addEventListener('click', () => openDeTemplateModal());
    document.getElementById('de-tpl-cakupan').addEventListener('change', (e) => {
      document.getElementById('wrap-de-tpl-desa').classList.toggle('hidden', e.target.value !== 'DESA');
    });
    document.getElementById('de-template-form').addEventListener('submit', handleDeTemplateSubmit);
    document.getElementById('btn-de-add-pejabat').addEventListener('click', () => openDePejabatModal());
    document.getElementById('de-pj-cakupan').addEventListener('change', (e) => {
      document.getElementById('wrap-de-pj-desa').classList.toggle('hidden', e.target.value !== 'DESA');
    });
    document.getElementById('de-pejabat-form').addEventListener('submit', handleDePejabatSubmit);
    document.getElementById('de-sign-slot').addEventListener('change', updateDeSignSlotInfo);
    document.getElementById('de-sign-form').addEventListener('submit', handleDeSignSubmit);

    document.querySelectorAll('[data-copy-target]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const el = document.getElementById(btn.getAttribute('data-copy-target'));
        if (el && navigator.clipboard) {
          navigator.clipboard.writeText(el.textContent.trim());
          showToast('ID berhasil disalin ke clipboard.', 'success');
        }
      });
    });

    // Modal close buttons & PDF download
    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')));
    });
    document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal(backdrop.id);
      });
    });
    document.getElementById('btn-download-pdf-confirm').addEventListener('click', () => {
      if (AppState.pendingPdfDoc) {
        AppState.pendingPdfDoc.save(AppState.pendingPdfName);
        showToast('File PDF berhasil diunduh.', 'success');
      }
    });
    document.getElementById('btn-confirm-yes').addEventListener('click', () => {
      const cb = AppState.confirmCallback;
      closeModal('modal-confirm');
      if (typeof cb === 'function') cb();
    });

    // Delegated clicks inside Leaflet popups (Detail Warga & Foto Kondisi)
    document.addEventListener('click', (e) => {
      const detailBtn = e.target.closest('[data-popup-detail]');
      if (detailBtn) {
        openDetailModal(detailBtn.getAttribute('data-popup-detail'));
        return;
      }
      const photoBtn = e.target.closest('[data-popup-photo]');
      if (photoBtn) {
        openPhotoPreviewModal(
          photoBtn.getAttribute('data-popup-photo'),
          photoBtn.getAttribute('data-popup-name') || 'Warga PPKS'
        );
      }
    });
  }

  // ==========================================================================
  // AUTHENTICATION & RBAC
  // ==========================================================================
  async function handleLoginSubmit(e) {
    e.preventDefault();
    const unameEl = document.getElementById('login-username');
    const pwdEl = document.getElementById('login-password');
    const errU = document.getElementById('err-login-username');
    const errP = document.getElementById('err-login-password');

    errU.classList.remove('visible');
    errP.classList.remove('visible');
    unameEl.classList.remove('is-invalid');
    pwdEl.classList.remove('is-invalid');

    const username = unameEl.value.trim();
    const password = pwdEl.value;
    let hasErr = false;
    if (!username) {
      errU.textContent = 'Username wajib diisi.';
      errU.classList.add('visible');
      unameEl.classList.add('is-invalid');
      hasErr = true;
    }
    if (!password) {
      errP.textContent = 'Kata sandi wajib diisi.';
      errP.classList.add('visible');
      pwdEl.classList.add('is-invalid');
      hasErr = true;
    }
    if (hasErr) return;

    const btn = document.getElementById('btn-login-submit');
    btn.disabled = true;
    btn.innerHTML = '<span>Memverifikasi...</span>';

    try {
      const res = await apiPost('login', { username, password });
      if (!res.success) {
        throw new Error(res.message || 'Login gagal.');
      }
      AppState.token = res.token;
      hydrateState(res);
      storeSet('token', res.token);
      saveBootstrapCache(res);

      showAppShell();
      navigateTo('dashboard');
      renderAll();
      showToast(`Selamat datang, ${AppState.user.namaPetugas}!`, 'success');
    } catch (err) {
      showToast(err.message || 'Gagal terhubung ke server.', 'error');
    } finally {
      btn.disabled = false;
      btn.innerHTML = '<span>LOGIN</span>';
    }
  }

  async function handleLogout() {
    if (AppState.token && isGasConfigured()) {
      apiPost('logout').catch(() => {});
    }
    clearSession();
    showLoginScreen();
    showToast('Anda telah keluar dari sistem.', 'info');
  }

  function handleForceLogout(msg) {
    clearSession();
    showLoginScreen();
    showToast(msg, 'warning');
  }

  function clearSession() {
    AppState.token = null;
    AppState.user = null;
    AppState.ppks = [];
    AppState.logs = [];
    AppState.users = [];
    AppState.docEngine = { loaded: false, tab: 'BUAT', templates: [], pejabat: [], dokumen: [] };
    storeRemove('token');
    storeRemove('bootstrap');
    storeRemove('user');
    storeRemove('userRole');
    storeRemove('activeSection');
    document.documentElement.classList.remove('is-boot-restoring');
    document.documentElement.removeAttribute('data-boot-section');
    document.documentElement.removeAttribute('data-boot-role');
  }

  function showAppShell() {
    document.getElementById('view-login').classList.add('hidden');
    document.getElementById('view-app').classList.remove('hidden');
    applyRoleGuards();
  }

  function showLoginScreen() {
    document.documentElement.classList.remove('is-boot-restoring');
    document.documentElement.removeAttribute('data-boot-section');
    document.documentElement.removeAttribute('data-boot-role');
    document.getElementById('view-app').classList.add('hidden');
    document.getElementById('view-login').classList.remove('hidden');
    document.getElementById('login-password').value = '';
    applyBranding();
    refreshPublicConfigQuietly();
  }

  function applyRoleGuards() {
    if (!AppState.user) return;
    const role = AppState.user.role;
    const isKecamatan = role === 'ADMIN_KECAMATAN';
    const isTamu = role === 'TAMU';
    const isDesa = role === 'ADMIN_DESA';

    // Hapus / sembunyikan total seluruh menu & elemen Pengaturan untuk non-ADMIN_KECAMATAN
    document.querySelectorAll('[data-kecamatan-only="true"]').forEach((el) => {
      el.classList.toggle('hidden', !isKecamatan);
    });

    // Sembunyikan seluruh menu & tombol tulis/ekspor/tabel bagi akun TAMU
    document.querySelectorAll('[data-no-tamu="true"]').forEach((el) => {
      el.classList.toggle('hidden', isTamu);
    });

    const mobileNav = document.getElementById('mobile-bottom-nav');
    if (mobileNav) mobileNav.classList.toggle('is-tamu', isTamu);

    // Profil & Scope Badges
    const initials = (AppState.user.namaPetugas || 'NV')
      .split(' ')
      .slice(0, 2)
      .map((s) => s[0] || '')
      .join('')
      .toUpperCase();

    document.getElementById('sidebar-avatar').textContent = initials;
    document.getElementById('topbar-avatar-btn').textContent = initials;
    document.getElementById('sidebar-user-name').textContent = AppState.user.namaPetugas;
    document.getElementById('sidebar-user-role').textContent = isTamu
      ? 'Akun Tamu (Lihat Saja)'
      : (isDesa ? `Desa ${AppState.user.desaBinaan}` : 'Kecamatan Mataraman');

    const topScope = document.getElementById('topbar-scope-pill');
    topScope.textContent = isTamu
      ? 'Mode Tamu • Lihat Saja'
      : (isDesa ? `Desa ${AppState.user.desaBinaan}` : 'Kecamatan Mataraman • 15 Desa');

    // Topbar avatar hanya mengarah ke Pengaturan untuk ADMIN_KECAMATAN
    const topAvatarBtn = document.getElementById('topbar-avatar-btn');
    topAvatarBtn.onclick = isKecamatan ? () => navigateTo('pengaturan') : null;
    topAvatarBtn.style.cursor = isKecamatan ? 'pointer' : 'default';

    // Update scope labels
    const scopeText = isDesa ? `Desa ${AppState.user.desaBinaan}` : 'Kecamatan Mataraman';
    document.getElementById('data-eyebrow-scope').textContent = scopeText;
    document.getElementById('master-eyebrow-scope').textContent = scopeText;
    const docScopeEl = document.getElementById('doc-eyebrow-scope');
    if (docScopeEl) docScopeEl.textContent = scopeText;
    document.getElementById('data-stat-scope').textContent = isDesa ? AppState.user.desaBinaan : `${AppState.desa.length || 15} Desa`;
    document.getElementById('dash-scope-subtitle').textContent = isTamu
      ? 'Mode Tamu (Hanya Lihat) — Ringkasan data PPKS Kecamatan Mataraman'
      : (isDesa
        ? `Ringkasan data PPKS wilayah Desa ${AppState.user.desaBinaan}`
        : 'Ringkasan data PPKS wilayah Kecamatan Mataraman (15 Desa)');
    document.getElementById('peta-scope-subtitle').textContent = isDesa
      ? `Peta sebaran & navigasi rute lokasi warga PPKS Desa ${AppState.user.desaBinaan}`
      : 'Filter cakupan Per Desa atau Se-Kecamatan Mataraman, 26 Jenis PPKS, dan Program Bantuan';

    const selectedMapDesa = document.getElementById('map-select-desa')?.value || '';
    updatePetaAnchorLegend(selectedMapDesa);
  }

  // ==========================================================================
  // SPA ROUTER (0 ms)
  // ==========================================================================
  function navigateTo(section, skipDashRender = false) {
    if (AppState.user && AppState.user.role === 'TAMU' && section !== 'dashboard' && section !== 'peta') {
      showToast('Akun Tamu hanya diperbolehkan melihat Dashboard dan Peta Sebaran.', 'warning');
      section = 'dashboard';
    }
    if (section === 'pengaturan' && AppState.user && AppState.user.role !== 'ADMIN_KECAMATAN') {
      showToast('Akses ditolak: menu Pengaturan khusus Admin Kecamatan.', 'warning');
      section = 'dashboard';
    }

    if (AppState.currentSection === 'input' && section !== 'input' && gpsWatchId !== null) {
      navigator.geolocation.clearWatch(gpsWatchId);
      gpsWatchId = null;
    }
    if (AppState.currentSection === 'peta' && section !== 'peta' && AppState.isMapFullscreen) {
      setMainMapFullscreen(false);
    }

    AppState.currentSection = section;
    storeSet('activeSection', section);
    document.documentElement.setAttribute('data-boot-section', section);

    document.querySelectorAll('.spa-section').forEach((s) => s.classList.remove('active'));
    const targetSec = document.getElementById('section-' + section);
    if (targetSec) {
      if (section === 'dashboard') {
        void targetSec.offsetWidth;
      }
      targetSec.classList.add('active');
    }

    document.querySelectorAll('.sidebar .nav-link, .mobile-bottom-nav .mobile-nav-item').forEach((el) => {
      el.classList.toggle('active', el.getAttribute('data-nav') === section);
    });
    document.documentElement.classList.remove('is-boot-restoring');

    if (section === 'dashboard' && AppState.user && !skipDashRender) {
      renderDashboard();
    } else if (section === 'peta') {
      requestAnimationFrame(() => initOrRefreshMainMap());
      setTimeout(() => { if (mainMap) mainMap.invalidateSize(false); }, 180);
    } else if (section === 'input') {
      requestAnimationFrame(() => initOrRefreshPickerMap());
      setTimeout(() => { if (pickerMap) pickerMap.invalidateSize(false); }, 180);
    } else if (section === 'data') {
      renderDataTable();
    } else if (section === 'master') {
      renderMasterTable();
    } else if (section === 'dokumen') {
      loadDocEngine(false);
    } else if (section === 'log') {
      renderLogTable();
    } else if (section === 'pengaturan') {
      renderSettingsView();
    }
  }

  // ==========================================================================
  // RENDER ALL
  // ==========================================================================
  function renderAll() {
    applyBranding();
    populateAllDropdowns();
    renderDashboard();
    renderDataTable();
    renderMasterTable();
    renderLogTable();
    if (AppState.user && AppState.user.role === 'ADMIN_KECAMATAN') {
      renderSettingsView();
    }
    refreshIcons();
  }

  function extractDriveFileId(url) {
    const s = String(url || '').trim();
    if (!s || s.startsWith('data:')) return '';
    let m = s.match(/drive\.google\.com\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (m) return m[1];
    m = s.match(/lh3\.googleusercontent\.com\/d\/([a-zA-Z0-9_-]+)/);
    if (m) return m[1];
    m = s.match(/drive\.google\.com\/(?:thumbnail|uc|open)\?[^#]*\bid=([a-zA-Z0-9_-]+)/);
    if (m) return m[1];
    return '';
  }

  function getDriveImageCandidates(url) {
    const s = String(url || '').trim();
    if (!s) return [];
    const fileId = extractDriveFileId(s);
    if (!fileId) return [s];
    const list = [
      `https://lh3.googleusercontent.com/d/${fileId}=w1600`,
      `https://drive.google.com/thumbnail?id=${fileId}&sz=w1600`,
      `https://drive.google.com/uc?export=view&id=${fileId}`
    ];
    if (!list.includes(s)) list.push(s);
    return list;
  }

  function bindImgWithFallback(imgEl, url, onSuccess, onAllFailed) {
    if (!imgEl) return;
    const candidates = getDriveImageCandidates(url);
    if (!candidates.length) {
      imgEl.onload = null;
      imgEl.onerror = null;
      imgEl.removeAttribute('src');
      if (onAllFailed) onAllFailed();
      return;
    }
    let idx = 0;
    imgEl.onload = () => {
      if (onSuccess) onSuccess();
    };
    imgEl.onerror = () => {
      idx += 1;
      if (idx < candidates.length) {
        imgEl.src = candidates[idx];
      } else {
        imgEl.onerror = null;
        if (onAllFailed) onAllFailed();
      }
    };
    imgEl.src = candidates[0];
  }

  function cachePublicConfig() {
    storeSet('publicConfig', JSON.stringify({
      APP_NAME: AppState.config.APP_NAME || 'NaviSos',
      APP_SUBTITLE: AppState.config.APP_SUBTITLE || 'Navigasi Sosial Kecamatan Mataraman',
      LOGO_URL: AppState.config.LOGO_URL || '',
      LOGIN_IMAGE_URL: AppState.config.LOGIN_IMAGE_URL || ''
    }));
  }

  function applyBranding() {
    const name = AppState.config.APP_NAME || 'NaviSos';
    const sub = AppState.config.APP_SUBTITLE || 'Navigasi Sosial Kecamatan Mataraman';
    document.getElementById('login-app-name').textContent = name;
    document.getElementById('login-app-subtitle').textContent = sub;
    document.getElementById('sidebar-app-name').textContent = name;
    document.getElementById('sidebar-app-subtitle').textContent = sub;
    document.title = `${name} — ${sub}`;

    if (AppState.config.LOGO_URL) {
      ['login-logo-box', 'sidebar-logo-box'].forEach((id) => {
        const box = document.getElementById(id);
        if (box) box.innerHTML = `<img src="${escapeHtml(AppState.config.LOGO_URL)}" referrerpolicy="no-referrer" alt="${escapeHtml(name)} Logo" />`;
      });
    }

    const loginImgUrl = String(AppState.config.LOGIN_IMAGE_URL || '').trim();
    const loginCard = document.querySelector('#view-login .login-card');
    const visualPanel = document.getElementById('login-visual-panel');
    const visualDef = document.getElementById('login-visual-default');
    const visualCust = document.getElementById('login-visual-custom');
    const customImg = document.getElementById('login-custom-img');

    const showCustomLoginVisual = () => {
      if (loginCard) loginCard.classList.add('has-custom-image');
      if (visualPanel) visualPanel.classList.add('has-custom-image');
      if (visualDef) visualDef.classList.add('hidden');
      if (visualCust) visualCust.classList.remove('hidden');
    };

    const resetToDefaultLoginVisual = () => {
      if (loginCard) loginCard.classList.remove('has-custom-image');
      if (visualPanel) visualPanel.classList.remove('has-custom-image');
      if (visualDef) visualDef.classList.remove('hidden');
      if (visualCust) visualCust.classList.add('hidden');
    };

    if (loginImgUrl && customImg) {
      showCustomLoginVisual();
      bindImgWithFallback(customImg, loginImgUrl, showCustomLoginVisual, resetToDefaultLoginVisual);
    } else {
      bindImgWithFallback(customImg, '', null, resetToDefaultLoginVisual);
    }

    cachePublicConfig();
  }

  function getActiveRefs(tipe) {
    return AppState.referensi.filter(
      (r) => r.Tipe === tipe && String(r.Status_Aktif || 'AKTIF').toUpperCase() === 'AKTIF'
    );
  }

  function populateAllDropdowns() {
    const isDesa = AppState.user && AppState.user.role === 'ADMIN_DESA';
    const myDesa = AppState.user ? AppState.user.desaBinaan : '';
    const desaNames = AppState.desa.map((d) => d.Nama_Desa);

    // Desa selectors
    ['data-filter-desa', 'log-filter-desa', 'map-select-desa', 'inp-desa', 'usr-desa', 'doc-select-wilayah', 'de-tpl-desa', 'de-pj-desa'].forEach((id) => {
      const sel = document.getElementById(id);
      if (!sel) return;
      const prev = sel.value;
      if (id === 'inp-desa' || id === 'usr-desa' || id === 'de-pj-desa') {
        sel.innerHTML = `<option value="">Pilih Desa...</option>` +
          desaNames.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
      } else if (id === 'de-tpl-desa') {
        sel.innerHTML = `<option value="">Semua Desa (Template Umum Desa)</option>` +
          desaNames.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
      } else if (id === 'doc-select-wilayah') {
        sel.innerHTML = `<option value="Kecamatan Mataraman">Seluruh Kecamatan Mataraman (${desaNames.length} Desa)</option>` +
          desaNames.map((n) => `<option value="${escapeHtml(n)}">Desa ${escapeHtml(n)}</option>`).join('');
      } else if (id === 'map-select-desa') {
        sel.innerHTML = `<option value="">Seluruh Kecamatan (${desaNames.length} Desa)</option>` +
          desaNames.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
      } else {
        sel.innerHTML = `<option value="">Semua Desa</option>` +
          desaNames.map((n) => `<option value="${escapeHtml(n)}">${escapeHtml(n)}</option>`).join('');
      }

      const lockDesa = isDesa && id !== 'usr-desa' && id !== 'de-tpl-desa' && id !== 'de-pj-desa';
      if (lockDesa) {
        sel.value = myDesa;
        sel.disabled = true;
      } else {
        sel.disabled = false;
        if (prev && (desaNames.includes(prev) || prev === 'Kecamatan Mataraman')) sel.value = prev;
      }
    });

    // Kelompok PPKS selectors
    ['data-filter-kelompok', 'map-filter-kelompok', 'inp-kelompok', 'doc-select-kelompok'].forEach((id) => {
      const sel = document.getElementById(id);
      if (!sel) return;
      const prev = sel.value;
      const defaultOpt = id === 'inp-kelompok' ? 'Pilih Kelompok...' : 'Semua Kelompok (4)';
      sel.innerHTML = `<option value="">${defaultOpt}</option>` +
        KELOMPOK_ORDER.map((k) => `<option value="${escapeHtml(k)}">${escapeHtml(k)}</option>`).join('');
      if (prev) sel.value = prev;
    });

    populateFilterJenisDropdown('data-filter-kelompok', 'data-filter-jenis', 'Semua 26 Jenis');
    populateFilterJenisDropdown('map-filter-kelompok', 'map-filter-jenis', 'Semua 26 Jenis PPKS');
    populateFilterJenisDropdown('doc-select-kelompok', 'doc-select-jenis', 'Semua 26 Jenis PPKS');

    // Program Bantuan selectors & checkboxes
    const bantuanItems = getActiveRefs('BANTUAN').map((r) => r.Nama_Item);
    const bantuanFallback = bantuanItems.length ? bantuanItems : [
      'PKH', 'BPNT', 'BPJS (APBN)', 'BPJS (APBD)',
      'Rumah Tidak Layak Huni (RTLH)', 'Sembako (APBD)', 'Lain-lain'
    ];

    ['data-filter-bantuan', 'map-filter-bantuan'].forEach((id) => {
      const sel = document.getElementById(id);
      if (!sel) return;
      const prev = sel.value;
      sel.innerHTML = `<option value="">Semua Bantuan</option>` +
        bantuanFallback.map((b) => `<option value="${escapeHtml(b)}">${escapeHtml(b)}</option>`).join('');
      if (prev) sel.value = prev;
    });

    // Bantuan checkboxes on Form
    const aidWrap = document.getElementById('inp-bantuan-list');
    aidWrap.innerHTML = bantuanFallback.map((item) => `
      <label class="aid-pill-check">
        <input type="checkbox" name="bantuan" value="${escapeHtml(item)}" />
        <span>${escapeHtml(item)}</span>
      </label>
    `).join('');

    aidWrap.querySelectorAll('input[type="checkbox"]').forEach((chk) => {
      chk.addEventListener('change', toggleBantuanLainnya);
    });

    populateJenisDropdown();
  }

  function populateFilterJenisDropdown(kelompokSelectId, jenisSelectId, defaultLabel) {
    const kelompok = document.getElementById(kelompokSelectId).value;
    const jenisSel = document.getElementById(jenisSelectId);
    if (!jenisSel) return;
    const prev = jenisSel.value;

    const items = getActiveRefs('PPKS')
      .filter((r) => !kelompok || r.Kelompok === kelompok)
      .map((r) => r.Nama_Item);

    jenisSel.innerHTML = `<option value="">${escapeHtml(defaultLabel)}</option>` +
      items.map((item) => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`).join('');
    if (items.includes(prev)) jenisSel.value = prev;
  }

  function populateJenisDropdown() {
    const kelompok = document.getElementById('inp-kelompok').value;
    const jenisSel = document.getElementById('inp-jenis');
    const prev = jenisSel.value;

    if (!kelompok) {
      jenisSel.innerHTML = '<option value="">Pilih Kelompok dahulu...</option>';
      return;
    }

    const items = getActiveRefs('PPKS')
      .filter((r) => r.Kelompok === kelompok)
      .map((r) => r.Nama_Item);

    jenisSel.innerHTML = '<option value="">Pilih Jenis PPKS...</option>' +
      items.map((item) => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`).join('');
    if (items.includes(prev)) jenisSel.value = prev;
  }

  function toggleBantuanLainnya() {
    const checked = Array.from(document.querySelectorAll('#inp-bantuan-list input:checked')).map((i) => i.value);
    const wrap = document.getElementById('wrap-bantuan-lainnya');
    const input = document.getElementById('inp-bantuan-lainnya');
    const isLain = checked.includes('Lain-lain');
    wrap.classList.toggle('hidden', !isLain);
    input.required = isLain;
    if (!isLain) input.value = '';
  }

  // ==========================================================================
  // DASHBOARD (KPIs, AI Insight, 3 Charts, Preview Map, Top List)
  // ==========================================================================
  function animateKpiValue(id, targetValue, suffix = '') {
    const el = document.getElementById(id);
    if (!el) return;
    const end = Math.max(0, Number(targetValue) || 0);
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.textContent = end.toLocaleString('id-ID') + suffix;
      return;
    }
    const duration = 620;
    const startTime = performance.now();
    function tick(now) {
      const elapsed = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - elapsed, 3);
      const cur = Math.round(end * eased);
      el.textContent = cur.toLocaleString('id-ID') + suffix;
      if (elapsed < 1) {
        requestAnimationFrame(tick);
      } else {
        el.textContent = end.toLocaleString('id-ID') + suffix;
      }
    }
    requestAnimationFrame(tick);
  }

  function renderDashboard() {
    const list = AppState.ppks;
    const total = list.length;

    const counts = {
      anak: list.filter((r) => r.kelompokPpks === 'Kelompok Anak').length,
      lansia: list.filter((r) => r.kelompokPpks === 'Kelompok Lanjut Usia & Disabilitas').length,
      ketunaan: list.filter((r) => r.kelompokPpks === 'Kelompok Ketunaan Sosial & Penyimpangan Perilaku').length,
      rentan: list.filter((r) => r.kelompokPpks === 'Kelompok Kerentanan Sosial, Keluarga & Bencana').length
    };

    const pct = (n) => (total ? Math.round((n / total) * 100) : 0);
    const mapped = list.filter((r) => parseCoord(r.latitude) != null && parseCoord(r.longitude) != null);

    animateKpiValue('kpi-total', total);
    document.getElementById('kpi-mapped-sub').textContent = `${mapped.length.toLocaleString('id-ID')} dari ${total.toLocaleString('id-ID')} terpetakan GPS`;
    animateKpiValue('kpi-anak', counts.anak);
    animateKpiValue('kpi-anak-pct', pct(counts.anak), '%');
    animateKpiValue('kpi-lansia', counts.lansia);
    animateKpiValue('kpi-lansia-pct', pct(counts.lansia), '%');
    animateKpiValue('kpi-ketunaan', counts.ketunaan);
    animateKpiValue('kpi-ketunaan-pct', pct(counts.ketunaan), '%');
    animateKpiValue('kpi-rentan', counts.rentan);
    animateKpiValue('kpi-rentan-pct', pct(counts.rentan), '%');

    // AI Insight tekstual otomatis
    const insightEl = document.getElementById('ai-insight-text');
    const scopeTitle = AppState.user && AppState.user.role === 'ADMIN_DESA'
      ? `Desa ${AppState.user.desaBinaan}`
      : 'Kecamatan Mataraman';
    if (!total) {
      insightEl.textContent = `Belum ada data PPKS tercatat pada cakupan ${scopeTitle}.`;
    } else {
      const pairs = [
        ['Kelompok Anak', counts.anak],
        ['Lansia & Disabilitas', counts.lansia],
        ['Ketunaan Sosial', counts.ketunaan],
        ['Kerentanan & Bencana', counts.rentan]
      ].sort((a, b) => b[1] - a[1]);
      const topCat = pairs[0];
      const withAid = list.filter((r) => Boolean(r.bantuanDiterima)).length;
      insightEl.textContent = `Pada cakupan ${scopeTitle} terdapat ${total.toLocaleString('id-ID')} warga PPKS (${pct(mapped.length)}% memiliki koordinat GPS). Kategori dominan: ${topCat[0]} (${topCat[1]} warga). ${withAid.toLocaleString('id-ID')} warga telah terhubung minimal 1 program bantuan.`;
    }

    renderCharts();
    renderDashProgramList();
    renderDashWilayahRekap(true);
  }

  function renderCharts() {
    if (!window.Chart) return;
    const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
    const textMuted = isDark ? '#A1A1AA' : '#71717A';
    const gridColor = isDark ? 'rgba(255,255,255,0.06)' : 'rgba(24,24,27,0.06)';
    const list = AppState.ppks;

    // 1. Donut Chart: 4 Kelompok PPKS (Palet Multi-Warna Referensi Mailum)
    const donutData = [
      list.filter((r) => r.kelompokPpks === 'Kelompok Anak').length,
      list.filter((r) => r.kelompokPpks === 'Kelompok Lanjut Usia & Disabilitas').length,
      list.filter((r) => r.kelompokPpks === 'Kelompok Ketunaan Sosial & Penyimpangan Perilaku').length,
      list.filter((r) => r.kelompokPpks === 'Kelompok Kerentanan Sosial, Keluarga & Bencana').length
    ];
    const donutColors = ['#2563EB', '#5B21B6', '#F97316', '#16A34A'];
    const donutLabels = ['Anak', 'Lansia & Disabilitas', 'Ketunaan Sosial', 'Kerentanan & Bencana'];
    const total = donutData.reduce((a, b) => a + b, 0);

    document.getElementById('donut-legend-list').innerHTML = donutLabels.map((lbl, idx) => `
      <span class="donut-bottom-item">
        <span class="legend-dot" style="background:${donutColors[idx]};"></span>
        <span>${lbl}</span>
      </span>
    `).join('');

    if (charts.donut) charts.donut.destroy();
    charts.donut = new Chart(document.getElementById('chart-donut-kelompok'), {
      type: 'doughnut',
      data: {
        labels: donutLabels,
        datasets: [{
          data: total ? donutData : [1],
          backgroundColor: total ? donutColors : [isDark ? '#272934' : '#ECEEF2'],
          borderWidth: 0,
          borderRadius: 4
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '66%',
        animation: { duration: 850, easing: 'easeOutQuart' },
        plugins: { legend: { display: false }, tooltip: { enabled: total > 0 } }
      }
    });

    // 2. Bar Chart: 7 Program Bantuan (Multi-Color Bars ala Referensi Mailum)
    const aidLabels = ['PKH', 'BPNT', 'BPJS (APBN)', 'BPJS (APBD)', 'RTLH', 'Sembako (APBD)', 'Lain-lain'];
    const aidFull = [
      'PKH', 'BPNT', 'BPJS (APBN)', 'BPJS (APBD)',
      'Rumah Tidak Layak Huni (RTLH)', 'Sembako (APBD)', 'Lain-lain'
    ];
    const aidCounts = aidFull.map((name) =>
      list.filter((r) => (r.bantuanDiterima || '').split(',').map((s) => s.trim()).includes(name)).length
    );
    const barPalette = ['#5B21B6', '#16A34A', '#F97316', '#2563EB', '#F59E0B', '#0D9488', '#7C3AED'];

    if (charts.bar) charts.bar.destroy();
    charts.bar = new Chart(document.getElementById('chart-bar-bantuan'), {
      type: 'bar',
      data: {
        labels: aidLabels,
        datasets: [{
          label: 'Penerima',
          data: aidCounts,
          backgroundColor: barPalette,
          borderRadius: 6,
          maxBarThickness: 28
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 850, easing: 'easeOutQuart' },
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { color: textMuted, font: { size: 10 } } },
          y: { beginAtZero: true, grid: { color: gridColor }, ticks: { precision: 0, color: textMuted, font: { size: 10.5 } } }
        }
      }
    });

    // 3. Area Chart: Konteks Dinamis (15 Desa untuk Kecamatan/Tamu vs per RT untuk Admin Desa)
    const isDesaOnly = AppState.user && AppState.user.role === 'ADMIN_DESA';
    document.getElementById('area-chart-title').textContent = !isDesaOnly
      ? 'Sebaran per 15 Desa'
      : `Sebaran per RT (Desa ${AppState.user ? AppState.user.desaBinaan : ''})`;
    document.getElementById('area-chart-subtitle').textContent = !isDesaOnly
      ? 'Perbandingan jumlah terdata tiap desa'
      : 'Perbandingan jumlah terdata tiap RT';

    let areaLabels = [];
    let ppksSeries = [];

    if (!isDesaOnly) {
      const desaNames = AppState.desa.map((d) => d.Nama_Desa);
      areaLabels = desaNames;
      ppksSeries = desaNames.map((n) => list.filter((r) => r.desa === n).length);
    } else {
      const rtSet = Array.from(new Set(list.map((r) => r.rt || '001'))).sort();
      areaLabels = rtSet.length ? rtSet.map((rt) => `RT ${rt}`) : ['RT 001'];
      ppksSeries = rtSet.length ? rtSet.map((rt) => list.filter((r) => (r.rt || '001') === rt).length) : [0];
    }

    if (charts.area) charts.area.destroy();
    charts.area = new Chart(document.getElementById('chart-area-sebaran'), {
      type: 'line',
      data: {
        labels: areaLabels,
        datasets: [
          {
            label: 'Total PPKS',
            data: ppksSeries,
            borderColor: '#F97316',
            backgroundColor: 'rgba(249, 115, 22, 0.16)',
            fill: true,
            tension: 0.32,
            pointRadius: 3.5,
            pointBackgroundColor: '#F97316'
          }
        ]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: { duration: 850, easing: 'easeOutQuart' },
        plugins: { legend: { display: false } },
        scales: {
          x: { grid: { display: false }, ticks: { color: textMuted, font: { size: 9.5 }, maxRotation: 40 } },
          y: { beginAtZero: true, grid: { color: gridColor }, ticks: { precision: 0, color: textMuted, font: { size: 10.5 } } }
        }
      }
    });
  }

  function renderDashProgramList() {
    const total = AppState.ppks.length;
    const programs = [
      { key: 'PKH', label: 'PKH', icon: 'wallet', bg: 'rgba(91,33,182,0.12)', fg: '#5B21B6' },
      { key: 'BPNT', label: 'BPNT', icon: 'shopping-bag', bg: 'var(--secondary-soft)', fg: 'var(--secondary-text)' },
      { key: 'BPJS (APBN)', label: 'BPJS (APBN)', icon: 'heart-pulse', bg: 'var(--bg-tint)', fg: 'var(--primary)' },
      { key: 'BPJS (APBD)', label: 'BPJS (APBD)', icon: 'shield-plus', bg: 'rgba(37,99,235,0.12)', fg: '#2563EB' },
      { key: 'Rumah Tidak Layak Huni (RTLH)', label: 'Rumah Tidak Layak Huni (RTLH)', icon: 'home', bg: 'var(--warning-bg)', fg: 'var(--warning-text)' },
      { key: 'Sembako (APBD)', label: 'Sembako (APBD)', icon: 'package', bg: 'rgba(13,148,136,0.13)', fg: '#0D9488' },
      { key: 'Lain-lain', label: 'Lain-lain', icon: 'plus-circle', bg: 'var(--bg-tint)', fg: 'var(--primary)' }
    ];

    const listEl = document.getElementById('dash-program-list');
    listEl.innerHTML = programs.map((p) => {
      const count = AppState.ppks.filter((r) =>
        (r.bantuanDiterima || '').split(',').map((s) => s.trim()).includes(p.key)
      ).length;
      const pct = total ? Math.round((count / total) * 100) : 0;
      return `
        <div class="program-progress-row">
          <div class="program-progress-head">
            <div class="program-row-left">
              <div class="program-icon" style="width:30px;height:30px;border-radius:8px;background:${p.bg};color:${p.fg};">
                <i data-lucide="${p.icon}" style="width:15px;height:15px;"></i>
              </div>
              <span style="font-weight:600;font-size:12.5px;">${escapeHtml(p.label)}</span>
            </div>
            <span class="tabular-nums" style="font-size:12.5px;font-weight:600;">${count.toLocaleString('id-ID')} (${pct}%)</span>
          </div>
          <div class="program-progress-track">
            <div class="program-progress-fill" style="width:${pct}%;background:${p.fg};"></div>
          </div>
        </div>
      `;
    }).join('');
    refreshIcons();
  }

  function getKelompokColor(kelompok) {
    if (kelompok === 'Kelompok Anak') return '#2563EB';
    if (kelompok === 'Kelompok Lanjut Usia & Disabilitas') return '#5B21B6';
    if (kelompok === 'Kelompok Ketunaan Sosial & Penyimpangan Perilaku') return '#F97316';
    if (kelompok === 'Kelompok Kerentanan Sosial, Keluarga & Bencana') return '#16A34A';
    return '#F97316';
  }

  function summarizePpksBreakdown(rows) {
    const anak = rows.filter((r) => r.kelompokPpks === 'Kelompok Anak').length;
    const lansia = rows.filter((r) => r.kelompokPpks === 'Kelompok Lanjut Usia & Disabilitas').length;
    const ketunaan = rows.filter((r) => r.kelompokPpks === 'Kelompok Ketunaan Sosial & Penyimpangan Perilaku').length;
    const rentan = rows.filter((r) => r.kelompokPpks === 'Kelompok Kerentanan Sosial, Keluarga & Bencana').length;

    const jenisMap = new Map();
    rows.forEach((r) => {
      const j = (r.jenisPpks || '').trim();
      if (!j) return;
      const cur = jenisMap.get(j) || { count: 0, kelompok: r.kelompokPpks || '' };
      cur.count += 1;
      jenisMap.set(j, cur);
    });
    const jenisEntries = Array.from(jenisMap.entries())
      .map(([nama, info]) => ({ nama, count: info.count, color: getKelompokColor(info.kelompok) }))
      .sort((a, b) => b.count - a.count || a.nama.localeCompare(b.nama, 'id'));

    return { total: rows.length, anak, lansia, ketunaan, rentan, jenisEntries };
  }

  function renderDashWilayahRekap(rebuildDropdown = true) {
    const heroEl = document.getElementById('dash-rekap-hero');
    const listEl = document.getElementById('dash-rekap-list');
    const filterEl = document.getElementById('dash-rekap-filter');
    const titleEl = document.getElementById('dash-rekap-title');
    const subEl = document.getElementById('dash-rekap-subtitle');
    if (!heroEl || !listEl || !filterEl) return;

    const isDesaOnly = AppState.user && AppState.user.role === 'ADMIN_DESA';
    const allRows = AppState.ppks || [];

    let groups = [];
    if (!isDesaOnly) {
      const desaNames = (AppState.desa || []).map((d) => d.Nama_Desa);
      if (titleEl) titleEl.textContent = 'Rincian PPKS Se-Kecamatan & Per Desa';
      if (subEl) subEl.textContent = `Total ${desaNames.length || 15} desa se-kecamatan beserta rincian jenis PPKS masing-masing desa`;
      groups = desaNames.map((nama) => ({
        key: nama,
        label: `Desa ${nama}`,
        rows: allRows.filter((r) => String(r.desa || '').trim() === nama)
      }));
    } else {
      const myDesa = AppState.user?.desaBinaan || '';
      if (titleEl) titleEl.textContent = `Rincian PPKS Desa ${myDesa} & Per RT`;
      if (subEl) subEl.textContent = 'Total PPKS desa beserta rincian jenis PPKS masing-masing RT';
      const rtSet = Array.from(new Set(allRows.map((r) => String(r.rt || '001').trim()))).sort();
      const rts = rtSet.length ? rtSet : ['001'];
      groups = rts.map((rt) => ({
        key: rt,
        label: `RT ${rt}`,
        rows: allRows.filter((r) => String(r.rt || '001').trim() === rt)
      }));
    }

    if (rebuildDropdown) {
      const prev = filterEl.value;
      const rootLabel = !isDesaOnly
        ? `Se-Kecamatan (${groups.length || 15} Desa)`
        : `Se-Desa (${groups.length} RT)`;
      filterEl.innerHTML = `<option value="">${escapeHtml(rootLabel)}</option>` +
        groups.map((g) => `<option value="${escapeHtml(g.key)}">${escapeHtml(g.label)} (${g.rows.length})</option>`).join('');
      if (prev && groups.some((g) => g.key === prev)) {
        filterEl.value = prev;
      }
    }

    const selectedKey = filterEl.value || '';
    const activeRows = selectedKey
      ? (groups.find((g) => g.key === selectedKey)?.rows || [])
      : allRows;
    const heroStat = summarizePpksBreakdown(activeRows);
    const activeGroupCount = groups.filter((g) => g.rows.length > 0).length;

    const scopeEyebrow = selectedKey
      ? (!isDesaOnly ? `RINCIAN DESA ${selectedKey.toUpperCase()}` : `RINCIAN RT ${selectedKey}`)
      : (!isDesaOnly ? 'TOTAL SE-KECAMATAN MATARAMAN' : `TOTAL DESA ${(AppState.user?.desaBinaan || '').toUpperCase()}`);

    const rightBadgeText = selectedKey
      ? `${allRows.length ? Math.round((heroStat.total / allRows.length) * 100) : 0}% dari total cakupan`
      : (!isDesaOnly
        ? `${activeGroupCount} dari ${groups.length || 15} Desa Terdata`
        : `${activeGroupCount} RT Terdata`);

    const heroJenisChips = heroStat.jenisEntries.length
      ? heroStat.jenisEntries.map((j) => `
          <span class="rekap-jenis-chip">
            <span class="legend-dot" style="width:7px;height:7px;background:${j.color};"></span>
            <span>${escapeHtml(j.nama)}</span>
            <strong class="tabular-nums">${j.count.toLocaleString('id-ID')}</strong>
          </span>
        `).join('')
      : '<span class="rekap-empty-tag">Belum ada rincian jenis PPKS pada pilihan wilayah ini.</span>';

    heroEl.innerHTML = `
      <div class="dash-rekap-hero-top">
        <div>
          <div class="dash-rekap-scope-eyebrow">${escapeHtml(scopeEyebrow)}</div>
          <div class="dash-rekap-hero-val tabular-nums"><span id="dash-rekap-hero-num">${heroStat.total.toLocaleString('id-ID')}</span> <span style="font-size:13.5px;font-weight:600;color:var(--text-muted);">Warga PPKS</span></div>
        </div>
        <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
          <span class="dash-rekap-hero-badge">${escapeHtml(rightBadgeText)}</span>
          ${selectedKey ? '<button type="button" id="btn-dash-rekap-reset" class="btn btn-outline btn-sm" style="min-height:28px;padding:3px 10px;font-size:11.5px;border-radius:999px;">Semua Wilayah</button>' : ''}
        </div>
      </div>
      <div class="rekap-kelompok-pills">
        <div class="rekap-kel-pill">
          <div class="rekap-kel-head"><span class="legend-dot" style="width:7px;height:7px;background:#2563EB;"></span>Anak</div>
          <div class="rekap-kel-num tabular-nums">${heroStat.anak.toLocaleString('id-ID')}</div>
        </div>
        <div class="rekap-kel-pill">
          <div class="rekap-kel-head"><span class="legend-dot" style="width:7px;height:7px;background:#5B21B6;"></span>Lansia &amp; Dis.</div>
          <div class="rekap-kel-num tabular-nums">${heroStat.lansia.toLocaleString('id-ID')}</div>
        </div>
        <div class="rekap-kel-pill">
          <div class="rekap-kel-head"><span class="legend-dot" style="width:7px;height:7px;background:#F97316;"></span>Ketunaan</div>
          <div class="rekap-kel-num tabular-nums">${heroStat.ketunaan.toLocaleString('id-ID')}</div>
        </div>
        <div class="rekap-kel-pill">
          <div class="rekap-kel-head"><span class="legend-dot" style="width:7px;height:7px;background:#16A34A;"></span>Kerentanan</div>
          <div class="rekap-kel-num tabular-nums">${heroStat.rentan.toLocaleString('id-ID')}</div>
        </div>
      </div>
      <div class="rekap-jenis-wrap">${heroJenisChips}</div>
    `;

    animateKpiValue('dash-rekap-hero-num', heroStat.total);
    document.getElementById('btn-dash-rekap-reset')?.addEventListener('click', () => {
      filterEl.value = '';
      renderDashWilayahRekap(false);
    });

    const sortedGroups = [...groups].sort((a, b) => b.rows.length - a.rows.length || a.label.localeCompare(b.label, 'id'));

    listEl.innerHTML = sortedGroups.map((g, idx) => {
      const st = summarizePpksBreakdown(g.rows);
      const hasData = st.total > 0;
      const isSelected = selectedKey === g.key;
      const sharePct = allRows.length ? Math.round((st.total / allRows.length) * 100) : 0;
      const segPct = (n) => (st.total ? Math.max(4, Math.round((n / st.total) * 100)) : 0);

      const stackedSegs = hasData
        ? [
            st.anak ? `<span class="desa-stacked-seg" style="width:${segPct(st.anak)}%;background:#2563EB;" title="Anak: ${st.anak}"></span>` : '',
            st.lansia ? `<span class="desa-stacked-seg" style="width:${segPct(st.lansia)}%;background:#5B21B6;" title="Lansia & Disabilitas: ${st.lansia}"></span>` : '',
            st.ketunaan ? `<span class="desa-stacked-seg" style="width:${segPct(st.ketunaan)}%;background:#F97316;" title="Ketunaan Sosial: ${st.ketunaan}"></span>` : '',
            st.rentan ? `<span class="desa-stacked-seg" style="width:${segPct(st.rentan)}%;background:#16A34A;" title="Kerentanan & Bencana: ${st.rentan}"></span>` : ''
          ].join('')
        : '<span class="desa-stacked-seg" style="width:100%;background:transparent;"></span>';

      const chipsHtml = st.jenisEntries.length
        ? st.jenisEntries.map((j) => `
            <span class="rekap-jenis-chip">
              <span class="legend-dot" style="width:6px;height:6px;background:${j.color};"></span>
              <span>${escapeHtml(j.nama)}</span>
              <strong class="tabular-nums">${j.count.toLocaleString('id-ID')}</strong>
            </span>
          `).join('')
        : '<span class="rekap-empty-tag">Belum ada warga PPKS terdata</span>';

      return `
        <div class="desa-rekap-item ${hasData ? 'has-data' : ''} ${isSelected ? 'is-selected' : ''}" data-rekap-key="${escapeHtml(g.key)}" style="animation-delay:${Math.min(idx * 0.03, 0.36)}s;" title="Klik untuk melihat fokus rincian ${escapeHtml(g.label)}">
          <div class="desa-rekap-head">
            <div class="desa-rekap-name-wrap">
              <span class="desa-rank-badge tabular-nums">${idx + 1}</span>
              <span class="desa-rekap-name">${escapeHtml(g.label)}</span>
            </div>
            <div style="display:flex;align-items:center;gap:8px;">
              ${hasData ? `<span class="tabular-nums" style="font-size:11px;font-weight:600;color:var(--secondary-text);">${sharePct}%</span>` : ''}
              <span class="desa-rekap-count-pill tabular-nums">${st.total.toLocaleString('id-ID')} PPKS</span>
            </div>
          </div>
          <div class="desa-stacked-track">${stackedSegs}</div>
          <div class="rekap-jenis-wrap">${chipsHtml}</div>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-rekap-key]').forEach((card) => {
      card.addEventListener('click', () => {
        const key = card.getAttribute('data-rekap-key') || '';
        filterEl.value = (filterEl.value === key) ? '' : key;
        renderDashWilayahRekap(false);
      });
    });
  }

  // ==========================================================================
  // MAPS (Leaflet + MarkerCluster + OSM/Esri Satellite + GPS Picker)
  // ==========================================================================
  function getKecamatanCenterCoords() {
    const cfgLat = parseCoord(AppState.config.KECAMATAN_LAT);
    const cfgLng = parseCoord(AppState.config.KECAMATAN_LNG);
    // Jika masih koordinat lama (-3.3219, 114.98765), arahkan ke titik resmi Kantor Kecamatan Mataraman
    const isLegacyDefault = cfgLat != null && Math.abs(cfgLat - (-3.3219)) < 0.0002 && Math.abs((cfgLng || 0) - 114.98765) < 0.0002;
    if (cfgLat == null || cfgLng == null || isLegacyDefault) {
      return [KANTOR_KEC_COORDS.lat, KANTOR_KEC_COORDS.lng];
    }
    return [cfgLat, cfgLng];
  }

  function getUserOwnCoords() {
    if (!AppState.user || AppState.user.role === 'ADMIN_DESA') return null;
    const uLat = parseCoord(AppState.user.latAkun);
    const uLng = parseCoord(AppState.user.lngAkun);
    if (uLat != null && uLng != null && (uLat !== 0 || uLng !== 0)) {
      return [uLat, uLng];
    }
    return null;
  }

  function getDefaultMapCenter() {
    const isDesaOnly = AppState.user && AppState.user.role === 'ADMIN_DESA';
    if (isDesaOnly) {
      const [dLat, dLng] = resolveDesaCoords(AppState.user.desaBinaan);
      return [dLat, dLng, 14];
    }
    const own = getUserOwnCoords();
    if (own) {
      return [own[0], own[1], 13];
    }
    const [kLat, kLng] = getKecamatanCenterCoords();
    return [kLat, kLng, 13];
  }

  function parseCoord(val) {
    if (val === '' || val == null) return null;
    const n = Number(String(val).trim().replace(',', '.'));
    return Number.isFinite(n) && n !== 0 ? n : null;
  }

  function createFastTileLayer(mode = 'osm', hideSymbols = false) {
    if (hideSymbols) {
      if (mode === 'sat') {
        // Satelit murni tanpa label jalan/ikon POI
        return L.tileLayer('https://mt{s}.google.com/vt/lyrs=s&x={x}&y={y}&z={z}', {
          subdomains: ['0', '1', '2', '3'],
          maxZoom: 20,
          keepBuffer: 2,
          updateWhenIdle: true,
          updateWhenZooming: false,
          attribution: '&copy; Google Satellite'
        });
      }
      // Peta jalan polos tanpa simbol/POI agar titik PPKS sangat jelas
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
      const cartoStyle = isDark ? 'dark_nolabels' : 'light_nolabels';
      return L.tileLayer(`https://{s}.basemaps.cartocdn.com/${cartoStyle}/{z}/{x}/{y}{r}.png`, {
        subdomains: ['a', 'b', 'c', 'd'],
        maxZoom: 20,
        keepBuffer: 2,
        updateWhenIdle: true,
        updateWhenZooming: false,
        attribution: '&copy; CartoDB'
      });
    }

    // Sembunyikan label & ikon bisnis/komersial (toko, depo, pertokoan, dsb.) agar peta bersih
    const cleanPoiStyle = encodeURIComponent('s.t:33|p.v:off');
    const lyrs = mode === 'sat' ? 'y' : 'm';
    return L.tileLayer(`https://mt{s}.google.com/vt/lyrs=${lyrs}&apistyle=${cleanPoiStyle}&x={x}&y={y}&z={z}`, {
      subdomains: ['0', '1', '2', '3'],
      maxZoom: 20,
      keepBuffer: 2,
      updateWhenIdle: true,
      updateWhenZooming: false,
      attribution: '&copy; Google Maps'
    });
  }

  function getRoleAnchorMeta(selectedDesaName = '') {
    const isDesaOnly = AppState.user && AppState.user.role === 'ADMIN_DESA';
    const activeDesa = isDesaOnly
      ? String(AppState.user.desaBinaan || '').trim()
      : String(selectedDesaName || '').trim();

    if (activeDesa) {
      const [dLat, dLng] = resolveDesaCoords(activeDesa);
      return {
        lat: dLat,
        lng: dLng,
        zoom: 14,
        badge: 'Kantor Desa',
        title: `Kantor Desa ${activeDesa}`,
        shortLabel: `Kantor Desa ${activeDesa}`,
        subtitle: 'Kecamatan Mataraman, Kabupaten Banjar',
        routeLabel: `Rute ke Kantor Desa ${activeDesa}`
      };
    }

    const [kLat, kLng] = getUserOwnCoords() || getKecamatanCenterCoords();
    return {
      lat: kLat,
      lng: kLng,
      zoom: 13,
      badge: AppState.user && AppState.user.role === 'TAMU' ? 'Mode Tamu • Wilayah Kecamatan' : 'Pusat Pemerintahan',
      title: 'Kantor Kecamatan Mataraman',
      shortLabel: 'Kantor Kec. Mataraman',
      subtitle: 'Kabupaten Banjar, Kalimantan Selatan',
      routeLabel: 'Rute ke Kantor Kecamatan'
    };
  }

  function updatePetaAnchorLegend(selectedDesaName = '') {
    const legendAnchor = document.getElementById('peta-legend-anchor');
    if (!legendAnchor) return;
    const meta = getRoleAnchorMeta(selectedDesaName);
    legendAnchor.innerHTML = `<i class="legend-dot" style="background:#DC2626;"></i>${escapeHtml(meta.shortLabel)}`;
  }

  function createRoleAnchorMarker(targetMap, selectedDesaName = '') {
    const meta = getRoleAnchorMeta(selectedDesaName);
    const anchorIcon = L.divIcon({
      className: 'navisos-pin-marker',
      iconSize: [34, 44],
      iconAnchor: [17, 43],
      popupAnchor: [0, -38],
      tooltipAnchor: [0, 2],
      html: `
        <svg width="34" height="44" viewBox="0 0 24 32" xmlns="http://www.w3.org/2000/svg">
          <path d="M12 1.5C6.75 1.5 2.5 5.75 2.5 11c0 6.9 8.2 16.5 9.1 17.6a.55.55 0 0 0 .8 0C13.3 27.5 21.5 17.9 21.5 11c0-5.25-4.25-9.5-9.5-9.5z" fill="#DC2626" stroke="#FFFFFF" stroke-width="2"/>
          <path d="M7.5 14h9M8.5 14V10m2.3 4V10m2.4 4V10m2.3 4V10M7 10l5-3 5 3H7z" fill="none" stroke="#FFFFFF" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>
        </svg>
      `
    });
    const anchorUrl = buildGmapsRouteUrl(meta.lat, meta.lng);
    const marker = L.marker([meta.lat, meta.lng], {
      icon: anchorIcon,
      zIndexOffset: 900
    }).addTo(targetMap);

    marker.bindTooltip(escapeHtml(meta.shortLabel), {
      permanent: true,
      direction: 'bottom',
      offset: [0, 4],
      className: 'kantor-pin-label',
      interactive: false
    });

    marker.bindPopup(`
      <div style="display:flex;flex-direction:column;gap:6px;min-width:230px;">
        <span class="badge badge-danger" style="width:fit-content;">${escapeHtml(meta.badge)}</span>
        <div style="font-weight:700;font-size:15px;">${escapeHtml(meta.title)}</div>
        <div style="font-size:12px;color:var(--text-secondary);">${escapeHtml(meta.subtitle)}</div>
        <div class="tabular-nums" style="font-size:11.5px;color:var(--text-muted);">${meta.lat}, ${meta.lng}</div>
        <a href="${anchorUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm" style="margin-top:4px;min-height:34px;color:#fff;">
          ${buildRouteIconSvg()}
          <span>${escapeHtml(meta.routeLabel)}</span>
        </a>
      </div>
    `, { maxWidth: 280 });
    return marker;
  }

  function updateMainAnchorMarker(selectedDesaName = '', openPopup = false) {
    updatePetaAnchorLegend(selectedDesaName);
    if (!mainMap) return;
    if (mainAnchorMarker) {
      mainMap.removeLayer(mainAnchorMarker);
    }
    mainAnchorMarker = createRoleAnchorMarker(mainMap, selectedDesaName);
    if (openPopup && mainAnchorMarker) {
      mainAnchorMarker.openPopup();
    }
  }

  function createPinIcon(kelompok) {
    let color = '#5B21B6';
    if (kelompok === 'Kelompok Anak') {
      color = '#2563EB';
    } else if (kelompok === 'Kelompok Lanjut Usia & Disabilitas') {
      color = '#5B21B6';
    } else if (kelompok === 'Kelompok Ketunaan Sosial & Penyimpangan Perilaku') {
      color = '#F97316';
    } else if (kelompok === 'Kelompok Kerentanan Sosial, Keluarga & Bencana') {
      color = '#16A34A';
    }

    return L.divIcon({
      className: 'navisos-pin-marker',
      iconSize: [30, 40],
      iconAnchor: [15, 39],
      popupAnchor: [0, -34],
      tooltipAnchor: [0, 2],
      html: `
        <svg width="30" height="40" viewBox="0 0 24 32" xmlns="http://www.w3.org/2000/svg">
          <path d="M12 1.5C6.75 1.5 2.5 5.75 2.5 11c0 6.9 8.2 16.5 9.1 17.6a.55.55 0 0 0 .8 0C13.3 27.5 21.5 17.9 21.5 11c0-5.25-4.25-9.5-9.5-9.5z" fill="${color}" stroke="#FFFFFF" stroke-width="2"/>
          <circle cx="12" cy="11" r="3.3" fill="#FFFFFF"/>
        </svg>
      `
    });
  }

  function buildRouteIconSvg() {
    return `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="3 11 22 2 13 21 11 13 3 11"/></svg>`;
  }

  function buildGmapsRouteUrl(lat, lng) {
    const la = parseCoord(lat);
    const lo = parseCoord(lng);
    if (la == null || lo == null) return '#';
    return `https://www.google.com/maps/dir/?api=1&destination=${la.toFixed(6)},${lo.toFixed(6)}&travelmode=driving`;
  }

  function createClusterIcon(cluster) {
    return L.divIcon({
      html: `<div class="custom-cluster-icon" style="width:36px;height:36px;">${cluster.getChildCount()}</div>`,
      className: '',
      iconSize: [36, 36]
    });
  }

  function buildPopupHtml(row) {
    const gmapsUrl = buildGmapsRouteUrl(row.latitude, row.longitude);
    const photoHtml = row.fotoUrl
      ? `<button type="button" data-popup-photo="${escapeHtml(row.fotoUrl)}" data-popup-name="${escapeHtml(row.nama)}" style="padding:0;border:none;background:none;cursor:pointer;width:100%;border-radius:10px;overflow:hidden;border:1px solid var(--border-subtle);">
           <img src="${escapeHtml(row.fotoUrl)}" alt="Kondisi ${escapeHtml(row.nama)}" style="width:100%;height:110px;object-fit:cover;display:block;" />
         </button>`
      : '';

    return `
      <div style="display:flex;flex-direction:column;gap:6px;min-width:240px;">
        ${photoHtml}
        <div style="font-weight:700;font-size:15px;line-height:1.25;">${escapeHtml(row.nama)}</div>
        <div style="font-size:12px;font-weight:600;color:var(--primary);">${escapeHtml(row.desa)} &bull; RT ${escapeHtml(row.rt || '001')}</div>
        <div style="font-size:12px;color:var(--text-secondary);"><strong>Alamat:</strong> ${escapeHtml(row.alamat || '-')}</div>
        <div style="font-size:12px;color:var(--text-secondary);"><strong>Jenis PPKS:</strong> ${escapeHtml(row.jenisPpks)}</div>
        <div style="font-size:12px;color:var(--text-secondary);"><strong>Bantuan:</strong> ${escapeHtml(row.bantuanDiterima || 'Belum ada')}</div>
        <div style="display:flex;gap:6px;margin-top:4px;">
          <a href="${gmapsUrl}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm" style="flex:1;min-height:34px;color:#fff;">
            ${buildRouteIconSvg()}
            <span>Navigasi ke Lokasi</span>
          </a>
          <button type="button" class="btn btn-outline btn-sm" data-popup-detail="${escapeHtml(row.idPpks)}" style="min-height:34px;">
            Detail
          </button>
        </div>
      </div>
    `;
  }

  function resolveDesaCoords(desaName) {
    const targetName = String(desaName || '').trim().toLowerCase();
    const obj = AppState.desa.find((d) => String(d.Nama_Desa || '').trim().toLowerCase() === targetName);
    let lat = obj ? parseCoord(obj.Lat_Pusat) : null;
    let lng = obj ? parseCoord(obj.Lng_Pusat) : null;

    if (lat == null || lng == null) {
      const sample = AppState.ppks.find(
        (r) => String(r.desa || '').trim().toLowerCase() === targetName && parseCoord(r.latitude) != null && parseCoord(r.longitude) != null
      );
      if (sample) {
        lat = parseCoord(sample.latitude);
        lng = parseCoord(sample.longitude);
      } else {
        const [kLat, kLng] = getKecamatanCenterCoords();
        lat = kLat;
        lng = kLng;
      }
    }
    return [lat, lng];
  }

  function initOrRefreshMainMap() {
    if (!window.L) return;
    const [lat, lng, zoom] = getDefaultMapCenter();
    if (!mainMap) {
      mainMap = L.map('main-map', {
        zoomControl: false,
        preferCanvas: true,
        fadeAnimation: false
      }).setView([lat, lng], zoom);
      mainTileLayer = createFastTileLayer(AppState.mapPrefs.main.layer, AppState.mapPrefs.main.hideSymbols).addTo(mainMap);
      mainCluster = L.markerClusterGroup({
        chunkedLoading: true,
        animate: false,
        animateAddingMarkers: false,
        disableClusteringAtZoom: 14,
        maxClusterRadius: 40,
        iconCreateFunction: createClusterIcon
      });
      mainMap.addLayer(mainCluster);
    }

    const selectedDesa = document.getElementById('map-select-desa')?.value || '';
    updateMainAnchorMarker(selectedDesa);

    mainMap.invalidateSize(false);
    if (selectedDesa && (!AppState.user || AppState.user.role !== 'ADMIN_DESA')) {
      flyMapToDesa(selectedDesa);
    } else {
      mainMap.setView([lat, lng], zoom, { animate: false });
    }
    renderMainMapMarkers();
  }

  function getMapInstanceByTarget(target) {
    if (target === 'main') return mainMap;
    if (target === 'picker') return pickerMap;
    return null;
  }

  function applyMapTiles(target) {
    const mapObj = getMapInstanceByTarget(target);
    if (!mapObj) return;
    const pref = AppState.mapPrefs[target];
    const newLayer = createFastTileLayer(pref.layer, pref.hideSymbols).addTo(mapObj);

    if (target === 'main') {
      if (mainTileLayer) mapObj.removeLayer(mainTileLayer);
      mainTileLayer = newLayer;
    } else if (target === 'picker') {
      if (pickerTileLayer) mapObj.removeLayer(pickerTileLayer);
      pickerTileLayer = newLayer;
    }
  }

  function setMainMapFullscreen(active) {
    AppState.isMapFullscreen = active;
    const container = document.getElementById('main-map-container');
    const btn = document.getElementById('btn-map-fullscreen');
    if (container) container.classList.toggle('is-fullscreen', active);
    document.body.style.overflow = active ? 'hidden' : '';

    if (btn) {
      btn.classList.toggle('is-fullscreen-active', active);
      btn.setAttribute('title', active ? 'Kembali Semula' : 'Perbesar Peta Layar Penuh');
      btn.setAttribute('aria-label', active ? 'Kembali semula dari layar penuh' : 'Perbesar peta layar penuh');
      const iconEl = btn.querySelector('i');
      const lblEl = btn.querySelector('.fullscreen-back-lbl');
      if (iconEl) iconEl.setAttribute('data-lucide', active ? 'minimize-2' : 'maximize-2');
      if (lblEl) lblEl.classList.toggle('hidden', !active);
      refreshIcons();
    }

    if (mainMap) {
      mainMap.invalidateSize(false);
      setTimeout(() => mainMap.invalidateSize(false), 90);
    }
  }

  function handleMapControl(target, ctrl) {
    const mapObj = getMapInstanceByTarget(target);
    const pref = AppState.mapPrefs[target];
    if (!mapObj || !pref) return;

    if (ctrl === 'layer') {
      pref.layer = pref.layer === 'osm' ? 'sat' : 'osm';
      const btn = document.querySelector(`[data-map-target="${target}"][data-map-ctrl="layer"]`);
      if (btn) btn.classList.toggle('is-sat', pref.layer === 'sat');
      applyMapTiles(target);
    } else if (ctrl === 'symbols') {
      pref.hideSymbols = !pref.hideSymbols;
      const btn = document.querySelector(`[data-map-target="${target}"][data-map-ctrl="symbols"]`);
      if (btn) {
        btn.classList.toggle('is-active', pref.hideSymbols);
        btn.setAttribute(
          'title',
          pref.hideSymbols
            ? 'Hanya Jalan Saja (Klik untuk tampilkan semua atribut)'
            : 'Menampilkan Semua Atribut (Klik untuk hanya jalan saja)'
        );
        const iconEl = btn.querySelector('i');
        if (iconEl) iconEl.setAttribute('data-lucide', pref.hideSymbols ? 'eye-off' : 'eye');
        refreshIcons();
      }
      applyMapTiles(target);
    } else if (ctrl === 'focus') {
      if (target === 'picker') {
        const lat = parseCoord(document.getElementById('inp-lat').value);
        const lng = parseCoord(document.getElementById('inp-lng').value);
        if (lat != null && lng != null) {
          mapObj.setView([lat, lng], 16, { animate: true });
        } else {
          const [dLat, dLng, dZoom] = getDefaultMapCenter();
          mapObj.setView([dLat, dLng], dZoom, { animate: true });
        }
      } else {
        const selDesa = document.getElementById('map-select-desa')?.value || '';
        updateMainAnchorMarker(selDesa, true);
        if (selDesa && (!AppState.user || AppState.user.role !== 'ADMIN_DESA')) {
          const [dLat, dLng] = resolveDesaCoords(selDesa);
          mapObj.setView([dLat, dLng], 14, { animate: true });
        } else {
          const [aLat, aLng, aZoom] = getDefaultMapCenter();
          mapObj.setView([aLat, aLng], aZoom, { animate: true });
        }
      }
    } else if (ctrl === 'zoom-in') {
      mapObj.zoomIn();
    } else if (ctrl === 'zoom-out') {
      mapObj.zoomOut();
    } else if (ctrl === 'fullscreen' && target === 'main') {
      setMainMapFullscreen(!AppState.isMapFullscreen);
    }
  }

  function flyMapToKecamatan() {
    if (!mainMap) return;
    const [kLat, kLng] = getKecamatanCenterCoords();
    mainMap.invalidateSize(false);
    mainMap.setView([kLat, kLng], 13, { animate: false });
  }

  function flyMapToDesa(desaName) {
    if (!mainMap) return;
    const [lat, lng] = resolveDesaCoords(desaName);
    mainMap.invalidateSize(false);
    mainMap.setView([lat, lng], 14, { animate: false });
  }

  function renderMainMapMarkers() {
    if (!mainCluster) return;
    const fDesa = document.getElementById('map-select-desa').value;
    const fKelompok = document.getElementById('map-filter-kelompok').value;
    const fJenis = document.getElementById('map-filter-jenis').value;
    const fBantuan = document.getElementById('map-filter-bantuan').value;

    const filtered = AppState.ppks.filter((r) => {
      if (parseCoord(r.latitude) == null || parseCoord(r.longitude) == null) return false;
      if (fDesa && r.desa !== fDesa) return false;
      if (fKelompok && r.kelompokPpks !== fKelompok) return false;
      if (fJenis && r.jenisPpks !== fJenis) return false;
      if (fBantuan && !(r.bantuanDiterima || '').split(',').map((s) => s.trim()).includes(fBantuan)) return false;
      return true;
    });

    mainCluster.clearLayers();
    filtered.forEach((r) => {
      const m = L.marker([parseCoord(r.latitude), parseCoord(r.longitude)], { icon: createPinIcon(r.kelompokPpks) });
      m.bindTooltip(escapeHtml(r.nama || 'Tanpa Nama'), {
        permanent: true,
        direction: 'bottom',
        offset: [0, 4],
        className: 'ppks-pin-label',
        interactive: false
      });
      m.bindPopup(buildPopupHtml(r), { maxWidth: 290 });
      mainCluster.addLayer(m);
    });

    const countEl = document.getElementById('main-map-count');
    if (countEl) countEl.textContent = filtered.length.toLocaleString('id-ID');
  }

  function initOrRefreshPickerMap() {
    if (!window.L) return;
    const latInput = document.getElementById('inp-lat');
    const lngInput = document.getElementById('inp-lng');
    const [defLat, defLng] = getDefaultMapCenter();
    const lat = parseCoord(latInput.value) || defLat;
    const lng = parseCoord(lngInput.value) || defLng;

    if (!pickerMap) {
      pickerMap = L.map('picker-map', { zoomControl: false, fadeAnimation: false }).setView([lat, lng], 15);
      pickerTileLayer = createFastTileLayer(AppState.mapPrefs.picker.layer, AppState.mapPrefs.picker.hideSymbols).addTo(pickerMap);
      pickerMarker = L.marker([lat, lng], { draggable: true }).addTo(pickerMap);
      pickerMarker.on('dragend', () => {
        const pos = pickerMarker.getLatLng();
        latInput.value = pos.lat.toFixed(6);
        lngInput.value = pos.lng.toFixed(6);
      });
      pickerMap.on('click', (e) => {
        pickerMarker.setLatLng(e.latlng);
        latInput.value = e.latlng.lat.toFixed(6);
        lngInput.value = e.latlng.lng.toFixed(6);
      });
    }
    pickerMap.invalidateSize(false);
    pickerMarker.setLatLng([lat, lng]);
    pickerMap.setView([lat, lng], 15, { animate: false });
  }

  function syncMarkerFromInputs() {
    const lat = parseCoord(document.getElementById('inp-lat').value);
    const lng = parseCoord(document.getElementById('inp-lng').value);
    if (pickerMap && pickerMarker && lat != null && lng != null) {
      pickerMarker.setLatLng([lat, lng]);
      pickerMap.setView([lat, lng], Math.max(pickerMap.getZoom() || 15, 15), { animate: false });
    }
  }

  function updateGpsStrip(text, stateClass = '') {
    const box = document.getElementById('gps-accuracy-info');
    const lbl = document.getElementById('gps-accuracy-text');
    if (!box || !lbl) return;
    box.className = `gps-accuracy-strip ${stateClass}`.trim();
    lbl.textContent = text;
  }

  function drawPickerAccuracy(lat, lng, accuracyMeters) {
    if (!pickerMap) return;
    if (pickerAccuracyCircle) {
      pickerMap.removeLayer(pickerAccuracyCircle);
      pickerAccuracyCircle = null;
    }
    if (accuracyMeters && accuracyMeters < 1000) {
      pickerAccuracyCircle = L.circle([lat, lng], {
        radius: accuracyMeters,
        color: '#F97316',
        fillColor: '#F97316',
        fillOpacity: 0.12,
        weight: 1.5
      }).addTo(pickerMap);
    }
  }

  function handleGetCurrentGPS() {
    if (!navigator.geolocation) {
      showToast('Browser tidak mendukung GPS Geolocation.', 'warning');
      return;
    }
    updateGpsStrip('Membaca posisi GPS terbaru...');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(6);
        const lng = pos.coords.longitude.toFixed(6);
        const acc = Math.round(pos.coords.accuracy || 0);
        document.getElementById('inp-lat').value = lat;
        document.getElementById('inp-lng').value = lng;
        syncMarkerFromInputs();
        drawPickerAccuracy(Number(lat), Number(lng), acc);
        const isGood = acc > 0 && acc <= 25;
        updateGpsStrip(
          `Akurasi GPS: ±${acc} meter${isGood ? ' (Presisi Baik)' : ' — tekan Kalibrasi GPS atau geser pin bila melenceng'}.`,
          isGood ? 'good' : 'warn'
        );
        showToast(`Lokasi GPS diambil (±${acc} m).`, 'success');
      },
      () => {
        updateGpsStrip('Gagal membaca GPS. Pastikan izin lokasi aktif.', 'warn');
        showToast('Gagal membaca GPS. Pastikan izin lokasi diaktifkan.', 'error');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 0 }
    );
  }

  function handleCalibrateGPS() {
    if (!navigator.geolocation) {
      showToast('Browser tidak mendukung GPS Geolocation.', 'warning');
      return;
    }
    if (gpsWatchId !== null) {
      navigator.geolocation.clearWatch(gpsWatchId);
      gpsWatchId = null;
    }

    const btn = document.getElementById('btn-calibrate-gps');
    btn.disabled = true;
    btn.innerHTML = '<span>Mengkalibrasi...</span>';
    updateGpsStrip('Mengkalibrasi sinyal satelit GPS (mengambil sampel terbaik)...');

    let bestPos = null;
    let sampleCount = 0;

    const finishCalibration = () => {
      if (gpsWatchId !== null) {
        navigator.geolocation.clearWatch(gpsWatchId);
        gpsWatchId = null;
      }
      btn.disabled = false;
      btn.innerHTML = '<i data-lucide="refresh-cw" style="width:14px;height:14px;"></i><span>Kalibrasi / Refresh GPS</span>';
      refreshIcons();

      if (bestPos) {
        const lat = bestPos.coords.latitude.toFixed(6);
        const lng = bestPos.coords.longitude.toFixed(6);
        const acc = Math.round(bestPos.coords.accuracy || 0);
        document.getElementById('inp-lat').value = lat;
        document.getElementById('inp-lng').value = lng;
        syncMarkerFromInputs();
        drawPickerAccuracy(Number(lat), Number(lng), acc);
        const isGood = acc <= 25;
        updateGpsStrip(
          `Kalibrasi selesai (${sampleCount} sampel) • Akurasi terbaik: ±${acc} meter.`,
          isGood ? 'good' : 'warn'
        );
        showToast(`Kalibrasi GPS selesai! Akurasi terbaik ±${acc} meter.`, 'success');
      } else {
        updateGpsStrip('Kalibrasi gagal. Aktifkan GPS perangkat atau geser pin secara manual.', 'warn');
        showToast('Tidak dapat memperoleh sinyal GPS.', 'error');
      }
    };

    const timerId = setTimeout(finishCalibration, 7000);

    gpsWatchId = navigator.geolocation.watchPosition(
      (pos) => {
        sampleCount += 1;
        if (!bestPos || pos.coords.accuracy < bestPos.coords.accuracy) {
          bestPos = pos;
          const accNow = Math.round(pos.coords.accuracy || 0);
          document.getElementById('inp-lat').value = pos.coords.latitude.toFixed(6);
          document.getElementById('inp-lng').value = pos.coords.longitude.toFixed(6);
          syncMarkerFromInputs();
          drawPickerAccuracy(pos.coords.latitude, pos.coords.longitude, accNow);
          updateGpsStrip(`Kalibrasi berjalan (sampel #${sampleCount}) • Akurasi saat ini: ±${accNow} m...`);
        }
        if (bestPos && bestPos.coords.accuracy <= 12 && sampleCount >= 2) {
          clearTimeout(timerId);
          finishCalibration();
        }
      },
      () => {
        clearTimeout(timerId);
        finishCalibration();
      },
      { enableHighAccuracy: true, timeout: 7000, maximumAge: 0 }
    );
  }

  // ==========================================================================
  // DATA TABLE, DETAIL MODAL, EXPORT (Tanpa Kolom NIK)
  // ==========================================================================
  function getFilteredPPKS() {
    const q = (document.getElementById('data-search').value || '').trim().toLowerCase();
    const fDesa = document.getElementById('data-filter-desa').value;
    const fKelompok = document.getElementById('data-filter-kelompok').value;
    const fJenis = document.getElementById('data-filter-jenis').value;
    const fBantuan = document.getElementById('data-filter-bantuan').value;

    return AppState.ppks.filter((r) => {
      if (fDesa && r.desa !== fDesa) return false;
      if (fKelompok && r.kelompokPpks !== fKelompok) return false;
      if (fJenis && r.jenisPpks !== fJenis) return false;
      if (fBantuan && !(r.bantuanDiterima || '').split(',').map((s) => s.trim()).includes(fBantuan)) return false;
      if (q) {
        const hay = `${r.idPpks} ${r.nama} ${r.alamat} ${r.desa} ${r.rt} ${r.jenisPpks}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderDataTable() {
    const filtered = getFilteredPPKS();
    document.getElementById('data-stat-total').textContent = filtered.length.toLocaleString('id-ID');

    const tbody = document.getElementById('ppks-table-body');
    const emptyEl = document.getElementById('ppks-empty-state');
    const pagBar = document.getElementById('ppks-pagination');

    if (!filtered.length) {
      tbody.innerHTML = '';
      emptyEl.classList.remove('hidden');
      pagBar.classList.add('hidden');
      return;
    }

    emptyEl.classList.add('hidden');
    pagBar.classList.remove('hidden');

    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    if (AppState.dataPage > totalPages) AppState.dataPage = totalPages;
    const start = (AppState.dataPage - 1) * PAGE_SIZE;
    const slice = filtered.slice(start, start + PAGE_SIZE);

    tbody.innerHTML = slice.map((r, idx) => {
      const displayNo = r.no || (start + idx + 1);
      const aids = (r.bantuanDiterima || '').split(',').map((s) => s.trim()).filter(Boolean);
      const aidBadges = aids.length
        ? aids.map((a) => `<span class="badge badge-mint">${escapeHtml(a)}</span>`).join(' ')
        : '<span class="badge badge-neutral">-</span>';

      const hasCoords = parseCoord(r.latitude) != null && parseCoord(r.longitude) != null;
      const routeBtn = hasCoords
        ? `<a href="${buildGmapsRouteUrl(r.latitude, r.longitude)}" target="_blank" rel="noopener noreferrer" class="btn-rute-maps" title="Buka Rute Google Maps Langsung ke Lokasi">
             ${buildRouteIconSvg()}
             <span>Rute Maps</span>
           </a>`
        : '<span style="color:var(--text-muted);font-size:12px;">-</span>';

      const photoBtn = r.fotoUrl
        ? `<button type="button" class="btn-lihat-foto" data-photo-url="${escapeHtml(r.fotoUrl)}" data-photo-name="${escapeHtml(r.nama)}">
             <i data-lucide="image" style="width:13px;height:13px;"></i>
             <span>Lihat Foto</span>
           </button>`
        : '<span style="color:var(--text-muted);font-size:12px;">-</span>';

      return `
        <tr>
          <td>
            <strong style="color:var(--primary);display:block;">${escapeHtml(r.idPpks)}</strong>
            <span style="font-size:12px;color:var(--text-muted);">No. ${escapeHtml(displayNo)}</span>
          </td>
          <td>
            <div style="font-weight:600;">${escapeHtml(r.nama)}</div>
            <div style="font-size:12px;color:var(--text-muted);">${escapeHtml(r.tempatLahir || r.desa)}</div>
          </td>
          <td>
            <span class="badge badge-info" style="margin-bottom:4px;">${escapeHtml(r.desa)}</span>
            <div style="font-size:12px;color:var(--text-secondary);">${escapeHtml(r.alamat)} (RT ${escapeHtml(r.rt || '001')})</div>
          </td>
          <td>
            <div style="font-weight:600;">${escapeHtml(r.jenisPpks)}</div>
            <div style="font-size:12px;color:var(--text-muted);">${escapeHtml(r.kelompokPpks)}</div>
          </td>
          <td><div style="display:flex;flex-wrap:wrap;gap:4px;">${aidBadges}</div></td>
          <td>
            <div class="lokasi-foto-stack">
              ${routeBtn}
              ${photoBtn}
            </div>
          </td>
          <td style="text-align:right;">
            <div class="table-action-group">
              <button type="button" class="table-action-pill" data-view-id="${escapeHtml(r.idPpks)}">Detail</button>
              <button type="button" class="table-action-pill edit" data-edit-id="${escapeHtml(r.idPpks)}">Edit</button>
              <button type="button" class="table-action-pill delete" data-del-id="${escapeHtml(r.idPpks)}">Hapus</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    // Bind row action listeners
    tbody.querySelectorAll('[data-photo-url]').forEach((b) => {
      b.addEventListener('click', () => openPhotoPreviewModal(b.getAttribute('data-photo-url'), b.getAttribute('data-photo-name')));
    });
    tbody.querySelectorAll('[data-view-id]').forEach((b) => {
      b.addEventListener('click', () => openDetailModal(b.getAttribute('data-view-id')));
    });
    tbody.querySelectorAll('[data-edit-id]').forEach((b) => {
      b.addEventListener('click', () => startEditPPKS(b.getAttribute('data-edit-id')));
    });
    tbody.querySelectorAll('[data-del-id]').forEach((b) => {
      b.addEventListener('click', () => confirmDeletePPKS(b.getAttribute('data-del-id')));
    });

    // Pagination
    document.getElementById('ppks-page-info').textContent = `Menampilkan ${start + 1}–${Math.min(start + PAGE_SIZE, filtered.length)} dari ${filtered.length} data PPKS`;
    const pillsEl = document.getElementById('ppks-page-pills');
    const pills = [];
    pills.push(`<button type="button" class="page-pill" ${AppState.dataPage === 1 ? 'disabled' : ''} data-page="${AppState.dataPage - 1}">&lsaquo;</button>`);
    for (let p = 1; p <= totalPages; p++) {
      if (p === 1 || p === totalPages || Math.abs(p - AppState.dataPage) <= 1) {
        pills.push(`<button type="button" class="page-pill ${p === AppState.dataPage ? 'active' : ''}" data-page="${p}">${p}</button>`);
      } else if (pills[pills.length - 1] !== '<span>...</span>') {
        pills.push('<span>...</span>');
      }
    }
    pills.push(`<button type="button" class="page-pill" ${AppState.dataPage === totalPages ? 'disabled' : ''} data-page="${AppState.dataPage + 1}">&rsaquo;</button>`);
    pillsEl.innerHTML = pills.join('');
    pillsEl.querySelectorAll('[data-page]').forEach((b) => {
      b.addEventListener('click', () => {
        const p = Number(b.getAttribute('data-page'));
        if (p >= 1 && p <= totalPages) { AppState.dataPage = p; renderDataTable(); }
      });
    });

    refreshIcons();
  }

  function openDetailModal(idPpks) {
    const r = AppState.ppks.find((x) => x.idPpks === idPpks);
    if (!r) return;

    document.getElementById('detail-id').textContent = r.idPpks;
    document.getElementById('detail-modal-title').textContent = r.nama;
    const gmapsBtn = document.getElementById('detail-btn-gmaps');
    if (r.latitude != null && r.longitude != null) {
      gmapsBtn.href = buildGmapsRouteUrl(r.latitude, r.longitude);
      gmapsBtn.classList.remove('hidden');
    } else {
      gmapsBtn.classList.add('hidden');
    }

    const editBtn = document.getElementById('detail-btn-edit');
    const hideEdit = AppState.currentSection === 'peta' || (AppState.user && AppState.user.role === 'TAMU');
    editBtn.classList.toggle('hidden', hideEdit);
    editBtn.onclick = () => {
      closeModal('modal-detail');
      startEditPPKS(r.idPpks);
    };

    const bantuanText = r.bantuanDiterima
      ? `${r.bantuanDiterima}${r.bantuanLainnya ? ` (${r.bantuanLainnya})` : ''}`
      : 'Belum menerima bantuan';

    document.getElementById('detail-modal-body').innerHTML = `
      <div style="display:grid;grid-template-columns:1fr;gap:16px;">
        ${r.fotoUrl ? `<img src="${escapeHtml(r.fotoUrl)}" alt="Foto ${escapeHtml(r.nama)}" style="width:100%;max-height:240px;object-fit:cover;border-radius:12px;border:1px solid var(--border-subtle);" />` : ''}
        <div style="display:grid;grid-template-columns:repeat(auto-fit, minmax(210px, 1fr));gap:12px;">
          <div class="kpi-sub-card" style="gap:4px;">
            <span style="font-size:11px;color:var(--text-muted);text-transform:uppercase;font-weight:700;">Desa / RT</span>
            <strong>Desa ${escapeHtml(r.desa)} • RT ${escapeHtml(r.rt || '001')}</strong>
          </div>
          <div class="kpi-sub-card" style="gap:4px;">
            <span style="font-size:11px;color:var(--text-muted);text-transform:uppercase;font-weight:700;">Privasi NIK</span>
            <span class="badge badge-mint" style="width:fit-content;">${r.hasNik ? 'NIK Terverifikasi (Terenkripsi)' : 'Belum ada NIK'}</span>
          </div>
          <div class="kpi-sub-card" style="gap:4px;">
            <span style="font-size:11px;color:var(--text-muted);text-transform:uppercase;font-weight:700;">Tempat, Tanggal Lahir</span>
            <span>${escapeHtml(r.tempatLahir || '-')}, ${escapeHtml(r.tanggalLahir || '-')}</span>
          </div>
          <div class="kpi-sub-card" style="gap:4px;">
            <span style="font-size:11px;color:var(--text-muted);text-transform:uppercase;font-weight:700;">Koordinat GPS</span>
            <span class="tabular-nums">${r.latitude != null ? `${r.latitude}, ${r.longitude}` : 'Belum diset'}</span>
          </div>
        </div>
        <div class="kpi-sub-card" style="gap:6px;">
          <span style="font-size:11px;color:var(--text-muted);text-transform:uppercase;font-weight:700;">Alamat Lengkap</span>
          <span>${escapeHtml(r.alamat)}</span>
        </div>
        <div class="kpi-sub-card" style="gap:6px;">
          <span style="font-size:11px;color:var(--text-muted);text-transform:uppercase;font-weight:700;">Klasifikasi PPKS</span>
          <div><span class="badge badge-violet">${escapeHtml(r.kelompokPpks)}</span> — <strong>${escapeHtml(r.jenisPpks)}</strong></div>
        </div>
        <div class="kpi-sub-card" style="gap:6px;">
          <span style="font-size:11px;color:var(--text-muted);text-transform:uppercase;font-weight:700;">Program Bantuan Diterima</span>
          <span>${escapeHtml(bantuanText)}</span>
        </div>
      </div>
    `;
    openModal('modal-detail');
  }

  function openPhotoPreviewModal(url, name) {
    document.getElementById('preview-modal-title').textContent = `Dokumentasi — ${name}`;
    document.getElementById('btn-download-pdf-confirm').classList.add('hidden');
    document.getElementById('preview-modal-body').innerHTML = `
      <img src="${escapeHtml(url)}" alt="Foto ${escapeHtml(name)}" style="max-width:100%;max-height:70vh;border-radius:12px;object-fit:contain;" />
    `;
    openModal('modal-preview');
  }

  // ==========================================================================
  // EXPORTS (Excel, CSV, PDF Preview — STRICTLY NO NIK COLUMN)
  // ==========================================================================
  function handleExport(type) {
    const rows = getFilteredPPKS();
    if (!rows.length) {
      showToast('Tidak ada data untuk diekspor.', 'warning');
      return;
    }

    const exportData = rows.map((r, idx) => ({
      No: idx + 1,
      ID_PPKS: r.idPpks,
      Desa: r.desa,
      RT: r.rt || '001',
      Nama_Warga: r.nama,
      Tempat_Lahir: r.tempatLahir || '-',
      Tanggal_Lahir: r.tanggalLahir || '-',
      Alamat: r.alamat,
      Kelompok_PPKS: r.kelompokPpks,
      Jenis_PPKS: r.jenisPpks,
      Bantuan_Diterima: r.bantuanDiterima || '-',
      Bantuan_Lainnya: r.bantuanLainnya || '-',
      Koordinat: r.latitude != null ? `${r.latitude}, ${r.longitude}` : '-'
    }));

    const stamp = new Date().toISOString().slice(0, 10);

    if (type === 'xlsx' && window.XLSX) {
      const ws = XLSX.utils.json_to_sheet(exportData);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Data_PPKS');
      XLSX.writeFile(wb, `NaviSos_PPKS_${stamp}.xlsx`);
      showToast('Laporan Excel (.xlsx) berhasil diunduh (tanpa kolom NIK).', 'success');
    } else if (type === 'csv') {
      const headers = Object.keys(exportData[0]);
      const csvLines = [headers.join(',')].concat(
        exportData.map((obj) => headers.map((h) => `"${String(obj[h]).replace(/"/g, '""')}"`).join(','))
      );
      const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `NaviSos_PPKS_${stamp}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('Laporan CSV berhasil diunduh (tanpa kolom NIK).', 'success');
    } else if (type === 'pdf' && window.jspdf) {
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF({ orientation: 'landscape' });
      const scopeTitle = AppState.user && AppState.user.role === 'ADMIN_DESA'
        ? `Desa ${AppState.user.desaBinaan}`
        : 'Kecamatan Mataraman (15 Desa)';

      doc.setFontSize(14);
      doc.text(`Laporan Data PPKS — ${AppState.config.APP_NAME || 'NaviSos'}`, 14, 15);
      doc.setFontSize(10);
      doc.text(`Wilayah: ${scopeTitle} | Dicetak: ${stamp} | Catatan: Kolom NIK disamarkan demi privasi`, 14, 21);

      doc.autoTable({
        startY: 26,
        head: [['No', 'ID', 'Desa / RT', 'Nama Warga', 'Alamat', 'Jenis PPKS', 'Bantuan']],
        body: rows.map((r, i) => [
          i + 1,
          r.idPpks,
          `${r.desa} (RT ${r.rt || '001'})`,
          r.nama,
          r.alamat,
          r.jenisPpks,
          r.bantuanDiterima || '-'
        ]),
        styles: { fontSize: 8 },
        headStyles: { fillColor: [109, 40, 217] }
      });

      AppState.pendingPdfDoc = doc;
      AppState.pendingPdfName = `NaviSos_PPKS_${stamp}.pdf`;
      const blobUrl = doc.output('bloburl');
      document.getElementById('preview-modal-title').textContent = 'Pratinjau Laporan PDF (Tanpa Kolom NIK)';
      document.getElementById('btn-download-pdf-confirm').classList.remove('hidden');
      document.getElementById('preview-modal-body').innerHTML = `
        <iframe src="${blobUrl}" title="Pratinjau PDF NaviSos" style="width:100%;height:65vh;border:none;border-radius:10px;"></iframe>
      `;
      openModal('modal-preview');
    }

    if (isGasConfigured() && AppState.token) {
      apiPost('logExport', { format: type.toUpperCase(), count: rows.length }).catch(() => {});
    }
  }

  // ==========================================================================
  // FORM INPUT / EDIT PPKS (Optimistic UI + Rollback + Image Compression)
  // ==========================================================================
  function resetPPKSForm() {
    document.getElementById('ppks-form').reset();
    document.getElementById('inp-id-ppks').value = '';
    document.getElementById('form-page-title').textContent = 'Tambah Data PPKS';
    if (pickerMap && pickerAccuracyCircle) {
      pickerMap.removeLayer(pickerAccuracyCircle);
      pickerAccuracyCircle = null;
    }
    updateGpsStrip('Klik "Kalibrasi / Refresh GPS" untuk membaca akurasi terbaik, atau geser pin di peta.');
    clearPhotoPreview();
    AppState.pendingPhotoRemoved = false;

    const isKecamatan = AppState.user && AppState.user.role === 'ADMIN_KECAMATAN';
    const desaSel = document.getElementById('inp-desa');
    if (!isKecamatan && AppState.user) {
      desaSel.value = AppState.user.desaBinaan;
      desaSel.disabled = true;
    } else {
      desaSel.disabled = false;
    }

    const [lat, lng] = getDefaultMapCenter();
    document.getElementById('inp-lat').value = lat.toFixed(6);
    document.getElementById('inp-lng').value = lng.toFixed(6);
    document.getElementById('wrap-bantuan-lainnya').classList.add('hidden');
    populateJenisDropdown();
    clearFormErrors();
  }

  function startEditPPKS(idPpks) {
    const r = AppState.ppks.find((x) => x.idPpks === idPpks);
    if (!r) return;
    resetPPKSForm();

    document.getElementById('inp-id-ppks').value = r.idPpks;
    document.getElementById('form-page-title').textContent = `Edit Data PPKS — ${r.idPpks}`;
    document.getElementById('inp-desa').value = r.desa;
    document.getElementById('inp-nama').value = r.nama;
    document.getElementById('inp-nik').value = ''; // NIK mentah tidak pernah dikirim ke browser
    document.getElementById('inp-tempat-lahir').value = r.tempatLahir || '';
    document.getElementById('inp-tanggal-lahir').value = r.tanggalLahir || '';
    document.getElementById('inp-alamat').value = r.alamat || '';
    document.getElementById('inp-rt').value = r.rt || '001';

    document.getElementById('inp-kelompok').value = r.kelompokPpks;
    populateJenisDropdown();
    document.getElementById('inp-jenis').value = r.jenisPpks;

    const aids = (r.bantuanDiterima || '').split(',').map((s) => s.trim()).filter(Boolean);
    document.querySelectorAll('#inp-bantuan-list input[type="checkbox"]').forEach((chk) => {
      chk.checked = aids.includes(chk.value);
    });
    toggleBantuanLainnya();
    document.getElementById('inp-bantuan-lainnya').value = r.bantuanLainnya || '';

    if (r.latitude != null) document.getElementById('inp-lat').value = r.latitude;
    if (r.longitude != null) document.getElementById('inp-lng').value = r.longitude;

    if (r.fotoUrl) {
      document.getElementById('photo-preview-img').src = r.fotoUrl;
      document.getElementById('photo-dropzone').classList.add('hidden');
      document.getElementById('photo-preview-box').classList.remove('hidden');
    }

    navigateTo('input');
  }

  function compressImageFile(file, maxW, quality, keepPng, onDone) {
    if (!file || !file.type || !file.type.startsWith('image/')) {
      showToast('Mohon unggah file gambar (JPG/PNG/WebP).', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const scale = img.width > maxW ? maxW / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        const usePng = keepPng && file.type === 'image/png';
        const dataUrl = usePng
          ? canvas.toDataURL('image/png')
          : canvas.toDataURL('image/jpeg', quality);
        onDone(dataUrl);
      };
      img.src = ev.target.result;
    };
    reader.readAsDataURL(file);
  }

  function processPhotoFile(file) {
    compressImageFile(file, 800, 0.75, false, (dataUrl) => {
      AppState.pendingPhotoBase64 = dataUrl;
      AppState.pendingPhotoRemoved = false;
      document.getElementById('photo-preview-img').src = dataUrl;
      document.getElementById('photo-dropzone').classList.add('hidden');
      document.getElementById('photo-preview-box').classList.remove('hidden');
    });
  }

  function processLoginImageFile(file) {
    compressImageFile(file, 1000, 0.82, false, (dataUrl) => {
      AppState.pendingLoginImgBase64 = dataUrl;
      updateCfgLoginImgPreview(dataUrl);
      showToast('Gambar siap disimpan. Klik Simpan Konfigurasi untuk menerapkan.', 'info');
    });
  }

  function clearPhotoPreview() {
    AppState.pendingPhotoBase64 = '';
    AppState.pendingPhotoRemoved = true;
    document.getElementById('inp-foto-file').value = '';
    document.getElementById('photo-preview-img').src = '';
    document.getElementById('photo-preview-box').classList.add('hidden');
    document.getElementById('photo-dropzone').classList.remove('hidden');
  }

  function clearFormErrors() {
    document.querySelectorAll('#ppks-form .field-error').forEach((e) => e.classList.remove('visible'));
    document.querySelectorAll('#ppks-form .form-control').forEach((c) => c.classList.remove('is-invalid'));
  }

  function setFieldError(inputId, msg) {
    const inp = document.getElementById(inputId);
    const err = document.getElementById('err-' + inputId);
    if (inp) inp.classList.add('is-invalid');
    if (err) { err.textContent = msg; err.classList.add('visible'); }
  }

  async function handlePPKSSubmit(e) {
    e.preventDefault();
    clearFormErrors();

    const idPpks = document.getElementById('inp-id-ppks').value.trim();
    const isEdit = Boolean(idPpks);
    const desa = document.getElementById('inp-desa').value.trim();
    const nama = document.getElementById('inp-nama').value.trim();
    const nik = document.getElementById('inp-nik').value.replace(/\D/g, '').trim();
    const alamat = document.getElementById('inp-alamat').value.trim();
    const kelompokPpks = document.getElementById('inp-kelompok').value.trim();
    const jenisPpks = document.getElementById('inp-jenis').value.trim();
    const bantuanList = Array.from(document.querySelectorAll('#inp-bantuan-list input:checked')).map((i) => i.value);
    const bantuanLainnya = document.getElementById('inp-bantuan-lainnya').value.trim();

    let invalid = false;
    if (!desa) { setFieldError('inp-desa', 'Desa wajib dipilih.'); invalid = true; }
    if (!nama) { setFieldError('inp-nama', 'Nama lengkap wajib diisi.'); invalid = true; }
    if (!isEdit && nik.length !== 16) {
      setFieldError('inp-nik', 'NIK wajib tepat 16 digit angka.'); invalid = true;
    } else if (nik && nik.length !== 16) {
      setFieldError('inp-nik', 'NIK harus tepat 16 digit angka.'); invalid = true;
    }
    if (!alamat) { setFieldError('inp-alamat', 'Alamat lengkap wajib diisi.'); invalid = true; }
    if (!kelompokPpks) { setFieldError('inp-kelompok', 'Kelompok PPKS wajib dipilih.'); invalid = true; }
    if (!jenisPpks) { setFieldError('inp-jenis', 'Jenis PPKS wajib dipilih.'); invalid = true; }
    if (bantuanList.includes('Lain-lain') && !bantuanLainnya) {
      setFieldError('inp-bantuan-lainnya', 'Sebutkan bantuan lainnya.'); invalid = true;
    }
    if (invalid) {
      showToast('Mohon periksa kembali isian formulir yang ditandai merah.', 'warning');
      return;
    }

    const payload = {
      idPpks,
      desa,
      nama,
      nik,
      tempatLahir: document.getElementById('inp-tempat-lahir').value.trim(),
      tanggalLahir: document.getElementById('inp-tanggal-lahir').value.trim(),
      alamat,
      rt: (document.getElementById('inp-rt').value.replace(/\D/g, '') || '001').padStart(3, '0').slice(-3),
      kelompokPpks,
      jenisPpks,
      bantuanList,
      bantuanLainnya,
      latitude: document.getElementById('inp-lat').value.trim(),
      longitude: document.getElementById('inp-lng').value.trim(),
      fotoBase64: AppState.pendingPhotoBase64,
      fotoRemoved: AppState.pendingPhotoRemoved
    };

    // Optimistic UI Snapshot
    const snapshot = JSON.parse(JSON.stringify(AppState.ppks));
    const tempId = idPpks || `TEMP-${Date.now()}`;
    const optimisticRow = {
      idPpks: tempId,
      desa: payload.desa,
      nama: payload.nama,
      hasNik: Boolean(nik) || isEdit,
      tempatLahir: payload.tempatLahir,
      tanggalLahir: payload.tanggalLahir,
      alamat: payload.alamat,
      rt: payload.rt,
      kelompokPpks: payload.kelompokPpks,
      jenisPpks: payload.jenisPpks,
      bantuanDiterima: bantuanList.join(', '),
      bantuanLainnya: payload.bantuanLainnya,
      latitude: payload.latitude ? Number(payload.latitude) : null,
      longitude: payload.longitude ? Number(payload.longitude) : null,
      fotoUrl: AppState.pendingPhotoBase64 || (isEdit ? (snapshot.find((x) => x.idPpks === idPpks)?.fotoUrl || '') : '')
    };

    if (isEdit) {
      const idx = AppState.ppks.findIndex((x) => x.idPpks === idPpks);
      if (idx !== -1) AppState.ppks[idx] = { ...AppState.ppks[idx], ...optimisticRow };
    } else {
      AppState.ppks.unshift(optimisticRow);
    }

    navigateTo('data');
    renderAll();
    setSyncIndicator(true);
    showToast('Menyimpan data ke server...', 'info');

    try {
      const res = await apiPost('savePPKS', payload);
      if (!res.success) throw new Error(res.message || 'Gagal menyimpan data.');

      // Ganti record optimistik dengan record resmi dari server
      const idx = AppState.ppks.findIndex((x) => x.idPpks === tempId || x.idPpks === res.record.idPpks);
      if (idx !== -1) AppState.ppks[idx] = res.record;
      storeSet('bootstrap', JSON.stringify({
        user: AppState.user, config: AppState.config, desa: AppState.desa,
        referensi: AppState.referensi, ppks: AppState.ppks, logs: AppState.logs, users: AppState.users
      }));
      renderAll();
      showToast(res.message, 'success');
    } catch (err) {
      // Rollback Optimistic UI
      AppState.ppks = snapshot;
      renderAll();
      showToast(`Rollback: ${err.message}`, 'error');
    } finally {
      setSyncIndicator(false);
    }
  }

  function confirmDeletePPKS(idPpks) {
    const r = AppState.ppks.find((x) => x.idPpks === idPpks);
    if (!r) return;
    document.getElementById('confirm-message').textContent = `Hapus data warga "${r.nama}" (${r.idPpks}) dari Desa ${r.desa}?`;
    AppState.confirmCallback = async () => {
      const snapshot = JSON.parse(JSON.stringify(AppState.ppks));
      AppState.ppks = AppState.ppks.filter((x) => x.idPpks !== idPpks);
      renderAll();
      setSyncIndicator(true);
      try {
        const res = await apiPost('deletePPKS', { idPpks });
        if (!res.success) throw new Error(res.message);
        showToast(res.message, 'success');
      } catch (err) {
        AppState.ppks = snapshot;
        renderAll();
        showToast(`Rollback: ${err.message}`, 'error');
      } finally {
        setSyncIndicator(false);
      }
    };
    openModal('modal-confirm');
  }

  // ==========================================================================
  // MASTER REFERENSI, LOG AKTIVITAS & PENGATURAN
  // ==========================================================================
  function navigateToDesaOnMap(desaName) {
    const targetDesa = String(desaName || '').trim();
    if (!targetDesa) return;
    const sel = document.getElementById('map-select-desa');
    if (sel && (!AppState.user || AppState.user.role !== 'ADMIN_DESA')) {
      sel.value = targetDesa;
    }
    navigateTo('peta');
    setTimeout(() => {
      updateMainAnchorMarker(targetDesa, true);
      flyMapToDesa(targetDesa);
      renderMainMapMarkers();
    }, 240);
  }

  function renderMasterTable() {
    const tab = AppState.masterTab;
    const q = (document.getElementById('master-search').value || '').trim().toLowerCase();
    const head = document.getElementById('master-table-head');
    const body = document.getElementById('master-table-body');
    const isKecamatan = AppState.user && AppState.user.role === 'ADMIN_KECAMATAN';

    document.getElementById('master-count-desa').textContent = `${AppState.desa.length} Wilayah`;
    document.getElementById('master-count-ppks').textContent = `${AppState.referensi.filter((r) => r.Tipe === 'PPKS').length} Jenis PPKS`;

    if (tab === 'DESA') {
      head.innerHTML = `<tr><th>Kode Desa</th><th>Nama Desa</th><th>Titik Koordinat Kantor Desa (Klik ke Peta)</th><th>Status</th>${isKecamatan ? '<th style="text-align:right;">Aksi</th>' : ''}</tr>`;
      const rows = AppState.desa.filter((d) => `${d.Kode_Desa} ${d.Nama_Desa}`.toLowerCase().includes(q));
      body.innerHTML = rows.map((d) => {
        const latNum = parseCoord(d.Lat_Pusat);
        const lngNum = parseCoord(d.Lng_Pusat);
        const coordLabel = (latNum != null && lngNum != null)
          ? `${latNum.toFixed(6)}, ${lngNum.toFixed(6)}`
          : 'Belum diatur';
        return `
        <tr>
          <td><strong style="color:var(--primary);">${escapeHtml(d.Kode_Desa)}</strong></td>
          <td><strong>${escapeHtml(d.Nama_Desa)}</strong></td>
          <td>
            <button type="button" class="btn btn-soft btn-sm" data-goto-desa-map="${escapeHtml(d.Nama_Desa)}" title="Buka Kantor Desa ${escapeHtml(d.Nama_Desa)} di Peta Sebaran" style="gap:6px;">
              <i data-lucide="building-2" style="width:14px;height:14px;"></i>
              <span class="tabular-nums">${escapeHtml(coordLabel)}</span>
              <span style="font-weight:700;">&bull; Peta Sebaran</span>
            </button>
          </td>
          <td><span class="badge ${d.Status_Aktif === 'AKTIF' ? 'badge-mint' : 'badge-danger'}">${escapeHtml(d.Status_Aktif || 'AKTIF')}</span></td>
          ${isKecamatan ? `<td style="text-align:right;"><button type="button" class="btn-action-icon btn-action-edit" data-edit-desa="${escapeHtml(d.Kode_Desa)}" aria-label="Edit Desa ${escapeHtml(d.Nama_Desa)}"><i data-lucide="pencil" style="width:15px;height:15px;"></i></button></td>` : ''}
        </tr>
      `;
      }).join('');
      body.querySelectorAll('[data-goto-desa-map]').forEach((b) => {
        b.addEventListener('click', () => navigateToDesaOnMap(b.getAttribute('data-goto-desa-map')));
      });
      body.querySelectorAll('[data-edit-desa]').forEach((b) => {
        b.addEventListener('click', () => {
          const item = AppState.desa.find((x) => String(x.Kode_Desa) === b.getAttribute('data-edit-desa'));
          openMasterModal(item);
        });
      });
    } else {
      const tipe = tab === 'BANTUAN' ? 'BANTUAN' : 'PPKS';
      head.innerHTML = `<tr><th>Kode</th><th>Kelompok</th><th>Nama Item</th><th>Status</th>${isKecamatan ? '<th style="text-align:right;">Aksi</th>' : ''}</tr>`;
      const rows = AppState.referensi.filter((r) => r.Tipe === tipe && `${r.Kode_Ref} ${r.Kelompok} ${r.Nama_Item}`.toLowerCase().includes(q));
      body.innerHTML = rows.map((r) => `
        <tr>
          <td><strong style="color:var(--primary);">${escapeHtml(r.Kode_Ref)}</strong></td>
          <td><span class="badge badge-violet">${escapeHtml(r.Kelompok)}</span></td>
          <td>${escapeHtml(r.Nama_Item)}</td>
          <td><span class="badge ${r.Status_Aktif === 'AKTIF' ? 'badge-mint' : 'badge-danger'}">${escapeHtml(r.Status_Aktif || 'AKTIF')}</span></td>
          ${isKecamatan ? `<td style="text-align:right;"><button type="button" class="btn-action-icon btn-action-edit" data-edit-ref="${escapeHtml(r.Kode_Ref)}" aria-label="Edit ${escapeHtml(r.Nama_Item)}"><i data-lucide="pencil" style="width:15px;height:15px;"></i></button></td>` : ''}
        </tr>
      `).join('');
      body.querySelectorAll('[data-edit-ref]').forEach((b) => {
        b.addEventListener('click', () => {
          const item = AppState.referensi.find((x) => x.Kode_Ref === b.getAttribute('data-edit-ref'));
          openMasterModal(item);
        });
      });
    }
    refreshIcons();
  }

  function openMasterModal(item = null) {
    const kind = AppState.masterTab;
    document.getElementById('mst-kind').value = kind;
    document.getElementById('master-modal-title').textContent = item
      ? (kind === 'DESA' ? `Edit Kantor Desa — ${item.Nama_Desa}` : `Edit ${kind}`)
      : `Tambah ${kind}`;
    document.getElementById('wrap-mst-coords').classList.toggle('hidden', kind !== 'DESA');
    document.getElementById('wrap-mst-kelompok').classList.toggle('hidden', kind === 'DESA');

    if (kind === 'DESA') {
      document.getElementById('mst-kode').value = item ? item.Kode_Desa : '';
      document.getElementById('mst-nama').value = item ? item.Nama_Desa : '';
      document.getElementById('mst-lat').value = item ? item.Lat_Pusat : String(KANTOR_KEC_COORDS.lat);
      document.getElementById('mst-lng').value = item ? item.Lng_Pusat : String(KANTOR_KEC_COORDS.lng);
      document.getElementById('mst-status').value = item ? (item.Status_Aktif || 'AKTIF') : 'AKTIF';
    } else {
      document.getElementById('mst-kode').value = item ? item.Kode_Ref : '';
      document.getElementById('mst-kelompok').value = item ? item.Kelompok : (kind === 'BANTUAN' ? 'Program Bantuan' : 'Kelompok Anak');
      document.getElementById('mst-nama').value = item ? item.Nama_Item : '';
      document.getElementById('mst-status').value = item ? (item.Status_Aktif || 'AKTIF') : 'AKTIF';
    }
    openModal('modal-master');
  }

  async function handleMasterSubmit(e) {
    e.preventDefault();
    const payload = {
      kind: document.getElementById('mst-kind').value,
      kode: document.getElementById('mst-kode').value.trim(),
      kelompok: document.getElementById('mst-kelompok').value.trim(),
      nama: document.getElementById('mst-nama').value.trim(),
      lat: document.getElementById('mst-lat').value,
      lng: document.getElementById('mst-lng').value,
      status: document.getElementById('mst-status').value
    };
    closeModal('modal-master');
    try {
      const res = await apiPost('saveMaster', payload);
      if (!res.success) throw new Error(res.message);
      showToast(res.message, 'success');
      await syncFromServer(true);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderLogTable() {
    const fAksi = document.getElementById('log-filter-aksi').value;
    const fDesa = document.getElementById('log-filter-desa').value;

    const logs = AppState.logs;
    document.getElementById('log-stat-total').textContent = logs.length.toLocaleString('id-ID');
    document.getElementById('log-stat-mutasi').textContent = logs.filter((l) => ['TAMBAH', 'EDIT'].includes(l.Aksi)).length.toLocaleString('id-ID');
    document.getElementById('log-stat-ekspor').textContent = logs.filter((l) => l.Aksi === 'EKSPOR').length.toLocaleString('id-ID');
    document.getElementById('log-stat-desa').textContent = AppState.desa.length.toLocaleString('id-ID');

    const filtered = logs.filter((l) => {
      if (fAksi && l.Aksi !== fAksi) return false;
      if (fDesa && l.Desa !== fDesa) return false;
      return true;
    });

    const badgeMap = {
      TAMBAH: 'badge-mint',
      EDIT: 'badge-info',
      HAPUS: 'badge-danger',
      EKSPOR: 'badge-violet',
      SETUP: 'badge-warning',
      ADMIN_USER: 'badge-warning'
    };

    document.getElementById('log-table-body').innerHTML = filtered.slice(0, 100).map((l) => `
      <tr>
        <td class="tabular-nums" style="font-size:12.5px;color:var(--text-muted);">${escapeHtml(String(l.Timestamp || '').replace('T', ' ').slice(0, 19))}</td>
        <td><strong>${escapeHtml(l.Username)}</strong></td>
        <td>${escapeHtml(l.Desa)}</td>
        <td><span class="badge ${badgeMap[l.Aksi] || 'badge-neutral'}">${escapeHtml(l.Aksi)}</span></td>
        <td><strong style="color:var(--primary);">${escapeHtml(l.ID_PPKS || '-')}</strong></td>
        <td>${escapeHtml(l.Keterangan)}</td>
      </tr>
    `).join('');
  }

  function updateCfgLoginImgPreview(src) {
    const val = String(src || '').trim();
    const box = document.getElementById('cfg-login-img-preview-box');
    const img = document.getElementById('cfg-login-img-preview');
    const empty = document.getElementById('cfg-login-img-empty');
    const clearBtn = document.getElementById('btn-cfg-clear-login-img');
    if (!box || !img || !empty || !clearBtn) return;

    const showEmpty = () => {
      box.classList.add('hidden');
      empty.classList.remove('hidden');
      clearBtn.classList.add('hidden');
    };

    if (val) {
      box.classList.remove('hidden');
      empty.classList.add('hidden');
      clearBtn.classList.remove('hidden');
      bindImgWithFallback(img, val, null, showEmpty);
    } else {
      bindImgWithFallback(img, '', null, showEmpty);
    }
  }

  function renderSettingsView() {
    document.getElementById('cfg-app-name').value = AppState.config.APP_NAME || 'NaviSos';
    document.getElementById('cfg-app-subtitle').value = AppState.config.APP_SUBTITLE || '';
    document.getElementById('cfg-logo-url').value = AppState.config.LOGO_URL || '';
    document.getElementById('cfg-login-img-url').value = AppState.config.LOGIN_IMAGE_URL || '';
    AppState.pendingLoginImgBase64 = '';
    const fileInput = document.getElementById('cfg-login-img-file');
    if (fileInput) fileInput.value = '';
    updateCfgLoginImgPreview(AppState.config.LOGIN_IMAGE_URL || '');
    document.getElementById('cfg-lat').value = AppState.config.KECAMATAN_LAT || String(KANTOR_KEC_COORDS.lat);
    document.getElementById('cfg-lng').value = AppState.config.KECAMATAN_LNG || String(KANTOR_KEC_COORDS.lng);

    document.getElementById('cfg-ss-id').textContent = AppState.config.SPREADSHEET_ID || '-';
    document.getElementById('cfg-folder-id').textContent = AppState.config.ROOT_FOLDER_ID || '-';
    document.getElementById('cfg-gas-url').textContent = CFG.GAS_URL || '-';

    document.getElementById('users-table-body').innerHTML = AppState.users.map((u) => {
      const roleCls = u.role === 'ADMIN_KECAMATAN' ? 'badge-violet' : (u.role === 'TAMU' ? 'badge-mint' : 'badge-neutral');
      let coordHtml = '<span style="font-size:12px;color:var(--text-muted);">Ikut Master Desa</span>';
      if (u.role !== 'ADMIN_DESA') {
        const uLat = parseCoord(u.latAkun);
        const uLng = parseCoord(u.lngAkun);
        coordHtml = (uLat != null && uLng != null)
          ? `<span class="tabular-nums" style="font-size:12px;">${uLat.toFixed(6)}, ${uLng.toFixed(6)}</span>`
          : `<span style="font-size:12px;color:var(--text-muted);">Kantor Kecamatan</span>`;
      }
      return `
      <tr>
        <td><strong style="color:var(--primary);">${escapeHtml(u.userId)}</strong></td>
        <td>${escapeHtml(u.username)}</td>
        <td>${escapeHtml(u.namaPetugas)}</td>
        <td><span class="badge ${roleCls}">${escapeHtml(u.role)}</span></td>
        <td>${escapeHtml(u.desaBinaan)}</td>
        <td>${coordHtml}</td>
        <td><span class="badge ${u.statusAktif === 'AKTIF' ? 'badge-mint' : 'badge-danger'}">${escapeHtml(u.statusAktif)}</span></td>
        <td style="text-align:right;">
          <div style="display:inline-flex;gap:6px;">
            <button type="button" class="btn-action-icon btn-action-edit" data-edit-user="${escapeHtml(u.userId)}" aria-label="Edit akun ${escapeHtml(u.username)}"><i data-lucide="pencil" style="width:15px;height:15px;"></i></button>
            <button type="button" class="btn-action-icon btn-action-delete" data-del-user="${escapeHtml(u.userId)}" aria-label="Hapus akun ${escapeHtml(u.username)}"><i data-lucide="trash-2" style="width:15px;height:15px;"></i></button>
          </div>
        </td>
      </tr>
    `;
    }).join('');

    document.querySelectorAll('[data-edit-user]').forEach((b) => {
      b.addEventListener('click', () => {
        const usr = AppState.users.find((x) => x.userId === b.getAttribute('data-edit-user'));
        openUserModal(usr);
      });
    });
    document.querySelectorAll('[data-del-user]').forEach((b) => {
      b.addEventListener('click', () => confirmDeleteUser(b.getAttribute('data-del-user')));
    });
    refreshIcons();
  }

  async function handleConfigSubmit(e) {
    e.preventDefault();
    const submitBtn = document.querySelector('#config-form button[type="submit"]');
    const origBtnHtml = submitBtn ? submitBtn.innerHTML : '';
    const payload = {
      APP_NAME: document.getElementById('cfg-app-name').value.trim(),
      APP_SUBTITLE: document.getElementById('cfg-app-subtitle').value.trim(),
      LOGO_URL: document.getElementById('cfg-logo-url').value.trim(),
      LOGIN_IMAGE_URL: document.getElementById('cfg-login-img-url').value.trim(),
      LOGIN_IMAGE_BASE64: AppState.pendingLoginImgBase64 || '',
      KECAMATAN_LAT: document.getElementById('cfg-lat').value.trim(),
      KECAMATAN_LNG: document.getElementById('cfg-lng').value.trim()
    };
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.innerHTML = '<span>Menyimpan...</span>';
    }
    try {
      const res = await apiPost('saveConfig', payload);
      if (!res.success) throw new Error(res.message);

      const serverDidNotProcessImg = Boolean(payload.LOGIN_IMAGE_BASE64) && (!res.config || !res.config.LOGIN_IMAGE_URL);
      const savedCfg = res.config || {
        APP_NAME: payload.APP_NAME,
        APP_SUBTITLE: payload.APP_SUBTITLE,
        LOGO_URL: payload.LOGO_URL,
        LOGIN_IMAGE_URL: serverDidNotProcessImg ? payload.LOGIN_IMAGE_BASE64 : payload.LOGIN_IMAGE_URL,
        KECAMATAN_LAT: payload.KECAMATAN_LAT,
        KECAMATAN_LNG: payload.KECAMATAN_LNG
      };

      AppState.config = { ...AppState.config, ...savedCfg };
      AppState.pendingLoginImgBase64 = '';
      storeSet('bootstrap', JSON.stringify({
        user: AppState.user, config: AppState.config, desa: AppState.desa,
        referensi: AppState.referensi, ppks: AppState.ppks, logs: AppState.logs, users: AppState.users
      }));
      applyBranding();
      renderSettingsView();

      if (serverDidNotProcessImg) {
        showToast('Gambar tampil di browser ini, namun backend GAS belum versi baru. Deploy New Version Kode.gs agar tampil di semua perangkat.', 'warning');
      } else {
        showToast(res.message, 'success');
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.innerHTML = origBtnHtml;
        refreshIcons();
      }
    }
  }

  function fillDefaultUserModalCoords() {
    const [dLat, dLng] = getKecamatanCenterCoords();
    document.getElementById('usr-lat').value = Number(dLat).toFixed(6);
    document.getElementById('usr-lng').value = Number(dLng).toFixed(6);
  }

  function openUserModal(usr = null) {
    document.getElementById('user-modal-title').textContent = usr ? `Edit Akun — ${usr.username}` : 'Tambah Akun Petugas';
    document.getElementById('usr-id').value = usr ? usr.userId : '';
    document.getElementById('usr-username').value = usr ? usr.username : '';
    document.getElementById('usr-nama').value = usr ? usr.namaPetugas : '';
    document.getElementById('usr-role').value = usr ? usr.role : 'ADMIN_DESA';
    document.getElementById('usr-desa').value = usr ? usr.desaBinaan : (AppState.desa[0]?.Nama_Desa || '');
    document.getElementById('usr-password').value = '';
    document.getElementById('usr-status').value = usr ? usr.statusAktif : 'AKTIF';
    document.getElementById('usr-pwd-hint').textContent = usr ? '(kosongkan jika tidak mengubah)' : '(wajib untuk akun baru)';
    const curRole = document.getElementById('usr-role').value;
    document.getElementById('wrap-usr-desa').classList.toggle('hidden', curRole === 'ADMIN_KECAMATAN' || curRole === 'TAMU');
    document.getElementById('wrap-usr-coords').classList.toggle('hidden', curRole === 'ADMIN_DESA');

    if (curRole !== 'ADMIN_DESA') {
      const uLat = usr ? parseCoord(usr.latAkun) : null;
      const uLng = usr ? parseCoord(usr.lngAkun) : null;
      if (uLat != null && uLng != null) {
        document.getElementById('usr-lat').value = uLat.toFixed(6);
        document.getElementById('usr-lng').value = uLng.toFixed(6);
      } else {
        fillDefaultUserModalCoords();
      }
    } else {
      document.getElementById('usr-lat').value = '';
      document.getElementById('usr-lng').value = '';
    }
    openModal('modal-user');
  }

  async function handleUserSubmit(e) {
    e.preventDefault();
    const role = document.getElementById('usr-role').value;
    const desaBinaan = document.getElementById('usr-desa').value;
    let parsedLat = '';
    let parsedLng = '';

    if (role !== 'ADMIN_DESA') {
      const rawLat = document.getElementById('usr-lat').value.trim();
      const rawLng = document.getElementById('usr-lng').value.trim();
      const [defLat, defLng] = getKecamatanCenterCoords();
      parsedLat = rawLat ? parseCoord(rawLat) : defLat;
      parsedLng = rawLng ? parseCoord(rawLng) : defLng;

      if (parsedLat == null || parsedLng == null) {
        showToast('Format Latitude / Longitude akun tidak valid.', 'warning');
        return;
      }
    }

    const payload = {
      userId: document.getElementById('usr-id').value,
      username: document.getElementById('usr-username').value.trim(),
      namaPetugas: document.getElementById('usr-nama').value.trim(),
      role,
      desaBinaan,
      password: document.getElementById('usr-password').value,
      statusAktif: document.getElementById('usr-status').value,
      latAkun: parsedLat,
      lngAkun: parsedLng
    };
    closeModal('modal-user');
    try {
      const res = await apiPost('saveUser', payload);
      if (!res.success) throw new Error(res.message);
      if (AppState.user && payload.userId && payload.userId === AppState.user.userId && role !== 'ADMIN_DESA') {
        AppState.user.latAkun = parsedLat;
        AppState.user.lngAkun = parsedLng;
      }
      showToast(res.message, 'success');
      await syncFromServer(true);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function confirmDeleteUser(userId) {
    const u = AppState.users.find((x) => x.userId === userId);
    if (!u) return;
    document.getElementById('confirm-message').textContent = `Hapus akun "${u.username}" (${u.desaBinaan})?`;
    AppState.confirmCallback = async () => {
      try {
        const res = await apiPost('deleteUser', { userId });
        if (!res.success) throw new Error(res.message);
        showToast(res.message, 'success');
        await syncFromServer(true);
      } catch (err) {
        showToast(err.message, 'error');
      }
    };
    openModal('modal-confirm');
  }

  // ==========================================================================
  // GAS DOC ENGINE (Template Scanner, Form Builder & TTD PIN)
  // ==========================================================================
  async function loadDocEngine(force = false) {
    if (!AppState.token) return;
    if (AppState.docEngine.loaded && !force) {
      renderDocEngineAll();
      return;
    }
    setSyncIndicator(true);
    try {
      const res = await apiPost('deBootstrap');
      if (!res.success) throw new Error(res.message || 'Gagal memuat GAS Doc Engine.');
      const d = res.data || {};
      AppState.docEngine.templates = Array.isArray(d.templates) ? d.templates : [];
      AppState.docEngine.pejabat = Array.isArray(d.pejabat) ? d.pejabat : [];
      AppState.docEngine.dokumen = Array.isArray(d.dokumen) ? d.dokumen : [];
      AppState.docEngine.loaded = true;
      renderDocEngineAll();
      if (force) showToast('Data GAS Doc Engine disinkronkan.', 'success');
    } catch (err) {
      showToast(err.message || 'Pastikan modul DE_*.gs sudah ditambahkan ke Google Apps Script.', 'error');
    } finally {
      setSyncIndicator(false);
    }
  }

  function switchDocEngineTab(tab) {
    AppState.docEngine.tab = tab;
    document.querySelectorAll('[data-doc-tab]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-doc-tab') === tab);
    });
    document.getElementById('doc-panel-buat').classList.toggle('hidden', tab !== 'BUAT');
    document.getElementById('doc-panel-arsip').classList.toggle('hidden', tab !== 'ARSIP');
    const tplPanel = document.getElementById('doc-panel-template');
    if (tplPanel) tplPanel.classList.toggle('hidden', tab !== 'TEMPLATE');
    refreshIcons();
  }

  function renderDocEngineAll() {
    document.getElementById('doc-count-arsip').textContent = AppState.docEngine.dokumen.length.toLocaleString('id-ID');
    renderDocTemplateSelect();
    renderDocWilayahSummary();
    renderDocDynamicForm();
    renderDocSignerSlots();
    renderDocArsipTable();
    if (AppState.user && AppState.user.role === 'ADMIN_KECAMATAN') {
      renderDeTemplateTable();
      renderDePejabatTable();
    }
    refreshIcons();
  }

  function getDocWilayahList(wilayah) {
    const target = String(wilayah || '').trim();
    let list = (!target || target === 'Kecamatan Mataraman')
      ? (AppState.ppks || [])
      : (AppState.ppks || []).filter((r) => String(r.desa || '').trim() === target);
    const fKelompok = document.getElementById('doc-select-kelompok')?.value || '';
    const fJenis = document.getElementById('doc-select-jenis')?.value || '';
    if (fKelompok) {
      list = list.filter((r) => String(r.kelompokPpks || '').trim() === fKelompok);
    }
    if (fJenis) {
      list = list.filter((r) => String(r.jenisPpks || '').trim() === fJenis);
    }
    return list;
  }

  function renderDocWilayahSummary() {
    const el = document.getElementById('doc-wilayah-preview');
    const sel = document.getElementById('doc-select-wilayah');
    if (!el || !sel) return;
    const wilayah = sel.value || (AppState.user?.role === 'ADMIN_DESA' ? AppState.user.desaBinaan : 'Kecamatan Mataraman');
    const fKelompok = document.getElementById('doc-select-kelompok')?.value || '';
    const fJenis = document.getElementById('doc-select-jenis')?.value || '';
    const filterBadge = fJenis
      ? ` &bull; Filter: <strong>${escapeHtml(fJenis)}</strong>`
      : (fKelompok ? ` &bull; Filter: <strong>${escapeHtml(fKelompok)}</strong>` : ' &bull; Semua Jenis PPKS');
    const list = getDocWilayahList(wilayah);
    const anak = list.filter((r) => r.kelompokPpks === 'Kelompok Anak').length;
    const lansia = list.filter((r) => r.kelompokPpks === 'Kelompok Lanjut Usia & Disabilitas').length;
    const ketunaan = list.filter((r) => r.kelompokPpks === 'Kelompok Ketunaan Sosial & Penyimpangan Perilaku').length;
    const rentan = list.filter((r) => r.kelompokPpks === 'Kelompok Kerentanan Sosial, Keluarga & Bencana').length;
    const mapped = list.filter((r) => parseCoord(r.latitude) != null && parseCoord(r.longitude) != null).length;

    el.innerHTML = `
      <strong>Data Otomatis Wilayah (${escapeHtml(wilayah)})${filterBadge}:</strong>
      Total <strong>${list.length.toLocaleString('id-ID')}</strong> warga PPKS &bull;
      Anak: <strong>${anak}</strong> &bull;
      Lansia &amp; Dis.: <strong>${lansia}</strong> &bull;
      Ketunaan: <strong>${ketunaan}</strong> &bull;
      Rentan: <strong>${rentan}</strong> &bull;
      Terpetakan GPS: <strong>${mapped}</strong>
      <div style="font-size:11.5px;color:var(--text-muted);margin-top:3px;">Daftar PPKS wilayah ini otomatis mengisi tabel <code>{{ #DAFTAR_PPKS }}</code> (tanpa NIK mentah).</div>
    `;
  }

  function renderDocTemplateSelect() {
    const sel = document.getElementById('doc-select-template');
    if (!sel) return;
    const prev = sel.value;
    const activeTpls = AppState.docEngine.templates.filter((t) => t.aktif === 'AKTIF');
    if (!activeTpls.length) {
      sel.innerHTML = '<option value="">Belum ada template aktif (buat di tab Kelola Template)</option>';
      return;
    }
    sel.innerHTML = activeTpls.map((t) =>
      `<option value="${escapeHtml(t.id)}">${escapeHtml(t.nama)} [${escapeHtml(t.engine.toUpperCase())} • v${t.versi}]</option>`
    ).join('');
    if (prev && activeTpls.some((t) => t.id === prev)) sel.value = prev;
  }

  function renderDocDynamicForm(existingIsian = null) {
    const box = document.getElementById('doc-dynamic-fields');
    const tplId = document.getElementById('doc-select-template')?.value;
    if (!box) return;
    const tpl = AppState.docEngine.templates.find((t) => t.id === tplId);
    if (!tpl) {
      box.innerHTML = '<div style="grid-column:1/-1;color:var(--text-muted);font-size:13px;">Pilih atau buat template dokumen terlebih dahulu agar formulir isian muncul otomatis.</div>';
      return;
    }

    const customFields = (tpl.bidang || []).filter((f) => !f.autoWilayah);
    if (!customFields.length) {
      box.innerHTML = '<div style="grid-column:1/-1;color:var(--secondary-text);font-size:13px;">Seluruh data pada template ini terisi otomatis dari database PPKS wilayah &amp; otoritas server.</div>';
      return;
    }

    box.innerHTML = customFields.map((f) => {
      const val = existingIsian && Object.prototype.hasOwnProperty.call(existingIsian, f.kunci)
        ? existingIsian[f.kunci]
        : (f.bawaan || '');
      const fullCls = f.tipe === 'textarea' ? 'de-field-full' : '';
      const reqAttr = f.wajib ? 'required' : '';
      const inputHtml = f.tipe === 'textarea'
        ? `<textarea class="form-control" data-de-field="${escapeHtml(f.kunci)}" rows="3" placeholder="${escapeHtml(f.bawaan || '')}" ${reqAttr}>${escapeHtml(val)}</textarea>`
        : `<input type="${f.tipe === 'date' || f.tipe === 'number' ? f.tipe : 'text'}" class="form-control" data-de-field="${escapeHtml(f.kunci)}" value="${escapeHtml(val)}" placeholder="${escapeHtml(f.bawaan || '')}" ${reqAttr} />`;
      return `
        <div class="form-group ${fullCls}" style="margin-bottom:0;">
          <label class="form-label">${escapeHtml(f.label)} ${f.wajib ? '<span style="color:var(--danger);">*</span>' : ''}</label>
          ${inputHtml}
        </div>
      `;
    }).join('');
  }

  function renderDocSignerSlots(existingSigners = null) {
    const wrap = document.getElementById('doc-signer-wrap');
    const slotsBox = document.getElementById('doc-signer-slots');
    const tplId = document.getElementById('doc-select-template')?.value;
    if (!wrap || !slotsBox) return;

    const tpl = AppState.docEngine.templates.find((t) => t.id === tplId);
    const slots = (tpl && Array.isArray(tpl.slotTtd)) ? tpl.slotTtd : [];
    if (!slots.length) {
      wrap.classList.add('hidden');
      slotsBox.innerHTML = '';
      return;
    }

    const wilayah = document.getElementById('doc-select-wilayah')?.value || '';
    const activePj = AppState.docEngine.pejabat.filter((p) =>
      p.aktif === 'AKTIF' && (p.cakupan === 'KECAMATAN' || !wilayah || wilayah === 'Kecamatan Mataraman' || p.desa === wilayah)
    );

    wrap.classList.remove('hidden');
    slotsBox.innerHTML = slots.map((slotNum) => {
      const prevSigner = Array.isArray(existingSigners)
        ? existingSigners.find((s) => Number(s.slot) === Number(slotNum))
        : null;
      const options = activePj.map((p) => {
        const lbl = `${p.nama}${p.gelar ? ', ' + p.gelar : ''} — ${p.jabatan} (${p.desa})`;
        const selected = prevSigner && prevSigner.pejabatId === p.id ? 'selected' : '';
        return `<option value="${escapeHtml(p.id)}" ${selected}>${escapeHtml(lbl)}</option>`;
      }).join('');
      return `
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label" for="de-slot-select-${slotNum}">Penanda Tangan Slot #${slotNum}</label>
          <select id="de-slot-select-${slotNum}" class="form-control" data-de-slot="${slotNum}">
            <option value="">Pilih Pejabat...</option>
            ${options}
          </select>
        </div>
      `;
    }).join('');
  }

  function resetDocGenerateForm() {
    document.getElementById('doc-edit-id').value = '';
    document.getElementById('doc-form-title').textContent = 'Formulir Dokumen & Laporan Wilayah';
    const kelEl = document.getElementById('doc-select-kelompok');
    if (kelEl) kelEl.value = '';
    populateFilterJenisDropdown('doc-select-kelompok', 'doc-select-jenis', 'Semua 26 Jenis PPKS');
    const jenEl = document.getElementById('doc-select-jenis');
    if (jenEl) jenEl.value = '';
    renderDocWilayahSummary();
    renderDocDynamicForm();
    renderDocSignerSlots();
  }

  async function handleDocSaveOrPublish(publishFlow) {
    const templateId = document.getElementById('doc-select-template').value;
    const desa = document.getElementById('doc-select-wilayah').value;
    if (!templateId || !desa) {
      showToast('Pilih wilayah dan template dokumen terlebih dahulu.', 'warning');
      return;
    }

    const dataIsian = {
      _FILTER_KELOMPOK: document.getElementById('doc-select-kelompok')?.value || '',
      _FILTER_JENIS: document.getElementById('doc-select-jenis')?.value || ''
    };
    document.querySelectorAll('[data-de-field]').forEach((el) => {
      dataIsian[el.getAttribute('data-de-field')] = el.value.trim();
    });

    const slotSelects = Array.from(document.querySelectorAll('[data-de-slot]'));
    const penandatanganSlots = slotSelects.map((el) => ({
      slot: Number(el.getAttribute('data-de-slot')),
      pejabatId: el.value
    })).filter((s) => Boolean(s.pejabatId));

    const saveBtn = document.getElementById('btn-doc-save-draft');
    const pubBtn = document.getElementById('btn-doc-submit-publish');
    if (saveBtn) saveBtn.disabled = true;
    if (pubBtn) pubBtn.disabled = true;

    try {
      const saveRes = await apiPost('deSimpanDokumen', {
        id: document.getElementById('doc-edit-id').value,
        templateId,
        desa,
        dataIsian
      });
      if (!saveRes.success) throw new Error(saveRes.message);
      const docId = saveRes.data.id;

      if (!publishFlow) {
        showToast(saveRes.message, 'success');
        resetDocGenerateForm();
        await loadDocEngine(true);
        switchDocEngineTab('ARSIP');
        return;
      }

      if (slotSelects.length > 0) {
        if (penandatanganSlots.length < slotSelects.length) {
          throw new Error('Pilih pejabat penanda tangan untuk semua slot sebelum mengajukan TTD.');
        }
        const ttdRes = await apiPost('deAjukanTtd', { dokumenId: docId, penandatanganSlots });
        if (!ttdRes.success) throw new Error(ttdRes.message);
        showToast(ttdRes.message, 'success');
        resetDocGenerateForm();
        await loadDocEngine(true);
        switchDocEngineTab('ARSIP');
        openDeSignModal(docId);
      } else {
        showToast('Merender & menerbitkan dokumen PDF ber-QR...', 'info');
        const pubRes = await apiPost('deTerbitkanDokumen', {
          dokumenId: docId,
          frontendUrl: window.location.origin + window.location.pathname
        });
        if (!pubRes.success) throw new Error(pubRes.message);
        showToast(pubRes.message, 'success');
        resetDocGenerateForm();
        await loadDocEngine(true);
        switchDocEngineTab('ARSIP');
        if (pubRes.data?.berkas?.pdfUrl) {
          window.open(pubRes.data.berkas.pdfUrl, '_blank', 'noopener');
        }
      }
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      if (saveBtn) saveBtn.disabled = false;
      if (pubBtn) pubBtn.disabled = false;
    }
  }

  function renderDocArsipTable() {
    const body = document.getElementById('doc-table-body');
    if (!body) return;
    const statusFilter = document.getElementById('doc-filter-status')?.value || '';
    const q = (document.getElementById('doc-search')?.value || '').trim().toLowerCase();
    const tplMap = new Map(AppState.docEngine.templates.map((t) => [t.id, t]));

    const rows = AppState.docEngine.dokumen.filter((d) => {
      if (statusFilter && d.status !== statusFilter) return false;
      const tpl = tplMap.get(d.templateId);
      const hay = `${d.id} ${d.nomor} ${d.desa} ${tpl ? tpl.nama : ''}`.toLowerCase();
      return !q || hay.includes(q);
    });

    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--text-muted);padding:24px;">Belum ada arsip dokumen yang cocok.</td></tr>';
      return;
    }

    body.innerHTML = rows.map((d) => {
      const tpl = tplMap.get(d.templateId);
      const statusBadge = d.status === 'TERBIT'
        ? 'badge-mint'
        : (d.status === 'MENUNGGU_TTD' ? 'badge-violet' : (d.status === 'DITARIK' ? 'badge-danger' : 'badge-neutral'));
      const signers = Array.isArray(d.penandatangan) ? d.penandatangan : [];
      const allSigned = signers.length === 0 || signers.every((s) => s.status === 'DISETUJUI');
      const signerSummary = signers.length
        ? signers.map((s) => `Slot #${s.slot}: ${s.nama} (${s.status})`).join('<br>')
        : 'Tanpa TTD pejabat';

      let actions = '';
      if (d.status === 'DRAF' || d.status === 'MENUNGGU_TTD') {
        actions += `<button type="button" class="btn btn-outline btn-sm" data-de-edit-doc="${escapeHtml(d.id)}">Edit</button>`;
        if (signers.length && !allSigned) {
          actions += `<button type="button" class="btn btn-soft btn-sm" data-de-sign-doc="${escapeHtml(d.id)}">Setujui TTD</button>`;
        }
        if (allSigned) {
          actions += `<button type="button" class="btn btn-primary btn-sm" data-de-publish-doc="${escapeHtml(d.id)}">Terbitkan PDF</button>`;
        }
      } else if (d.status === 'TERBIT') {
        if (d.berkas?.pdfUrl) {
          actions += `<a href="${escapeHtml(d.berkas.pdfUrl)}" target="_blank" rel="noopener noreferrer" class="btn btn-primary btn-sm" style="color:#fff;">Buka PDF</a>`;
        }
        actions += `<button type="button" class="btn btn-outline btn-sm" data-de-retract-doc="${escapeHtml(d.id)}">Tarik ke Draf</button>`;
      }
      actions += `<button type="button" class="btn btn-danger-soft btn-sm" data-de-del-doc="${escapeHtml(d.id)}"><i data-lucide="trash-2" style="width:14px;height:14px;"></i><span>Hapus</span></button>`;

      return `
        <tr>
          <td>
            <strong style="color:var(--primary);">${escapeHtml(d.nomor && d.nomor !== '-' ? d.nomor : d.id)}</strong>
            <div style="font-size:11px;color:var(--text-muted);">${escapeHtml(d.id)}</div>
          </td>
          <td>
            <strong>${escapeHtml(tpl ? tpl.nama : d.templateId)}</strong>
            <div style="font-size:12px;color:var(--text-secondary);">Wilayah: ${escapeHtml(d.desa)}${(d.dataIsian?._FILTER_JENIS || d.dataIsian?._FILTER_KELOMPOK) ? ` &bull; ${escapeHtml(d.dataIsian._FILTER_JENIS || d.dataIsian._FILTER_KELOMPOK)}` : ''}</div>
          </td>
          <td>
            <span class="badge ${statusBadge}">${escapeHtml(d.status)}</span>
            <div style="font-size:11px;color:var(--text-muted);margin-top:4px;">${signerSummary}</div>
          </td>
          <td style="text-align:right;">
            <div style="display:inline-flex;flex-wrap:wrap;justify-content:flex-end;gap:6px;">${actions}</div>
          </td>
        </tr>
      `;
    }).join('');

    body.querySelectorAll('[data-de-edit-doc]').forEach((b) => {
      b.addEventListener('click', () => {
        const doc = AppState.docEngine.dokumen.find((x) => x.id === b.getAttribute('data-de-edit-doc'));
        if (!doc) return;
        document.getElementById('doc-edit-id').value = doc.id;
        document.getElementById('doc-form-title').textContent = `Edit Draf Dokumen — ${doc.id}`;
        document.getElementById('doc-select-wilayah').value = doc.desa;
        document.getElementById('doc-select-template').value = doc.templateId;
        const kelEl = document.getElementById('doc-select-kelompok');
        if (kelEl) kelEl.value = doc.dataIsian?._FILTER_KELOMPOK || '';
        populateFilterJenisDropdown('doc-select-kelompok', 'doc-select-jenis', 'Semua 26 Jenis PPKS');
        const jenEl = document.getElementById('doc-select-jenis');
        if (jenEl) jenEl.value = doc.dataIsian?._FILTER_JENIS || '';
        renderDocWilayahSummary();
        renderDocDynamicForm(doc.dataIsian || {});
        renderDocSignerSlots(doc.penandatangan || []);
        switchDocEngineTab('BUAT');
      });
    });

    body.querySelectorAll('[data-de-sign-doc]').forEach((b) => {
      b.addEventListener('click', () => openDeSignModal(b.getAttribute('data-de-sign-doc')));
    });

    body.querySelectorAll('[data-de-publish-doc]').forEach((b) => {
      b.addEventListener('click', async () => {
        const docId = b.getAttribute('data-de-publish-doc');
        b.disabled = true;
        showToast('Menerbitkan dokumen resmi PDF...', 'info');
        try {
          const res = await apiPost('deTerbitkanDokumen', {
            dokumenId: docId,
            frontendUrl: window.location.origin + window.location.pathname
          });
          if (!res.success) throw new Error(res.message);
          showToast(res.message, 'success');
          await loadDocEngine(true);
          if (res.data?.berkas?.pdfUrl) window.open(res.data.berkas.pdfUrl, '_blank', 'noopener');
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          b.disabled = false;
        }
      });
    });

    body.querySelectorAll('[data-de-retract-doc]').forEach((b) => {
      b.addEventListener('click', () => {
        const docId = b.getAttribute('data-de-retract-doc');
        document.getElementById('confirm-message').textContent = `Tarik dokumen terbit ${docId} menjadi draf baru? Dokumen lama akan berstatus DITARIK.`;
        AppState.confirmCallback = async () => {
          try {
            const res = await apiPost('deTarikKeDraf', { dokumenId: docId });
            if (!res.success) throw new Error(res.message);
            showToast(res.message, 'success');
            await loadDocEngine(true);
          } catch (err) {
            showToast(err.message, 'error');
          }
        };
        openModal('modal-confirm');
      });
    });

    body.querySelectorAll('[data-de-del-doc]').forEach((b) => {
      b.addEventListener('click', () => {
        const docId = b.getAttribute('data-de-del-doc');
        const doc = AppState.docEngine.dokumen.find((x) => x.id === docId);
        const label = doc && doc.nomor && doc.nomor !== '-' ? doc.nomor : docId;
        document.getElementById('confirm-message').textContent = `Hapus permanen laporan "${label}"? File PDF terkait di Drive juga akan dipindahkan ke sampah.`;
        AppState.confirmCallback = async () => {
          try {
            const res = await apiPost('deHapusDokumen', { dokumenId: docId });
            if (!res.success) throw new Error(res.message);
            showToast(res.message, 'success');
            await loadDocEngine(true);
          } catch (err) {
            showToast(err.message, 'error');
          }
        };
        openModal('modal-confirm');
      });
    });
    refreshIcons();
  }

  function renderDeTemplateTable() {
    const body = document.getElementById('de-template-table-body');
    if (!body) return;
    const rows = AppState.docEngine.templates;
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--text-muted);padding:20px;">Belum ada template. Klik "Buat Template Contoh" untuk membuat template Docs &amp; Sheets otomatis.</td></tr>';
      return;
    }

    body.innerHTML = rows.map((t) => `
      <tr>
        <td>
          <strong style="color:var(--primary);">${escapeHtml(t.kode)}</strong>
          <div>${escapeHtml(t.nama)}</div>
        </td>
        <td>
          <span class="badge badge-neutral">${escapeHtml(t.cakupan)}</span>
          ${t.desaTarget ? `<div style="font-size:11px;color:var(--text-muted);">${escapeHtml(t.desaTarget)}</div>` : ''}
        </td>
        <td><span class="badge badge-violet">${escapeHtml(t.engine.toUpperCase())}</span></td>
        <td style="font-size:12px;">${(t.bidang || []).length} field &bull; ${(t.slotTtd || []).length} slot TTD</td>
        <td class="tabular-nums">v${t.versi}</td>
        <td style="text-align:right;">
          <div style="display:inline-flex;gap:6px;">
            <button type="button" class="btn btn-soft btn-sm" data-de-scan-tpl="${escapeHtml(t.id)}" title="Pindai ulang placeholder template">Pindai</button>
            <button type="button" class="btn-action-icon btn-action-edit" data-de-edit-tpl="${escapeHtml(t.id)}" aria-label="Edit Template"><i data-lucide="pencil" style="width:15px;height:15px;"></i></button>
            <button type="button" class="btn-action-icon btn-action-delete" data-de-del-tpl="${escapeHtml(t.id)}" aria-label="Hapus Template"><i data-lucide="trash-2" style="width:15px;height:15px;"></i></button>
          </div>
        </td>
      </tr>
    `).join('');

    body.querySelectorAll('[data-de-scan-tpl]').forEach((b) => {
      b.addEventListener('click', async () => {
        b.disabled = true;
        try {
          const res = await apiPost('dePindaiTemplate', { templateId: b.getAttribute('data-de-scan-tpl') });
          if (!res.success) throw new Error(res.message);
          showToast(res.message, 'success');
          await loadDocEngine(true);
        } catch (err) {
          showToast(err.message, 'error');
        } finally {
          b.disabled = false;
        }
      });
    });

    body.querySelectorAll('[data-de-edit-tpl]').forEach((b) => {
      b.addEventListener('click', () => {
        const tpl = AppState.docEngine.templates.find((x) => x.id === b.getAttribute('data-de-edit-tpl'));
        openDeTemplateModal(tpl);
      });
    });

    body.querySelectorAll('[data-de-del-tpl]').forEach((b) => {
      b.addEventListener('click', () => {
        const id = b.getAttribute('data-de-del-tpl');
        document.getElementById('confirm-message').textContent = 'Hapus template dokumen ini?';
        AppState.confirmCallback = async () => {
          try {
            const res = await apiPost('deHapusTemplate', { templateId: id });
            if (!res.success) throw new Error(res.message);
            showToast(res.message, 'success');
            await loadDocEngine(true);
          } catch (err) {
            showToast(err.message, 'error');
          }
        };
        openModal('modal-confirm');
      });
    });
    refreshIcons();
  }

  async function handleDeCreateStarterTemplates() {
    const btn = document.getElementById('btn-de-create-starter');
    if (btn) btn.disabled = true;
    showToast('Membuat template Google Docs & Sheets siap pakai di Google Drive...', 'info');
    try {
      const res = await apiPost('deBuatTemplateBawaan', { jenis: 'SEMUA' });
      if (!res.success) throw new Error(res.message);
      showToast(res.message, 'success');
      await loadDocEngine(true);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function openDeTemplateModal(tpl = null) {
    document.getElementById('de-tpl-modal-title').textContent = tpl ? `Edit Template — ${tpl.kode}` : 'Tambah Template Dokumen';
    document.getElementById('de-tpl-id').value = tpl ? tpl.id : '';
    document.getElementById('de-tpl-kode').value = tpl ? tpl.kode : 'NVS-PPKS';
    document.getElementById('de-tpl-nama').value = tpl ? tpl.nama : '';
    document.getElementById('de-tpl-engine').value = tpl ? tpl.engine : 'docs';
    document.getElementById('de-tpl-cakupan').value = tpl ? tpl.cakupan : 'SEMUA';
    document.getElementById('de-tpl-desa').value = tpl ? tpl.desaTarget : '';
    document.getElementById('de-tpl-fileid').value = tpl ? tpl.fileId : '';
    document.getElementById('de-tpl-aktif').value = tpl ? tpl.aktif : 'AKTIF';
    document.getElementById('wrap-de-tpl-desa').classList.toggle('hidden', (tpl ? tpl.cakupan : 'SEMUA') !== 'DESA');
    openModal('modal-de-template');
  }

  async function handleDeTemplateSubmit(e) {
    e.preventDefault();
    const payload = {
      id: document.getElementById('de-tpl-id').value,
      kode: document.getElementById('de-tpl-kode').value.trim(),
      nama: document.getElementById('de-tpl-nama').value.trim(),
      engine: document.getElementById('de-tpl-engine').value,
      cakupan: document.getElementById('de-tpl-cakupan').value,
      desaTarget: document.getElementById('de-tpl-desa').value,
      fileId: document.getElementById('de-tpl-fileid').value.trim(),
      aktif: document.getElementById('de-tpl-aktif').value
    };
    closeModal('modal-de-template');
    showToast('Memindai placeholder template...', 'info');
    try {
      const res = await apiPost('deSimpanTemplate', payload);
      if (!res.success) throw new Error(res.message);
      showToast(res.message, 'success');
      await loadDocEngine(true);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function renderDePejabatTable() {
    const body = document.getElementById('de-pejabat-table-body');
    if (!body) return;
    const rows = AppState.docEngine.pejabat;
    if (!rows.length) {
      body.innerHTML = '<tr><td colspan="5" style="text-align:center;color:var(--text-muted);padding:20px;">Belum ada data pejabat penanda tangan.</td></tr>';
      return;
    }

    body.innerHTML = rows.map((p) => `
      <tr>
        <td><strong>${escapeHtml(p.nama)}${p.gelar ? ', ' + escapeHtml(p.gelar) : ''}</strong></td>
        <td>
          <div>${escapeHtml(p.jabatan)}</div>
          <div style="font-size:11.5px;color:var(--text-muted);" class="tabular-nums">NIP. ${escapeHtml(p.nip || '-')}</div>
        </td>
        <td>${escapeHtml(p.desa || p.cakupan)}</td>
        <td><span class="badge ${p.aktif === 'AKTIF' ? 'badge-mint' : 'badge-danger'}">${escapeHtml(p.aktif)}</span></td>
        <td style="text-align:right;">
          <div style="display:inline-flex;gap:6px;">
            <button type="button" class="btn-action-icon btn-action-edit" data-de-edit-pj="${escapeHtml(p.id)}" aria-label="Edit Pejabat"><i data-lucide="pencil" style="width:15px;height:15px;"></i></button>
            <button type="button" class="btn-action-icon btn-action-delete" data-de-del-pj="${escapeHtml(p.id)}" aria-label="Hapus Pejabat"><i data-lucide="trash-2" style="width:15px;height:15px;"></i></button>
          </div>
        </td>
      </tr>
    `).join('');

    body.querySelectorAll('[data-de-edit-pj]').forEach((b) => {
      b.addEventListener('click', () => {
        const pj = AppState.docEngine.pejabat.find((x) => x.id === b.getAttribute('data-de-edit-pj'));
        openDePejabatModal(pj);
      });
    });

    body.querySelectorAll('[data-de-del-pj]').forEach((b) => {
      b.addEventListener('click', () => {
        const id = b.getAttribute('data-de-del-pj');
        document.getElementById('confirm-message').textContent = 'Hapus data pejabat penanda tangan ini?';
        AppState.confirmCallback = async () => {
          try {
            const res = await apiPost('deHapusPejabat', { pejabatId: id });
            if (!res.success) throw new Error(res.message);
            showToast(res.message, 'success');
            await loadDocEngine(true);
          } catch (err) {
            showToast(err.message, 'error');
          }
        };
        openModal('modal-confirm');
      });
    });
    refreshIcons();
  }

  function openDePejabatModal(pj = null) {
    document.getElementById('de-pj-modal-title').textContent = pj ? `Edit Pejabat — ${pj.nama}` : 'Tambah Pejabat Penanda Tangan';
    document.getElementById('de-pj-id').value = pj ? pj.id : '';
    document.getElementById('de-pj-nama').value = pj ? pj.nama : '';
    document.getElementById('de-pj-gelar').value = pj ? pj.gelar : '';
    document.getElementById('de-pj-jabatan').value = pj ? pj.jabatan : '';
    document.getElementById('de-pj-nip').value = pj ? pj.nip : '';
    document.getElementById('de-pj-cakupan').value = pj ? pj.cakupan : 'KECAMATAN';
    document.getElementById('de-pj-desa').value = pj ? pj.desa : (AppState.desa[0]?.Nama_Desa || '');
    document.getElementById('de-pj-email').value = pj ? pj.email : '';
    document.getElementById('de-pj-spesimen').value = pj ? pj.spesimenId : '';
    document.getElementById('de-pj-aktif').value = pj ? pj.aktif : 'AKTIF';
    document.getElementById('wrap-de-pj-desa').classList.toggle('hidden', (pj ? pj.cakupan : 'KECAMATAN') !== 'DESA');
    openModal('modal-de-pejabat');
  }

  async function handleDePejabatSubmit(e) {
    e.preventDefault();
    const payload = {
      id: document.getElementById('de-pj-id').value,
      nama: document.getElementById('de-pj-nama').value.trim(),
      gelar: document.getElementById('de-pj-gelar').value.trim(),
      jabatan: document.getElementById('de-pj-jabatan').value.trim(),
      nip: document.getElementById('de-pj-nip').value.trim(),
      cakupan: document.getElementById('de-pj-cakupan').value,
      desa: document.getElementById('de-pj-desa').value,
      email: document.getElementById('de-pj-email').value.trim(),
      spesimenId: document.getElementById('de-pj-spesimen').value.trim(),
      aktif: document.getElementById('de-pj-aktif').value
    };
    closeModal('modal-de-pejabat');
    try {
      const res = await apiPost('deSimpanPejabat', payload);
      if (!res.success) throw new Error(res.message);
      showToast(res.message, 'success');
      await loadDocEngine(true);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  function openDeSignModal(docId) {
    const doc = AppState.docEngine.dokumen.find((x) => x.id === docId);
    if (!doc) return;
    const signers = (doc.penandatangan || []).filter((s) => s.status !== 'DISETUJUI');
    if (!signers.length) {
      showToast('Seluruh slot TTD sudah disetujui. Silakan Terbitkan PDF.', 'info');
      return;
    }
    document.getElementById('de-sign-doc-id').value = doc.id;
    document.getElementById('de-sign-slot').innerHTML = signers.map((s) =>
      `<option value="${s.slot}">Slot #${s.slot} — ${escapeHtml(s.nama)} (${escapeHtml(s.jabatan)})</option>`
    ).join('');
    document.getElementById('de-sign-catatan').value = '';
    updateDeSignSlotInfo();
    openModal('modal-de-sign');
  }

  function updateDeSignSlotInfo() {
    const docId = document.getElementById('de-sign-doc-id').value;
    const slotNum = Number(document.getElementById('de-sign-slot').value);
    const doc = AppState.docEngine.dokumen.find((x) => x.id === docId);
    const signer = doc ? (doc.penandatangan || []).find((s) => Number(s.slot) === slotNum) : null;
    const box = document.getElementById('de-sign-pejabat-info');
    if (box && signer) {
      box.innerHTML = `<strong>${escapeHtml(signer.nama)}</strong><br>${escapeHtml(signer.jabatan)} &bull; NIP. ${escapeHtml(signer.nip || '-')}`;
    }
  }

  async function handleDeSignSubmit(e) {
    e.preventDefault();
    const payload = {
      dokumenId: document.getElementById('de-sign-doc-id').value,
      slot: Number(document.getElementById('de-sign-slot').value),
      catatan: document.getElementById('de-sign-catatan').value.trim()
    };
    closeModal('modal-de-sign');
    try {
      const res = await apiPost('deSetujuiTtd', payload);
      if (!res.success) throw new Error(res.message);
      showToast(res.message, 'success');
      await loadDocEngine(true);
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  // ==========================================================================
  // MODAL, DRAWER, TOAST & ESCAPE HELPERS
  // ==========================================================================
  function openModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.add('open');
  }
  function closeModal(id) {
    const el = document.getElementById(id);
    if (el) el.classList.remove('open');
  }
  function openMobileDrawer() {
    document.getElementById('mobile-drawer').classList.add('open');
  }
  function closeMobileDrawer() {
    document.getElementById('mobile-drawer').classList.remove('open');
  }

  function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `
      <span style="flex:1;font-weight:500;">${escapeHtml(message)}</span>
    `;
    container.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      setTimeout(() => toast.remove(), 220);
    }, 3600);
  }

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
})();
