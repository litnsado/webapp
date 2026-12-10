(() => {
  'use strict';
  const ROOTS = window.ROOTS;
  const client = ROOTS && ROOTS.createGameAdminClient();
  const el = (id) => document.getElementById(id);
  const locations = { 1: 'Library', 2: 'Cycle Stand', 3: 'Auditorium', 4: 'Badminton Court', 5: 'Computer Lab', 6: 'Water Tank', 7: 'Flag Post' };
  const offsets = [0, 2, 4, 6, 8];
  function notice(text, error = false) { const n = el('notice'); n.textContent = text; n.className = `notice${error ? ' error' : ''}`; n.hidden = false; }
  function date(value) { return value ? new Date(value).toLocaleString() : '—'; }
  function localDateTimeValue(dateValue) {
    const pad = (n) => String(n).padStart(2, '0');
    return `${dateValue.getFullYear()}-${pad(dateValue.getMonth() + 1)}-${pad(dateValue.getDate())}T${pad(dateValue.getHours())}:${pad(dateValue.getMinutes())}`;
  }
  function initializeStartTime() {
    if (!el('base-start-time').value) el('base-start-time').value = localDateTimeValue(new Date(Date.now() + 10 * 60 * 1000));
  }
  function stationSelect(value = 1) {
    const select = document.createElement('select'); select.className = 'route-select'; select.setAttribute('aria-label', 'Starting station');
    Object.entries(locations).forEach(([stage, name]) => {
      const option = document.createElement('option'); option.value = stage; option.textContent = name; option.selected = Number(stage) === Number(value); select.append(option);
    }); return select;
  }
  function delaySelect(value = 0) {
    const select = document.createElement('select'); select.className = 'delay-select'; select.setAttribute('aria-label', 'Start delay in minutes');
    offsets.forEach((minutes) => {
      const option = document.createElement('option'); option.value = String(minutes); option.textContent = `+${minutes} min`; option.selected = Number(value) === minutes; select.append(option);
    }); return select;
  }
  async function loadDashboard() {
    const { data, error } = await client.rpc('admin_game_dashboard'); if (error) throw error;
    const teams = Array.isArray(data) ? data : []; const body = el('teams'); body.replaceChildren();
    teams.forEach((team, i) => {
      const row = document.createElement('tr');
      const preferred = { red: 1, blue: 2, green: 3, yellow: 4, orange: 5 }[String(team.name).trim().toLowerCase()];
      const station = Number(team.start_stage) || preferred || ((i % 5) + 1);
      const delay = team.start_at ? Math.max(0, Math.min(8, Math.round((new Date(team.start_at) - new Date(el('base-start-time').value)) / 60000))) : offsets[i % offsets.length];
      [String(i + 1), team.name, (team.members || []).join(', ') || '—', team.status].forEach((value, j) => {
        const cell = document.createElement('td'); cell.textContent = value; if (j === 0) cell.className = 'rank'; row.append(cell);
      });
      const stationCell = document.createElement('td'); stationCell.append(stationSelect(station)); row.append(stationCell);
      const delayCell = document.createElement('td'); delayCell.append(delaySelect(delay)); row.append(delayCell);
      const starts = document.createElement('td'); starts.textContent = date(team.start_at); row.append(starts);
      [team.stages_completed + ' / 7', date(team.last_activity), date(team.finished_at)].forEach((value) => { const cell = document.createElement('td'); cell.textContent = value; row.append(cell); });
      const action = document.createElement('td');
      if (team.status === 'Pending' || (!team.start_stage && Number(team.stages_completed) === 0)) {
        const approve = document.createElement('button'); approve.type = 'button'; approve.className = 'approve-team'; approve.dataset.action = 'approve'; approve.dataset.teamId = team.id; approve.textContent = 'Assign & approve'; action.append(approve);
      } else if (Number(team.stages_completed) === 7 && !team.final_released_at) {
        const release = document.createElement('button'); release.type = 'button'; release.className = 'approve-team'; release.dataset.action = 'release'; release.dataset.teamId = team.id; release.textContent = 'Release final'; action.append(release);
      } else action.textContent = team.final_released_at ? 'Final released' : '—';
      row.append(action); body.append(row);
    }); el('dashboard').hidden = false;
  }
  async function loadQr() {
    const { data, error } = await client.rpc('admin_game_qr_payloads'); if (error) throw error;
    const root = el('qr-grid'); root.replaceChildren();
    (Array.isArray(data) ? data : []).forEach((stage) => {
      const card = document.createElement('article'); card.className = 'qr-card';
      const title = document.createElement('h3'); title.textContent = `Station ${stage.stage}`;
      const loc = document.createElement('p'); loc.textContent = stage.location;
      const code = document.createElement('div'); code.className = 'qr-canvas';
      const caption = document.createElement('p'); caption.textContent = 'SCAN TO UNLOCK';
      const destination = new URL('./', location.href); destination.searchParams.set('s', stage.stage); destination.searchParams.set('t', stage.token);
      new QRCode(code, { text: destination.href, width: 320, height: 320, correctLevel: QRCode.CorrectLevel.H });
      card.append(title, loc, code, caption); root.append(card);
    });
  }
  async function boot() {
    await ROOTS.ready; const { data: { session } } = await client.auth.getSession();
    if (!session || session.user.is_anonymous) { el('login').hidden = false; return; }
    try { initializeStartTime(); await loadDashboard(); await loadQr(); }
    catch (error) {
      el('login').hidden = false; const detail = error.message || '';
      const setupMissing = /admin_game_dashboard|schema cache|could not find the function|does not exist/i.test(detail);
      notice(setupMissing ? 'Game database setup is incomplete. Apply the updated game_schema.sql and game_seed.sql.' : detail || 'Could not load admin data.', true);
    }
  }
  el('login-form').addEventListener('submit', async (event) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const { error } = await client.auth.signInWithPassword({ email: form.get('email'), password: form.get('password') });
    if (error) { notice(error.message, true); return; } el('login').hidden = true; await boot();
  });
  el('refresh').addEventListener('click', async () => { try { await loadDashboard(); notice('Dashboard refreshed.'); } catch (error) { notice(error.message, true); } });
  el('teams').addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action]'); if (!button) return; button.disabled = true;
    try {
      if (button.dataset.action === 'approve') {
        const row = button.closest('tr'); const baseText = el('base-start-time').value;
        if (!baseText) throw new Error('Set the shared team start time first.');
        const { error } = await client.rpc('admin_game_approve_team', {
          p_team_id: button.dataset.teamId, p_start_stage: Number(row.querySelector('.route-select').value),
          p_start_delay_minutes: Number(row.querySelector('.delay-select').value), p_start_base: new Date(baseText).toISOString()
        }); if (error) throw error;
        await loadDashboard(); notice('Team assigned and approved with its starting station and time.');
      } else {
        const { error } = await client.rpc('admin_game_release_final', { p_team_id: button.dataset.teamId }); if (error) throw error;
        await loadDashboard(); notice('Final challenge released after the team returned to the Game Master.');
      }
    } catch (error) { button.disabled = false; notice(error.message || 'Could not update the team.', true); }
  });
  el('print').addEventListener('click', () => window.print());
  boot().catch((error) => notice(error.message || 'Could not connect to Supabase.', true));
})();