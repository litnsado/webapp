(() => {
  'use strict';
  const ROOTS = window.ROOTS;
  const supabase = ROOTS && ROOTS.client;
  const byId = (id) => document.getElementById(id);
  const givens = { 0: '1', 3: '4', 5: '4', 6: '1', 9: '1', 10: '4', 12: '4', 15: '1' };
  const qs = new URLSearchParams(location.search);
  let busy = false;
  let qrConsumed = false;
  let cameraStream = null;
  let scannerTimer = null;

  function message(text, kind = 'info') {
    const node = byId('notice'); node.textContent = text; node.className = `notice ${kind}`; node.hidden = false;
  }
  function clearMessage() { byId('notice').hidden = true; }
  function stopCameraScanner() {
    if (scannerTimer) window.clearTimeout(scannerTimer);
    scannerTimer = null;
    if (cameraStream) cameraStream.getTracks().forEach((track) => track.stop());
    cameraStream = null;
    byId('qr-video').srcObject = null;
    byId('qr-scanner').hidden = true;
  }
  async function startCameraScanner() {
    if (!window.isSecureContext) {
      message('Camera scanning requires the secure ROOTS website. Open the https:// game link and try again.', 'error');
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia) {
      message('Camera access is unavailable here. Open ROOTS over HTTPS on your phone and try again.', 'error');
      return;
    }
    try {
      let detector = null;
      if ('BarcodeDetector' in window && typeof window.BarcodeDetector.getSupportedFormats === 'function') {
        try {
          const formats = await window.BarcodeDetector.getSupportedFormats();
          if (formats.includes('qr_code')) detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        } catch (_) { /* Use the bundled decoder if native QR detection is unavailable. */ }
      }
      if (!detector && typeof window.jsQR !== 'function') {
        throw new Error('The QR scanner could not load. Refresh this page and try again.');
      }
      cameraStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      const video = byId('qr-video'); video.srcObject = cameraStream;
      byId('qr-scanner').hidden = false;
      await video.play();
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { willReadFrequently: true });
      const scanFrame = async () => {
        if (!cameraStream) return;
        try {
          if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
            let rawValue = '';
            if (detector) {
              const [code] = await detector.detect(video);
              rawValue = code?.rawValue || '';
            }
            if (!rawValue && window.jsQR && context) {
              const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
              canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
              canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
              context.drawImage(video, 0, 0, canvas.width, canvas.height);
              const frame = context.getImageData(0, 0, canvas.width, canvas.height);
              rawValue = window.jsQR(frame.data, frame.width, frame.height, { inversionAttempts: 'attemptBoth' })?.data || '';
            }
            if (rawValue) {
              const target = new URL(rawValue, location.href);
              const gamePath = new URL('./', location.href).pathname;
              if (target.origin !== location.origin || target.pathname !== gamePath ||
                  !(Number(target.searchParams.get('s')) >= 1 && Number(target.searchParams.get('s')) <= 7) ||
                  !/^[a-f0-9]{48}$/i.test(target.searchParams.get('t') || '')) {
                message('That QR code is not a ROOTS station sign. Keep the camera on the station QR.', 'error');
              } else {
                stopCameraScanner();
                location.assign(target.href);
                return;
              }
            }
          }
        } catch (error) {
          if (error.name !== 'NotFoundException') console.warn('QR scan frame failed:', error);
        }
        scannerTimer = window.setTimeout(scanFrame, 220);
      };
      scanFrame();
    } catch (error) {
      stopCameraScanner();
      const detail = error.name === 'NotAllowedError'
        ? 'Camera permission is blocked. Allow camera access for ROOTS in your browser site settings, then try again.'
        : error.name === 'NotFoundError'
          ? 'No camera was found on this device.'
          : error.name === 'NotReadableError'
            ? 'The camera is being used by another app. Close that app and try again.'
            : (error.message || 'Could not open the camera. Check camera permission and try again.');
      message(detail, 'error');
    }
  }
  async function rpc(name, args = {}) {
    if (!supabase) throw new Error('ROOTS could not connect to Supabase. Please reload and try again.');
    const { data, error } = await supabase.rpc(name, args);
    if (error) throw error;
    return data;
  }
  async function ensureSession() { await ROOTS.ready; await ROOTS.ensureAuth(); }
  function buildSudoku() {
    const grid = byId('sudoku');
    for (let i = 0; i < 16; i++) {
      const input = document.createElement('input');
      input.className = `sudoku-cell${givens[i] ? ' given' : ''}`;
      input.type = 'text'; input.inputMode = 'numeric'; input.pattern = '[1-4]';
      input.maxLength = 1; input.name = `cell-${i}`;
      input.setAttribute('aria-label', `Row ${Math.floor(i / 4) + 1}, column ${i % 4 + 1}`);
      if (givens[i]) { input.value = givens[i]; input.readOnly = true; }
      else input.addEventListener('input', () => { input.value = input.value.replace(/[^1-4]/g, '').slice(-1); });
      grid.append(input);
    }
  }
  function renderPassport(entries = []) {
    const root = byId('route-passport'); root.replaceChildren();
    const letters = new Map(entries.map((item) => [Number(item.stage), item.letter]));
    for (let stage = 1; stage <= 7; stage++) {
      const slot = document.createElement('span');
      slot.className = `passport-slot${letters.has(stage) ? ' filled' : ''}`;
      slot.textContent = letters.get(stage) || '·';
      slot.setAttribute('aria-label', letters.has(stage) ? `Letter ${letters.get(stage)} collected` : 'Letter not collected');
      root.append(slot);
    }
  }
  async function refreshStatus() {
    const status = await rpc('game_status');
    const qrStage = Number(qs.get('s')); const hasQr = !qrConsumed && qrStage >= 1 && qrStage <= 7 && Boolean(qs.get('t'));
    if (!status?.registered) {
      byId('registration').hidden = false; byId('welcome').hidden = true;
      byId('approval-pending').hidden = true; byId('scan-panel').hidden = true;
      byId('final-panel').hidden = true; return status;
    }
    if (!status.approved) {
      byId('registration').hidden = true; byId('approval-pending').hidden = false;
      byId('pending-team-name').textContent = status.team_name;
      byId('welcome').hidden = true; byId('scan-panel').hidden = true;
      byId('final-panel').hidden = true; return status;
    }
    byId('approval-pending').hidden = true;
    byId('registration').hidden = true; byId('welcome').hidden = false; byId('scan-panel').hidden = false;
    byId('team-name').textContent = status.team_name;
    byId('current-clue').textContent = status.latest_clue || '';
    byId('current-clue-label').textContent = status.progress_count === 0 ? 'YOUR FIRST CLUE' : 'YOUR CLUE';
    byId('start-wait-note').hidden = !status.waiting_to_start;
    byId('start-wait-note').textContent = status.waiting_to_start
      ? `Your team starts at ${new Date(status.start_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Wait for your start time before heading out.` : '';
    byId('route-instructions').hidden = status.waiting_to_start || status.route_complete;
    byId('scan-form').hidden = !hasQr || status.waiting_to_start || status.route_complete;
    byId('camera-scan-button').hidden = hasQr || status.waiting_to_start || status.route_complete;
    byId('route-complete-note').hidden = !status.route_complete;
    renderPassport(status.letters || []);
    byId('final-panel').hidden = !status.final_unlocked;
    if (status.final_unlocked) {
      const finalIntro = await rpc('game_final_intro');
      byId('final-intro').textContent = finalIntro.intro_ta || '';
    }
    if (status.finished_at) { byId('finished').hidden = false; byId('finish-form').hidden = true; }
    return status;
  }
  async function submitScan(code) {
    if (busy) return;
    const stage = Number(qs.get('s')); const token = qs.get('t');
    if (!(stage >= 1 && stage <= 7) || !token) throw new Error('Scan the QR sign at your next station first.');
    busy = true;
    const button = byId('scan-form').querySelector('button'); button.disabled = true;
    try {
      const data = await rpc('game_scan_qr', { p_stage: stage, p_token: token, p_code: code });
      if (data?.error) throw new Error(data.error);
      qrConsumed = true;
      history.replaceState(null, '', location.pathname);
      byId('scan-form').hidden = true;
      await refreshStatus();
      if (data.route_complete) message('All seven stations are complete. Your Sudoku challenge is now open.', 'success');
      else message(`Letter ${data.letter} collected. Follow your new clue to the next station.`, 'success');
    } finally { busy = false; button.disabled = false; }
  }
  async function start() {
    buildSudoku(); byId('registration').hidden = false;
    try { await ensureSession(); await refreshStatus(); }
    catch (error) {
      const detail = error.message || '';
      const setupMissing = /game_status|schema cache|could not find the function|does not exist/i.test(detail);
      message(setupMissing
        ? 'Game database setup is incomplete. Apply game_schema.sql and the filled game_seed.sql in Supabase before registering.'
        : (detail || 'Something went wrong. Please try again.'), 'error');
    }
  }
  byId('register-form').addEventListener('submit', async (event) => {
    event.preventDefault(); clearMessage();
    const form = new FormData(event.currentTarget);
    const members = String(form.get('members') || '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 12);
    try {
      await rpc('game_register', { p_name: String(form.get('team')).trim(), p_members: members });
      await refreshStatus(); message('Team submitted. You can start once an admin approves your team.', 'success');
    } catch (error) { message(error.message || 'Could not register this team.', 'error'); }
  });
  byId('scan-form').addEventListener('submit', async (event) => {
    event.preventDefault(); clearMessage();
    const code = String(new FormData(event.currentTarget).get('station-code') || '').trim();
    try { await submitScan(code); event.currentTarget.reset(); }
    catch (error) { message(error.message || 'Code not accepted.', 'error'); }
  });
  byId('camera-scan-button').addEventListener('click', () => { clearMessage(); startCameraScanner(); });
  byId('stop-camera-scan').addEventListener('click', stopCameraScanner);
  byId('finish-form').addEventListener('submit', async (event) => {
    event.preventDefault(); clearMessage();
    const cells = [...document.querySelectorAll('.sudoku-cell')].map((cell) => Number(cell.value));
    if (cells.some((n) => !Number.isInteger(n) || n < 1 || n > 4)) { message('Fill all 16 Sudoku cells with a number from 1 to 4.', 'error'); return; }
    const code = String(new FormData(event.currentTarget).get('final-code')).trim();
    try {
      const result = await rpc('game_finish', { p_grid: cells, p_final_code: code });
      if (result?.error) throw new Error(result.error);
      byId('finished').hidden = false; event.currentTarget.hidden = true; message('That’s a perfect finish. Congratulations!', 'success');
    } catch (error) { message(error.message || 'Answer not accepted.', 'error'); }
  });
  byId('refresh-status').addEventListener('click', async () => {
    clearMessage(); try { await refreshStatus(); message('Your clue and progress are refreshed.', 'success'); }
    catch (error) { message(error.message || 'Could not refresh.', 'error'); }
  });
  window.addEventListener('pagehide', stopCameraScanner);
  byId('check-approval').addEventListener('click', async () => {
    clearMessage();
    try {
      const status = await refreshStatus();
      message(status?.approved ? 'Your team is approved. Follow the starting instructions.' : 'Still waiting for admin approval.', status?.approved ? 'success' : 'info');
    } catch (error) { message(error.message || 'Could not check approval.', 'error'); }
  });
  start();
})();
