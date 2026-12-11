(() => {
  'use strict';
  const ROOTS = window.ROOTS;
  const supabase = ROOTS && ROOTS.createGameParticipantClient();
  const byId = (id) => document.getElementById(id);
  const givens = { 0: '1', 3: '4', 5: '4', 6: '1', 9: '1', 10: '4', 12: '4', 15: '1' };
  const qs = new URLSearchParams(location.search);
  let busy = false, qrConsumed = false, cameraStream = null, scannerTimer = null;
  let currentStatus = null;
  let startPromise = null;
  let participantName = '';
  let availableTeamNames = new Set();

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
    const candidate=`${stem} Â· ${suffix}`;
    if(availableTeamNames.has(candidate.toLocaleLowerCase()))return makeTeamSuggestion();
    return candidate;
  }
  function setTeamSuggestion(input, force=false) {
    if(input && (force||!input.value.trim()))input.value=makeTeamSuggestion();
  }

  function message(text, kind = 'info') { const node=byId('notice'); node.textContent=text; node.className=`notice ${kind}`; node.hidden=false; }
  function clearMessage() { byId('notice').hidden=true; }
  function showOnly(id) {
    ['loading-panel','load-error-panel','phone-login','team-panel','team-switch-panel','approval-pending','welcome','scan-panel','final-panel'].forEach((key)=>{byId(key).hidden=key!==id;});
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
          if(video.readyState>=HTMLMediaElement.HAVE_CURRENT_DATwó~m¢G§²ÚîÆ­y×7FVæW"‚w7V&Ö—BrÆ7–æ2WfVçCÓç°Ð¢WfVçBç&WfVçDFVfVÇB‚“¶6ÆV$ÖW76vR‚“°Ð¢6öç7B6öFSÕ7G&–ær†æWrf÷&ÔFF†WfVçBæ7W'&VçEF&vWB’ævWB‚v66W75ö6öFRr—ÇÂrr’çG&–Ò‚“°Ð¢–b‚6öFR—¶ÖW76vR‚tVçFW"F†R&WVæ–öâ66W726öFRârÂvW'&÷"r“·&WGW&ã·ÐÐ¢6öç7B'WGFöãÖWfVçBæ7W'&VçEF&vWBçVW'•6VÆV7F÷"‚u·G—SÒ'7V&Ö—B%Òr“¶'WGFöâæF—6&ÆVC×G'VS°Ð¢G'—°Ð¢ÆWB¶FF§·6W76–öçÒÆW'&÷'ÓÖv—B7W&6RæWF‚ævWE6W76–öâ‚“¶–b†W'&÷"—F‡&÷rW'&÷#°Ð¢–b‚6W76–öâ—¶6öç7B6–væVCÖv—B7W&6RæWF‚ç6–vä–äæöç–Ö÷W6Ç’‚“¶–b‡6–væVBæW'&÷"—F‡&÷r6–væVBæW'&÷#·6W76–öã×6–væVBæFFç6W76–öã·ÐÐ¢6öç7B¶W'&÷#§fW&–g”W'&÷'ÓÖv—B7W&6Rç'2‚vvÖU÷fW&–g•öWfVçEö6öFRrÇ·ö6öFS¦6öFWÒ“¶–b‡fW&–g”W'&÷"—F‡&÷rfW&–g”W'&÷#°Ð¢ÖW76vR‚t66W72&÷fVBâ6†ö÷6R–÷W"FVÒârÂw7V66W72r“°Ð¢6öç7B7FGW3Öv—B&Vg&W6…7FGW2‚“¶–b‚7FGW3òç&Vv—7FW&VB—·6†÷töæÇ’‚wFVÒ×æVÂr“¶v—BÆöEFVÔ÷F–öç2‚wFVÒÖ÷F–öç2r“·ÐÐ¢Ö6F6‚†W'&÷"—¶v—B7W&6RæWF‚ç6–vä÷WB‚’æ6F6‚‚‚“Óç·Ò“¶ÖW76vR†W'&÷"æÖW76vWÇÂt6÷VÆBæ÷BfW&–g’F†R&WVæ–öâ66W726öFRârÂvW'&÷"r“·ÐÐ¢f–æÆÇ—¶'WGFöâæF—6&ÆVCÖfÇ6S·ÐÐ¢Ò“°Ð¢'”–B‚wFVÒÖf÷&Òr’æFDWfVçDÆ—7FVæW"‚w7V&Ö—BrÆ7–æ2WfVçCÓç¶WfVçBç&WfVçDFVfVÇB‚“¶6ÆV$ÖW76vR‚“·G'—¶v—B¦ö–å6VÆV7FVEFVÒ†WfVçBæ7W'&VçEF&vWB“·Ö6F6‚†W'&÷"—¶ÖW76vR†W'&÷"æÖW76vWÇÂt6÷VÆBæ÷B¦ö–âF†RFVÒârÂvW'&÷"r“·×Ò“°Ð¢'”–B‚w7v—F6‚×FVÒÖf÷&Òr’æFDWfVçDÆ—7FVæW"‚w7V&Ö—BrÆ7–æ2WfVçCÓç¶WfVçBç&WfVçDFVfVÇB‚“¶6ÆV$ÖW76vR‚“·G'—¶v—B¦ö–å6VÆV7FVEFVÒ†WfVçBæ7W'&VçEF&vWB“·Ö6F6‚†W'&÷"—¶ÖW76vR†W'&÷"æÖW76vWÇÂt6÷VÆBæ÷B6†ævRFVÒârÂvW'&÷"r“·×Ò“°Ð¢'”–B‚v6†ævR×FVÒr’æFDWfVçDÆ—7FVæW"‚v6Æ–6²rÂ‚“Óç&VæFW%FVÔf÷&Ò‡G'VR’æ6F6‚†SÓæÖW76vR†RæÖW76vRÇG'VR’’“°Ð¢'”–B‚v6†ævR×FVÒ×VæF–ærr’æFDWfVçDÆ—7FVæW"‚v6Æ–6²rÂ‚“Óç&VæFW%FVÔf÷&Ò‡G'VR’æ6F6‚†SÓæÖW76vR†RæÖW76vRÇG'VR’’“°Ð¢'”–B‚v6æ6VÂ×FVÒ×7v—F6‚r’æFDWfVçDÆ—7FVæW"‚v6Æ–6²rÂ‚“Óç&Vg&W6…7FGW2‚’æ6F6‚†SÓæÖW76vR†RæÖW76vRÇG'VR’’“°Ð¢'”–B‚v6ÖW&×66âÖ'WGFöâr’æFDWfVçDÆ—7FVæW"‚v6Æ–6²rÂ‚“Óç¶6ÆV$ÖW76vR‚“·7F'D6ÖW&66ææW"‚“·Ò“°Ð¢'”–B‚w7F÷Ö6ÖW&×66âr’æFDWfVçDÆ—7FVæW"‚v6Æ–6²rÇ7F÷6ÖW&66ææW"“°Ð¢'”–B‚vf–æ—6‚Öf÷&Òr’æFDWfVçDÆ—7FVæW"‚w7V&Ö—BrÆ7–æ2WfVçCÓç°Ð¢WfVçBç&WfVçDFVfVÇB‚“¶6ÆV$ÖW76vR‚“¶6öç7B6VÆÇ3Õ²ââæFö7VÖVçBçVW'•6VÆV7F÷$ÆÂ‚rç7VFö·RÖ6VÆÂr•ÒæÖ†6VÆÃÓäçVÖ&W"†6VÆÂçfÇVR’“°Ð¢–b†6VÆÇ2ç6öÖR†ãÓâçVÖ&W"æ—4–çFVvW"†â—ÇÆãÃÇÆããB’—¶ÖW76vR‚tf–ÆÂÆÂb7VFö·R6VÆÇ2v—F‚çVÖ&W"g&öÒFòBârÂvW'&÷"r“·&WGW&ã·ÐÐ¢6öç7B6öFSÕ7G&–ær†æWrf÷&ÔFF†WfVçBæ7W'&VçEF&vWB’ævWB‚vf–æÂÖ6öFRr’’çG&–Ò‚“°Ð¢G'—¶6öç7B&W7VÇCÖv—B'2‚vvÖUöf–æ—6‚rÇ·öw&–C¦6VÆÇ2Çöf–æÅö6öFS¦6öFWÒ“¶–b‡&W7VÇCòæW'&÷"—F‡&÷ræWrW'&÷"‡&W7VÇBæW'&÷"“¶'”–B‚vf–æ—6†VBr’æ†–FFVãÖfÇ6S¶WfVçBæ7W'&VçEF&vWBæ†–FFVã×G'VS¶ÖW76vR‚uW&fV7Bf–æ—6‚â6öæw&GVÆF–öç2rÂw7V66W72r“·ÐÐ¢6F6‚†W'&÷"—¶ÖW76vR†W'&÷"æÖW76vWÇÂtç7vW"æ÷B66WFVBârÂvW'&÷"r“·ÐÐ¢Ò“°Ð¢'”–B‚w&Vg&W6‚×7FGW2r’æFDWfVçDÆ—7FVæW"‚v6Æ–6²rÆ7–æ2‚“Óç¶6ÆV$ÖW76vR‚“·G'—¶6öç7B7FGW3Öv—B&Vg&W6…7FGW2‚“¶–b‚v—B&ö6W7566ææVE"‡7FGW2’–ÖW76vR‚u–÷W"FVÒ&öw&W72—2&Vg&W6†VBârÂw7V66W72r“·Ö6F6‚†W'&÷"—¶ÖW76vR†W'&÷"æÖW76vWÇÂt6÷VÆBæ÷B&Vg&W6‚ârÂvW'&÷"r“·×Ò“°Ð¢'”–B‚v6†V6²Ö&÷fÂr’æFDWfVçDÆ—7FVæW"‚v6Æ–6²rÆ7–æ2‚“Óç¶6ÆV$ÖW76vR‚“·G'—¶6öç7B7FGW3Öv—B&Vg&W6…7FGW2‚“¶–b‚7FGW3òæ&÷fVB–ÖW76vR‚u7F–ÆÂv—F–ærf÷"FÖ–â&÷fÂâr“¶VÇ6R–b‚v—B&ö6W7566ææVE"‡7FGW2’–ÖW76vR‚u–÷W"FVÒ—2&÷fVBâföÆÆ÷rF†R7F'F–ær–ç7G'V7F–öç2ârÂw7V66W72r“·Ö6F6‚†W'&÷"—¶ÖW76vR†W'&÷"æÖW76vWÇÂt6÷VÆBæ÷B6†V6²&÷fÂârÂvW'&÷"r“·×Ò“°Ð¢'”–B‚w&WG'’ÖÆöBr’æFDWfVçDÆ—7FVæW"‚v6Æ–6²rÂ‚“Óç7F'B‚’“°Ð¢Fö7VÖVçBçVW'•6VÆV7F÷$ÆÂ‚u¶FF×7VvvW7B×FVÒÖæÖUÒr’æf÷$V6‚‚†'WGFöâ“Óæ'WGFöâæFDWfVçDÆ—7FVæW"‚v6Æ–6²rÂ‚“Óç°Ð¢6öç7B–çWCÖ'WGFöâæ6Æ÷6W7B‚rçFVÒÖæÖRÖf–VÆBr“òçVW'•6VÆV7F÷"‚u¶æÖSÒ&æWu÷FVÕöæÖR%Òr“°Ð¢6WEFVÕ7VvvW7F–öâ†–çWBÇG'VR“°Ð¢–çWCòæfö7W2‚“°Ð¢Ò’“°Ð¢v–æF÷ræFDWfVçDÆ—7FVæW"‚wvV†–FRrÇ7F÷6ÖW&66ææW"“°Ð¢7F'B‚“°Ð§Ò’‚“°Ð