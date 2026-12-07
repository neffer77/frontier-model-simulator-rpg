// Item 8 — lightweight game-feel runtime. No external audio/assets required.
(function(){
 const g=window;let lastStage,lastProgress=-1,toastTimer;
 function haptic(ms=10){try{navigator.vibrate?.(ms)}catch{}}
 function toast(kicker,text,tone=''){
   document.querySelector('.feel-toast')?.remove();const el=document.createElement('div');el.className=`feel-toast ${tone}`;el.innerHTML=`<b>${kicker}</b><span>${text}</span>`;document.body.appendChild(el);clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.remove(),2200)
 }
 function milestone(title,body){
   if(document.querySelector('.feel-milestone'))return;haptic([20,35,30]);const el=document.createElement('div');el.className='feel-milestone';el.innerHTML=`<div class="feel-milestone-card"><div class="eyebrow">MILESTONE</div><h2>${title}</h2><p>${body}</p><button>Continue</button></div>`;el.querySelector('button').onclick=()=>el.remove();document.body.appendChild(el)
 }
 g.gameFeelToast=toast;g.gameFeelMilestone=milestone;
 // After an incident call, show what the choice cost or earned and why, so each decision teaches and pays out visibly.
 function incidentSnapshot(term){const r=state?.activeRun;return {rep:Number(state?.reputation||0),research:Number(state?.research||0),day:Number(state?.day||0),cash:Number(state?.cashM||0),insight:Number(state?.knowledge?.[term]||0),progress:r?Number(r.progress||0):null,incident:r?.incident||null}}
 function signed(n){return (n>0?'+':'−')+Math.abs(n)}
 function outcomeChips(term,a,b){const out=[];const add=(n,text,tone)=>{if(n)out.push([`${signed(n)} ${text}`,tone])};
   add(b.rep-a.rep,'reputation',b.rep>a.rep?'gain':'loss');add(b.research-a.research,'research',b.research>a.research?'gain':'loss');add(b.insight-a.insight,`${term} insight`,'gain');
   if(b.day>a.day)out.push([`${signed(-(b.day-a.day))} day${b.day-a.day===1?'':'s'}`,'loss']);
   const cash=Number((b.cash-a.cash).toFixed(2));if(cash)out.push([`${cash>0?'+':'−'}$${Math.abs(cash).toFixed(2)}M`,cash>0?'gain':'loss']);
   if(a.progress!==null&&b.progress!==null&&b.progress<a.progress)out.push([`${signed(-Math.round(a.progress-b.progress))}% run progress`,'loss']);
   if(a.incident&&!b.incident)out.push(['Run back on track','gain']);return out}
 function dismissOutcome(){const el=document.querySelector('.feel-outcome');if(el)el.remove()}
 function showOutcome(inc,choice,a,b){
   const old=document.querySelector('.feel-toast');if(old)old.remove();dismissOutcome();const ok=!!choice[3];haptic(ok?[12,30,18]:25);
   const el=document.createElement('div');el.className=`feel-outcome ${ok?'win':'miss'}`;el.setAttribute('role','status');el.setAttribute('aria-live','polite');
   const kicker=document.createElement('b');kicker.textContent=ok?'RIGHT CALL':'NOT QUITE';const why=document.createElement('p');why.textContent=choice[2];
   const chips=document.createElement('ul');for(const [text,tone] of outcomeChips(inc.term,a,b)){const li=document.createElement('li');li.className=tone;li.textContent=text;chips.appendChild(li)}
   const close=document.createElement('button');close.type='button';close.textContent='Got it';close.onclick=dismissOutcome;
   el.append(kicker,why,chips,close);document.body.appendChild(el);clearTimeout(showOutcome.timer);showOutcome.timer=setTimeout(dismissOutcome,8000)}
 function wrapIncidents(){const base=g.solveIncident;if(typeof base!=='function'||base.feelOutcome)return;
   const wrapped=function(id,...rest){const inc=typeof INCIDENTS==='undefined'?null:INCIDENTS.find(i=>i.id===state?.selectedIncident),choice=inc?.choices?.find(c=>c[0]===id),a=inc&&incidentSnapshot(inc.term);const out=base.call(this,id,...rest);if(choice)showOutcome(inc,choice,a,incidentSnapshot(inc.term));return out};
   wrapped.feelOutcome=true;g.solveIncident=wrapped}
 if(document.readyState==='complete')wrapIncidents();else g.addEventListener('load',wrapIncidents);
 g.gameFeelIncidentOutcomeChips=outcomeChips;
 document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b||b.disabled)return;haptic(8)},true);
 function decorateRun(){const r=state?.activeRun;if(!r)return;const host=document.querySelector('.gameplay-guidance');if(!host||host.querySelector('.feel-training'))return;const p=Math.max(0,Math.min(100,Number(r.progress||0)));const bar=document.createElement('div');bar.className='feel-training';bar.setAttribute('aria-label',`Training progress ${Math.round(p)}%`);bar.innerHTML=`<i style="width:${p}%"></i>`;host.appendChild(bar)}
 function observe(){
   if(!state?.started)return;const stage=g.campaignCurrentStage?.();if(stage&&lastStage&&stage.id!==lastStage){const messages={failure:['Something broke','The lab has its first real incident. Read the evidence before you react.'],firstModel:['MODEL SHIPPED','Your first model now exists as a real artifact with history and consequences.'],firstHire:['THE LAB IS GROWING','You can now turn a technical bottleneck into an organizational decision.'],tradeoff:['COMPANY INFLECTION POINT','The lab is becoming a company. Your next choice changes what it optimizes for.'],graduated:['EARLY GAME COMPLETE','The full frontier-model company simulator is now open.']};const m=messages[stage.id];if(m)milestone(m[0],m[1])}if(stage)lastStage=stage.id;
   const p=Number(state.activeRun?.progress??-1);if(p>=0&&p!==lastProgress){if(lastProgress>=0&&Math.floor(p/25)>Math.floor(lastProgress/25))toast('TRAINING RUN',`${Math.round(p)}% complete`);lastProgress=p}decorateRun()
 }
 const base=g.render;if(typeof base==='function')g.render=function(){const out=base();requestAnimationFrame(observe);return out};requestAnimationFrame(observe)
})();