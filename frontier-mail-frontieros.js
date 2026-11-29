// P5.3.1 — Native FrontierOS Mail with persistent linked-entity journeys
(function(){
  'use strict';
  const KEY='frontier.os.mail.v1';
  const SCHEMA=3;
  const FOLDERS=['inbox','needs-decision','unread','starred','archive'];
  // Search is presentation-only, scoped to the browser tab/session, not the mailbox or game save.
  const SEARCH_KEY='frontier.os.mail.search.v1';
  function readSearch(){try{return sessionStorage.getItem(SEARCH_KEY)||''}catch{return ''}}
  function persistSearch(){try{if(ui.query)sessionStorage.setItem(SEARCH_KEY,ui.query);else sessionStorage.removeItem(SEARCH_KEY)}catch{}}
  const ui={folder:'inbox',threadId:null,query:readSearch(),decisionBusy:false,decisionError:null};
  // Store one bounded, query-specific position per folder, never in the save.
  const SCROLL_KEY='frontier.os.mail.scroll.v1';
  function readScroll(){try{const raw=JSON.parse(sessionStorage.getItem(SCROLL_KEY)||'{}');return Object.fromEntries(FOLDERS.filter(f=>typeof raw?.[f]?.query==='string'&&Number.isFinite(raw[f].top)&&raw[f].top>=0).map(f=>[f,{query:raw[f].query,top:raw[f].top}]))}catch{return {}}}
  let scrollPositions=readScroll(),listScroll=null;
  function persistScroll(){try{sessionStorage.setItem(SCROLL_KEY,JSON.stringify(scrollPositions))}catch{}}
  function visibleList(el){return !!(el?.isConnected&&el.clientHeight>0&&el.getClientRects().length)}
  function rememberScroll(){const c=listScroll;if(!c||c.pending||!visibleList(c.el))return;const top=Math.max(0,c.el.scrollTop),previous=scrollPositions[c.folder];if(previous?.query!==c.query||previous.top!==top){scrollPositions[c.folder]={query:c.query,top};persistScroll()}}
  function disposeScroll(){rememberScroll();if(listScroll){listScroll.observer?.disconnect();listScroll.el.removeEventListener('scroll',listScroll.listener);listScroll=null}}
  function restoreScroll(c){
    if(listScroll!==c||!c.pending||!visibleList(c.el))return;
    const saved=scrollPositions[c.folder],wanted=saved?.query===c.query?saved.top:0;
    c.el.scrollTop=Math.min(wanted,Math.max(0,c.el.scrollHeight-c.el.clientHeight));
    c.pending=false;rememberScroll();
  }
  function bindScroll(el){
    if(!el)return;
    const c={el,folder:ui.folder,query:ui.query,pending:true,observer:null,listener:()=>{if(listScroll===c)rememberScroll()}};
    listScroll=c;el.addEventListener('scroll',c.listener,{passive:true});
    // Desktop rehosts the live app after render; mobile hides the list during
    // thread detail. A hidden list must never overwrite its saved offset.
    if(typeof ResizeObserver==='function'){c.observer=new ResizeObserver(()=>restoreScroll(c));c.observer.observe(el)}
    restoreScroll(c);
  }
  function clearScroll(){if(listScroll){listScroll.observer?.disconnect();listScroll.el.removeEventListener('scroll',listScroll.listener);listScroll=null}scrollPositions={};try{sessionStorage.removeItem(SCROLL_KEY)}catch{}}
  window.addEventListener?.('pagehide',rememberScroll);
  window.addEventListener?.('frontier:app-before-rehost',event=>{
    const c=listScroll;if(!c||!event.detail?.app?.contains(c.el))return;
    rememberScroll();c.pending=true;
  });
  window.addEventListener?.('frontier:app-after-rehost',event=>{
    const c=listScroll;if(c&&event.detail?.app?.contains(c.el))restoreScroll(c);
  });
  let replayStart=null;
  const now=()=>Date.now();
  const esc=v=>String(v??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const clone=value=>{try{return structuredClone(value)}catch(error){try{return JSON.parse(JSON.stringify(value))}catch(inner){return null}}};
  const seed=()=>({schemaVersion:SCHEMA,nextId:7,nextSequence:1,logicalClock:now(),threads:[
    {id:'m1',from:'Maya Chen',address:'maya@frontier.lab',role:'Distributed Systems Engineer',subject:'Run 1842: replayable batch signal',preview:'I would isolate the replayable batch before blaming the optimizer.',unread:true,starred:true,archived:false,updatedAt:now()-42*60000,messages:[{id:'msg-1',from:'Maya Chen',at:now()-42*60000,body:'I would isolate the replayable batch before blaming the optimizer. Check whether the NaN follows a specific input shard, then compare the profiler trace against the previous checkpoint.'}]},
    {id:'m2',from:'Priya Rao',address:'priya@frontier.lab',role:'Research Scientist',subject:'EvalBench holdout drift review',preview:'The coding slice moved, but the trusted temporal holdout is stable.',unread:true,starred:false,archived:false,updatedAt:now()-3*3600000,messages:[{id:'msg-2',from:'Priya Rao',at:now()-3*3600000,body:'The coding slice moved, but the trusted temporal holdout is stable. I recommend treating this as a capability change, not contamination, until Data Explorer provenance says otherwise.'}]},
    {id:'m3',from:'Elena Torres',address:'elena@frontier.lab',role:'VP Engineering',subject:'This week: reliability before throughput',preview:'Do not let the schedule turn an unresolved training incident into normal operating risk.',unread:false,starred:true,archived:false,updatedAt:now()-7*3600000,messages:[{id:'msg-3',from:'Elena Torres',at:now()-7*3600000,body:'Do not let the schedule turn an unresolved training incident into normal operating risk. Stabilize the run, document the failure mode, then recover throughput.'}]},
    {id:'m4',from:'Samir Patel',address:'samir@frontier.lab',role:'Data Engineer',subject:'Corpus provenance exception',preview:'One web shard has a cutoff label that does not match its ingest manifest.',unread:false,starred:false,archived:false,updatedAt:now()-26*3600000,messages:[{id:'msg-4',from:'Samir Patel',at:now()-26*3600000,body:'One web shard has a cutoff label that does not match its ingest manifest. I quarantined it from the next mixture candidate and left the provenance record attached in Data Explorer.'}]},
    {id:'m5',from:'Board Operations',address:'board@frontier.lab',role:'Executive Operations',subject:'Weekly operating review',preview:'Bring model quality, runway, hiring pressure, and the two largest execution risks.',unread:false,starred:false,archived:false,updatedAt:now()-2*86400000,messages:[{id:'msg-5',from:'Board Operations',at:now()-2*86400000,body:'Bring model quality, runway, hiring pressure, and the two largest execution risks. We want decisions and owners, not a status dump.'}]},
    {id:'m6',from:'Security Review',address:'security@frontier.lab',role:'Product Security',subject:'Release gate evidence request',preview:'Please attach the latest EvalBench and route-crawl evidence before sign-off.',unread:false,starred:false,archived:true,updatedAt:now()-4*86400000,messages:[{id:'msg-6',from:'Security Review',at:now()-4*86400000,body:'Please attach the latest EvalBench and route-crawl evidence before sign-off. The review needs reproducible evidence paths, not screenshots copied into chat.'}]}
  ]});
  function normalize(raw){
    if(!raw||!Array.isArray(raw.threads))return null;
    const threads=raw.threads.map((thread,index)=>{
      const messages=Array.isArray(thread.messages)?thread.messages.map((message,messageIndex)=>({id:String(message.id||`legacy-${index}-${messageIndex}`),from:String(message.from||thread.from||'Frontier Lab'),at:Number(message.at||thread.updatedAt||now()),body:String(message.body||'')})):[];
      return {...thread,id:String(thread.id||`m${index+1}`),from:String(thread.from||'Frontier Lab'),address:String(thread.address||'noreply@frontier.lab'),role:String(thread.role||'Company'),subject:String(thread.subject||'New message'),preview:String(thread.preview||messages.at(-1)?.body||''),unread:!!thread.unread,starred:!!thread.starred,archived:!!thread.archived,updatedAt:Number(thread.updatedAt||messages.at(-1)?.at||now()),requestKey:thread.requestKey?String(thread.requestKey):null,linkedEntity:thread.linkedEntity&&typeof thread.linkedEntity==='object'?clone(thread.linkedEntity):null,decisionRequest:thread.decisionRequest&&typeof thread.decisionRequest==='object'?clone(thread.decisionRequest):null,attachments:Array.isArray(thread.attachments)?clone(thread.attachments):[],messages};
    });
    const inferred=threads.reduce((max,thread)=>Math.max(max,Number(/^m(\d+)$/.exec(thread.id)?.[1]||0)+1),1);
    const latest=threads.reduce((value,thread)=>Math.max(value,Number(thread.updatedAt)||0,...thread.messages.map(message=>Number(message.at)||0)),0);
    return {schemaVersion:SCHEMA,nextId:Math.max(inferred,Number(raw.nextId)||1),nextSequence:Math.max(1,Number(raw.nextSequence)||1),logicalClock:Number(raw.logicalClock)||Math.max(now(),latest),threads};
  }
  function load(){try{const raw=JSON.parse(localStorage.getItem(KEY)||'null'),box=normalize(raw);if(box){if(raw.schemaVersion!==SCHEMA||raw.nextSequence==null||raw.logicalClock==null)save(box);return box}}catch{}const box=seed();save(box);return box}
  function save(box){localStorage.setItem(KEY,JSON.stringify(box));return box}
  function mailbox(){return load()}
  function exportMailbox(){return clone(mailbox())}
  function importMailbox(input){const box=normalize(clone(input));if(!box)return false;save(box);replayStart=clone(box);if(document.querySelector('[data-frontieros-native-app="mail"]'))render();return true}
  function findRequest(requestKey,box=mailbox()){if(!requestKey)return null;const thread=box.threads.find(t=>t.requestKey===String(requestKey));return thread?clone(thread):null}
  function nextLogicalStamp(box=mailbox()){return Math.max(Number(box.logicalClock)||0,...box.threads.map(thread=>Number(thread.updatedAt)||0),...box.threads.flatMap(thread=>thread.messages.map(message=>Number(message.at)||0)))+1}
  // A live projection of Finance availability, including archived requests.
  // Reading triage never advances the simulation or creates a second ledger.
  function needsDecision(thread){return !!decisionSummary(thread)}
  function folders(box=mailbox()){const inbox=box.threads.filter(t=>!t.archived),archive=box.threads.filter(t=>t.archived);return{inbox:inbox.length,'needs-decision':box.threads.filter(needsDecision).length,unread:inbox.filter(t=>t.unread).length,starred:box.threads.filter(t=>t.starred&&!t.archived).length,archive:archive.length}}
  function visible(box=mailbox()){let rows=box.threads.filter(t=>ui.folder==='needs-decision'?needsDecision(t):ui.folder==='archive'?t.archived:!t.archived);if(ui.folder==='unread')rows=rows.filter(t=>t.unread);if(ui.folder==='starred')rows=rows.filter(t=>t.starred);if(ui.query){const q=ui.query.toLowerCase();rows=rows.filter(t=>[t.from,t.address,t.role,t.subject,t.preview,...t.messages.map(m=>m.body)].join(' ').toLowerCase().includes(q))}return rows.sort((a,b)=>b.updatedAt-a.updatedAt)}
  function selected(box=mailbox()){return box.threads.find(t=>t.id===ui.threadId)||null}
  function relative(ts){const d=Math.max(0,now()-Number(ts||0));if(d<3600000)return`${Math.max(1,Math.round(d/60000))}m`;if(d<86400000)return`${Math.round(d/3600000)}h`;return`${Math.round(d/86400000)}d`}
  function sidebar(box){const f=folders(box);return `<aside class="fm-sidebar"><div class="fm-brand"><span>FRONTIER</span><b>MAIL</b></div>${[['inbox','Inbox',f.unread],['needs-decision','Needs decision',f['needs-decision']],['unread','Unread',f.unread],['starred','Starred',f.starred],['archive','Archive',f.archive]].map(([id,label,count])=>`<button type="button" data-fm-folder="${id}" class="${ui.folder===id?'is-active':''}" ${ui.folder===id?'aria-current="page"':''}><span>${label}</span><b>${count||''}</b></button>`).join('')}</aside>`}
  function listRows(rows){return rows.length?rows.map(t=>`<button type="button" class="fm-row ${t.unread?'is-unread':''} ${ui.threadId===t.id?'is-active':''}" data-fm-thread="${t.id}"><span class="fm-star">${t.starred?'★':'☆'}</span><div><strong>${esc(t.from)}</strong><small>${esc(t.role)}</small><b>${esc(t.subject)}</b><p>${esc(t.preview)}</p>${rowDecision(t)}</div><time>${relative(t.updatedAt)}</time></button>`).join(''):'<div class="fm-empty" role="status">'+(ui.folder==='needs-decision'?(ui.query?'No actionable requests match this search.':'No Finance requests need a decision. Completed and unavailable requests remain in their original folders.'):'No messages in this folder.')+'</div>'}
  function list(box){const rows=visible(box);return `<section class="fm-list"><header><div><span>${ui.folder==='needs-decision'?'NEEDS DECISION':ui.folder.toUpperCase()}</span><b>${rows.length} conversations</b></div>${ui.folder==='needs-decision'?'<p class="fm-triage-help">Actionable Finance requests, including archived conversations.</p>':''}<input aria-label="Search mail" data-fm-search placeholder="Search mail" value="${esc(ui.query)}"></header><div class="fm-rows">${listRows(rows)}</div></section>`}
  function updateSearch(input,app){if(ui.query===input.value)return;disposeScroll();ui.query=input.value;persistSearch();scrollPositions[ui.folder]={query:ui.query,top:0};persistScroll();const box=mailbox(),rows=visible(box);const count=app.querySelector('.fm-list>header b'),results=app.querySelector('.fm-rows');if(count)count.textContent=rows.length+' conversations';if(results){results.innerHTML=listRows(rows);bindScroll(results)}}
  function linkedStatus(ref,box=mailbox()){
    const thread=typeof ref==='string'?box.threads.find(t=>t.id===ref):ref;
    const link=thread?.linkedEntity;
    if(link?.type==='initiative'){const current=decisionStatus(thread);return {available:!!current.entityAvailable,reason:current.entityAvailable?null:current.reason,threadId:thread.id,link:clone(link)}}
    if(!thread||link?.type!=='incident'||!link.incidentId)return{available:false,reason:'missing-link',threadId:thread?.id||null};
    let s={};try{s=typeof state!=='undefined'?state:{}}catch(error){}
    const run=s.activeRun;
    if(!run)return{available:false,reason:'run-ended',threadId:thread.id,link:clone(link)};
    if(String(run.name||'')!==String(link.runName||''))return{available:false,reason:'run-changed',threadId:thread.id,link:clone(link)};
    if(String(run.incident||'')!==String(link.incidentId))return{available:false,reason:'incident-changed',threadId:thread.id,link:clone(link)};
    try{if(typeof INCIDENTS!=='undefined'&&!INCIDENTS.some(item=>item.id===link.incidentId))return{available:false,reason:'incident-missing',threadId:thread.id,link:clone(link)}}catch(error){}
    const records=s.organization?.incidents||[];
    const record=link.incidentRecordId?records.find(item=>item.id===link.incidentRecordId):records.find(item=>item.incidentType===link.incidentId&&item.status==='open');
    if(!record)return{available:false,reason:'record-missing',threadId:thread.id,link:clone(link)};
    if(record.status!=='open')return{available:false,reason:'incident-resolved',threadId:thread.id,link:clone(link)};
    return{available:true,reason:null,threadId:thread.id,link:clone(link),recordId:record.id};
  }
  const staleText=reason=>({['run-ended']:'The originating run has ended. This advice remains in Mail as history.',['run-changed']:'A different run is now active. This advice remains attached to its original run.',['incident-changed']:'The originating incident is no longer active.',['incident-missing']:'The originating incident definition is no longer available.',['record-missing']:'The originating incident record is no longer available.',['incident-resolved']:'The originating incident has been resolved.'}[reason]||'The originating incident is no longer available.');
  function linkedCard(thread,box){if(!thread.linkedEntity)return'';if(thread.linkedEntity.type==='initiative'){const status=linkedStatus(thread,box);return '<aside class="fm-linked" data-fm-linked-status="'+(status.available?'live':'stale')+'"><div><span>FINANCE · INITIATIVE</span><strong>'+esc(thread.linkedEntity.initiativeId)+'</strong><small>Review the owning initiative, then return to this request.</small></div><button type="button" data-fm-open-linked="'+esc(thread.id)+'" '+(status.available?'':'disabled')+'>'+(status.available?'Open Finance':'Initiative unavailable')+'</button></aside>'}const status=linkedStatus(thread,box),link=thread.linkedEntity;return `<aside class="fm-linked ${status.available?'is-live':'is-stale'}" data-fm-linked-status="${status.available?'live':'stale'}"><div><span>${status.available?'LIVE INCIDENT':'INCIDENT HISTORY'}</span><strong>${esc(link.runName||'Training run')} · ${esc(link.incidentId)}</strong><small>${status.available?'Return to the exact Run Monitor context that requested this advice.':esc(staleText(status.reason))}</small></div><button type="button" data-fm-open-linked="${esc(thread.id)}" ${status.available?'':`disabled aria-disabled="true"`}>${status.available?'Open Run':'Run unavailable'}</button></aside>`}
  function decisionStatus(thread){
    if(thread?.decisionRequest?.type!=='finance.funding-gate')return {available:false,reason:'unsupported-request',request:null,delegates:[]};
    return typeof fundingMailStatus==='function'?fundingMailStatus(thread.decisionRequest.id):{available:false,reason:'owner-unavailable',request:null,delegates:[]};
  }
  function decisionSummary(thread){
    const current=decisionStatus(thread),request=current.request;
    if(!current.available||!['pending','delegated'].includes(request?.status))return null;
    if(request.status==='pending')return {status:'pending',label:'Awaiting your decision',reviewer:null};
    const reviewer=(current.delegates||[]).find(person=>person.id===request.delegateId);
    return {status:'delegated',label:'Delegated review',reviewer:{id:request.delegateId||null,name:reviewer?(reviewer.name||reviewer.id):null,available:!!reviewer}};
  }
  function rowDecision(thread){
    const summary=ui.folder==='needs-decision'?decisionSummary(thread):null;if(!summary)return '';
    const reviewer=summary.reviewer;
    return '<span class="fm-row-decision" data-fm-row-status="'+summary.status+'"><span class="fm-row-decision-label">'+summary.label+'</span>'+
      (reviewer?'<span class="fm-row-reviewer" data-fm-reviewer-status="'+(reviewer.available?'available':'unavailable')+'" data-fm-reviewer-id="'+esc(reviewer.id)+'">'+(reviewer.available?'Reviewer: '+esc(reviewer.name):'Reviewer unavailable')+'</span>':'')+'</span>';
  }
  function syncDecision(request){
    const box=mailbox(),key='decision:'+request.id;
    let thread=box.threads.find(t=>t.requestKey===key),changed=false;
    if(!thread){thread={id:'m'+box.nextId++,from:'Investment Committee',address:'committee@frontier.lab',role:'Finance',subject:request.initiativeName+' · Funding gate '+(request.expectedStage+1),preview:'',unread:false,starred:false,archived:false,updatedAt:request.createdAt,requestKey:key,linkedEntity:{type:'initiative',initiativeId:request.initiativeId,originApp:'finance'},decisionRequest:{type:request.type,id:request.id},messages:[]};box.threads.unshift(thread);changed=true}
    for(const entry of request.audit){
      if(entry.action==='attach-evidence'&&entry.evidence){
        const ref={type:entry.evidence.type,id:entry.evidence.id,requestId:request.id};
        thread.attachments ||= [];
        if(!thread.attachments.some(a=>a.type===ref.type&&a.id===ref.id&&a.requestId===ref.requestId)){thread.attachments.push(ref);changed=true}
      }
      if(entry.action==='follow-up'&&entry.followUp){
        const f=entry.followUp,id='decision:'+request.id+':'+entry.revision;
        for(const message of [{id,from:'You',at:entry.at,body:f.question},{id:id+':response',from:f.reviewerName,at:entry.at,body:f.response}]){
          if(thread.messages.some(m=>m.id===message.id))continue;
          thread.messages.push(message);thread.preview=message.body;thread.updatedAt=Math.max(thread.updatedAt,entry.at);box.logicalClock=Math.max(box.logicalClock,entry.at);changed=true;
        }
        continue;
      }
      const id='decision:'+request.id+':'+entry.revision;if(thread.messages.some(m=>m.id===id))continue;
      const amount='$'+request.amountM.toFixed(2)+'M';
      const body=entry.action==='requested'?'Review '+amount+' for funding gate '+(request.expectedStage+1)+' of '+request.initiativeName+'. Approve funds this tranche; reject declines only this request; delegate assigns a reviewer without spending.':
        entry.action==='attach-evidence'?'Saved a Finance evidence snapshot for this request. Its original assumptions and estimates remain readable in Artifacts. No funds moved.':
        entry.action==='approve'?'Approved '+amount+'. Finance funded exactly one tranche.':
        entry.action==='reject'?'Rejected this funding request. No money was spent and the initiative was not stopped.':
        'Delegated review to '+(entry.delegateName||entry.delegateId)+'. No money was spent. The founder retains final approve/reject authority.';
      thread.messages.push({id,from:entry.action==='requested'?'Investment Committee':'You',at:entry.at,body});
      thread.preview=body;thread.updatedAt=Math.max(thread.updatedAt,entry.at);box.logicalClock=Math.max(box.logicalClock,entry.at);changed=true;
    }
    if(changed)save(box);
    return {ok:true,threadId:thread.id};
  }
  function decisionCard(thread){
    if(!thread.decisionRequest)return '';
    const current=decisionStatus(thread),r=current.request;
    if(!r)return '<aside class="fm-decision" data-fm-decision-status="unavailable"><h3>Decision unavailable</h3><p>The original Finance request is missing or unsupported. Historical messages are preserved.</p></aside>';
    const disabled=!current.available||ui.decisionBusy,attr=disabled?'disabled':'',why={'initiative-changed':'The initiative or funding gate changed. Open Finance and request a fresh review.','initiative-missing':'The original initiative no longer exists.','already-decided':'This decision is recorded. It cannot be applied twice.'};
    const button=(action,label,extra='')=>'<button type="button" data-fm-decision="'+action+'" data-request-revision="'+r.revision+'" '+extra+'>'+label+'</button>';
    return '<aside class="fm-decision" data-fm-decision-status="'+esc(r.status)+'"><header><span>FUNDING DECISION · '+esc(r.initiativeId)+'</span><h3>$'+r.amountM.toFixed(2)+'M · Gate '+(r.expectedStage+1)+'</h3><p role="status" tabindex="-1" data-fm-decision-result>'+esc(r.status.toUpperCase())+' · revision '+r.revision+(r.delegateId?' · Reviewer: '+esc(current.delegates.find(e=>e.id===r.delegateId)?.name||r.delegateId):'')+'</p></header><p>Approve funds one tranche. Reject declines this request only. Delegate requests review; no funds move.</p>'+
      (why[current.reason]?'<p class="fm-decision-notice">'+why[current.reason]+'</p>':'')+
      (current.available&&!current.canApprove?'<p class="fm-decision-notice">Insufficient portfolio cash to approve. Reject and delegate remain available.</p>':'')+
      (ui.decisionError?'<p role="alert" class="fm-decision-notice">'+esc(ui.decisionError)+'</p>':'')+
      '<div class="fm-decision-actions">'+button('approve','Approve $'+r.amountM.toFixed(2)+'M',disabled||!current.canApprove?'disabled':'')+button('reject','Reject request',attr)+'</div>'+
      '<label class="fm-decision-delegate">Committee reviewer<select aria-label="Committee reviewer" data-fm-delegate '+attr+'><option value="">Choose a reviewer</option>'+current.delegates.map(e=>'<option value="'+esc(e.id)+'" '+(e.id===r.delegateId?'disabled':'')+'>'+esc(e.name)+'</option>').join('')+'</select></label>'+
      button('delegate','Delegate review',attr)+'<div class="fm-follow-up">'+button('follow-up','Ask follow-up',disabled||!current.canFollowUp?'disabled':'')+'<p data-fm-follow-up-status role="status">'+(current.followUpRecorded?'Explanation recorded below.':!current.followUpReviewerId?'No eligible reviewer. Assign a current committee member to request an explanation.':'Ask for one committee explanation of the funding rationale and risks. No funds move.')+'</p></div><div class="fm-follow-up">'+button('attach-evidence','Attach evidence',disabled||!current.canAttachEvidence?'disabled':'')+'<p data-fm-evidence-status role="status">'+(current.evidenceRecorded?'Snapshot attached below. It keeps the original assumptions and estimates.':'Save one Finance snapshot of this funding gate. No funds move.')+'</p></div></aside>';
  }
  function attachmentCard(thread){
    return (thread.attachments||[]).map(ref=>{
      const record=ref.type==='finance.funding-evidence'&&ref.requestId===thread.decisionRequest?.id?window.fundingEvidenceSnapshot?.(ref.requestId,ref.id):null;
      return '<aside class="fm-linked fm-attachment" data-fm-attachment="'+esc(ref.id)+'"><div><span>SAVED FINANCE EVIDENCE</span><strong>'+esc(record?.initiative.name||'Snapshot unavailable')+'</strong><small>'+(record?'Day '+record.capturedDay+' · request revision '+record.requestRevision+' · read only':'The original Finance record is missing. This attachment cannot be reconstructed from live data.')+'</small></div><button type="button" data-fm-open-evidence="'+esc(ref.id)+'" '+(record?'':'disabled')+'>'+(record?'Open snapshot':'Snapshot unavailable')+'</button></aside>';
    }).join('');
  }
  async function openEvidence(id){
    const thread=selected(),ref=thread?.attachments?.find(a=>a.id===id&&a.type==='finance.funding-evidence'&&a.requestId===thread.decisionRequest?.id);
    if(!ref||!window.fundingEvidenceSnapshot?.(ref.requestId,ref.id))return {ok:false,status:'evidence-unavailable'};
    const detail=['finance-evidence',ref.requestId,ref.id,'return',thread.id,'from',ui.folder].map(encodeURIComponent).join('/');
    const result=await window.frontierOsNavigate?.('artifacts',{detail,source:'mail-evidence-link'});
    window.frontierEmitEvent?.('mail.evidence.opened',{threadId:thread.id,requestId:ref.requestId,evidenceId:ref.id,ok:!!result?.ok},{source:'frontier-mail'});
    return result||{ok:false,status:'navigation-unavailable'};
  }
  async function respondDecision(action,expectedRevision,delegateId){
    if(ui.decisionBusy)return {ok:false,status:'busy'};
    const threadId=ui.threadId;ui.decisionBusy=true;ui.decisionError=null;render();
    let result;
    try{result=await window.frontierDispatchCommand('mail.decision.respond',{threadId,action,expectedRevision,delegateId},{source:'frontier-mail'});
      if(!result?.ok)ui.decisionError='Decision not applied: '+(result?.status||'unknown error')+'.';
      else if(!result.mailSynced)ui.decisionError='Finance saved the decision. Reopen this thread to retry syncing its history.';
    }catch(error){ui.decisionError='Decision not confirmed: '+String(error?.message||error);result={ok:false,status:'failed'}}
    finally{ui.decisionBusy=false;if(document.querySelector('[data-frontieros-native-app="mail"]')){render();document.querySelector('[data-fm-decision-result]')?.focus()}}
    return result;
  }
  function detail(box){const t=selected(box);if(!t)return `<section class="fm-detail fm-detail-empty"><div><span>NO THREAD SELECTED</span><h2>Choose a conversation.</h2><p>Mail keeps company communication separate from the execution surfaces where you train, evaluate, and debug models.</p></div></section>`;return `<section class="fm-detail"><header><div><button type="button" data-fm-back aria-label="Back to message list">←</button><div><span>${esc(t.from)} · ${esc(t.role)}</span><h2>${esc(t.subject)}</h2><small>${esc(t.address)}</small></div></div><div><button type="button" data-fm-star="${t.id}" title="Star">${t.starred?'★':'☆'}</button><button type="button" data-fm-archive="${t.id}">${t.archived?'Move to inbox':'Archive'}</button></div></header>${linkedCard(t,box)}${decisionCard(t)}${attachmentCard(t)}<div class="fm-thread">${t.messages.map(m=>`<article class="${m.from==='You'?'is-me':''}"><div><b>${esc(m.from)}</b><time>${new Date(m.at).toLocaleString()}</time></div><p>${esc(m.body)}</p></article>`).join('')}</div><form data-fm-reply><label>Reply to ${esc(t.from)}</label><textarea name="body" rows="4" placeholder="Write a concise reply…" required></textarea><div><small>Replies are stored in the simulator mailbox and become part of the thread history.</small><button type="submit">Send reply</button></div></form></section>`}
  function render(){const app=document.getElementById('app');if(!app)return false;disposeScroll();let box=mailbox();const selectedThread=selected(box);if(selectedThread?.decisionRequest){const current=decisionStatus(selectedThread);if(current.request){try{syncDecision(current.request);box=mailbox()}catch(error){ui.decisionError='Finance history is safe. Mail sync failed: '+String(error?.message||error)}}}if(ui.threadId&&!box.threads.some(t=>t.id===ui.threadId))ui.threadId=null;app.innerHTML=`<main class="frontier-mail" data-frontieros-native-app="mail">${sidebar(box)}${list(box)}${detail(box)}</main>`;bindScroll(app.querySelector('.fm-rows'));app.querySelector('.frontier-mail')?.addEventListener('click',click);app.querySelector('[data-fm-search]')?.addEventListener('input',e=>updateSearch(e.target,app));app.querySelector('[data-fm-reply]')?.addEventListener('submit',reply);window.frontierEmitEvent?.('mail.rendered',{folder:ui.folder,threadId:ui.threadId,counts:folders(box)},{source:'frontier-mail'});return true}
  function openThread(id,via='ui'){const box=mailbox(),t=box.threads.find(x=>x.id===id);if(!t)return false;t.unread=false;ui.threadId=id;ui.decisionError=null;save(box);render();window.frontierEmitEvent?.('mail.thread.opened',{threadId:id,subject:t.subject,via},{source:'frontier-mail'});return true}
  function setFolder(folder){if(!FOLDERS.includes(folder))return false;ui.folder=folder;ui.threadId=null;render();window.frontierEmitEvent?.('mail.folder.changed',{folder},{source:'frontier-mail'});return true}
  function navigateFolder(folder){if(!setFolder(folder))return false;return window.frontierOsNavigate?.('mail',{detail:folder,source:'mail-folder'})||true}
  function navigateThread(id){const detail='thread/'+encodeURIComponent(id)+'/from/'+ui.folder;return window.frontierOsNavigate?.('mail',{detail,source:'mail-list'})||openThread(id)}
  function toggleStar(id){const box=mailbox(),t=box.threads.find(x=>x.id===id);if(!t)return false;t.starred=!t.starred;save(box);render();window.frontierEmitEvent?.('mail.thread.starred',{threadId:id,starred:t.starred},{source:'frontier-mail'});return true}
  function toggleArchive(id){const box=mailbox(),t=box.threads.find(x=>x.id===id);if(!t)return false;t.archived=!t.archived;if(t.archived&&ui.folder!=='archive')ui.threadId=null;save(box);render();window.frontierEmitEvent?.('mail.thread.archived',{threadId:id,archived:t.archived},{source:'frontier-mail'});return true}
  function sendReply(id,body){body=String(body||'').trim();if(!body)return false;const box=mailbox(),t=box.threads.find(x=>x.id===id);if(!t)return false;const msg={id:`reply-${box.nextSequence++}`,from:'You',at:now(),body};box.logicalClock=Math.max(box.logicalClock||0,msg.at);t.messages.push(msg);t.preview=body;t.updatedAt=msg.at;t.unread=false;save(box);render();window.frontierEmitEvent?.('mail.reply.sent',{threadId:id,messageId:msg.id,length:body.length},{source:'frontier-mail'});return true}
  function receive(input={}){
    const box=mailbox(),requestKey=input.requestKey?String(input.requestKey):null;
    const prior=findRequest(requestKey,box);if(prior)return{ok:true,status:'duplicate',duplicate:true,threadId:prior.id,messageId:prior.messages.at(-1)?.id||null};
    const id=input.threadId&&box.threads.some(t=>t.id===input.threadId)?String(input.threadId):`m${box.nextId++}`;
    let t=box.threads.find(x=>x.id===id);
    if(!t){t={id,from:String(input.from||'Frontier Lab'),address:String(input.address||'noreply@frontier.lab'),role:String(input.role||'Company'),subject:String(input.subject||'New message'),preview:'',unread:true,starred:false,archived:false,updatedAt:now(),requestKey,linkedEntity:input.linkedEntity?clone(input.linkedEntity):null,messages:[]};box.threads.unshift(t)}
    const messageId=String(input.messageId||`msg-${box.nextSequence++}`),duplicate=t.messages.find(message=>message.id===messageId);
    if(duplicate)return{ok:true,status:'duplicate',duplicate:true,threadId:t.id,messageId:duplicate.id};
    const msg={id:messageId,from:String(input.from||t.from),at:Number.isFinite(Number(input.at))?Number(input.at):now(),body:String(input.body||'')};
    box.logicalClock=Math.max(box.logicalClock||0,msg.at);
    if(requestKey)t.requestKey=requestKey;if(input.linkedEntity)t.linkedEntity=clone(input.linkedEntity);
    t.messages.push(msg);t.preview=msg.body;t.updatedAt=msg.at;t.unread=input.unread!==false;t.archived=false;save(box);
    window.frontierEmitEvent?.('mail.received',{threadId:t.id,from:t.from,subject:t.subject,requestKey,linkedEntity:t.linkedEntity||null},{source:'frontier-mail'});
    if(input.notify!==false)window.frontierOsNotify?.({appId:'mail',title:t.from,body:t.subject,deepLink:`frontieros://mail/thread/${t.id}`});if(document.querySelector('[data-frontieros-native-app="mail"]'))render();return{ok:true,status:'received',duplicate:false,threadId:t.id,messageId:msg.id}
  }
  async function openLinked(id){const box=mailbox(),thread=box.threads.find(t=>t.id===id),status=linkedStatus(thread,box);if(!status.available){window.frontierEmitEvent?.('mail.advice.link.unavailable',{threadId:id,reason:status.reason},{source:'frontier-mail',severity:'warn'});return{ok:false,status:'unavailable',reason:status.reason}}const link=thread.linkedEntity;if(link.type==='initiative'){const result=await window.frontierOsNavigate?.('finance',{detail:['initiative',link.initiativeId,'return',thread.id,'from',ui.folder].map(encodeURIComponent).join('/'),source:'mail-decision-link'});window.frontierEmitEvent?.('mail.decision.link.opened',{threadId:thread.id,initiativeId:link.initiativeId,ok:!!result?.ok},{source:'frontier-mail'});return result}const detail=[link.incidentId,link.view||'overview','return',thread.id,'from',ui.folder].map(encodeURIComponent).join('/');const result=await window.frontierOsNavigate?.('training',{detail,source:'mail-linked-incident',payload:{incidentId:link.incidentId,view:link.view||'overview',returnThreadId:thread.id,returnFolder:ui.folder}});window.frontierEmitEvent?.('mail.advice.link.opened',{threadId:thread.id,incidentId:link.incidentId,incidentRecordId:link.incidentRecordId,runName:link.runName,view:link.view||'overview',result:{ok:!!result?.ok,status:result?.status||null}},{source:'frontier-mail',severity:result?.ok?'info':'error'});return result||{ok:false,status:'navigation-unavailable'}}
  function click(e){rememberScroll();const evidence=e.target.closest('[data-fm-open-evidence]');if(evidence)return openEvidence(evidence.dataset.fmOpenEvidence);const decision=e.target.closest('[data-fm-decision]');if(decision)return respondDecision(decision.dataset.fmDecision,Number(decision.dataset.requestRevision),document.querySelector('[data-fm-delegate]')?.value||null);const linked=e.target.closest('[data-fm-open-linked]');if(linked)return openLinked(linked.dataset.fmOpenLinked);const folder=e.target.closest('[data-fm-folder]');if(folder)return navigateFolder(folder.dataset.fmFolder);const row=e.target.closest('[data-fm-thread]');if(row)return navigateThread(row.dataset.fmThread);const star=e.target.closest('[data-fm-star]');if(star)return toggleStar(star.dataset.fmStar);const archive=e.target.closest('[data-fm-archive]');if(archive)return toggleArchive(archive.dataset.fmArchive);if(e.target.closest('[data-fm-back]'))return navigateFolder(ui.folder)}
  function reply(e){e.preventDefault();const body=new FormData(e.currentTarget).get('body');if(sendReply(ui.threadId,body))e.currentTarget.reset()}
  function parseDetail(detail){let bits;try{bits=String(detail||'').split('/').filter(Boolean).map(decodeURIComponent)}catch{return{}}if(bits[0]==='thread')return{threadId:bits[1]||null,...(bits[2]==='from'&&FOLDERS.includes(bits[3])?{folder:bits[3]}:{})};if(FOLDERS.includes(bits[0]))return{folder:bits[0]};return{}}
  function open(options={}){const detail=typeof options==='string'?options:options.detail;const parsed=parseDetail(detail);ui.folder=options.folder||parsed.folder||ui.folder;ui.threadId=options.threadId||parsed.threadId||null;render();if(ui.threadId)openThread(ui.threadId,'deep-link');window.frontierEmitEvent?.('mail.opened',{folder:ui.folder,threadId:ui.threadId,detail:detail||null,counts:folders()},{source:'frontier-mail'});return{ok:true,status:'opened',appId:'mail',folder:ui.folder,threadId:ui.threadId}}
  function snapshot(){const box=mailbox();return{schemaVersion:SCHEMA,folder:ui.folder,threadId:ui.threadId,query:ui.query,counts:folders(box),visibleThreadIds:visible(box).map(t=>t.id),threads:box.threads.map(t=>({id:t.id,from:t.from,role:t.role,subject:t.subject,unread:t.unread,starred:t.starred,archived:t.archived,messageCount:t.messages.length,messageIds:t.messages.map(message=>message.id),updatedAt:t.updatedAt,requestKey:t.requestKey||null,decisionRequest:clone(t.decisionRequest),attachments:clone(t.attachments||[]),decision:t.decisionRequest?decisionStatus(t):null,decisionSummary:decisionSummary(t),linkedEntity:clone(t.linkedEntity),linkedStatus:t.linkedEntity?linkedStatus(t,box):null}))}}
  replayStart=exportMailbox();
  window.frontierMailOpenEvidence=openEvidence;window.frontierMailSyncDecision=syncDecision;window.frontierMailDecisionRespond=respondDecision;window.frontierMailOpen=open;window.frontierMailSnapshot=snapshot;window.frontierMailOpenThread=openThread;window.frontierMailFolder=setFolder;window.frontierMailReply=sendReply;window.frontierMailReceive=receive;window.frontierMailExport=exportMailbox;window.frontierMailImport=importMailbox;window.frontierMailReplaySnapshot=()=>({schemaVersion:SCHEMA,storageKey:KEY,start:clone(replayStart),current:exportMailbox()});window.frontierMailFindRequest=findRequest;window.frontierMailNextLogicalStamp=nextLogicalStamp;window.frontierMailLinkedIncidentStatus=linkedStatus;window.frontierMailLinkedIncidentAvailable=id=>linkedStatus(id).available;window.frontierMailOpenLinked=openLinked;window.frontierMailReset=()=>{localStorage.removeItem(KEY);ui.folder='inbox';ui.threadId=null;ui.query='';persistSearch();clearScroll();const box=mailbox();replayStart=clone(box);return box};
  window.frontierEmitEvent?.('mail.ready',{schemaVersion:SCHEMA},{source:'frontier-mail'});
})();
