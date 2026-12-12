(() => {
  'use strict';
  const ROOTS = window.ROOTS;
  const client = ROOTS && ROOTS.createGameAdminClient();
  const el = (id) => document.getElementById(id);
  const locations = { 1: 'Library', 2: 'Cycle Stand', 3: 'Ball Badminton Court', 4: 'Computer Lab', 5: 'Flag Post', 6: 'Water Tank', 7: 'Auditorium' };
  const startStages = [1, 2, 3, 4, 5, 6, 7];
  const offsets = Array.from({ length: 11 }, (_, i) => i * 2);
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
    startStages.forEach((stage) => {
      const name = locations[stage];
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
    const memberLists = await Promise.all(teams.map(async (team) => {
      const result = await client.rpc('admin_game_team_members', { p_team_id: team.id });
      if (result.error) throw result.error;
      return Array.isArray(result.data) ? result.data : [];
    }));
    if (teams[0]?.max_team_size) el('max-team-size').value=String(teams[0].max_team_size);
    teams.forEach((team, i) => {
      const row = document.createElement('tr');
      const preferred = { red: 1, blue: 2, green: 7, yellow: 3, orange: 4 }[String(team.name).trim().toLowerCase()];
      const station = Number(team.start_stage) || preferred || startStages[i % startStages.length];
      const delay = team.start_at ? Math.max(0, Math.min(20, Math.round((new Date(team.start_at) - new Date(el('base-start-time').value)) / 60000))) : offsets[i % offsets.length];
      [String(i + 1), team.name].forEach((value, j) => {
        const cell = document.createElement('td'); cell.textContent = value; if (j === 0) cell.className = 'rank'; row.append(cell);
      });
      const roster = document.createElement('td'); roster.className = 'member-roster';
      memberLists[i].forEach((member) => {
        const chip = document.createElement('span'); chip.className = 'member-chip';
        const name = document.createElement('span'); name.textContent = member.display_name;
        const removeMember = document.createElement('button'); removeMember.type = 'button'; removeMember.className = 'delete-member'; removeMember.dataset.action = 'delete-member'; removeMember.dataset.teamId = team.id; removeMember.dataset.teamName = team.name; removeMember.dataset.memberName = member.display_name; removeMember.setAttribute('aria-label', `Remove ${member.display_name} from ${team.name}`); removeMember.title = `Remove ${member.display_name}`; removeMember.textContent = '×';
        if (member.kind === 'linked') removeMember.dataset.memberId = member.member_id;
        else removeMember.dataset.memberIndex = String(member.member_index);
        chip.append(name, removeMember); roster.append(chip);
      });
      if (!memberLists[i].length) roster.textContent = '—';
      const capacity = document.createElement('span'); capacity.textContent = ` (${team.member_count||0}/${team.max_team_size||6})`; roster.append(capacity); row.append(roster);
      const status = document.createElement('td'); status.textContent = team.status; row.append(status);
      const stationCell = document.createElement('td'); stationCell.append(stationSelect(station)); row.append(stationCell);
      const delayCell = document.createElement('td'); delayCell.append(delaySelect(delay)); row.append(delayCell);
      const starts = document.createElement('td'); starts.textContent = date(team.start_at); row.append(starts);
      [team.stages_completed + ' / 7', date(team.last_activity), date(team.finished_at)].forEach((value) => { const cell = document.createElement('td'); cell.textContent = value; row.append(cell); });
      const action = document.createElement('td');
      if (team.status === 'Pending' || (Number(team.stages_completed) === 0 && !team.finished_at)) {
        const approve = document.createElement('button'); approve.type = 'button'; approve.className = 'approve-team'; approve.dataset.action = 'approve'; approve.dataset.teamId = team.id; approve.textContent = team.status === 'Pending' ? 'Assign & approve' : 'Update start'; action.append(approve);
      } else if(Number(team.stages_completed)===7 && !team.final_released_at && !team.finished_at) {
        const release=document.createElement('button');release.type='button';release.className='approve-team';release.dataset.action='release-sudoku';release.dataset.teamId=team.id;release.textContent='Release Sudoku';action.append(release);
      } else action.textContent = team.finished_at ? 'Completed' : (team.final_released_at ? 'Sudoku released' : 'In progress');
      const remove = document.createElement('button'); remove.type = 'button'; remove.className = 'delete-team'; remove.dataset.action = 'delete'; remove.dataset.teamId = team.id; remove.dataset.teamName = team.name; remove.textContent = 'Delete'; remove.setAttribute('aria-label', `Delete team ${team.name}`); action.append(remove);
      row.append(action); body.append(row);
    }); el('dashboard').hidden = false;
  }
  async function loadQr() {
    const { data, error } = await client.rpc('admin_game_qr_payloads'); if (error) throw error;
    const root = el('qr-grid'); root.replaceChildren();
    (Array.isArray(data) ? data : []).forEach((stage) => {
      const card = document.createElement('article'); card.className = 'qr-card';
      const title = document.createElement('h3'); title.textContent = stage.stage === 8 ? 'Emergency Backup QR' : `Station ${stage.stage}`;
      const loc = document.createElement('p'); loc.textContent = stage.location;
      const code = document.createElement('div'); code.className = 'qr-canvas';
      const caption = document.createElement('p'); caption.textContent = stage.stage === 8 ? 'ONE USE PER TEAM · EMERGENCY BACKUP' : 'SCAN TO UNLOCK';
      const destination = new URL('./', location.href); destination.searchParams.set('s', stage.stage); destination.searchParams.set('t', stage.token);
      new QRCode(code, { text: destination.href, width: 320, height: 320, correctLevel: QRCode.CorrectLevel.H });
      card.append(title, loc, code, caption); root.append(card);
    });
  }

  async function loadAuxStations(){
    const [{data,error},{data:submissions,error:subError}]=await Promise.all([
      client.rpc('game_admin_aux_stations'),client.rpc('game_admin_bonus_submissions')
    ]);
    if(error)throw error;if(subError)throw subError;
    const root=el('aux-stations');root.replaceChildren();
    (Array.isArray(data)?data:[]).forEach(item=>{
      const card=document.createElement('form');card.className='aux-card';card.dataset.slot=item.slot;
      card.innerHTML='<h3></h3><label>Station label<input name="label" maxlength="60" required></label><label class="aux-active"><input name="active" type="checkbox"> Active</label><label>Mode<select name="mode"><option value="replacement">Replace a primary station</option><option value="bonus">Bonus challenge</option></select></label><label class="replacement-field">Primary station<select name="replaces_stage"><option value="1">Library</option><option value="2">Cycle Stand</option><option value="3">Ball Badminton Court</option><option value="4">Computer Lab</option><option value="5">Flag Post</option><option value="6">Water Tank</option><option value="7">Auditorium</option></select></label><div class="bonus-fields"><label>Challenge title<input name="challenge_title" maxlength="80"></label><label>Instructions<textarea name="challenge_prompt" maxlength="500" rows="3"></textarea></label><label>Available<select name="challenge_window"><option value="during">During the hunt</option><option value="after">After the hunt</option><option value="both">During and after</option></select></label></div><button class="quiet-button" type="submit">Save station 0'+item.slot+'</button>';
      card.querySelector('h3').textContent='Backup 0'+item.slot;
      card.elements.label.value=item.label||'Backup 0'+item.slot;card.elements.active.checked=!!item.active;
      card.elements.mode.value=item.mode||'replacement';card.elements.replaces_stage.value=String(item.replaces_stage||1);
      card.elements.challenge_title.value=item.challenge_title||'';card.elements.challenge_prompt.value=item.challenge_prompt||'';
      card.elements.challenge_window.value=item.challenge_window||'both';
      const sync=()=>{const bonus=card.elements.mode.value==='bonus';card.querySelector('.replacement-field').hidden=bonus;card.querySelector('.bonus-fields').hidden=!bonus;};
      card.elements.mode.addEventListener('change',sync);sync();root.append(card);
    });
    const sr=el('bonus-submissions');sr.replaceChildren();
    (Array.isArray(submissions)?submissions:[]).forEach(item=>{const row=document.createElement('div');row.className='live-row';row.textContent='Backup '+String(item.slot).padStart(2,'0')+' · '+item.station+' · '+item.team+': '+item.response;sr.append(row);});
    if(!submissions?.length){const empty=document.createElement('p');empty.className='muted';empty.textContent='No bonus submissions yet.';sr.append(empty);}
  }

  async function boot() {
    await ROOTS.ready; const { data: { session } } = await client.auth.getSession();
    if (!session || session.user.is_anonymous) { el('dashboard').hidden=true; el('aux-section').hidden=true; el('qr-section').hidden=true; el('login').hidden = false; return; }
    try { await client.rpc('admin_game_dashboard').then(({error})=>{if(error)throw error;}); initializeStartTime(); await loadDashboard(); await loadQr(); await loadAuxStations(); el('aux-section').hidden=false; el('qr-section').hidden=false; }
    catch (error) {
      el('dashboard').hidden = true; el('aux-section').hidden = true; el('qr-section').hidden = true; el('login').hidden = false; const detail = error.message || '';
      const setupMissing = /admin_game_dashboard|schema cache|could not find the function|does not exist/i.test(detail);
      notice(setupMissing ? 'Game database setup is incomplete. Apply the updated game_schema.sql and game_seed.sql.' : detail || 'Could not load admin data.', true);
    }
  }
  el('login-form').addEventListener('submit', async (event) => {
    event.preventDefault(); const form = new FormData(event.currentTarget);
    const { error } = await client.auth.signInWithPassword({ email: form.get('email'), password: form.get('password') });
    if (error) { notice(error.message, true); return; } el('login').hidden = true; await boot();
  });
  el('refresh').addEventListener('click', async () => { try { await loadDashboard(); await loadAuxStations(); await loadQr(); notice('Dashboard refreshed.'); } catch (error) { notice(error.message, true); } });
  el('aux-stations').addEventListener('submit',async event=>{const form=event.target.closest('form[data-slot]');if(!form)return;event.preventDefault();const f=new FormData(form);const mode=f.get('mode');try{const {error}=await client.rpc('game_admin_update_aux_station',{p_slot:Number(form.dataset.slot),p_label:f.get('label'),p_active:form.elements.active.checked,p_mode:mode,p_replaces_stage:mode==='replacement'?Number(f.get('replaces_stage')):null,p_challenge_title:f.get('challenge_title')||'',p_challenge_prompt:f.get('challenge_prompt')||'',p_challenge_window:f.get('challenge_window')});if(error)throw error;await loadAuxStations();await loadQr();notice('Backup station settings saved.');}catch(error){notice(error.message||'Could not save backup station.',true);}});
  el('teams').addEventListener('click', async (event) => {
    const button = event.target.closest('button[data-action]'); if (!button) return; button.disabled = true;
    try {
      if (button.dataset.action === 'release-sudoku') { const {error}=await client.rpc('admin_game_release_final',{p_team_id:button.dataset.teamId}); if(error)throw error; await loadDashboard(); notice('Sudoku released for this team.');
      } else if (button.dataset.action === 'approve') {
        const row = button.closest('tr'); const baseText = el('base-start-time').value;
        if (!baseText) throw new Error('Set the shared team start time first.');
        const { error } = await client.rpc('admin_game_approve_team', {
          p_team_id: button.dataset.teamId, p_start_stage: Number(row.querySelector('.route-select').value),
          p_start_delay_minutes: Number(row.querySelector('.delay-select').value), p_start_base: new Date(baseText).toISOString()
        }); if (error) throw error;
        await loadDashboard(); notice('Team assigned and approved with its starting station and time.');
      } else if (button.dataset.action === 'delete') {
        const teamName = button.dataset.teamName || 'this team';
        if (!window.confirm(`Delete “${teamName}”? This also removes its game progress, attempts, member links, notices, and submissions. User accounts are kept.`)) { button.disabled = false; return; }
        const { error } = await client.rpc('admin_game_delete_team', { p_team_id: button.dataset.teamId }); if (error) throw error;
        await loadDashboard(); notice(`Deleted team “${teamName}”.`);
      } else if (button.dataset.action === 'delete-member') {
        const memberName = button.dataset.memberName || 'this member';
        const teamName = button.dataset.teamName || 'this team';
        if (!window.confirm(`Remove ${memberName} from ${teamName}? Their ROOTS account and the team’s progress will be kept.`)) { button.disabled = false; return; }
        const { error } = await client.rpc('admin_game_remove_member', {
          p_team_id: button.dataset.teamId,
          p_member_id: button.dataset.memberId || null,
          p_member_index: button.dataset.memberIndex ? Number(button.dataset.memberIndex) : null
        }); if (error) throw error;
        await loadDashboard(); notice(`Removed ${memberName} from ${teamName}.`);
      }
    } catch (error) { button.disabled = false; notice(error.message || 'Could not update the team.', true); }
  });
  el('save-team-capacity').addEventListener('click',async()=>{try{const {data,error}=await client.rpc('game_admin_set_capacity',{p_max_team_size:Number(el('max-team-size').value)});if(error)throw error;await loadDashboard();notice(`Team capacity set to ${data.max_team_size}.`);}catch(error){notice(error.message||'Could not update team capacity.',true);}});
  el('print').addEventListener('click', () => window.print());
  boot().catch((error) => notice(error.message || 'Could not connect to Supabase.', true));
})();


