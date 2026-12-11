(() => {
'use strict';
const $=id=>document.getElementById(id), qs=new URLSearchParams(location.search);
let selected='', audioUrl='';
const player=$('player-view'),master=$('master-view'),audio=$('clip-audio');
function isMaster(){return qs.has('master')}
function setMaster(on){player.hidden=on;master.hidden=!on;$('master-toggle').textContent=on?'Participant view':'Game Master'}
function renderOptions(){const vals=['A','B','C','D'];document.querySelectorAll('.choice').forEach((btn,i)=>{btn.querySelector('span').textContent=$('film-'+vals[i].toLowerCase()).value;});}
function selectAnswer(value){selected=value;document.querySelectorAll('.choice').forEach(b=>{const yes=b.dataset.choice===value;b.classList.toggle('selected',yes);b.querySelector('i').textContent=yes?'●':'○'});$('selection-note').textContent='Answer selected: '+value;$('submit-answer').disabled=false;}
$('master-toggle').addEventListener('click',()=>setMaster(player.hidden));
document.querySelectorAll('.choice').forEach(b=>b.addEventListener('click',()=>selectAnswer(b.dataset.choice)));
$('audio-upload').addEventListener('change',e=>{const file=e.target.files?.[0];if(!file)return;if(audioUrl)URL.revokeObjectURL(audioUrl);audioUrl=URL.createObjectURL(file);audio.src=audioUrl;$('upload-state').textContent=file.name+' · '+(file.size/1024/1024).toFixed(2)+' MB';$('clip-title').textContent=$('round-title').value||'Mystery Interlude';});
['a','b','c','d'].forEach(k=>$('film-'+k).addEventListener('input',renderOptions));
$('round-title').addEventListener('input',()=> $('clip-title').textContent=$('round-title').value||'Mystery Interlude');
$('preview-round').addEventListener('click',()=>setMaster(false));
$('publish-round').addEventListener('click',()=>{renderOptions();$('clip-title').textContent=$('round-title').value||'Mystery Interlude';$('round-status').textContent='PREVIEW';$('audio-hint').textContent='Round preview. Answers are not yet connected to a shared live game.';setMaster(false);});
$('submit-answer').addEventListener('click',()=>{if(!selected)return;$('feedback').hidden=false;$('feedback').textContent='Your selection is ready. Live answer submission will be enabled when the shared game service is connected.';$('submit-answer').disabled=true;});
if(isMaster())setMaster(true);else setMaster(false);
})();
