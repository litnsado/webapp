(() => {
  'use strict';
  const ROOTS = window.ROOTS;
  const supabase = ROOTS && ROOTS.createGameParticipantClient();
  const byId = (id) => document.getElementById(id);
  const givens = { 0: '1', 3: '4', 5: '4', 6: '1', 9: '1', 10: '4', 12: '4', 15: '1' };
  const qs = new URLSearchParams(location.search);
  let busy = false, qrConsumed = false, cameraStream = null, scannerTimer = null;
  let pendingPhone = sessionStorage.getItem('roots.game.pendingPhone') || '', currentStatus = null;

  function message(text, kind = 'info') { const node=byId('notice'); node.textContent=text; node.className=`notice ${kind}`; node.hidden=false; }
  function clearMessage() { byId('notice').hidden=true; }
  function showOnly(id) {
    ['phone-login','team-panel','team-switch-panel','approval-pending','welcome','scan-panel','final-panel'].forEach((key)=>{byId(key).hidden=key!==id;});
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
              if(target.origin!==location.origin || target.pathname!==gamePath || !(Number(target.searchParams.get('s'))>=1&&Number(target.searchParams.get('s'))<=7) || !/^[a-f0-9]{48}$/i.test(target.searchParams.get('t')||'')){
                message('That QR code is not a ROOTS station sign.','error');
              }else{stopCameraScanner();location.assign(target.href);return;}
            }
          }
        }catch(error){if(error.name!=='NotFoundException')console.warn('QR scan failed:',error);}
        scannerTimer=window.setTimeout(scanFrame,220);
      };scanFrame();
    }catch(error){stopCameraScanner();message(error.message||'Could not open the camera. Check browser permission.', 'error');}
  }
  function normalizeIndianPhone(value) {
    const raw=String(value||'').trim().replace(/[\\s()-]/g,'');
    if(raw.startsWith('+')) return raw;
    const digits=raw.replace(/\\D/g,'');
    if(/^\\d{10}$/.test(digits)) return '+91'+digits;
    if(/^91\\d{10}$/.test(digits)) return '+'+digits;
    if(/^0\\d{10}$/.test(digits)) return '+91'+digits.slice(1);
    return raw;
  }
  async function sendOtp(phone) {
    const {error}=await supabase.auth.signInWithOtp({phone,options:{shouldCreateUser:true}});
    if(error) throw error;
    pendingPhone=phone;
    sessionStorage.setItem('roots.game.pendingPhone',phone);
    byId('phone-form').hidden=true;
    byId('otp-form').hidden=false;
    message('SMS code sent. Check your messages and enter the 6-digit code.','success');
    byId('otp-form').querySelector('[name="token"]').focus();
  }
  async function rpc(name,args={}){if(!supabase)throw new Error('ROOTS could not connect to Supabase.');const {data,error}=await supabase.rpc(name,args);if(error)throw error;return data;}
  function buildSudoku(){
    const grid=byId('sudoku');grid.replaceChildren();
    for(let i=0;i<16;i++){const input=document.createElement('input');input.className=`sudoku-cell${givens[i]?' given':''}`;input.type='text';input.inputMode='numeric';input.pattern='[1-4]';input.maxLength=1;input.name=`cell-${i}`;input.setAttribute('aria-label',`Row ${Math.floor(i/4)+1}, column ${i%4+1}`);if(givens[i]){input.value=givens[i];input.readOnly=true;}else input.addEventListener('input',()=>{input.value=input.value.replace(/[^1-4]/g,'').slice(-1);});grid.append(input);}
  }
  function renderPassport(entries=[]){
    const root=byId('route-passport');root.replaceChildren();const letters=new Map(entries.map(item=>[Number(item.stage),item.letter]));
    for(let stage=1;stage<=7;stage++){const slot=document.createElement('span');slot.className=`passport-slot${letters.has(stage)?' filled':''}`;slot.textContent=letters.get(stage)||'·';slot.setAttribute('aria-label',letters.has(stage)?`Letter ${letters.get(stage)} collected`:'Letter not collected');root.append(slot);}
  }
  async function loadTeamOptions(selectId,selected=''){
    const options=await rpc('game_team_options');const select=byId(selectId);select.replaceChildren();
    const create=document.createElement('option');create.value='';create.textContent='Create a new team';select.append(create);
    (Array.isArray(options)?options:[]).forEach(team=>{const option=document.createElement('option');option.value=team.id;option.textContent=`${team.name} · ${team.member_count}/${team.max_team_size}`;option.selected=team.id===selected;select.append(option);});
    const wrapper=byId(selectId==='team-options'?'new-team-field':'switch-new-team-field');
    wrapper.hidden=Boolean(select.value);
    select.onchange=()=>{wrapper.hidden=Boolean(select.value);};
  }
  async function renderTeamForm(switching=false){
    const panel=switching?'team-switch-panel':'team-panel';showOnly(panel);
    const user=await supabase.auth.getUser();const existing=user.data?.user?.user_metadata?.display_name||'';
    const input=byId(switching?'switch-team-form':'team-form').querySelector('[name="display_name"]');
    input.value=currentStatus?.display_name||existing||'';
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
    if(!status?.registered){showOnly('team-panel');await loadTeamOptions('team-options');return status;}
    if(!status.approved){
      showOnly('approval-pending');byId('pending-team-name').textContent=status.team_name;
      byId('change-team-pending').hidden=!status.can_switch_team;
      return status;
    }
    showOnly('welcome');byId('team-name').textContent=status.team_name;
    byId('team-member-label').textContent=`${status.member_count||1} participants · shared team progress`;
    byId('change-team').hidden=!status.can_switch_team;
    byId('current-clue').textContent=status.latest_clue||'';
    byId('current-clue-label').textContent=status.progress_count===0?'YOUR FIRST CLUE':'YOUR CLUE';
    byId('start-wait-note').hidden=!status.waiting_to_start;
    byId('start-wait-note').textContent=status.waiting_to_start?`Your team starts at ${new Date(status.start_at).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}. Wait for your start time.`:'';
    byId('route-instructions').hidden=status.waiting_to_start||status.route_complete;
    const qrStage=Number(qs.get('s')),hasQr=!qrConsumed&&qrStage>=1&&qrStage<=7&&Boolean(qs.get('t'));
    byId('camera-scan-button').hidden=hasQr||status.waiting_to_start||status.route_complete;
    byId('route-complete-note').hidden=!status.route_complete;
    renderPassport(status.letters||[]);
    renderTeamExtras(status);
    byId('final-panel').hidden=!status.final_unlocked;
    if(status.final_unlocked){const intro=await rpc('game_final_intro');byId('final-intro').textContent=intro.intro_ta||'';}
    if(status.finished_at){byId('finished').hidden=false;byId('finish-form').hidden=true;}
    return status;
  }
  async function submitScan(){
    if(busy)return;const stage=Number(qs.get('s')),token=qs.get('t');
    if(!(stage>=1&&stage<=7)||!token)throw new Error('Scan the QR sign at your next station first.');
    busy=true;qrConsumed=true;history.replaceState(null,'',location.pathname);
    try{const data=await rpc('game_scan_qr',{p_stage:stage,p_token:token});if(data?.error)throw new Error(data.error);await refreshStatus();message(data.route_complete?'All seven stations complete. Sudoku is open.':`Letter ${data.letter} collected. Follow your new clue.`,'success');}
    catch(error){await refreshStatus();throw error;}finally{busy=false;}
  }
  async function processScannedQr(status){
    if(!status?.approved||status.waiting_to_start||status.route_complete||qrConsumed||!(Number(qs.get('s'))>=1&&Number(qs.get('s'))<=7)||!qs.get('t'))return false;
    message('Station QR scanned. Unlocking your clue…');await submitScan();return true;
  }
  async function joinSelectedTeam(formElement){
    const form=new FormData(formElement),teamId=String(form.get('team_id')||'')||null;
    const result=await rpc('game_join_team',{p_display_name:String(form.get('display_name')||'').trim(),p_team_id:teamId,p_new_team_name:teamId?null:String(form.get('new_team_name')||'').trim()});
    const status=await refreshStatus();
    if(!await processScannedQr(status)) message(result.message||'You are now part of the team.','success');
  }
  async function start(){
    buildSudoku();
    try{
      const {data:{session},error}=await supabase.auth.getSession();if(error)throw error;
      if(!session){
        showOnly('phone-login');
        byId('phone-form').hidden=Boolean(pendingPhone);
        byId('otp-form').hidden=!pendingPhone;
        return;
      }
      sessionStorage.removeItem('roots.game.pendingPhone');
      pendingPhone='';
      await processScannedQr(await refreshStatus());
    }catch(error){const detail=error.message||'';const missing=/game_status|schema cache|could not find the function|does not exist/i.test(detail);message(missing?'Apply the Last Attendance participant migration before using SMS login.':detail||'Something went wrong.','error');}
  }
  byId('phone-form').addEventListener('submit',async event=>{
    event.preventDefault();clearMessage();
    const phone=normalizeIndianPhone(new FormData(event.currentTarget).get('phone'));
    if(!/^\\+[1-9]\\d{7,14}$/.test(phone)){message('Enter a valid 10-digit Indian mobile number, or an international number with country code.','error');return;}
    const button=event.currentTarget.querySelector('[type="submit"]');button.disabled=true;
    try{await sendOtp(phone);}
    catch(error){message(error.message||'Could not send SMS code. Check that Phone sign-in and the SMS provider are enabled in Supabase.','error');}
    finally{button.disabled=false;}
  });
  byId('resend-otp').addEventListener('click',async()=>{
    if(!pendingPhone){message('Enter your mobile number again to request a code.','error');byId('otp-form').hidden=true;byId('phone-form').hidden=false;return;}
    const button=byId('resend-otp');button.disabled=true;
    try{await sendOtp(pendingPhone);}
    catch(error){message(error.message||'Could not resend the SMS code.','error');}
    finally{button.disabled=false;}
  });
  byId('otp-form').addEventListener('submit',async event=>{
    event.preventDefault();clearMessage();const token=String(new FormData(event.currentTarget).get('token')||'').trim();
    try{const {data,error}=await supabase.auth.verifyOtp({phone:pendingPhone,token,type:'sms'});if(error)throw error;if(!data.session)throw new Error('Verification did not create a session.');sessionStorage.removeItem('roots.game.pendingPhone');pendingPhone='';const status=await refreshStatus();if(!status?.registered){showOnly('team-panel');await loadTeamOptions('team-options');message('Mobile number verified. Choose your team.','success');}else{message('Mobile number verified. Your team progress is restored.','success');}}
    catch(error){message(error.message||'Could not verify code.','error');}
  });
  byId('change-phone').addEventListener('click',()=>{byId('otp-form').hidden=true;byId('phone-form').hidden=false;pendingPhone='';sessionStorage.removeItem('roots.game.pendingPhone');});
  byId('team-form').addEventListener('submit',async event=>{event.preventDefault();clearMessage();try{await joinSelectedTeam(event.currentTarget);}catch(error){message(error.message||'Could not join the team.','error');}});
  byId('switch-team-form').addEventListener('submit',async event=>{event.preventDefault();clearMessage();try{await joinSelectedTeam(event.currentTarget);}catch(error){message(error.message||'Could not change team.','error');}});
  byId('change-team').addEventListener('click',()=>renderTeamForm(true).catch(e=>message(e.message,true)));
  byId('change-team-pending').addEventListener('click',()=>renderTeamForm(true).catch(e=>message(e.message,true)));
  byId('cancel-team-switch').addEventListener('click',()=>refreshStatus().catch(e=>message(e.message,true)));
  byId('camera-scan-button').addEventListener('click',()=>{clearMessage();startCameraScanner();});
  byId('stop-camera-scan').addEventListener('click',stopCameraScanner);
  byId('finish-form').addEventListener('submit',async event=>{
    event.preventDefault();clearMessage();const cells=[...document.querySelectorAll('.sudoku-cell')].map(cell=>Number(cell.value));
    if(cells.some(n=>!Number.isInteger(n)||n<1||n>4)){message('Fill all 16 Sudoku cells with a number from 1 to 4.','error');return;}
    const code=String(new FormData(event.currentTarget).get('final-code')).trim();
    try{const result=await rpc('game_finish',{p_grid:cells,p_final_code:code});if(result?.error)throw new Error(result.error);byId('finished').hidden=false;event.currentTarget.hidden=true;message('Perfect finish. Congratulations!','success');}
    catch(error){message(error.message||'Answer not accepted.','error');}
  });
  byId('refresh-status').addEventListener('click',async()=>{clearMessage();try{const status=await refreshStatus();if(!await processScannedQr(status))message('Your team progress is refreshed.','success');}catch(error){message(error.message||'Could not refresh.','error');}});
  byId('check-approval').addEventListener('click',async()=>{clearMessage();try{const status=await refreshStatus();if(!status?.approved)message('Still waiting for admin approval.');else if(!await processScannedQr(status))message('Your team is approved. Follow the starting instructions.','success');}catch(error){message(error.message||'Could not check approval.','error');}});
  window.addEventListener('pagehide',stopCameraScanner);
  start();
})();
