/* ================================================================
   ROOTS — admin panel
   Email/password auth, approval queue, edit, CSV export, birthdays.
   ================================================================ */
(function () {
  'use strict';

  const ROOTS = window.ROOTS;
  const {
    $, $$, toast, escapeHtml, initials, fullName,
    formatClassJourney, upcomingBirthdays, MONTHS
  } = ROOTS;

  const client = ROOTS.client;

  const loginView = $('#loginView');
  const adminView = $('#adminView');

  let profiles = [];
  let memories = [];
  let activeTab = 'pending';

  async function checkSession() {
    await ROOTS.ready;
    const { data: { session } } = await client.auth.getSession();
    if (session?.user && !session.user.is_anonymous) {
      return true;
    }
    return false;
  }
  
  async function signIn(email, password) {
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw error;
  }

  async function signOut() {
    await client.auth.signOut();
    location.reload();
  }

  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#loginBtn');
    const errEl = $('#loginError');
    errEl.hidden = true;
    btn.disabled = true;
    btn.textContent = 'Signing in...';

    try {
      const fd = new FormData(e.target);
      await signIn(fd.get('email'), fd.get('password'));
      await boot();
    } catch (err) {
      errEl.textContent = /invalid/i.test(err.message)
        ? 'Wrong email or password.'
        : (err.message || 'Sign-in failed.');
      errEl.hidden = false;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sign in';
    }
  });

  $('#logoutBtn').addEventListener('click', signOut);

  async function boot() {
    const authed = await checkSession();
    if (!authed) {
      loginView.hidden = false;
      adminView.hidden = true;
      return;
    }

    loginView.hidden = true;
    adminView.hidden = false;

    await load();
  }

  async function load() {
    $('#adminMeta').textContent = 'Loading...';
    try {
      const [p, m] = await Promise.all([
        client.from('profiles')
          .select(`
            id, owner_id, first_name, second_name, nickname, gender,
            birth_day, birth_month, profession, company, location,
            whatsapp, phone_visible, school_photo, current_photo,
            status, created_at,
            class_history ( class_no, section, group_name )
          `)
          .order('created_at', { ascending: false }),
        client.from('memory_wall')
          .select('id, uploaded_by, caption, image_url, status, created_at')
          .order('created_at', { ascending: false })
      ]);

      if (p.error) throw p.error;
      if (m.error) throw m.error;

      profiles = p.data || [];
      memories = m.data || [];

      const pending = profiles.filter((x) => x.status === 'Pending').length;
      $('#pendingCount').textContent = pending;
      $('#memCount').textContent = memories.filter((x) => x.status === 'Pending').length;

      $('#adminMeta').textContent = `${profiles.length} total - ${pending} pending`;

      renderTab();
    } catch (err) {
      toast(err.message || 'Failed to load data.', 'error');
      $('#adminMeta').textContent = 'Error';
    }
  }

  $('#tabs').addEventListener('click', (e) => {
    const tab = e.target.closest('.tab');
    if (!tab) return;
    activeTab = tab.dataset.tab;
    $$('.tab').forEach((t) => {
      const on = t === tab;
      t.classList.toggle('is-active', on);
      t.setAttribute('aria-selected', String(on));
    });
    $$('.admin__panel').forEach((p) => {
      p.hidden = p.dataset.panel !== activeTab;
    });
    renderTab();
  });

  function renderTab() {
    if (activeTab === 'pending')   renderPending();
    if (activeTab === 'approved')  renderApproved();
    if (activeTab === 'memories')  renderMemories();
    if (activeTab === 'birthdays') renderBirthdays();
  }

  function renderPending() {
    const rows = profiles.filter((p) => p.status === 'Pending');
    const el = $('#panelPending');

    if (!rows.length) {
      el.innerHTML = `<div class="empty empty--inline"><p>Nothing waiting. All caught up.</p></div>`;
      return;
    }

    el.innerHTML = `<div class="queue">${rows.map(queueRow).join('')}</div>`;
  }

  function queueRow(p) {
    const journey = formatClassJourney(p.class_history);

    return `
      <article class="qrow glass" data-id="${p.id}">
        <div class="qrow__photos">
          <div class="qrow__photo">
            ${p.school_photo
              ? `<img src="${escapeHtml(p.school_photo)}" alt="" loading="lazy">`
              : `<span class="avatar__initials">${escapeHtml(initials(p))}</span>`}
            <span class="qrow__tag">Then</span>
          </div>
          <div class="qrow__photo">
            ${p.current_photo
              ? `<img src="${escapeHtml(p.current_photo)}" alt="" loading="lazy">`
              : `<span class="avatar__initials">${escapeHtml(initials(p))}</span>`}
            <span class="qrow__tag">Now</span>
          </div>
        </div>

        <div class="qrow__body">
          <h3 class="qrow__name">${escapeHtml(fullName(p))}</h3>
          ${p.nickname ? `<p class="qrow__nick">"${escapeHtml(p.nickname)}"</p>` : ''}
          <p class="qrow__line">
            ${[p.profession, p.location].filter(Boolean).map(escapeHtml).join(' - ') || '-'}
          </p>
          ${journey ? `<p class="qrow__line qrow__line--dim">${escapeHtml(journey)}</p>` : ''}
          <p class="qrow__line qrow__line--dim">${escapeHtml(p.whatsapp || '')}</p>
        </div>

        <div class="qrow__actions">
          <button class="btn btn--primary btn--sm" data-act="approve" data-id="${p.id}">Approve</button>
          <button class="btn btn--ghost btn--sm"   data-act="edit"    data-id="${p.id}">Edit</button>
          <button class="btn btn--danger btn--sm"  data-act="reject"  data-id="${p.id}">Reject</button>
        </div>
      </article>
    `;
  }

  function renderApproved() {
    const rows = profiles.filter((p) => p.status === 'Approved');
    const el = $('#panelApproved');

    if (!rows.length) {
      el.innerHTML = `<div class="empty empty--inline"><p>No approved profiles yet.</p></div>`;
      return;
    }

    el.innerHTML = `
      <div class="atable">
        ${rows.map((p) => `
          <div class="arow" data-id="${p.id}">
            <div class="arow__main">
              <span class="arow__name">${escapeHtml(fullName(p))}</span>
              <span class="arow__meta">${escapeHtml(p.location || p.profession || '')}</span>
            </div>
            <div class="arow__actions">
              <button class="icon-btn icon-btn--sm" data-act="edit" data-id="${p.id}" aria-label="Edit">
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-3-3L5 17v3Z"
                        stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
                </svg>
              </button>
              <button class="icon-btn icon-btn--sm icon-btn--danger" data-act="delete" data-id="${p.id}" aria-label="Delete">
                <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
                  <path d="M5 7h14M10 7V5.5A1.5 1.5 0 0 1 11.5 4h1A1.5 1.5 0 0 1 14 5.5V7m-8 0 1 12.5A1.5 1.5 0 0 0 8.5 21h7a1.5 1.5 0 0 0 1.5-1.5L18 7"
                        stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
                </svg>
              </button>
            </div>
          </div>
        `).join('')}
      </div>
    `;
  }

  let memorySubtab = 'manage';
  function renderMemories() {
    const el = $('#panelMemories');
    el.innerHTML = `
      <div class="memory-admin-tabs" role="tablist" aria-label="Memory management">
        <button class="memory-admin-tab ${memorySubtab==='manage'?'is-active':''}" type="button" data-memory-view="manage" aria-selected="${memorySubtab==='manage'}">Manage memories <span>${memories.length}</span></button>
        <button class="memory-admin-tab ${memorySubtab==='upload'?'is-active':''}" type="button" data-memory-view="upload" aria-selected="${memorySubtab==='upload'}">＋ Bulk photo upload</button>
      </div>
      <section data-memory-panel="manage" ${memorySubtab==='manage'?'':'hidden'}>
        ${memories.length ? `<div class="mqueue">${memories.map((m) => `
          <article class="mrow glass" data-id="${m.id}">
            <img class="mrow__img" src="${escapeHtml(m.image_url)}" alt="" loading="lazy">
            <div class="mrow__body"><p class="mrow__caption">${escapeHtml(m.caption || '(no caption)')}</p><span class="pill pill--${m.status.toLowerCase()}">${escapeHtml(m.status)}</span></div>
            <div class="mrow__actions">${m.status === 'Pending' ? `<button class="btn btn--primary btn--sm" data-act="m-approve" data-id="${m.id}">Approve</button>` : ''}<button class="btn btn--danger btn--sm" data-act="m-delete" data-id="${m.id}">Delete</button></div>
          </article>`).join('')}</div>` : `<div class="empty empty--inline"><p>No memories uploaded yet.</p></div>`}
      </section>
      <section class="bulk-memory" data-memory-panel="upload" ${memorySubtab==='upload'?'':'hidden'}>
        <div class="bulk-memory__intro"><p class="page__meta">UPLOAD MANY PHOTOS AT ONCE</p><h2>Memory Wall · Bulk Upload</h2><p>Select multiple photos. Images are resized before upload and added to the Memory Wall.</p></div>
        <form id="bulkMemoryForm" class="bulk-memory__form">
          <label class="bulk-memory__drop" for="bulkMemoryFiles"><span class="bulk-memory__icon">＋</span><strong>Choose photos</strong><span>JPG, PNG, WebP or GIF · up to 100 photos per batch</span><input id="bulkMemoryFiles" type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple></label>
          <div id="bulkMemorySelection" class="bulk-memory__selection" aria-live="polite">No photos selected.</div>
          <div class="bulk-memory__fields">
            <label class="field"><span class="field__label">Caption for all photos (optional)</span><input class="field__input field__input--plain" name="caption" maxlength="240" placeholder="e.g. School days · 2006–07"></label>
            <label class="field"><span class="field__label">Memory year (optional)</span><input class="field__input field__input--plain" name="memory_year" type="number" min="1900" max="2100" placeholder="2007"></label>
            <label class="field"><span class="field__label">Publish status</span><select class="field__input field__input--plain" name="status"><option value="Approved">Approved · Publish immediately</option><option value="Pending">Pending · Review first</option></select></label>
          </div>
          <div id="bulkMemoryProgress" class="bulk-memory__progress" role="status" aria-live="polite">Ready when you are.</div>
          <div id="bulkMemoryResults" class="bulk-memory__results" hidden></div>
          <button class="btn btn--primary" id="bulkMemorySubmit" type="submit" disabled>Upload selected photos</button>
        </form>
      </section>`;
  }

  function compressMemoryImage(file) {
    return new Promise(async (resolve, reject) => {
      try {
        let source;
        try { source = await createImageBitmap(file, { imageOrientation: 'from-image' }); }
        catch {
          const url = URL.createObjectURL(file);
          source = await new Promise((res, rej) => {
            const img = new Image();
            img.onload = () => { URL.revokeObjectURL(url); res(img); };
            img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('Could not read image')); };
            img.src = url;
          });
        }
        const width = source.width || source.naturalWidth, height = source.height || source.naturalHeight;
        const scale = Math.min(1, 1800 / Math.max(width, height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
        const ctx = canvas.getContext('2d'); ctx.imageSmoothingQuality = 'high'; ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
        if (typeof source.close === 'function') source.close();
        canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Image compression failed')), 'image/jpeg', .84);
      } catch (error) { reject(error); }
    });
  }

  async function uploadOneMemory(file, index, settings, uid) {
    if (!file.type.startsWith('image/')) throw new Error('Not an image');
    if (file.size > 25 * 1024 * 1024) throw new Error('File exceeds 25 MB');
    const blob = await compressMemoryImage(file);
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '-').slice(-70);
    const path = `admin/${uid}/memory-${Date.now()}-${index}-${safeName}.jpg`;
    const bucket = client.storage.from('alumni-photos');
    const { error: uploadError } = await bucket.upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });
    if (uploadError) throw uploadError;
    const { data } = bucket.getPublicUrl(path);
    const { error: insertError } = await client.from('memory_wall').insert({
      uploaded_by: uid, uploader_name: 'ROOTS Admin', uploader_batch: 'SSLC Batch 2006-07',
      caption: settings.caption, image_url: data.publicUrl, memory_year: settings.memoryYear, status: settings.status
    });
    if (insertError) { await bucket.remove([path]); throw insertError; }
  }

  async function runBulkMemoryUpload(files, settings, progress, results, button) {
    const { data: { user }, error } = await client.auth.getUser();
    if (error || !user || user.is_anonymous) throw new Error('Admin session expired. Sign in again.');
    let next = 0, done = 0, succeeded = 0;
    const failures = [];
    const worker = async () => {
      while (next < files.length) {
        const index = next++, file = files[index];
        progress.textContent = `Uploading ${done + 1} of ${files.length}: ${file.name}`;
        try { await uploadOneMemory(file, index + 1, settings, user.id); succeeded++; }
        catch (error) { failures.push(`${file.name}: ${error.message || 'Upload failed'}`); }
        done++;
        progress.textContent = `Processed ${done}/${files.length} · ${succeeded} uploaded · ${failures.length} failed`;
      }
    };
    await Promise.all(Array.from({length: Math.min(3, files.length)}, worker));
    results.hidden = false;
    results.innerHTML = `<strong>${succeeded} uploaded successfully.</strong>${failures.length ? `<ul>${failures.map(x => `<li>${escapeHtml(x)}</li>`).join('')}</ul>` : '<p>All selected photos were uploaded.</p>'}`;
    if (succeeded) {
      // Refresh memory data without rebuilding the admin panels.
      // This keeps the bulk-upload view mounted after the batch completes.
      const { data: latestMemories, error: refreshError } = await client
        .from('memory_wall')
        .select('id, uploaded_by, caption, image_url, status, created_at')
        .order('created_at', { ascending: false });
      if (!refreshError && latestMemories) {
        memories = latestMemories;
        $('#memCount').textContent = memories.filter((x) => x.status === 'Pending').length;
      }
    }
    button.disabled = false; button.textContent = 'Upload selected photos';
    return {succeeded, failed: failures.length};
  }

  function renderBirthdays() {
    const el = $('#panelBirthdays');
    const approved = profiles.filter((p) => p.status === 'Approved');
    const upcoming = upcomingBirthdays(approved, 365);

    if (!upcoming.length) {
      el.innerHTML = `<div class="empty empty--inline"><p>No birthdays recorded yet.</p></div>`;
      return;
    }

    const byMonth = new Map();
    upcoming.forEach((u) => {
      const m = MONTHS[Number(u.profile.birth_month) - 1]
        || String(u.profile.birth_month || 'Unknown');
      if (!byMonth.has(m)) byMonth.set(m, []);
      byMonth.get(m).push(u);
    });

    el.innerHTML = [...byMonth.entries()].map(([month, list]) => `
      <section class="bmonth">
        <h3 class="bmonth__title">${escapeHtml(month)}</h3>
        <div class="bmonth__list">
          ${list.map(({ profile, days, isToday }) => `
            <a class="brow ${isToday ? 'is-today' : ''}"
               href="./profile.html?id=${encodeURIComponent(profile.id)}">
              <span class="brow__day">${profile.birth_day}</span>
              <span class="brow__name">${escapeHtml(fullName(profile))}</span>
              <span class="brow__when">${
                isToday ? 'Today' : days <= 30 ? `in ${days}d` : ''
              }</span>
            </a>
          `).join('')}
        </div>
      </section>
    `).join('');
  }

  document.addEventListener('click', async (e) => {
    const memoryTab = e.target.closest('[data-memory-view]');
    if (memoryTab) { memorySubtab = memoryTab.dataset.memoryView; renderMemories(); return; }
    const btn = e.target.closest('[data-act]');
    if (!btn) return;

    const act = btn.dataset.act;
    const id  = btn.dataset.id;

    if (act === 'approve')     return setStatus(id, 'Approved', btn);
    if (act === 'reject')      return setStatus(id, 'Rejected', btn);
    if (act === 'delete')      return softDelete(id, btn);
    if (act === 'edit')        return openEdit(id);
    if (act === 'm-approve')   return setMemoryStatus(id, 'Approved', btn);
    if (act === 'm-delete')    return deleteMemory(id, btn);
  });

  async function setStatus(id, status, btn) {
    btn.disabled = true;
    const { error } = await client
      .from('profiles')
      .update({ status })
      .eq('id', id);

    if (error) {
      toast(error.message, 'error');
      btn.disabled = false;
      return;
    }

    const p = profiles.find((x) => x.id === id);
    if (p) p.status = status;

    toast(status === 'Approved' ? 'Approved.' : 'Rejected.', 'success');
    refreshCounts();
    renderTab();
  }

  async function softDelete(id, btn) {
    if (!confirm('Remove this profile from the directory? This can be undone in the database.')) return;
    btn.disabled = true;
    await setStatus(id, 'Deleted', btn);
  }

  document.addEventListener('change', (event) => {
    if (event.target.id !== 'bulkMemoryFiles') return;
    const files = [...(event.target.files || [])], selection = $('#bulkMemorySelection'), button = $('#bulkMemorySubmit');
    if (!selection || !button) return;
    selection.textContent = files.length ? `${files.length} photo(s) selected · ${(files.reduce((sum,f)=>sum+f.size,0)/1048576).toFixed(1)} MB before compression` : 'No photos selected.';
    button.disabled = !files.length || files.length > 100;
    button.textContent = files.length > 100 ? 'Maximum 100 photos per batch' : 'Upload selected photos';
  });

  document.addEventListener('submit', async (event) => {
    if (event.target.id !== 'bulkMemoryForm') return;
    event.preventDefault();
    const form = event.target, files = [...($('#bulkMemoryFiles')?.files || [])];
    const button = $('#bulkMemorySubmit'), progress = $('#bulkMemoryProgress'), results = $('#bulkMemoryResults');
    if (!files.length || files.length > 100) { toast('Choose between 1 and 100 photos.', 'error'); return; }
    const formData = new FormData(form), rawYear = String(formData.get('memory_year') || '').trim();
    const year = rawYear ? Number(rawYear) : null;
    if (year !== null && (!Number.isInteger(year) || year < 1900 || year > 2100)) { toast('Enter a valid memory year.', 'error'); return; }
    button.disabled = true; button.textContent = 'Uploading…'; results.hidden = true;
    try {
      const outcome = await runBulkMemoryUpload(files, {
        caption: String(formData.get('caption') || '').trim(), memoryYear: year,
        status: formData.get('status') === 'Pending' ? 'Pending' : 'Approved'
      }, progress, results, button);
      toast(outcome.failed ? `Uploaded ${outcome.succeeded}; ${outcome.failed} failed.` : `Successfully uploaded ${outcome.succeeded} photos.`, outcome.failed ? 'error' : 'success');
    } catch (error) {
      progress.textContent = error.message || 'Bulk upload failed.';
      button.disabled = false; button.textContent = 'Upload selected photos';
      toast(error.message || 'Bulk upload failed.', 'error');
    }
  });

  async function setMemoryStatus(id, status, btn) {
    btn.disabled = true;
    const { error } = await client
      .from('memory_wall')
      .update({ status })
      .eq('id', id);

    if (error) { toast(error.message, 'error'); btn.disabled = false; return; }

    const m = memories.find((x) => x.id === id);
    if (m) m.status = status;

    toast('Memory approved.', 'success');
    refreshCounts();
    renderMemories();
  }

  async function deleteMemory(id, btn) {
    if (!confirm('Delete this memory permanently?')) return;
    btn.disabled = true;

    const { error } = await client.from('memory_wall').delete().eq('id', id);
    if (error) { toast(error.message, 'error'); btn.disabled = false; return; }

    memories = memories.filter((x) => x.id !== id);
    refreshCounts();
    renderMemories();
    toast('Deleted.', 'success');
  }

  function refreshCounts() {
    const pending = profiles.filter((x) => x.status === 'Pending').length;
    $('#pendingCount').textContent = pending;
    $('#memCount').textContent = memories.filter((x) => x.status === 'Pending').length;
    $('#adminMeta').textContent = `${profiles.filter((x) => x.status !== 'Deleted').length} total - ${pending} pending`;
  }

  const EDIT_FIELDS = [
    ['first_name',   'First name',    'text'],
    ['second_name',  'Second name',   'text'],
    ['nickname',     'Nickname',      'text'],
    ['profession',   'Profession',    'text'],
    ['company',      'Company',       'text'],
    ['location',     'Location',      'text'],
    ['whatsapp',     'WhatsApp',      'tel']
  ];

  function openEdit(id) {
    const p = profiles.find((x) => x.id === id);
    if (!p) return;

    $('#editForm').innerHTML = EDIT_FIELDS.map(([name, label, type]) => `
      <label class="field">
        <span class="field__label">${label}</span>
        <input class="field__input field__input--plain" type="${type}"
               name="${name}" value="${escapeHtml(p[name] ?? '')}">
      </label>
    `).join('') + `
      <label class="toggle">
        <input type="checkbox" name="phone_visible" ${p.phone_visible ? 'checked' : ''}>
        <span class="toggle__track" aria-hidden="true"><span class="toggle__knob"></span></span>
        <span class="toggle__text">Show number on profile</span>
      </label>
      <input type="hidden" name="__id" value="${p.id}">
    `;

    $('#editForm').onsubmit = async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const patch = {};
      EDIT_FIELDS.forEach(([k]) => { patch[k] = (fd.get(k) || '').trim(); });
      patch.phone_visible = e.target.querySelector('[name="phone_visible"]').checked;

      const { error } = await client.from('profiles').update(patch).eq('id', p.id);
      if (error) { toast(error.message, 'error'); return; }

      Object.assign(p, patch);
      toast('Saved.', 'success');
      ROOTS.sheet.close('edit');
      renderTab();
    };

    ROOTS.sheet.open('edit');
  }

  $('#exportBtn').addEventListener('click', () => {
    const cols = [
      'first_name', 'second_name', 'nickname', 'gender',
      'birth_day', 'birth_month', 'profession', 'company',
      'location', 'whatsapp', 'phone_visible', 'status',
      'class_6', 'class_7', 'class_8', 'class_9', 'class_10',
      'class_11_group', 'class_11_section',
      'class_12_group', 'class_12_section'
    ];

    const rows = profiles
      .filter((p) => p.status === 'Approved')
      .map((p) => {
        const byClass = new Map((p.class_history || []).map((h) => [Number(h.class_no), h]));
        const get = (n) => byClass.get(n) || {};
        return [
          p.first_name, p.second_name, p.nickname, p.gender,
          p.birth_day, p.birth_month, p.profession, p.company,
          p.location, p.whatsapp, p.phone_visible ? 'Yes' : 'No', p.status,
          get(6).section, get(7).section, get(8).section,
          get(9).section, get(10).section,
          get(11).group_name, get(11).section,
          get(12).group_name, get(12).section
        ];
      });

    const csv = [cols, ...rows].map(csvLine).join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `roots-batch-2006-07-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);

    toast('Exported.', 'success');
  });

  function csvLine(cells) {
    return cells.map((c) => {
      const s = c == null ? '' : String(c);
      return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    }).join(',');
  }

  boot();
})();
