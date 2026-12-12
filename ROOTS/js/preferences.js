(()=>{'use strict';
const K={theme:'roots.theme',lang:'roots.language'};
const oldTheme=localStorage.getItem('roots.games.theme'),oldLang=localStorage.getItem('roots.games.language');
if(!localStorage.getItem(K.theme)&&oldTheme)localStorage.setItem(K.theme,oldTheme);
if(!localStorage.getItem(K.lang)&&oldLang)localStorage.setItem(K.lang,oldLang==='ta'?'ta':'en');
const state={theme:localStorage.getItem(K.theme)||'dark',lang:localStorage.getItem(K.lang)||'en'};
const labels={theme:{dark:'☀️ Light',light:'🌙 Dark'},lang:{en:'தமிழ்',ta:'EN'}};
function apply(){
 document.documentElement.dataset.theme=state.theme;
 document.documentElement.lang=state.lang==='ta'?'ta-IN':'en';
 document.documentElement.style.colorScheme=state.theme;
 let bar=document.getElementById('roots-preferences');
 if(!bar){bar=document.createElement('nav');bar.id='roots-preferences';bar.className='roots-preferences';bar.setAttribute('aria-label','Display preferences');
 bar.innerHTML='<button type="button" id="roots-theme" aria-label="Toggle color theme"></button><button type="button" id="roots-language" aria-label="Switch language"></button>';
 document.body.appendChild(bar);
 bar.querySelector('#roots-theme').addEventListener('click',()=>{state.theme=state.theme==='dark'?'light':'dark';localStorage.setItem(K.theme,state.theme);apply();});
 bar.querySelector('#roots-language').addEventListener('click',()=>{state.lang=state.lang==='en'?'ta':'en';localStorage.setItem(K.lang,state.lang);apply();});
 }
 bar.querySelector('#roots-theme').textContent=labels.theme[state.theme];
 bar.querySelector('#roots-language').textContent=labels.lang[state.lang];
 bar.querySelector('#roots-theme').setAttribute('aria-pressed',String(state.theme==='light'));
 bar.querySelector('#roots-language').setAttribute('aria-pressed',String(state.lang==='ta'));
 window.dispatchEvent(new CustomEvent('roots:preferenceschange',{detail:{...state}}));
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',apply,{once:true});else apply();
window.addEventListener('storage',e=>{if(e.key===K.theme||e.key===K.lang){state.theme=localStorage.getItem(K.theme)||'dark';state.lang=localStorage.getItem(K.lang)||'en';apply();}});
})();