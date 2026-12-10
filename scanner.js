/* =====================================================================
   SCANNER BARCODE LIVE untuk aplikasi TERIMA
   - Kamera dibuka di aplikasi pembuka (halaman ini), bukan di Apps Script,
     karena Google memblokir kamera live di dalam web app Apps Script.
   - Kode yang terbaca dikirim ke web app TERIMA lewat postMessage.
   - Pembaca: BarcodeDetector bawaan browser (cepat). Jika tidak ada,
     memakai library ZXing (dimuat dari internet saat pertama dipakai).
   ===================================================================== */
(function () {
  var ZXING_URL = 'https://cdn.jsdelivr.net/npm/@zxing/browser@0.1.5/umd/zxing-browser.min.js';
  var FORMAT = ['code_128', 'code_39', 'code_93', 'ean_13', 'ean_8', 'upc_a', 'upc_e', 'itf', 'codabar',
                'qr_code', 'data_matrix', 'pdf417', 'aztec'];

  var el = {}, stream = null, detector = null, zxControls = null, loopId = null;
  var tujuan = null, lastKode = '', lastWaktu = 0, total = 0, aktif = false, track = null, senterNyala = false;

  function buatOverlay() {
    if (el.root) return;
    var css = document.createElement('style');
    css.textContent =
      '#scn{position:fixed;inset:0;z-index:50;background:#000;display:none;flex-direction:column;color:#fff;' +
      'font-family:"Segoe UI",Roboto,Arial,sans-serif;text-transform:uppercase}' +
      '#scn.buka{display:flex}' +
      '#scn video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}' +
      '#scn .bingkai{position:absolute;left:50%;top:45%;width:min(86vw,560px);height:min(34vw,220px);' +
      'transform:translate(-50%,-50%);border:3px solid rgba(255,255,255,.9);border-radius:14px;' +
      'box-shadow:0 0 0 100vmax rgba(0,0,0,.45)}' +
      '#scn .garis{position:absolute;left:6%;right:6%;top:50%;height:2px;background:#e11d48;' +
      'box-shadow:0 0 10px #e11d48;animation:scnGaris 1.6s ease-in-out infinite}' +
      '@keyframes scnGaris{0%,100%{top:15%}50%{top:85%}}' +
      '#scn .atas,#scn .bawah{position:relative;z-index:2;padding:14px 16px;display:flex;gap:10px;align-items:center}' +
      '#scn .atas{justify-content:space-between;background:linear-gradient(rgba(0,0,0,.7),transparent)}' +
      '#scn .bawah{margin-top:auto;flex-direction:column;background:linear-gradient(transparent,rgba(0,0,0,.85))}' +
      '#scn button{border:0;border-radius:10px;padding:12px 18px;font-weight:700;font-size:14px;cursor:pointer;' +
      'text-transform:uppercase;color:#fff;background:rgba(255,255,255,.15)}' +
      '#scn .selesai{background:linear-gradient(135deg,#e11d48,#be123c)}' +
      '#scn .info{font-size:14px;text-align:center;min-height:22px}' +
      '#scn .ok{color:#86efac}#scn .warn{color:#fcd34d}#scn .err{color:#fca5a5}' +
      '#scn .kode{font-family:Consolas,monospace;font-size:18px;font-weight:700;color:#fff}' +
      '#scn .flash{position:absolute;inset:0;background:#22c55e;opacity:0;pointer-events:none;transition:opacity .25s}';
    document.head.appendChild(css);

    var r = document.createElement('div');
    r.id = 'scn';
    r.innerHTML =
      '<video playsinline muted autoplay></video>' +
      '<div class="bingkai"><div class="garis"></div></div><div class="flash"></div>' +
      '<div class="atas"><b>📷 Scan Barcode</b><span id="scnTotal">0 dokumen</span>' +
      '<button id="scnSenter" style="display:none">🔦 Senter</button></div>' +
      '<div class="bawah"><div class="info" id="scnInfo">Arahkan kamera ke barcode resi</div>' +
      '<button class="selesai" id="scnSelesai">✓ Selesai</button></div>';
    document.body.appendChild(r);
    el.root = r; el.video = r.querySelector('video'); el.info = r.querySelector('#scnInfo');
    el.total = r.querySelector('#scnTotal'); el.flash = r.querySelector('.flash'); el.senter = r.querySelector('#scnSenter');
    r.querySelector('#scnSelesai').onclick = tutup;
    el.senter.onclick = toggleSenter;
  }

  function info(html, kelas) { el.info.className = 'info ' + (kelas || ''); el.info.innerHTML = html; }

  function muatScript(url) {
    return new Promise(function (ok, gagal) {
      if (window.ZXingBrowser) return ok();
      var s = document.createElement('script');
      s.src = url; s.onload = ok; s.onerror = function () { gagal(new Error('Library scanner gagal dimuat')); };
      document.head.appendChild(s);
    });
  }

  function siapkanDetector() {
    if (!('BarcodeDetector' in window)) return Promise.resolve(null);
    return BarcodeDetector.getSupportedFormats().then(function (ada) {
      var f = FORMAT.filter(function (x) { return ada.indexOf(x) > -1; });
      return f.length ? new BarcodeDetector({ formats: f }) : null;
    }).catch(function () { return null; });
  }

  function buka(sumber) {
    buatOverlay();
    tujuan = sumber; total = 0; lastKode = ''; aktif = true;
    el.total.textContent = '0 dokumen';
    el.root.classList.add('buka');
    info('Membuka kamera...');
    siapkanDetector().then(function (d) {
      detector = d;
      if (detector) return mulaiNative();
      info('Menyiapkan pembaca barcode...');
      return muatScript(ZXING_URL).then(mulaiZxing);
    }).catch(function (e) {
      var pesan = (e && e.name === 'NotAllowedError')
        ? 'Izin kamera ditolak. Izinkan kamera untuk aplikasi ini di pengaturan browser, lalu coba lagi.'
        : 'Kamera tidak bisa dibuka: ' + (e && e.message ? e.message : e);
      info(pesan, 'err');
    });
  }

  function constraints() {
    return { audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } };
  }

  function cekSenter() {
    try {
      track = stream && stream.getVideoTracks()[0];
      var cap = track && track.getCapabilities ? track.getCapabilities() : {};
      el.senter.style.display = cap.torch ? 'inline-block' : 'none';
    } catch (e) { el.senter.style.display = 'none'; }
  }
  function toggleSenter() {
    if (!track) return;
    senterNyala = !senterNyala;
    track.applyConstraints({ advanced: [{ torch: senterNyala }] }).catch(function () {});
  }

  /* --- mode 1: BarcodeDetector bawaan --- */
  function mulaiNative() {
    return navigator.mediaDevices.getUserMedia(constraints()).then(function (s) {
      stream = s; el.video.srcObject = s;
      return el.video.play();
    }).then(function () {
      cekSenter();
      info('Arahkan kamera ke barcode resi');
      var sibuk = false;
      loopId = setInterval(function () {
        if (!aktif || sibuk || el.video.readyState < 2) return;
        sibuk = true;
        detector.detect(el.video).then(function (hasil) {
          if (hasil && hasil.length) terbaca(String(hasil[0].rawValue || '').trim());
        }).catch(function () {}).then(function () { sibuk = false; });
      }, 180);
    });
  }

  /* --- mode 2: ZXing --- */
  function mulaiZxing() {
    var reader = new window.ZXingBrowser.BrowserMultiFormatReader();
    return reader.decodeFromConstraints(constraints(), el.video, function (hasil) {
      if (hasil && aktif) terbaca(String(hasil.getText() || '').trim());
    }).then(function (c) {
      zxControls = c;
      stream = el.video.srcObject;
      cekSenter();
      info('Arahkan kamera ke barcode resi');
    });
  }

  function terbaca(kode) {
    if (!kode) return;
    var now = Date.now();
    if (kode === lastKode && now - lastWaktu < 2500) return;   // cegah dobel
    lastKode = kode; lastWaktu = now;
    if (navigator.vibrate) navigator.vibrate(100);
    bunyi(true);
    el.flash.style.opacity = '.35'; setTimeout(function () { el.flash.style.opacity = '0'; }, 180);
    info('<span class="kode">' + esc(kode) + '</span><br>mengirim...');
    if (tujuan) tujuan.postMessage({ terima: 'kode', kode: kode }, '*');
  }

  /* balasan dari web app setelah kode diproses */
  function hasilDariWebApp(d) {
    if (!el.root || !aktif) return;
    if (d.ok) { total = d.total || total + 1; el.total.textContent = total + ' dokumen'; }
    info('<span class="kode">' + esc(d.kode || '') + '</span><br>' + esc(d.pesan || (d.ok ? 'Ditambahkan' : 'Sudah ada')),
         d.ok ? 'ok' : 'warn');
    if (!d.ok) bunyi(false);
  }

  function tutup() {
    aktif = false;
    clearInterval(loopId); loopId = null;
    try { if (zxControls) zxControls.stop(); } catch (e) {}
    zxControls = null;
    if (stream) stream.getTracks().forEach(function (t) { t.stop(); });
    stream = null; track = null; senterNyala = false;
    if (el.video) el.video.srcObject = null;
    if (el.root) el.root.classList.remove('buka');
    if (tujuan) tujuan.postMessage({ terima: 'scanSelesai' }, '*');
  }

  var audioCtx;
  function bunyi(ok) {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      var o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.frequency.value = ok ? 1200 : 300; o.type = 'square'; g.gain.value = 0.05;
      o.connect(g); g.connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + (ok ? 0.08 : 0.25));
    } catch (e) {}
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
  }

  window.ScannerTERIMA = {
    tersedia: !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
    buka: buka, tutup: tutup, hasil: hasilDariWebApp,
    _uji: terbaca   // untuk pengujian
  };
})();
