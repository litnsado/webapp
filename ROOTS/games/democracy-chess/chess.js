import { Chess } from "https://cdn.jsdelivr.net/npm/chess.js@1.4.0/+esm";

const $ = (id) => document.getElementById(id);
const glyph = { w:{k:"♔",q:"♕",r:"♖",b:"♗",n:"♘",p:"♙"}, b:{k:"♚",q:"♛",r:"♜",b:"♝",n:"♞",p:"♟︎"} };
const params = new URLSearchParams(location.search);
const masterMode = params.has("master");
const displayMode = params.has("display");
if(displayMode)document.body.classList.add("display-mode");
const matchIdFromUrl = params.get("match");
let client, adminClient, isAdmin=false, state=null, matchId=matchIdFromUrl, channel=null;
let selected=null, selectedMoves=[], promotionMoves=null, reviewIndex=null, tick=null, finalizeBusy=false, noVotesNotified=false, soundOn=false;
let lastAnnouncedTurn=0, noVotesTurnKey=null, lastSeenTurn=null;

function toast(message){const el=$("toast");el.textContent=message;el.classList.add("show");clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.classList.remove("show"),2800);}
function say(message){if(!soundOn||!window.speechSynthesis)return;window.speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(message);u.lang="ta-IN";u.rate=1;window.speechSynthesis.speak(u);}
function api(){return isAdmin&&adminClient?adminClient:client;}
async function rpc(name,args={}){const {data,error}=await api().rpc(name,args);if(error)throw error;return data;}
async function loadState(){
 const data=await rpc("democracy_state",{p_match_id:matchId});
 if(data.match&&lastSeenTurn!==null&&data.match.turn_number!==lastSeenTurn){reviewIndex=null;selected=null;selectedMoves=[];noVotesTurnKey=null;noVotesNotified=false;}
 if(data.match)lastSeenTurn=data.match.turn_number;
 state=data; if(data.match)matchId=data.match.id;
 render();
 return data;
}
function currentFen(){if(reviewIndex!==null&&state?.moves?.length){return state.moves[reviewIndex]?.fen_before||state.match.fen;}return state?.match?.fen||new Chess().fen();}
function renderBoard(){
 const root=$("chess-board");root.replaceChildren();
 if(!state?.match)return;
 const chess=new Chess(currentFen());
 const board=chess.board();
 const live=state.match.status==="live"&&reviewIndex===null;
 const myTurn=live&&state.me?.team===state.match.current_color;
 const legal=live&&myTurn?chess.moves({verbose:true}):[];
 const targets=selectedMoves.map(m=>m.to);
 for(let r=0;r<8;r++)for(let c=0;c<8;c++){
  const squareName="abcdefgh"[c]+(8-r),piece=board[r][c],btn=document.createElement("button");
  btn.type="button";btn.className="square "+((r+c)%2===0?"light":"dark");
  btn.dataset.square=squareName;btn.setAttribute("role","gridcell");btn.setAttribute("aria-label",squareName+(piece?" "+piece.color+" "+piece.type:""));
  if(selected===squareName)btn.classList.add("selected");
  if(targets.includes(squareName))btn.classList.add(piece?"capture":"legal");
  const last=state.moves?.at(-1);if(last&&reviewIndex===null&&last.san&&((last.fen_after||"")===state.match.fen)){}
  if(piece){const span=document.createElement("span");span.className="piece "+(piece.color==="w"?"white":"black");span.textContent=glyph[piece.color][piece.type];btn.append(span);}
  if(c===0){const rank=document.createElement("span");rank.className="rank-label";rank.textContent=8-r;btn.append(rank);}
  if(r===7){const file=document.createElement("span");file.className="file-label";file.textContent="abcdefgh"[c];btn.append(file);}
  btn.addEventListener("click",()=>squareClick(squareName,piece,legal,myTurn));
  root.append(btn);
 }
}
function squareClick(square,piece,legal,myTurn){
 if(!myTurn){if(reviewIndex!==null)toast("இது நகர்வு வரலாறு. தற்போதைய பலகைக்கு முன்னோக்கிச் செல்லுங்கள்.");else if(state.match.status==="live")toast("இப்போது எதிரணியின் முறை.");return;}
 if(promotionMoves){return;}
 if(selected&&selectedMoves.some(m=>m.to===square)){
  const choices=selectedMoves.filter(m=>m.to===square);
  if(choices.length>1){promotionMoves=choices;$("promotion-picker").hidden=false;return;}
  submitVote(choices[0]);return;
 }
 if(piece&&piece.color===state.match.current_color){selected=square;selectedMoves=legal.filter(m=>m.from===square);renderBoard();return;}
 selected=null;selectedMoves=[];renderBoard();
}
async function submitVote(move){
 if(!state?.match||!state.me?.team)return;
 const uci=move.from+move.to+(move.promotion||"");
 try{
  const {data,error}=await client.functions.invoke("democracy-chess",{body:{action:"vote",match_id:state.match.id,turn_number:state.match.turn_number,expected_fen:state.match.fen,uci}});
  if(error)throw error;
  if(data?.error)throw new Error(data.error);
  selected=null;selectedMoves=[];promotionMoves=null;$("promotion-picker").hidden=true;
  toast("உங்கள் வாக்கு பதிவு செய்யப்பட்டது!");say("உங்கள் வாக்கு பதிவு செய்யப்பட்டது");
  await loadState();
 }catch(e){toast(e.message||"வாக்கைப் பதிவு செய்ய முடியவில்லை.");await loadState().catch(()=>{});}
}
function render(){
 const hasMatch=Boolean(state?.match);
 $("join-gate").hidden=Boolean(state?.me)||isAdmin||displayMode;
 $("match-shell").hidden=!hasMatch||masterMode;
 $("master-shell").hidden=!masterMode;
 if(!hasMatch){if(masterMode)renderAdmin();return;}
 const m=state.match,counts=state.team_counts||{w:0,b:0};
 $("white-count").textContent=(counts.w||0)+" உறுப்பினர்கள்";$("black-count").textContent=(counts.b||0)+" உறுப்பினர்கள்";
 $("team-entry").hidden=Boolean(state.me?.team)||m.status!=="waiting"||!state.me;
 $("turn-label").textContent=m.status==="waiting"?"ஆட்டம் தொடங்கத் தயாராகிறது":m.status==="paused"?"ஆட்டம் இடைநிறுத்தப்பட்டுள்ளது":m.status==="completed"?"ஆட்டம் முடிந்தது":(m.current_color==="w"?"வெள்ளை அணியின் முறை":"கருப்பு அணியின் முறை");
 $("turn-message").textContent=m.status==="waiting"?"உங்கள் அணியைத் தேர்வு செய்யுங்கள். நிர்வாகி ஆட்டத்தைத் தொடங்குவார்.":m.status==="paused"?"நிர்வாகி மீண்டும் தொடங்கும் வரை காத்திருக்கவும்.":m.status==="completed"?(m.result||"ஆட்டம் முடிந்தது"):(state.me?.team===m.current_color?"காயைத் தேர்ந்தெடுத்து அதன் இலக்கு கட்டத்தைத் தொடுங்கள். அதுவே உங்கள் வாக்கு.":"எதிரணி வாக்களிக்கிறது. பலகையைப் பாருங்கள்!");
 if(state.my_vote&&m.status==="live"&&m.current_color===state.me?.team){$("my-vote").hidden=false;$("my-vote").textContent="உங்கள் தற்போதைய வாக்கு: "+state.my_vote+" · மீண்டும் நகர்த்தி வாக்கை மாற்றலாம்.";}else $("my-vote").hidden=true;
 $("result-banner").hidden=!m.result;$("result-banner").textContent=m.result||"";
 if(m.status==="live"&&m.turn_number!==lastAnnouncedTurn){lastAnnouncedTurn=m.turn_number;say(m.current_color==="w"?"வெள்ளை அணியினரே, உங்கள் முடிவு என்ன?":"கருப்பு அணியினரே, உங்கள் முடிவு என்ன?");}
 renderBoard();renderHistory();renderVotes();renderAdmin();
}
function renderHistory(){
 const root=$("history-panel");root.replaceChildren();
 if(!state?.moves?.length){root.textContent="இன்னும் நகர்வுகள் இல்லை.";return;}
 state.moves.forEach((m)=>{const row=document.createElement("div");row.className="history-row";const left=document.createElement("span");left.textContent=m.turn_number+". "+(m.color==="w"?"வெள்ளை":"கருப்பு")+" · "+m.san;const right=document.createElement("span");right.textContent=m.vote_count+" வாக்குகள்"+(m.tie_break?" · சமநிலை தீர்வு":"");row.append(left,right);root.append(row);});
}
function renderVotes(){
 const root=$("votes-panel");root.replaceChildren();
 const p=document.createElement("p");p.textContent="நடப்பு வாக்குகள் ரகசியமாக வைக்கப்படும். நகர்வு முடிந்த பிறகே முடிவும் வாக்கு எண்ணிக்கையும் காட்டப்படும்.";root.append(p);
 if(state?.moves?.length){const h=document.createElement("p");h.textContent="கடைசி முடிவு: "+state.moves.at(-1).san+" · "+state.moves.at(-1).vote_count+" வாக்குகள்"+(state.moves.at(-1).tie_break?" · சம வாக்கில் முதல் வாக்கு வெற்றி":"");root.append(h);}
}
function formatClock(seconds){const n=Math.max(0,seconds||0);return String(Math.floor(n/60)).padStart(2,"0")+":"+String(n%60).padStart(2,"0");}
function updateClock(){
 if(!state?.match)return;const m=state.match;let remaining=0;
 if(m.status==="live"&&m.turn_deadline_at)remaining=Math.max(0,Math.ceil((Date.parse(m.turn_deadline_at)-Date.now())/1000));
 if(m.status==="paused")remaining=m.remaining_seconds||0;
 $("countdown").textContent=m.status==="live"||m.status==="paused"?formatClock(remaining):"--:--";
 $("timer-bar").style.width=m.status==="live"?Math.max(0,remaining/(m.turn_seconds||20)*100)+"%":"0%";
 $("white-clock").textContent=m.current_color==="w"&&m.status==="live"?formatClock(remaining):"--:--";
 $("black-clock").textContent=m.current_color==="b"&&m.status==="live"?formatClock(remaining):"--:--";
 const turnKey=m.turn_number+"|"+(m.turn_deadline_at||"");if(m.status==="live"&&remaining===0&&!finalizeBusy&&noVotesTurnKey!==turnKey){finalizeTurn();}
}
async function finalizeTurn(){
 if(finalizeBusy||!state?.match)return;finalizeBusy=true;
 try{
  const {data,error}=await client.functions.invoke("democracy-chess",{body:{action:"finalize",match_id:state.match.id,turn_number:state.match.turn_number}});
  if(error)throw error;
  if(data?.no_votes){noVotesTurnKey=state.match.turn_number+"|"+(state.match.turn_deadline_at||"");if(!noVotesNotified){toast("இந்த முறை வாக்குகள் வரவில்லை. நிர்வாகி நேரத்தை நீட்டிக்கலாம்.");noVotesNotified=true;}return;}
  if(data?.committed){noVotesNotified=false;selected=null;selectedMoves=[];reviewIndex=null;toast("மக்கள் தீர்ப்பு: "+data.san+(data.tie_break?" · முதல் வாக்கு வெற்றி":""));say("மக்கள் தீர்ப்பு. "+data.san);await loadState();}
 }catch(e){if(!/Turn already resolved|Board changed|வாக்குப்பதிவு இன்னும் முடியவில்லை/.test(e.message||""))toast(e.message||"முடிவை பதிவு செய்ய முடியவில்லை.");await loadState().catch(()=>{});}
 finally{finalizeBusy=false;}
}
function renderAdmin(){
 if(!masterMode)return;
 const controls=$("admin-controls");controls.hidden=!isAdmin;
 if(!isAdmin)return;
 const m=state?.match,counts=state?.team_counts||{w:0,b:0};
 $("admin-status").textContent=m?({waiting:"அணி தேர்வு நடைபெறுகிறது",live:"நேரடி ஆட்டம்",paused:"இடைநிறுத்தம்",completed:"முடிந்தது"}[m.status]||m.status):"ஆட்டம் இல்லை";
 $("create-match").disabled=Boolean(m&&m.status!=="completed");
 $("admin-white-count").textContent=counts.w||0;$("admin-black-count").textContent=counts.b||0;
 $("admin-live-state").textContent=m?("நகர்வு "+m.turn_number+" · "+(m.current_color==="w"?"வெள்ளை":"கருப்பு")+" அணி · "+(m.status==="live"?"வாக்குப்பதிவு நடைபெறுகிறது":m.status)):"புதிய ஆட்டத்தை உருவாக்குங்கள்.";
 $("start-match").disabled=!m||m.status!=="waiting";$("pause-match").disabled=!m||!["live","paused"].includes(m.status);$("end-match").disabled=!m||m.status==="completed";$("balance-teams").disabled=!m||m.status!=="waiting";$("extend-vote").disabled=!m||m.status!=="live";
}
async function adminAction(name,args={}){try{await rpc(name,args);toast("செயல் வெற்றிகரமாக முடிந்தது.");await loadState();}catch(e){toast(e.message||"செயலை முடிக்க முடியவில்லை.");}}
async function setupRealtime(){
 if(channel)await api().removeChannel(channel);
 channel=client.channel("roots-democracy-chess-"+(matchId||"event"))
 .on("postgres_changes",{event:"*",schema:"public",table:"democracy_matches"},()=>loadState().catch(()=>{}))
 .on("postgres_changes",{event:"*",schema:"public",table:"democracy_team_members"},()=>loadState().catch(()=>{}))
 .on("postgres_changes",{event:"*",schema:"public",table:"democracy_moves"},()=>loadState().catch(()=>{}))
 .subscribe();
}
async function boot(){
 await window.ROOTS.ready;const roots=window.ROOTS;client=roots.client;adminClient=roots.createGameAdminClient();
 if(masterMode){$("master-shell").hidden=false;$("match-shell").hidden=true;}
 try{
  const {data:portal}=await client.rpc("portal_state");
  if(!portal?.me&&!masterMode&&!displayMode){$("join-gate").hidden=false;return;}
  if(masterMode){$("admin-login").hidden=false;}
  await loadState();await setupRealtime();
  tick=setInterval(updateClock,250);updateClock();
 }catch(e){toast(e.message||"ROOTS-ஐ இணைக்க முடியவில்லை.");}
}
$("team-entry").querySelectorAll("[data-team]").forEach(b=>b.addEventListener("click",()=>adminAction("democracy_join_team",{p_match_id:state.match.id,p_color:b.dataset.team})));
$("promotion-picker").querySelectorAll("[data-promotion]").forEach(b=>b.addEventListener("click",()=>{const m=promotionMoves?.find(x=>x.promotion===b.dataset.promotion);if(m)submitVote(m);}));
$("options-button").onclick=()=>toast("காயைத் தேர்ந்தெடுத்து, நகர வேண்டிய கட்டத்தைத் தொடுங்கள். உங்கள் வாக்கை மாற்றலாம்.");
$("votes-button").onclick=()=>{$("votes-panel").hidden=!$("votes-panel").hidden;};
$("history-button").onclick=()=>{$("history-panel").hidden=!$("history-panel").hidden;};
$("back-button").onclick=()=>{if(!state?.moves?.length)return;reviewIndex=reviewIndex===null?state.moves.length-1:Math.max(0,reviewIndex-1);renderBoard();};
$("forward-button").onclick=()=>{if(reviewIndex===null)return;if(reviewIndex>=state.moves.length-1)reviewIndex=null;else reviewIndex++;renderBoard();};
$("sound-toggle").onclick=()=>{soundOn=!soundOn;$("sound-toggle").textContent=soundOn?"♫":"♪";toast(soundOn?"தமிழ் அறிவிப்புகள் இயக்கப்பட்டன":"ஒலி அறிவிப்புகள் நிறுத்தப்பட்டன");};
$("close-master").onclick=()=>location.href="./";
$("admin-login").onsubmit=async(e)=>{e.preventDefault();const f=new FormData(e.currentTarget);try{const {error}=await adminClient.auth.signInWithPassword({email:f.get("email"),password:f.get("password")});if(error)throw error;const {data,error:checkError}=await adminClient.rpc("portal_is_admin");if(checkError)throw checkError;if(!data){await adminClient.auth.signOut();throw new Error("இந்த ROOTS கணக்கிற்கு Game Master அனுமதி இல்லை.");}isAdmin=true;$("admin-login").hidden=true;$("admin-controls").hidden=false;await loadState();toast("நிர்வாக அணுகல் கிடைத்தது.");}catch(err){toast(err.message||"உள்நுழைய முடியவில்லை.");}};
$("create-match").onclick=async()=>{try{const {data,error}=await adminClient.rpc("democracy_create_match",{p_turn_seconds:20});if(error)throw error;matchId=data;const url=new URL(location.href);url.searchParams.set("match",matchId);$("participant-link").href=url.pathname+"?match="+matchId;await loadState();await setupRealtime();toast("புதிய ஆட்டம் உருவாக்கப்பட்டது. பங்கேற்பாளர்கள் அணியைத் தேர்வு செய்யலாம்.");}catch(e){toast(e.message);}};
$("start-match").onclick=()=>adminAction("democracy_start_match",{p_match_id:matchId});
$("pause-match").onclick=()=>{if(state?.match?.status==="paused")adminAction("democracy_resume_match",{p_match_id:matchId});else adminAction("democracy_pause_match",{p_match_id:matchId});};
$("end-match").onclick=()=>{if(confirm("இந்த ஆட்டத்தை முடிக்கவா?"))adminAction("democracy_end_match",{p_match_id:matchId});};
$("balance-teams").onclick=()=>adminAction("democracy_auto_balance",{p_match_id:matchId});
$("extend-vote").onclick=()=>adminAction("democracy_extend_turn",{p_match_id:matchId,p_seconds:10});
boot();
