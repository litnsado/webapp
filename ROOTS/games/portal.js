(() => {
  'use strict';
  const roots = window.ROOTS;
  let client = roots?.client;
  let adminClient = null;
  const $ = (id) => document.getElementById(id);
  const gameInfo = {
    'last-attendance': ['🗝️', 'Treasure Hunt', 'Follow the campus trail together. Scan each sign to reveal your next clue.', '../game/'],
    'hot-seat': ['🔥', 'The Hot Seat', 'Send an anonymous question for the classmate in front of the room. The host reviews every question first.'],
    'blind-artist': ['🎨', 'Blind Artist', 'Draw the reunion prompt without looking at your canvas. Your team has one minute to guess.'],
    '60-second': ['⏱️', '60-Second Challenge', 'Take on a quick round, submit your result, and watch the live scoreboard.'],
    'democracy-chess': ['♟️', 'Democracy Chess · ஜனநாயக சதுரங்கம்', 'The whole team votes directly on the chessboard. Majority decides; the earliest current vote breaks a tie.', './democracy-chess/'],
    'tamil-music-quiz': ['🎵', 'Tamil Music Quiz', 'Listen to the clip and name the song.', './music-quiz/']
  };

  const gameTamil={
    'last-attendance':['புதையல் வேட்டை','பள்ளி வளாகத்தில் உள்ள QR குறியீடுகளை ஸ்கேன் செய்து தடயங்களைக் கண்டுபிடிக்கவும்.'],
    'hot-seat':['ஹாட் சீட்','முன்னால் அமர்ந்திருக்கும் நண்பருக்கான கேள்வியை ரகசியமாக அனுப்புங்கள்.'],
    'blind-artist':['கண்மூடி ஓவியம்','பார்க்காமல் படத்தை வரையுங்கள். உங்கள் குழு அதை ஒரு நிமிடத்தில் கண்டுபிடிக்க வேண்டும்.'],
    '60-second':['60 விநாடி சவால்','விரைவான சவாலில் பங்கேற்று உங்கள் முடிவைப் பதிவு செய்யுங்கள்.'],
    'democracy-chess':['ஜனநாயக சதுரங்கம்','அனைவரும் வாக்களித்து அடுத்த நகர்வைத் தீர்மானிக்கலாம்.'],
    'tamil-music-quiz':['தமிழ் இசை வினாடி வினா','பாடல் துணுக்கைக் கேட்டு பாடலைக் கண்டுபிடிக்கவும்.']
  };
  let language=localStorage.getItem('roots.language')||'en';
  const t = (english, tamil) => language === 'ta' ? tamil : english;
  function applyPreferences(){
    language=localStorage.getItem('roots.language')||'en';
    if(masterState)renderMaster(masterState); else if(latestState)renderCards(latestState);
    $('hub-copy').textContent=t('Choose an open game or check the live leaderboard.','திறந்திருக்கும் விளையாட்டைத் தேர்ந்தெடுக்கவும் அல்லது நேரலை மதிப்பெண் பட்டியலைப் பார்க்கவும்.');
    $('games-tab').textContent=t('Available Games','கிடைக்கும் விளையாட்டுகள்');
    $('leaderboard-tab').textContent=t('Arena Scores','விளையாட்டு மதிப்பெண்கள்');
    $('progress-tab').textContent=t('Treasure Hunt Live','புதையல் வேட்டை நேரலை');
    $('empty-games').textContent=t('No games are open right now. The Game Master will open the lobby shortly.','தற்போது விளையாட்டுகள் எதுவும் திறக்கப்படவில்லை. கேம் மாஸ்டர் விரைவில் திறப்பார்.');
    const staticText={
      'participant-preview':['Switch to participant view','பங்கேற்பாளர் பார்வைக்கு மாறவும்'],
      'projector-button':['Open projector','ப்ரொஜெக்டரைத் திறக்கவும்'],
      'back-to-control':['← Back to control room','← கட்டுப்பாட்டு அறைக்குத் திரும்பு'],
      'round-details-eyebrow':['ROUND DETAILS','சுற்று விவரங்கள்'],
      'master-prompt-title':['Person in the Hot Seat','ஹாட் சீட்டில் இருப்பவர்'],
      'hot-seat-host-help':['Game flow: enter the person’s name, start the round, review anonymous questions, approve and show each question for them to answer aloud.','விளையாட்டு முறை: ஹாட் சீட்டில் இருப்பவரின் பெயரை உள்ளிட்டு தொடங்கவும். கேள்விகளைப் பார்த்து ஒப்புதல் அளித்து அவருக்குக் காட்டுங்கள்; அவர் பதிலளிக்கலாம்.'],
      'start-game':['Start game','விளையாட்டைத் தொடங்கு'],
      'stop-game':['End game','விளையாட்டை முடி'],
      'launch-game':['Open participant view','பங்கேற்பாளர் பக்கத்தைத் திற'],
      'show-display':['Show projector view','ப்ரொஜெக்டர் காட்சியைக் காட்டு'],
      'guest-entry-label':['GUEST ENTRY · SCAN TO JOIN','விருந்தினராக இணைய QR குறியீட்டை ஸ்கேன் செய்யவும்'],
      'copy-guest-link':['Copy guest link','விருந்தினர் இணைப்பை நகலெடு'],
      'connected-label':['CONNECTED','இணைந்தவர்கள்'],
      'participants-title':['Participants','பங்கேற்பாளர்கள்'],
      'hot-seat-moderation-label':['THE HOT SEAT','ஹாட் சீட்'],
      'question-moderation-title':['Question moderation','கேள்வி பரிசீலனை'],
      'play-all-games':['All games','அனைத்து விளையாட்டுகள்']
    };
    for(const [id,pair] of Object.entries(staticText)){const el=$(id);if(el)el.textContent=t(pair[0],pair[1]);}
    const gameOptions={'hot-seat':['The Hot Seat','ஹாட் சீட்'],'blind-artist':['Blind Artist','கண்மூடி ஓவியம்'],'60-second':['60-Second Challenge','60 விநாடி சவால்'],'last-attendance':['Treasure Hunt','புதையல் வேட்டை']};
    for(const option of $('master-game').options){const pair=gameOptions[option.value];if(pair)option.textContent=t(pair[0],pair[1]);}
    if(me) $('welcome-name').textContent=t(`Welcome, ${me.display_name}`,`வரவேற்கிறோம், ${me.display_name}`);
    else $('welcome-name').textContent=t('Games for the reunion','மீள்சந்திப்பிற்கான விளையாட்டுகள்');
    if(!admin){const hero=document.querySelector('#portal-hero .hero-copy');if(hero)hero.textContent=t('Choose an open game or check the live leaderboard.','திறந்திருக்கும் விளையாட்டைத் தேர்ந்தெடுக்கவும் அல்லது நேரலை மதிப்பெண் பட்டியலைப் பார்க்கவும்.');}
    if(activeGame){$('play-title').textContent=t(gameInfo[activeGame][1],(gameTamil[activeGame]||[])[0]||gameInfo[activeGame][1]);$('play-eyebrow').textContent=t('🎮  ·  PARTICIPANT VIEW','🎮  ·  பங்கேற்பாளர் பக்கம்');}
    if(latestState&&activeGame){const draft=document.querySelector('.question-form textarea')?.value||'';playRenderKey=null;renderPlay(latestState);const area=document.querySelector('.question-form textarea');if(area)area.value=draft;}
  }
  window.addEventListener('roots:preferenceschange',applyPreferences);
  let me = null; let admin = false; let selectedParticipants = new Set(); let activeGame = null; let channel = null; let poll = null; let timerTick = null; let drawing = false; let lastPoint = null; let masterState = null; let latestState = null; let playRenderKey = null; let treasurePoll = null;
  const qs = new URLSearchParams(location.search);
  const msg = (text, error = false) => { const n = $('portal-notice'); n.textContent = text; n.className = `notice${error ? ' error' : ''}`; n.hidden = false; };
  const clearMsg = () => { $('portal-notice').hidden = true; };
  async function rpc(name, args = {}) { const api = admin && adminClient ? adminClient : client; if (!api) throw new Error('ROOTS could not connect to Supabase. Reload and try again.'); const { data, error } = await api.rpc(name, args); if (error) throw error; return data; }
  function displayGameView() {
    $('portal-hero').hidden = true;
    $('display-panel').hidden = false;
  }
  function showDisplayStatus(message) {
    displayGameView();
    $('display-title').textContent = 'GAMES ARENA';
    $('display-prompt').textContent = message;
  }
  function beginDisplayPolling() {
    if (poll) return;
    poll = setInterval(() => refresh().catch(() => {
      showDisplayStatus('Connection interrupted. Reconnecting…');
    }), 6000);
  }
  async function refresh() {
    const state = await rpc('portal_state');
    latestState=state;
    if (admin) { masterState = state; renderMaster(state); }
    if (activeGame) renderPlay(state);
    if (qs.has('display')) renderDisplay(state);
    return state;
  }
  function renderLeaderboard(state) {
    const summary=$('leaderboard-summary'); summary.replaceChildren();
    const sessions=state.sessions||[];
    for(const [key,info] of Object.entries(gameInfo)){
      const session=sessions.find(item=>item.game_key===key);
      const statusEn=session?.status==='live'?'LIVE':session?.status==='paused'?'PAUSED':session?.status==='lobby'?'LOBBY OPEN':'CLOSED';const status=language==='ta'?({'LIVE':'நேரலை','PAUSED':'இடைநிறுத்தம்','LOBBY OPEN':'பதிவு திறந்துள்ளது','CLOSED':'மூடப்பட்டது'}[statusEn]):statusEn;
      const item=document.createElement('div');item.className='leaderboard-game-status';
      const name=document.createElement('strong');name.textContent=language==='ta'?(gameTamil[key]||[info[1]])[0]:info[1];
      const badge=document.createElement('span');badge.className='status-badge status-'+status.toLowerCase().replaceAll(' ','-');badge.textContent=status;
      item.append(name,badge);summary.append(item);
    }
    const board=$('public-leaderboard');board.replaceChildren();
    const entries=(state.leaderboard?.length?state.leaderboard:(state.scores||[]));
    if(!entries.length){list(board,[],'No points published yet. Scores will appear here after the Game Master publishes results.');return;}
    entries.slice().sort((x,y)=>(Number(y.points)||0)-(Number(x.points)||0)).forEach((entry,i)=>{
      const game=gameInfo[entry.game_key]?.[1]||entry.game_key||'Game';
      board.append(row(`${i+1}. ${entry.display_name||'Participant'} · ${Number(entry.points)||0} pts · ${game}`));
    });
  }
  async function refreshTreasureBoard() {
    const root=$('treasure-progress-board'),meta=$('treasure-scoring');
    if(!root||!meta)return;
    const data=await rpc('game_public_leaderboard');
    const stationCount=Number(data?.station_count)||7;
    const stationPoints=Number(data?.station_points)||0;
    meta.replaceChildren();
    const scoring=[
      [`${stationCount} active QR stations`,`${stationPoints.toFixed(2)} pts each · 50 pts total`],
      ['Final word · PRESENT','20 pts'],
      ['Final Sudoku','30 pts'],
      ['Maximum score','100 pts']
    ];
    scoring.forEach(([label,value])=>{
      const card=document.createElement('article');card.className='score-rule';
      const title=document.createElement('span');title.textContent=label;
      const amount=document.createElement('strong');amount.textContent=value;
      card.append(title,amount);meta.append(card);
    });
    root.replaceChildren();
    const teams=Array.isArray(data?.teams)?data.teams:[];
    if(!teams.length){
      const empty=document.createElement('div');empty.className='live-empty';empty.textContent='No approved Treasure Hunt teams yet. Team progress will appear here once teams are approved.';root.append(empty);
    } else {
      teams.forEach((team,index)=>{
        const card=document.createElement('article');card.className='treasure-team-card';
        const top=document.createElement('div');top.className='treasure-team-top';
        const rank=document.createElement('span');rank.className='treasure-rank';rank.textContent='#'+(index+1);
        const name=document.createElement('strong');name.className='treasure-team-name';name.textContent=team.team_name||'Team';
        const points=document.createElement('strong');points.className='treasure-points';points.textContent=(Number(team.points)||0).toFixed(2)+' / 100';
        top.append(rank,name,points);
        const track=document.createElement('div');track.className='treasure-track';track.setAttribute('role','progressbar');track.setAttribute('aria-valuemin','0');track.setAttribute('aria-valuemax',String(stationCount));track.setAttribute('aria-valuenow',String(team.progress_count||0));
        const fill=document.createElement('span');fill.style.width=Math.min(100,(Number(team.progress_count)||0)/stationCount*100)+'%';track.append(fill);
        const details=document.createElement('div');details.className='treasure-team-details';
        const station=document.createElement('span');station.textContent=`QR stations: ${team.progress_count||0}/${stationCount}`;
        const word=document.createElement('span');word.className=team.word_complete?'is-done':'is-pending';word.textContent=team.word_complete?'✓ PRESENT':'○ PRESENT pending';
        const sudoku=document.createElement('span');sudoku.className=team.sudoku_complete?'is-done':'is-pending';sudoku.textContent=team.sudoku_complete?'✓ Sudoku complete':'○ Sudoku pending';
        details.append(station,word,sudoku);
        const footer=document.createElement('div');footer.className='treasure-team-footer';
        const finish=document.createElement('span');finish.textContent=team.finished_at?'Finished · '+new Date(team.finished_at).toLocaleString():'In progress';
        const elapsed=document.createElement('span');elapsed.textContent=team.elapsed_seconds!=null?'Time · '+formatElapsed(team.elapsed_seconds):'';
        footer.append(finish,elapsed);
        card.append(top,track,details,footer);root.append(card);
      });
    }
    $('treasure-updated').textContent='Last updated · '+new Date().toLocaleTimeString();
  }
  function formatElapsed(seconds){
    const n=Math.max(0,Number(seconds)||0),h=Math.floor(n/3600),m=Math.floor((n%3600)/60),s=n%60;
    return h?`${h}h ${m}m ${s}s`:m?`${m}m ${s}s`:`${s}s`;
  }
  function renderCards(state) {
    const root = $('game-cards'); root.replaceChildren();
    let visible=0;
    for (const [key, [icon, title, description, url]] of Object.entries(gameInfo)) {
      const session = state.sessions?.find((s) => s.game_key === key);
      const isOpen=key==='last-attendance'||key==='tamil-music-quiz'||['lobby','live','paused'].includes(session?.status);
      if(!isOpen)continue;
      visible++;
      const card = document.createElement('a'); card.className = 'game-card';
      card.href = url || `./?play=${encodeURIComponent(key)}`;
      const label = session?.status === 'live' ? (language==='ta'?' · நேரலை':' · LIVE NOW') : session?.status === 'paused' ? (language==='ta'?' · இடைநிறுத்தம்':' · PAUSED') : session?.status === 'lobby' ? (language==='ta'?' · திறந்துள்ளது':' · LOBBY OPEN') : key==='last-attendance' ? (language==='ta'?' · அணிப் பதிவு':' · TEAM REGISTRATION') : '';
      card.innerHTML = `<span class="game-icon">${icon}</span><h3></h3><p></p><span class="game-arrow" aria-hidden="true">↗</span>`;
      const localized=language==='ta'?(gameTamil[key]||[title,description]):[title,description];
      card.querySelector('h3').textContent = localized[0] + label; card.querySelector('p').textContent = localized[1]; root.append(card);
    }
    $('empty-games').hidden=visible>0;
    renderLeaderboard(state);
  }
  function openGame(key) { activeGame = key; playRenderKey = null; if (!me) { $('join-panel').hidden=false; $('join-button').hidden=true; if(qs.get('join')==='guest') document.querySelector('#join-form [name="guest"]').checked=true; msg(t('Join first to take part in this game.','இந்த விளையாட்டில் பங்கேற்க முதலில் இணையவும்.')); return; } $('play-panel').hidden = false; $('participant-panel').hidden = true; $('play-title').textContent = t(gameInfo[key][1],(gameTamil[key]||[])[0]||gameInfo[key][1]); $('play-eyebrow').textContent = t('🎮  ·  PARTICIPANT VIEW','🎮  ·  பங்கேற்பாளர் பக்கம்'); $('play-content').replaceChildren(); refresh().catch((e) => msg(e.message, true)); }
  function renderPlay(state) {
    const session = state.sessions?.find((s) => s.game_key === activeGame && s.status === 'live');
    $('play-prompt').textContent = session?.prompt || t('Waiting for the Game Master to start this round.','கேம் மாஸ்டர் இந்தச் சுற்றைத் தொடங்கும் வரை காத்திருக்கவும்.');
    const nextRenderKey = `${activeGame || ''}|${session?.started_at || 'closed'}|${session?.prompt || ''}|${state.display_question?.text || ''}`;
    if (nextRenderKey === playRenderKey) return;
    playRenderKey = nextRenderKey;
    const root = $('play-content'); root.replaceChildren();
    if (activeGame === 'hot-seat') {
      if (!session) {
        const waiting = document.createElement('p'); waiting.className = 'muted'; waiting.textContent = t('The Hot Seat round is closed. The Game Master will open it when the next person is ready.','ஹாட் சீட் சுற்று தற்போது மூடப்பட்டுள்ளது. அடுத்த நபர் தயாரானதும் கேம் மாஸ்டர் திறப்பார்.'); root.append(waiting); return;
      }
      if(state.display_question?.text){const shownLabel=document.createElement('p');shownLabel.className='anonymous-tag';shownLabel.textContent=t('APPROVED QUESTION · ANSWER ALOUD','ஒப்புதல் பெற்ற கேள்வி · சத்தமாகப் பதிலளிக்கவும்');const shownQuestion=document.createElement('p');shownQuestion.className='game-prompt';shownQuestion.textContent=state.display_question.text;root.append(shownLabel,shownQuestion);} const instructions = document.createElement('p'); instructions.className = 'muted'; instructions.textContent = language==='ta'?`${session.prompt||'ஹாட் சீட்டில் இருப்பவர்'} அவர்களுக்காக மரியாதையான, மீள்சந்திப்பிற்கு ஏற்ற கேள்வியை ரகசியமாக அனுப்புங்கள். கேள்வியை கேம் மாஸ்டர் ஒப்புதல் அளித்து காட்டியதும் பதிலளிக்கவும்.`:`Send a kind, reunion-ready anonymous question for ${session.prompt || 'the person in the Hot Seat'}. Once the host approves and shows a question, answer it aloud.`; root.append(instructions);
      const form = document.createElement('form'); form.className = 'question-form'; form.innerHTML = language==='ta'?'<span class="anonymous-tag">ரகசியக் கேள்வி · கேம் மாஸ்டர் பரிசீலிப்பார்</span><textarea name="question" maxlength="500" required placeholder="மரியாதையான கேள்வியை எழுதுங்கள்…"></textarea><button class="button" type="submit">கேம் மாஸ்டருக்கு அனுப்பு <span>→</span></button>':'<span class="anonymous-tag">ANONYMOUS QUESTION · MODERATED BY THE HOST</span><textarea name="question" maxlength="500" required placeholder="Ask something kind, funny, and reunion-ready…"></textarea><button class="button" type="submit">Send to the host <span>→</span></button>';
      form.onsubmit = async (event) => { event.preventDefault(); try { await rpc('portal_submit_question', { p_text: new FormData(form).get('question') }); form.reset(); msg(t('Your question is with the host for review.','உங்கள் கேள்வி கேம் மாஸ்டரின் பரிசீலனைக்காக அனுப்பப்பட்டது.')); } catch (e) { msg(e.message, true); } }; root.append(form);
    } else if (activeGame === 'blind-artist') {
      const canvas = document.createElement('canvas'); canvas.className = 'drawing-canvas'; canvas.width = 800; canvas.height = 600; canvas.setAttribute('aria-label', 'Drawing canvas');
      const tools = document.createElement('div'); tools.className = 'canvas-tools'; tools.innerHTML = '<button type="button" class="quiet-button" data-clear>Clear drawing</button><button type="button" class="button" data-submit>Submit drawing <span>→</span></button><span class="muted">Draw here while looking away from the screen.</span>'; root.append(canvas, tools); wireCanvas(canvas);
      tools.querySelector('[data-clear]').onclick = () => canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
      tools.querySelector('[data-submit]').onclick = async () => { try { await rpc('portal_submit_drawing', { p_strokes: canvas.toDataURL('image/webp', .72) }); msg('Drawing sent to the Game Master.'); } catch (e) { msg(e.message, true); } };
    } else if (activeGame === '60-second') {
      const timer = document.createElement('div'); timer.className = 'timer'; timer.textContent = session?.started_at ? formatTime(Math.max(0, 60 - Math.floor((Date.now() - Date.parse(session.started_at)) / 1000))) : '01:00'; root.append(timer);
      clearInterval(timerTick); if (session?.started_at) timerTick = setInterval(() => { timer.textContent = formatTime(Math.max(0, 60 - Math.floor((Date.now() - Date.parse(session.started_at)) / 1000))); }, 250);
      const form = document.createElement('form'); form.className = 'challenge-answer'; form.innerHTML = '<input name="answer" maxlength="120" required placeholder="Your result or answer"><button class="button">Submit</button>'; form.onsubmit = async (event) => { event.preventDefault(); try { await rpc('portal_submit_challenge', { p_answer: new FormData(form).get('answer') }); form.reset(); msg('Result sent to the Game Master.'); } catch (e) { msg(e.message, true); } }; root.append(form);
    }
  }
  function formatTime(seconds) { return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`; }
  function setupRealtime() {
    if (channel) { const prior=admin&&adminClient?adminClient:client; prior.removeChannel(channel); }
    const source=admin&&adminClient?adminClient:client;
    channel=source.channel('roots-games-arena')
      .on('postgres_changes',{event:'*',schema:'public',table:'portal_sessions'},()=>refresh().catch(()=>{}))
      .on('postgres_changes',{event:'*',schema:'public',table:'portal_scores'},()=>refresh().catch(()=>{}))
      .on('postgres_changes',{event:'*',schema:'public',table:'portal_display'},()=>refresh().catch(()=>{}));
    if(admin) {
      for(const table of ['portal_questions','portal_participants','portal_drawings','portal_submissions'])
        channel.on('postgres_changes',{event:'*',schema:'public',table},()=>refresh().catch(()=>{}));
    }
    channel.subscribe();
  }
  function wireCanvas(canvas) {
    const ctx = canvas.getContext('2d'); ctx.lineWidth = 6; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#182036';
    const point = (event) => { const r = canvas.getBoundingClientRect(); return { x: (event.clientX-r.left)*canvas.width/r.width, y: (event.clientY-r.top)*canvas.height/r.height }; };
    canvas.onpointerdown = (event) => { drawing = true; lastPoint = point(event); canvas.setPointerCapture(event.pointerId); };
    canvas.onpointermove = (event) => { if (!drawing) return; const p = point(event); ctx.beginPath(); ctx.moveTo(lastPoint.x,lastPoint.y); ctx.lineTo(p.x,p.y); ctx.stroke(); lastPoint=p; };
    canvas.onpointerup = canvas.onpointercancel = () => { drawing = false; };
  }
  function row(name, actions = []) { const div=document.createElement('div'); div.className='live-row'; const p=document.createElement('p'); p.textContent=name; div.append(p); for (const [label,fn] of actions) { const b=document.createElement('button'); b.type='button'; b.className='small-action'; b.textContent=label; b.onclick=fn; div.append(b); } return div; }
  function list(root, values, empty) { root.replaceChildren(); if (!values?.length) { const d=document.createElement('div'); d.className='live-empty'; if(language==='ta')empty=({'No questions waiting for review.':'பரிசீலனைக்காக கேள்விகள் எதுவும் இல்லை.','Participants appear here as they join.':'பங்கேற்பாளர்கள் இணைந்ததும் இங்கே தோன்றுவார்கள்.'}[empty]||empty); d.textContent=empty; root.append(d); } }
  function renderMaster(state) {
    masterState = state;
    const participants=state.participants||[]; $('participant-count').textContent=String(participants.length); list($('participant-list'), participants, 'Participants appear here as they join.');
    const currentKey=$('master-game').value; const currentSession=state.sessions?.find(x=>x.game_key===currentKey);
    if(currentKey==='hot-seat') participants.forEach((participant)=>$('participant-list').append(row(participant.display_name)));
    else {
      const saved=(state.session_roster||[]).filter(x=>x.game_key===currentKey&&x.selected).map(x=>x.participant_id);
      if(!selectedParticipants.size&&saved.length) selectedParticipants=new Set(saved);
      participants.forEach((p)=>{const label=document.createElement('label');label.className='participant-choice';const cb=document.createElement('input');cb.type='checkbox';cb.value=p.id;cb.checked=selectedParticipants.has(p.id);cb.disabled=currentSession?.status!=='lobby';cb.onchange=()=>{cb.checked?selectedParticipants.add(p.id):selectedParticipants.delete(p.id);$('confirm-participants').disabled=selectedParticipants.size===0;};const name=document.createElement('span');name.textContent=p.display_name;label.append(cb,name);$('participant-list').append(label);});
    }
    const qroot=$('question-list'); list(qroot,state.questions,'No questions waiting for review.');
    (state.questions||[]).forEach((q)=>{ const text=`${q.display_text}${q.status==='pending'?' · Pending':''}`; const actions=[]; if(q.status==='pending') actions.push([t('Approve','ஒப்புதல்'),()=>moderate(q.id,'approved')],[t('Remove','நீக்கு'),()=>moderate(q.id,'rejected')]); if(q.status==='approved') actions.push([t('Show','காட்டு'),()=>rpc('portal_show_question',{p_question_id:q.id}).then(refresh).catch(e=>msg(e.message,true))]); qroot.append(row(text,actions)); });
    const scores=state.scores||[]; const sroot=$('score-list'); list(sroot,scores,'Scores will appear after the first point is awarded.'); scores.forEach((s)=>sroot.append(row(`${s.display_name} · ${s.points} pts`)));
    const select=$('score-player'); select.replaceChildren(); participants.forEach((p)=>{const o=document.createElement('option');o.value=p.id;o.textContent=p.display_name;select.append(o);});
    const drawings=state.drawings||[]; const droot=$('drawings-list'); list(droot,drawings,'Drawings appear when a round is live.'); drawings.forEach((d)=>{const wrap=document.createElement('div');wrap.className='live-row';const im=document.createElement('img');im.src=d.image_data;im.alt='Participant drawing';im.style.cssText='max-width:180px;border-radius:8px';wrap.append(im);droot.append(wrap);});
    const submissions=state.submissions||[]; const subroot=$('submission-list'); list(subroot,submissions,'No challenge answers yet.'); submissions.forEach((s)=>subroot.append(row(`${gameInfo[s.game_key]?.[1]||'Challenge'} · ${s.answer}`)));
    renderCards(state); updateRoundControls(); updateWorkflow(state);
  }
  function updateRoundControls(){const key=$('master-game').value;const session=masterState?.sessions?.find((item)=>item.game_key===key);const live=session?.status==='live';$('game-status').textContent=key==='last-attendance'?t('Managed in Treasure Hunt','புதையல் வேட்டையில் நிர்வகிக்கப்படுகிறது'):live?t('Round is live','சுற்று நேரலையில் உள்ளது'):`${t('Round','சுற்று')} ${session?.status||'idle'}`;$('game-status').classList.toggle('is-live',Boolean(live));$('start-game').disabled=Boolean(live);$('stop-game').disabled=key!=='last-attendance'&&!['live','paused','lobby'].includes(session?.status);}
  function updateWorkflow(state){const key=$('master-game').value;const s=state?.sessions?.find(x=>x.game_key===key);const status=s?.status||'idle';const hotSeat=key==='hot-seat';$('workflow-steps').hidden=hotSeat;$('lobby-controls').hidden=hotSeat;$('round-extra-controls').hidden=hotSeat;$('workflow-note').hidden=hotSeat;$('workflow-note').textContent=key==='last-attendance'?'This game has its own separate control room.':status==='lobby'?'Lobby open. Select or deselect participants, then confirm.':status==='live'?'Game is live. You can pause or end the round.':status==='paused'?'Game paused. Resume when ready.':status==='ended'?'Round ended. Review scores and publish results.':'Initiate a lobby to collect participants.';$('initiate-game').disabled=key==='last-attendance'||['lobby','live','paused'].includes(status);$('confirm-participants').disabled=status!=='lobby'||selectedParticipants.size===0;$('pause-game').disabled=!['live','paused'].includes(status);$('pause-game').textContent=status==='paused'?'Resume':'Pause';$('publish-results').disabled=status!=='ended';$('start-game').disabled=hotSeat?['live','paused'].includes(status):status!=='lobby';$('stop-game').disabled=hotSeat?!['live','paused'].includes(status):!['live','paused','lobby'].includes(status);}
  async function moderate(id,status){try{await rpc('portal_moderate_question',{p_question_id:id,p_status:status});await refresh();}catch(e){msg(e.message,true);}}
  function renderDisplay(state) {
    $('display-panel').hidden=false; displayGameView(); const live=state.sessions?.find((s)=>s.status==='live');
    $('display-title').textContent=live?gameInfo[live.game_key]?.[1]||'GAMES ARENA':'GAMES ARENA';
    $('display-prompt').textContent = live
      ? (live.prompt || 'This round is live.')
      : 'Waiting for the Game Master to start the next game.';
    $('display-question').hidden=!state.display_question; $('display-question').textContent=state.display_question?.text||'';
    const root=$('display-scores');root.replaceChildren();(state.scores||[]).slice(0,5).forEach((s,i)=>{const span=document.createElement('span');span.textContent=`${i+1}. ${s.display_name} · ${s.points}`;root.append(span);});
  }
  async function start() {
    if (qs.has('master')) { $('master-login').hidden=false; $('join-button').hidden=true; $('master-button').hidden=true; if(roots?.createGameAdminClient) adminClient=roots.createGameAdminClient(); }
    if (qs.has('display')) {
      showDisplayStatus('Connecting to the Games Arena…');
      beginDisplayPolling();
    }
    if (!roots || !client) {
      if (qs.has('display')) showDisplayStatus('Supabase is unavailable. Reconnecting…');
      else msg('ROOTS could not connect to Supabase. Reload and try again.',true);
      return;
    }
    try { await roots.ready; await roots.ensureAuth(); const {data,error}=await client.rpc('portal_state'); if(error) throw error; if (data) { me=data.me||null; admin=data.is_admin===true; }
      if (admin) {
        $('master-button').hidden=false;
        $('master-button').textContent='ADMIN · GAME MASTER';
        $('portal-hero').hidden=true;
        $('participant-panel').hidden=true;
        $('join-panel').hidden=true;
        $('master-login').hidden=true;
        $('master-layout').hidden=false;
        $('master-panel').hidden=false;
        $('join-button').hidden=true;
        $('master-button').hidden=true;
        mountDualView();
      } else {
        $('portal-hero').hidden=false;
        $('portal-hero').querySelector('.portal-actions').hidden=false;
        $('portal-hero').querySelector('.hero-copy').textContent='Choose an open game or check the live leaderboard.';
        $('participant-panel').hidden=false;
        $('join-button').hidden=Boolean(me);
      }
      if (!admin && !qs.has('master') && !qs.has('display')) {
        const authState=await roots.getAuthState();
        if (!me && authState?.user && !authState.isAnonymous && authState.user.email) {
          me=await rpc('portal_join',{p_display_name:'',p_guest:false});
          data.me=me;
        }
      }
      if (qs.has('master')) {
        adminClient=roots.createGameAdminClient();
        const {data:{session}}=await adminClient.auth.getSession();
        if (session) { const checked=await adminClient.rpc('portal_state'); admin=checked.data?.is_admin===true; if(!admin) await adminClient.auth.signOut(); }
        $('participant-panel').hidden=true;
        if(!admin) { $('master-login').hidden=false; $('join-button').hidden=true; }
        else { mountDualView(); $('master-panel').hidden=false; $('master-layout').hidden=false; $('participant-panel').hidden=true; $('master-button').hidden=true; $('portal-hero').hidden=true; $('join-button').hidden=true; initGuestQr(); }
      }
      else if (qs.has('display')) { $('display-panel').hidden=false; displayGameView(); }
      else if (qs.has('play') && gameInfo[qs.get('play')]) openGame(qs.get('play'));
      else if (me && admin) { $('master-layout').hidden=false; $('master-panel').hidden=false; $('participant-panel').hidden=true; }
      else if (me) {
        $('participant-panel').hidden=false;
        $('join-button').hidden=true;
        $('welcome-name').textContent=`Welcome, ${me.display_name}`;
        $('hub-eyebrow').textContent='YOU’RE IN';
        $('hub-copy').textContent=language==='ta'?'திறந்திருக்கும் விளையாட்டைத் தேர்ந்தெடுக்கவும் அல்லது மதிப்பெண் பட்டியலைப் பார்க்கவும்.':'Choose an open game or check the live leaderboard.';
      }
      renderCards(data||{}); if (admin || qs.has('display')) await refresh();
      setupRealtime();
      if (!poll) poll = setInterval(() => refresh().catch(() => {
        if (qs.has('display')) showDisplayStatus('Connection interrupted. Reconnecting…');
      }), 6000);
    } catch(e) {
      if (qs.has('display')) {
        showDisplayStatus('Could not connect to the Games Arena. Reconnecting…');
      } else {
        msg(e.message || 'Could not open the Games Arena.', true);
      }
    }
  }
  async function joinArena(){
    clearMsg();
    try{
      const authState=await roots.getAuthState();
      if(!authState?.user||authState.isAnonymous||!authState.user.email){
        $('join-panel').hidden=false;$('join-button').hidden=true;
        msg('Sign in with your ROOTS email account or Google account to join the Games Arena.');
        return;
      }
      me=await rpc('portal_join',{p_display_name:'',p_guest:false});
      $('join-panel').hidden=true;$('participant-panel').hidden=false;
      $('welcome-name').textContent=`${admin?'ADMIN · ':''}${me.display_name}`;
      $('hub-eyebrow').textContent='YOU’RE IN';
      $('hub-copy').textContent='Choose a game below. Your ROOTS account identifies you on the player list; Hot Seat questions stay anonymous.';
      $('join-button').hidden=true;
      if(activeGame){$('participant-panel').hidden=true;$('play-panel').hidden=false;$('play-title').textContent=gameInfo[activeGame][1];}
      await refresh();
    }catch(e){msg(e.message||'Could not join the Games Arena.',true);}
  }
  $('join-button').onclick=()=>{ $('join-panel').hidden=false; $('join-button').hidden=true; };
  $('close-join').onclick=()=>{ $('join-panel').hidden=true; $('join-button').hidden=false; };
  $('arena-email-form').onsubmit=async(event)=>{
    event.preventDefault();clearMsg();const form=event.currentTarget;const button=form.querySelector('button[type="submit"]');button.disabled=true;
    try{const values=new FormData(form);await roots.signInWithEmail(String(values.get('email')||'').trim(),String(values.get('password')||''));await roots.ensureAuth();await joinArena();}
    catch(e){msg(e.message||'Sign-in failed. Check your email and password.',true);}
    finally{button.disabled=false;}
  };
  $('arena-google-signin').onclick=async(event)=>{
    const button=event.currentTarget;button.disabled=true;clearMsg();
    try{await roots.signInWithGoogle(location.href);}
    catch(e){msg(e.message||'Could not open Google sign-in.',true);button.disabled=false;}
  };
  function mountDualView(){const layout=$('master-layout');if(layout&&!layout.contains($('master-panel')))layout.append($('master-panel'));}
  function showParticipantPreview(){ if(!admin)return; $('master-layout').hidden=true; $('master-panel').hidden=true; $('portal-hero').hidden=true; $('participant-panel').hidden=false; $('join-button').hidden=true; $('welcome-name').textContent='Participant preview'; $('hub-eyebrow').textContent='PLAYER VIEW · PREVIEW'; $('hub-copy').textContent='This is the view participants see. Game actions still require a participant to join.'; $('back-to-control').hidden=false; renderCards(masterState||{}); }
  function showControlRoom(){ if(!admin)return; $('portal-hero').hidden=true; $('participant-panel').hidden=true; $('master-panel').hidden=false; $('master-layout').hidden=false; $('back-to-control').hidden=true; }
  function activateLobbyTab(tab){
    const views={games:'games-view',leaderboard:'leaderboard-view',progress:'progress-view'};
    Object.entries(views).forEach(([key,id])=>{
      const active=key===tab;$(id).hidden=!active;
      const button=$(key==='games'?'games-tab':key==='leaderboard'?'leaderboard-tab':'progress-tab');
      button.classList.toggle('is-active',active);button.setAttribute('aria-selected',String(active));
    });
    if(tab==='progress')refreshTreasureBoard().catch(e=>msg(e.message,true));
  }
  applyPreferences();
  $('games-tab').onclick=()=>activateLobbyTab('games');
  $('leaderboard-tab').onclick=()=>activateLobbyTab('leaderboard');
  $('progress-tab').onclick=()=>activateLobbyTab('progress');
  treasurePoll=setInterval(()=>{if(!$('progress-view').hidden)refreshTreasureBoard().catch(()=>{});},10000);
  $('participant-preview').onclick=showParticipantPreview;
  $('back-to-control').onclick=showControlRoom;
  $('master-button').onclick=()=>location.href='./?master=1';
  $('master-login-form').onsubmit=async(event)=>{event.preventDefault();const f=new FormData(event.currentTarget);try{const {error}=await adminClient.auth.signInWithPassword({email:f.get('email'),password:f.get('password')});if(error)throw error;const checked=await adminClient.rpc('portal_state');if(checked.error)throw checked.error;if(!checked.data?.is_admin){await adminClient.auth.signOut();throw new Error('This ROOTS account does not have Game Master access.');}admin=true;$('master-login').hidden=true;mountDualView();$('participant-panel').hidden=true;$('master-panel').hidden=false;$('master-layout').hidden=false;$('portal-hero').hidden=true;$('join-button').hidden=true;initGuestQr();setupRealtime();await refresh();}catch(e){msg(e.message,true);}};
  $('projector-button').onclick=()=>window.open('./?display=1','roots-projector','noopener');
  $('show-display').onclick=()=>window.open('./?display=1','roots-projector','noopener');
  $('launch-game').onclick=()=>{const game=$('master-game').value;window.open(game==='last-attendance'?'../game/':`./?play=${encodeURIComponent(game)}`,'roots-participants','noopener');};
  function updateHotSeatSetup(){const isHotSeat=$('master-game').value==='hot-seat';$('hot-seat-host-help').hidden=!isHotSeat;$('master-prompt-label').hidden=!isHotSeat;$('master-prompt').required=isHotSeat;$('master-prompt').placeholder=t("Enter the person's name",'நபரின் பெயரை உள்ளிடவும்');}
  $('master-game').onchange=()=>{selectedParticipants.clear();updateHotSeatSetup();if(masterState)renderMaster(masterState);};
  updateHotSeatSetup();
  $('initiate-game').onclick=async()=>{const game=$('master-game').value;if(game==='last-attendance'){window.open('../game/admin.html','roots-treasure-admin','noopener');return;}try{selectedParticipants.clear();await rpc('portal_initiate',{p_game_key:game,p_prompt:game==='hot-seat'?($('master-prompt').value.trim()||null):null});await refresh();msg('Lobby opened. Participants can now join.');}catch(e){msg(e.message,true);}};
  $('confirm-participants').onclick=async()=>{try{await rpc('portal_confirm_participants',{p_game_key:$('master-game').value,p_participant_ids:[...selectedParticipants]});await refresh();msg('Participant list confirmed. Ready to start.');}catch(e){msg(e.message,true);}};
  $('pause-game').onclick=async()=>{try{const s=masterState?.sessions?.find(x=>x.game_key===$('master-game').value);await rpc('portal_pause',{p_game_key:$('master-game').value,p_pause:s?.status==='live'});await refresh();msg(s?.status==='live'?'Game paused.':'Game resumed.');}catch(e){msg(e.message,true);}};
  $('publish-results').onclick=async()=>{try{await rpc('portal_publish_results',{p_game_key:$('master-game').value});await refresh();msg('Results sent to the ROOTS leaderboard.');}catch(e){msg(e.message,true);}};
  $('start-game').onclick=async()=>{const game=$('master-game').value;if(game==='last-attendance'){window.open('../game/admin.html','roots-treasure-admin','noopener');return;}const prompt=game==='hot-seat'?$('master-prompt').value.trim():null;if(game==='hot-seat'&&!prompt){msg('Enter the participant name before starting.',true);$('master-prompt').focus();return;}try{await rpc('portal_start',{p_game_key:game,p_prompt:prompt});await refresh();msg('Game is live.');}catch(e){msg(e.message,true);}};
  $('stop-game').onclick=async()=>{if($('master-game').value==='last-attendance'){window.open('../game/admin.html','roots-treasure-admin','noopener');return;}try{await rpc('portal_end',{p_game_key:$('master-game').value});await refresh();msg('Game ended.');}catch(e){msg(e.message,true);}};
  $('score-form').onsubmit=async(event)=>{event.preventDefault();try{await rpc('portal_add_score',{p_participant_id:$('score-player').value,p_points:Number($('score-value').value)});await refresh();}catch(e){msg(e.message,true);}};
  $('copy-guest-link').onclick=async()=>{try{await navigator.clipboard.writeText(new URL('./?join=guest',location.href).href);msg('Guest link copied.');}catch{msg('Copy was not available in this browser.',true);}};
  function initGuestQr(){if(window.QRCode&&$('guest-qr')&&!$('guest-qr').childElementCount)new QRCode($('guest-qr'),{text:new URL('./?join=guest',location.href).href,width:190,height:190,correctLevel:QRCode.CorrectLevel.H});}
  if(qs.get('join')==='guest'){ $('join-panel').hidden=false; $('join-button').hidden=true; document.querySelector('#join-form [name="guest"]').checked=true; }
  if (qs.has('display')) showDisplayStatus('Connecting to the Games Arena…');
  start();
})();

