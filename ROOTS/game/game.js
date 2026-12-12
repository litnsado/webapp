(() => {
  'use strict';
  const ROOTS = window.ROOTS;
  const supabase = ROOTS && ROOTS.client;
  const byId = (id) => document.getElementById(id);
  if(byId('final-word'))byId('final-word').value='';
  const givens = { 1: '2', 2: '3', 4: '3', 7: '2', 9: '1', 11: '3', 12: '4', 14: '2' };
  const qs = new URLSearchParams(location.search);
  let busy = false, qrConsumed = false, cameraStream = null, scannerTimer = null;
  let currentStatus = null;
  let startPromise = null;
  let participantName = '';
  let availableTeamNames = new Set();
  let scrambledLettersKey = '';
  let scrambledLetters = [];

  function emailName(email) {
    const localPart=String(email||'').split('@')[0];
    return localPart.split(/[._+-]+/).filter(Boolean).map((part)=>part.charAt(0).toUpperCase()+part.slice(1)).join(' ');
  }
  async function getRootsParticipantName() {
    try {
      const state=await ROOTS.getAuthState();
      let profile=null;
      try{profile=await ROOTS.getMyProfile(true);}catch(_){}
      const cardName=ROOTS.displayName(profile);
      if(cardName)return cardName;
      const user=state?.user;
      const identity=user?.identities?.find((item)=>item.provider==='google')?.identity_data||{};
      const metadata=user?.user_metadata||{};
      return emailName(user?.email||identity.email)||metadata.full_name||metadata.name||identity.full_name||identity.name||'';
    }catch(_){return '';}
  }
  function makeTeamSuggestion() {
    const alphabet='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes=new Uint8Array(6);
    try{crypto.getRandomValues(bytes);}catch(_){for(let i=0;i<bytes.length;i++)bytes[i]=Math.floor(Math.random()*256);}
    const suffix=Array.from(bytes,(byte)=>alphabet[byte%alphabet.length]).join('');
    const firstName=(participantName.trim().split(/\s+/)[0]||'ROOTS').replace(/[^\p{L}\p{N}'-]/gu,'').slice(0,30)||'ROOTS';
    const stem=`${firstName}'s Crew`;
    const candidate=`${stem} · ${suffix}`;
    if(availableTeamNames.has(candidate.toLocaleLowerCase()))return makeTeamSuggestion();
    return candidate;
  }
  function setTeamSuggestion(input, force=false) {
    if(input && (force||!input.value.trim()))input.value=makeTeamSuggestion();
  }

  function message(text, kind = 'info') { const node=byId('notice'); node.textContent=text; node.className=`notice ${kind}`; node.hidden=false; }
  function clearMessage() { byId('notice').hidden=true; }
  function showOnly(id) {
    ['loading-panel','load-error-panel','phone-login','team-panel','team-switch-panel','approval-pending','welcome','final-panel'].forEach((key)=>{byId(key).hidden=key!==id;});
  }
  function stopCameraScanner() {
    if(scannerTimer) window.clearTimeout(scannerTimer); scannerTimer=null;
    if(cameraStream) cameraStream.getTracks().forEach((track)=>track.stop());
    cameraStream=null; byId('qr-video').srcObject=null; byId('qr-scanner').hidden=true;
  }
  async function startCameraScanner() {
    if(!window.isSecureContext || !navigator.mediaDevices?.getUserMedia){message('Camera scanning needs the secure ROOTS website and camera permission.','error');return;}
    try {
      let detector=null;
      if('BarcodeDetector' in window && typeof window.BarcodeDetector.getSupportedFormats==='function'){
        try{const formats=await window.BarcodeDetector.getSupportedFormats();if(formats.includes('qr_code'))detector=new window.BarcodeDetector({formats:['qr_code']});}catch(_){}
      }
      if(!detector && typeof window.jsQR!=='function') throw new Error('The QR scanner could not load. Refresh and try again.');
      cameraStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:{ideal:'environment'}},audio:false});
      const video=byId('qr-video');video.srcObject=cameraStream;byId('qr-scanner').hidden=false;await video.play();
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d',{willReadFrequently:true});
      const scanFrame=async()=>{
        if(!cameraStream)return;
        try{
          if(video.readyState>=HTMLMediaElement.HAVE_CURRENT_DATA){
            let raw='';
            if(detector){const [code]=await detector.detect(video);raw=code?.rawValue||'';}
            if(!raw && window.jsQR && ctx){
              const scale=Math.min(1,720/Math.max(video.videoWidth,video.videoHeight));
              canvas.width=Math.max(1,Math.round(video.videoWidth*scale));canvas.height=Math.max(1,Math.round(video.videoHeight*scale));
              ctx.drawImage(video,0,0,canvas.width,canvas.height);const frame=ctx.getImageData(0,0,canvas.width,canvas.height);
              raw=window.jsQR(frame.data,frame.width,frame.height,{inversionAttempts:'attemptBoth'})?.data||'';
            }
            if(raw){
              const target=new URL(raw,location.href),gamePath=new URL('./',location.href).pathname;
              if(target.origin!==location.origin || target.pathname!==gamePath || !(Number(target.searchParams.get('s'))>=1&&Number(target.searchParams.get('s'))<=8) || !/^[a-f0-9]{48}$/i.test(target.searchParams.get('t')||'')){
                message('That QR code is not a ROOTS station sign.','error');
              }else{stopCameraScanner();location.assign(target.href);return;}
            }
          }
        }catch(error){if(error.name!=='NotFoundException')console.warn('QR scan failed:',error);}
        scannerTimer=window.setTimeout(scanFrame,220);
      };scanFrame();
    }catch(error){stopCameraScanner();message(error.message||'Could not open the camera. Check browser permission.', 'error');}
  }
  async function rpc(name,args={}){if(!supabase)throw new Error('ROOTS could not connect to Supabase.');const {data,error}=await supabase.rpc(name,args);if(error)throw error;return data;}
  function buildSudoku(){
    const grid=byId('sudoku');grid.replaceChildren();
    for(let i=0;i<16;i++){const input=document.createElement('input');input.className=`sudoku-cell${givens[i]?' given':''}`;input.type='text';input.inputMode='numeric';input.pattern='[1-4]';input.maxLength=1;input.name=`cell-${i}`;input.setAttribute('aria-label',`Row ${Math.floor(i/4)+1}, column ${i%4+1}`);if(givens[i]){input.value=givens[i];input.readOnly=true;}else input.addEventListener('input',()=>{input.value=input.value.replace(/[^1-4]/g,'').slice(-1);});grid.append(input);}
  }
  function renderFinalWordLetters(entries=[]){
    const root=byId('word-letters');root.replaceChildren();
    const letters=entries.slice().sort((a,b)=>Number(a.stage)-Number(b.stage)).map(item=>String(item.letter||'')).filter(Boolean);
    const signature=letters.join('');
    if(signature!==scrambledLettersKey){
      scrambledLettersKey=signature;
      scrambledLetters=letters.slice();
      for(let i=scrambledLetters.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[scrambledLetters[i],scrambledLetters[j]]=[scrambledLetters[j],scrambledLetters[i]];}
      if(scrambledLetters.length>1&&scrambledLetters.join('')===signature){[scrambledLetters[0],scrambledLetters[1]]=[scrambledLetters[1],scrambledLetters[0]];}
    }
    scrambledLetters.forEach(letter=>{const chip=document.createElement('span');chip.className='word-letter';chip.textContent=letter;root.append(chip);});
    if(letters.length!==7){byId('word-feedback').textContent='Collect all seven station letters to unlock this challenge.';byId('word-form').hidden=true;}
    else {byId('word-feedback').textContent='ஏழு எழுத்துகளையும் கலந்து, சரியான சொல்லைக் கண்டுபிடிக்கவும்.';byId('word-form').hidden=false;}
  }
  function renderPassport(entries=[]){
    const root=byId('route-passport');root.replaceChildren();
    const completed=new Set(entries.map(item=>Number(item.stage)));
    for(let stage=1;stage<=7;stage++){
      const done=completed.has(stage),slot=document.createElement('span');
      slot.className=`passport-slot${done?' filled':''}`;
      slot.textContent=done?'✓':'·';
      slot.setAttribute('aria-label',done?`Station ${stage} completed`:`Station ${stage} not completed`);
      root.append(slot);
    }
  }
  function validateSudoku(cells,code){
    for(let row=0;row<4;row++){
      if(new Set(cells.slice(row*4,row*4+4)).size!==4)return `Row ${row+1} must contain 1, 2, 3 and 4 exactly once.`;
    }
    for(let col=0;col<4;col++){
      if(new Set([0,1,2,3].map(row=>cells[row*4+col])).size!==4)return `Column ${col+1} must contain 1, 2, 3 and 4 exactly once.`;
    }
    for(let row=0;row<4;row+=2)for(let col=0;col<4;col+=2){
      const values=[cells[row*4+col],cells[row*4+col+1],cells[(row+1)*4+col],cells[(row+1)*4+col+1]];
      if(new Set(values).size!==4)return 'Each 2 × 2 box must contain 1, 2, 3 and 4 exactly once.';
    }
    const diagonal=[cells[0],cells[5],cells[10],cells[15]].join('');
    if(code!==diagonal)return 'The final code must match the top-left to bottom-right diagonal.';
    if(diagonal!=='1441')return 'The diagonal should read 1441. Check your Sudoku entries.';
    return '';
  }
  async function loadTeamOptions(selectId,selected=''){
    const options=await rpc('game_team_options');const select=byId(selectId);select.replaceChildren();
    availableTeamNames=new Set((Array.isArray(options)?options:[]).map((team)=>String(team.name||'').toLocaleLowerCase()));
    const create=document.createElement('option');create.value='';create.textContent='Create a new team';select.append(create);
    (Array.isArray(options)?options:[]).forEach(team=>{const option=document.createElement('option');option.value=team.id;option.textContent=`${team.name} · ${team.member_count}/${team.max_team_size}`;option.selected=team.id===selected;select.append(option);});
    const wrapper=byId(selectId==='team-options'?'new-team-field':'switch-new-team-field');
    wrapper.hidden=Boolean(select.value);
    const form=byId(selectId==='team-options'?'team-form':'switch-team-form');
    const displayInput=form.querySelector('[name="display_name"]');
    if(!participantName){
      const rootsName=await getRootsParticipantName();
      let gameName='';
      try{const user=await supabase.auth.getUser();gameName=user.data?.user?.user_metadata?.display_name||user.data?.user?.user_metadata?.full_name||'';}catch(_){}
      participantName=String(rootsName||gameName||'').trim().slice(0,60);
    }
    if(!displayInput.value.trim())displayInput.value=participantName;
    const teamNameInput=form.querySelector('[name="new_team_name"]');
    setTeamSuggestion(teamNameInput,true);
    select.onchange=()=>{wrapper.hidden=Boolean(select.value);if(!select.value)setTeamSuggestion(teamNameInput,true);};
  }
  async function renderTeamForm(switching=false){
    const panel=switching?'team-switch-panel':'team-panel';showOnly(panel);
    const user=await supabase.auth.getUser();
    const rootsName=await getRootsParticipantName();
    const gameUser=user.data?.user;
    const existing=gameUser?.user_metadata?.display_name||gameUser?.user_metadata?.full_name||'';
    const input=byId(switching?'switch-team-form':'team-form').querySelector('[name="display_name"]');
    participantName=String(currentStatus?.display_name||rootsName||existing||'').trim().slice(0,60);
    input.value=participantName;
    await loadTeamOptions(switching?'switch-team-options':'team-options');
  }

  function renderTeamExtras(status){
    const notices=byId('team-notices');notices.replaceChildren();
    (status.notices||[]).forEach(item=>{const n=document.createElement('div');n.className='notice';n.textContent=item.message;notices.append(n);});
    const bonuses=byId('bonus-challenges');bonuses.replaceChildren();
    (status.bonus_challenges||[]).forEach(item=>{
      const card=document.createElement('article');card.className='panel bonus-card';
      const title=document.createElement('h3');title.textContent=item.title||item.label;
      const prompt=document.createElement('p');prompt.textContent=item.prompt||'';
      card.append(title,prompt);
      if(item.submitted){const done=document.createElement('p');done.className='muted';done.textContent='Your team has submitted this challenge.';card.append(done);}
      else{
        const form=document.createElement('form');form.className='stack';
        const input=document.createElement('textarea');input.name='response';input.maxLength=500;input.required=true;input.rows=2;input.placeholder='Your team response';
        const button=document.createElement('button');button.type='submit';button.className='quiet-button';button.textContent='Submit bonus challenge';
        form.append(input,button);
        form.addEventListener('submit',async event=>{event.preventDefault();button.disabled=true;try{await rpc('game_submit_bonus',{p_slot:item.slot,p_response:input.value.trim()});await refreshStatus();message('Bonus challenge submitted.','success');}catch(error){button.disabled=false;message(error.message||'Could not submit bonus challenge.','error');}});
        card.append(form);
      }
      bonuses.append(card);
    });
  }

  async function refreshStatus(){
    const status=await rpc('game_status');currentStatus=status;
    if(!status?.registered){showOnly('team-panel');const name=await getRootsParticipantName();const input=byId('team-form').querySelector('[name="display_name"]');if(input&&!input.value)input.value=name;return status;}
    if(!status.approved){
      showOnly('approval-pending');byId('pending-team-name').textContent=status.team_name;
      byId('change-team-pending').hidden=true;
      return status;
    }
    showOnly('welcome');byId('team-name').textContent=status.team_name;
    byId('team-member-label').textContent=`${status.member_count||1} participants · shared team progress`;
    byId('change-team').hidden=true;
    const unlockTime=status.start_at?new Date(status.start_at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):'the scheduled start time';
    byId('current-clue').textContent=status.waiting_to_start
      ? `Your first clue unlocks at ${unlockTime}. Please wait for your team's start time.`
      : (status.latest_clue||'Your clue is being loaded. Tap Refresh in a moment.');
    byId('current-clue-label').textContent=status.waiting_to_start?'CLUE UNLOCKS AT':(status.progress_count===0?'YOUR FIRST CLUE':'YOUR CLUE');
    byId('start-wait-note').hidden=!status.waiting_to_start;
    byId('start-wait-note').textContent=status.waiting_to_start?`Your team starts at ${new Date(status.start_at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}. Wait for your start time.`:'';
    byId('route-instructions').hidden=status.waiting_to_start||status.route_complete;
    const qrStage=Number(qs.get('s')),hasQr=!qrConsumed&&qrStage>=1&&qrStage<=8&&Boolean(qs.get('t'));
    byId('camera-scan-button').hidden=hasQr||status.waiting_to_start||status.route_complete;
    byId('route-complete-note').hidden=!status.route_complete;
    renderPassport(status.letters||[]);
    renderFinalWordLetters(status.letters||[]);
    renderTeamExtras(status);
    byId('final-panel').hidden=!status.final_unlocked;
    if(status.route_complete&&!status.final_unlocked){byId('route-complete-note').classList.add('awaiting-release');} if(status.final_unlocked){const intro=await rpc('game_final_intro');byId('final-intro').textContent=intro.intro_ta||'';}
    if(status.word_solved_at){byId('word-form').hidden=true;byId('sudoku-stage').hidden=false;}
    if(status.finished_at){byId('finished').hidden=false;byId('finish-form').hidden=true;}
    return status;
  }
  async function submitScan(){
    if(busy)return;const stage=Number(qs.get('s')),token=qs.get('t');
    if(!(stage>=1&&stage<=8)||!token)throw new Error('Scan the QR sign at your next station first.');
    busy=true;qrConsumed=true;history.replaceState(null,'',location.pathname);
    try{const data=await rpc('game_scan_qr',{p_stage:stage,p_token:token});if(data?.error)throw new Error(data.error);await refreshStatus();message(data.route_complete?'All seven stations complete. Contact the Game Master for the final challenge.':`${stage===8?'Backup QR accepted for station '+data.stage+'. ':''}Letter ${data.letter} collected. Follow your new clue.`,'success');}
    catch(error){await refreshStatus();throw error;}finally{busy=false;}
  }
  async function processScannedQr(status){
    if(!status?.approved||status.waiting_to_start||status.route_complete||qrConsumed||!(Number(qs.get('s'))>=1&&Number(qs.get('s'))<=8)||!qs.get('t'))return false;
    message('Station QR scanned. Unlocking your clue…');await submitScan();return true;
  }
  async function joinSelectedTeam(formElement){
    const form=new FormData(formElement),teamId=String(form.get('team_id')||'')||null;
    const displayName=String(form.get('display_name')||'').trim();
    let newTeamName=teamId?null:String(form.get('new_team_name')||'').trim();
    let result;
    for(let attempt=0;attempt<3;attempt++){
      try{result=await rpc('game_join_team',{p_display_name:displayName,p_team_id:teamId,p_new_team_name:newTeamName});break;}
      catch(error){
        if(teamId||attempt===2||!/already in use|unique/i.test(error.message||''))throw error;
        newTeamName=makeTeamSuggestion();
        formElement.querySelector('[name="new_team_name"]').value=newTeamName;
      }
    }
    const status=await refreshStatus();
    if(!await processScannedQr(status)) message(result.message||'You are now part of the team.','success');
  }
  const googleGameSignIn=byId('game-google-signin');
  if(googleGameSignIn) googleGameSignIn.addEventListener('click',async()=>{
    googleGameSignIn.disabled=true;clearMessage();
    try{await ROOTS.signInWithGoogle(location.href);}
    catch(error){message(error.message||'Could not open Google sign-in.','error');googleGameSignIn.disabled=false;}
  });
  async function start(){
    if(startPromise)return startPromise;
    showOnly('loading-panel');clearMessage();
    startPromise=(async()=>{
    buildSudoku();
    try{
      await ROOTS.ready;
      const authState=await ROOTS.getAuthState();
      const user=authState?.user;
      const hasMemberSession=Boolean(user&&!authState.isAnonymous&&user.email);
      if(!hasMemberSession){showOnly('phone-login');return;}
      await processScannedQr(await refreshStatus());
    }catch(error){const detail=error.message||'';const missing=/game_status|schema cache|could not find the function|does not exist/i.test(detail);showOnly('load-error-panel');byId('load-error-message').textContent=missing?'The Last Attendance database setup is incomplete. Ask the ROOTS administrator to apply the participant migration.':`${detail||'Something went wrong.'} Check your connection, then try again.`;}
    })().finally(()=>{startPromise=null;});
    return startPromise;
  }
  // The current verified-email page has no legacy access-code form.
  const legacyAccessForm=byId('access-form');
  if(legacyAccessForm) legacyAccessForm.addEventListener('submit',async event=>{
    event.preventDefault();clearMessage();
    const code=String(new FormData(event.currentTarget).get('access_code')||'').trim();
    if(!code){message('Enter the reunion access code.','error');return;}
    const button=event.currentTarget.querySelector('[type="submit"]');button.disabled=true;
    try{
      const {error:verifyError}=await supabase.rpc('game_verify_event_code',{p_code:code});if(verifyError)throw verifyError;
      const status=await refreshStatus();if(!status?.registered)showOnly('team-panel');
    }catch(error){message(error.message||'Could not verify the reunion access code.','error');}
    finally{button.disabled=false;}
  });
  byId('team-form').addEventListener('submit',async event=>{
    event.preventDefault();clearMessage();
    const form=event.currentTarget,data=new FormData(form);
    const button=form.querySelector('[type="submit"]');button.disabled=true;
    try{
      const captain=String(data.get('display_name')||'').trim();
      const teamName=String(data.get('new_team_name')||'').trim();
      const teammates=String(data.get('teammate_names')||'').split(/\\r?\\n/).map(name=>name.trim()).filter(Boolean);
      if(!captain||!teamName)throw new Error('Enter your name and team name.');
      const result=await rpc('game_register_fresh_account',{
        p_team_name:teamName,
        p_captain_name:captain,
        p_teammate_names:teammates
      });
      const status=await refreshStatus();
      if(!status?.registered)throw new Error(result?.message||'Team registration did not complete. Refresh and check again.');
      message('Team submitted for Game Master approval.','success');
    }catch(error){message(error.message||'Could not register the team.','error');}
    finally{button.disabled=false;}
  });
  byId('switch-team-form').addEventListener('submit',async event=>{event.preventDefault();clearMessage();try{await joinSelectedTeam(event.currentTarget);}catch(error){message(error.message||'Could not change team.','error');}});
  
  
  byId('cancel-team-switch').addEventListener('click',()=>refreshStatus().catch(e=>message(e.message,true)));
  byId('camera-scan-button').addEventListener('click',()=>{clearMessage();startCameraScanner();});
  byId('stop-camera-scan').addEventListener('click',stopCameraScanner);
  byId('word-form').addEventListener('submit',async event=>{
    event.preventDefault();
    const answer=String(byId('final-word').value||'').toUpperCase().replace(/[^A-Z]/g,'');
    const button=event.currentTarget.querySelector('[type="submit"]');if(button)button.disabled=true;
    try{
      const result=await rpc('game_mark_word_solved',{p_answer:answer});
      if(result?.error)throw new Error(result.error);
      if(!result?.success){
        byId('word-feedback').textContent=result?.message||'Not quite. Rearrange the seven letters and try again.';
        byId('word-feedback').classList.add('error-text');
        if(button)button.disabled=false;
        return;
      }
      byId('word-feedback').textContent='சரியான விடை: ஆசிரியர்! இறுதி Sudoku-விற்கு தயாராகிவிட்டீர்கள்.';
      byId('word-feedback').classList.remove('error-text');
      byId('sudoku-stage').hidden=false;
      byId('word-form').hidden=true;
      buildSudoku();
      byId('sudoku-stage').scrollIntoView({behavior:'smooth',block:'start'});
    }catch(error){
      byId('word-feedback').textContent=error.message||'Could not save the final word. Please try again.';
      byId('word-feedback').classList.add('error-text');
      message(error.message||'Could not save the final word. Please try again.','error');
      if(button)button.disabled=false;
    }
  });
  byId('finish-form').addEventListener('submit',async event=>{
    event.preventDefault();clearMessage();const cells=[...document.querySelectorAll('.sudoku-cell')].map(cell=>Number(cell.value));
    if(cells.some(n=>!Number.isInteger(n)||n<1||n>4)){message('Fill all 16 Sudoku cells with a number from 1 to 4.','error');return;}
    const code=String(new FormData(event.currentTarget).get('final-code')).trim();
    const validation=validateSudoku(cells,code);
    if(validation){message(validation,'error');return;}
    try{const result=await rpc('game_finish',{p_grid:cells,p_final_code:code});if(result?.error)throw new Error(result.error);byId('finished').hidden=false;event.currentTarget.hidden=true;message('Perfect finish. Congratulations!','success');}
    catch(error){message(error.message||'Answer not accepted.','error');}
  });
  byId('refresh-status').addEventListener('click',async()=>{clearMessage();try{const status=await refreshStatus();if(!await processScannedQr(status))message('Your team progress is refreshed.','success');}catch(error){message(error.message||'Could not refresh.','error');}});
  byId('check-approval').addEventListener('click',async()=>{clearMessage();try{const status=await refreshStatus();if(!status?.approved)message('Still waiting for admin approval.');else if(!await processScannedQr(status))message('Your team is approved. Follow the starting instructions.','success');}catch(error){message(error.message||'Could not check approval.','error');}});
  byId('retry-load').addEventListener('click',()=>start());
  document.querySelectorAll('[data-suggest-team-name]').forEach((button)=>button.addEventListener('click',()=>{
    const input=button.closest('.team-name-field')?.querySelector('[name="new_team_name"]');
    setTeamSuggestion(input,true);
    input?.focus();
  }));
  window.addEventListener('pagehide',stopCameraScanner);
  start();
})();
