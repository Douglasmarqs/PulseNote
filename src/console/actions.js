/* =====================================================================
   PulseNote · Console · actions.js
   Despacho de ações, cliques, teclado, gestos (deslizar, arrastar para
   fechar, quadro, ordem dos planos), paleta de comandos e avisos.
   ===================================================================== */
function act(a,id,el){const fn=ACTS[a];if(fn){try{const r=fn(id,el);if(r&&typeof r.catch==="function")r.catch(e=>toast(errText(e),"","alert"))}catch(e){console.error(e);toast(errText(e),"","alert")}return}
 if(a.startsWith("go:")){go(a.slice(3));return}console.warn("ação desconhecida",a)}
function finishTask(key){const t=key&&$(`.task[data-k="${CSS.escape(key)}"]`);if(!t)return;t.classList.add("done");setTimeout(()=>{t.animate([{height:t.offsetHeight+"px",paddingTop:"12px",paddingBottom:"12px"},{height:"0px",paddingTop:"0px",paddingBottom:"0px"}],{duration:300,easing:"cubic-bezier(.2,.8,.2,1)"}).onfinish=()=>{t.remove();const n=$$("#tasks .task").length;const c=$("#tcount");if(c)c.textContent=plural(n,"pendente","pendentes");if(!n&&$("#tasks"))$("#tasks").innerHTML=`<div class="empty pop">${ic("check-circle")}Tudo em dia por agora.</div>`}},300)}

/* ---------- avisos (sino) ---------- */
const READ_KEY="pn-console-read";
const readSet=()=>{try{return new Set(JSON.parse(localStorage.getItem(READ_KEY))||[])}catch(e){return new Set()}};
function alertsList(){const A=[],al=PREFS.alerts;
 if(al.appr&&ME.isOwner)APPR.forEach(a=>A.push({k:"ap:"+a.id,i:"key",c:"warn",t:`Pedido de ${firstName(teamBy(a.requestedByEmail)?.name)||(a.requestedByEmail||"").split("@")[0]||"alguém"}`,s:apprText(a),g:"equipe"}));
 if(al.fail)SVCS.filter(s=>s.st!=="ok").forEach(s=>A.push({k:"sv:"+s.id+":"+s.st+":"+s.m,i:"alert",c:s.st==="ba"?"bad":"warn",t:s.n,s:s.m,g:"pulsinho"}));
 if(al.late)overdue().slice(0,5).forEach(c=>A.push({k:"od:"+c.id,i:"receipt",c:"bad",t:`Cobrança de ${who(c).name} vencida`,s:`${brl(c.cents)} · venceu ${ago(-c.due)}`,g:"cobrancas"}));
 if(al.trial)trialSoon().slice(0,5).forEach(p=>A.push({k:"tr:"+p.uid+":"+p.validUntil,i:"hourglass",c:"info",t:`Teste de ${p.name}`,s:p.left<=0?"acaba hoje":`acaba em ${plural(p.left,"dia","dias")}`,g:"acessos"}));
 return A}
function drawBellDot(){const b=$("#bell");if(!b)return;const R=readSet(),n=alertsList().filter(a=>!R.has(a.k)).length;let d=$(".dot",b);if(n&&!d){d=document.createElement("span");d.className="dot";b.append(d)}else if(!n&&d)d.remove();b.setAttribute("aria-label",n?`Avisos (${n} novos)`:"Avisos")}
$("#bell").onclick=e=>{e.stopPropagation();const R=readSet(),L=alertsList();popAt($("#bell"),`<div class="row" style="padding:8px 8px 6px"><b>Avisos</b><span class="sp"></span>${L.length?`<button class="btn sm g" type="button" data-act="readall">Marcar como lidos</button>`:""}</div>`+(L.map(x=>`<button type="button" class="task" style="width:100%;text-align:left;opacity:${R.has(x.k)?.6:1}" data-go="${x.g}"><span class="ico" style="background:var(--${x.c}-soft);color:var(--${x.c})">${ic(x.i)}</span><div style="flex:1;min-width:0"><b>${esc(x.t)}</b><small>${esc(x.s)}</small></div>${R.has(x.k)?"":`<span class="sdot ba" style="color:var(--bad)"></span>`}</button>`).join("")||`<div class="empty" style="padding:18px 8px">${ic("check-circle")}Nenhum aviso agora.</div>`)+`<div class="row" style="padding:6px 8px 2px"><button class="btn sm g" type="button" data-go="ajustes">${ic("gear")}Escolher avisos</button></div>`)};
ACTS.readall=()=>{const R=readSet();alertsList().forEach(a=>R.add(a.k));try{localStorage.setItem(READ_KEY,JSON.stringify([...R].slice(-300)))}catch(e){}$("#popv").classList.remove("on");drawBellDot()};
$("#wsBtn").onclick=e=>{e.stopPropagation();popAt($("#wsBtn"),`<button type="button" class="opt2 ${PREVIEW?"":"on"}" ${PREVIEW?"disabled":""}><span class="row"><span class="sdot ok"></span>Produção · dados reais</span>${PREVIEW?"":ic("check")}</button>${PREVIEW?`<button type="button" class="opt2 on"><span class="row"><span class="sdot wa" style="color:var(--warn)"></span>Prévia · dados fictícios</span>${ic("check")}</button>`:""}<a class="opt2" href="/app"><span class="row">${ic("external")}Abrir meu PulseNote</span>${ic("arrow-right")}</a>`)};
$("#reload")&&($("#reload").onclick=async e=>{const b=e.currentTarget;b.classList.add("spinning");b.disabled=true;try{await loadAll();await liveTick(true);refresh();toast("Dados atualizados","","repeat")}catch(err){toast(errText(err),"","alert")}finally{b.classList.remove("spinning");b.disabled=false}});

/* ---------- paleta ---------- */
function palRender(){const q=$("#pin").value.trim().toLowerCase();const items=[...PAGES.map(p=>({g:"Ir para",l:p.n,ic:p.ic,s:`G ${p.k.toUpperCase()}`,run:()=>go(p.id)})),
 ...[["Nova cobrança","receipt",()=>act("charge"),"charges.manage"],["Dar teste grátis","gift",()=>act("easy-trial"),"users.access"],["Novo plano","layers",()=>{go("planos");setTimeout(()=>act("newplan"),450)},"plans.manage"],["Planos prontos para lançar","sparkle",()=>act("vt-starter"),"plans.manage"],["Testar pesquisa do Pulsinho","globe",()=>act("searchtest"),"config.manage"],["Atualizar dados","repeat",()=>$("#reload")?.click(),"view"],["Alternar tema","sun",()=>toggleTheme(),"view"],["Atalhos de teclado","command",()=>act("keys"),"view"],[PREFS.simple?"Voltar ao painel completo":"Ligar modo simples","sparkle",()=>act("mode-toggle"),"view"],["Ver quem está online","pulse",()=>go("aovivo"),"view"],["Sair do painel","logout",()=>act("signout"),"view"]].filter(x=>can(x[3])).map(([l,i,run])=>({g:"Ações",l,ic:i,s:"",run})),
 ...people.map(p=>({g:"Pessoas",l:p.name,ic:"user",s:p.email,run:()=>{if(S.route!=="pessoas")go("pessoas");setTimeout(()=>openDrawer(p.id),S.route==="pessoas"?0:450)}})),
 ...PLANS.filter(p=>!p.isNew).map(p=>({g:"Planos",l:p.name,ic:"layers",s:p.price?brl(p.price):"grátis",run:()=>{S.planSel=p.id;go("planos")}}))].filter(x=>!q||(x.l+" "+x.s).toLowerCase().includes(q));
 pItems=q?items.slice(0,14):[...items.filter(x=>x.g==="Ações").slice(0,6),...items.filter(x=>x.g==="Ir para").slice(0,6),...items.filter(x=>x.g==="Pessoas").slice(0,3)];pIdx=Math.min(pIdx,Math.max(0,pItems.length-1));let g="";
 $("#pres").innerHTML=`<span class="ind2"></span>`+(pItems.map((x,i)=>{let h="";if(x.g!==g){g=x.g;h=`<div class="g">${g}</div>`}return h+`<button type="button" class="${i===pIdx?"on":""}" data-pi="${i}"><span class="pi2">${ic(x.ic)}</span><span>${hl(x.l,q)}</span><small>${esc(x.s)}</small></button>`}).join("")||`<div class="empty">${ic("search")}Nada encontrado para “${esc(q)}”.</div>`);palInd()}
ACTS.keys=()=>wizard({title:"Atalhos de teclado",steps:[{name:"",html:()=>`<div class="keys">${[["Busca rápida",["Ctrl","K"]],["Buscar na página",["/"]],["Atalhos",["?"]],["Fechar",["Esc"]],["Próxima pessoa",["J"]],["Pessoa anterior",["K"]],...PAGES.map(p=>[p.s,["G",p.k.toUpperCase()]])].map(([l,k])=>`<div><span>${l}</span><span>${k.map(x=>`<kbd>${x}</kbd>`).join("")}</span></div>`).join("")}</div>`}],ok:"Entendi",finish:()=>null});
ACTS["tasks-all"]=(id,el)=>{$("#tasks")?.classList.add("all");el?.remove()};
ACTS.report=()=>{const H=new Map((D.dash?.mrrHistory||[]).map(x=>[x.day,x])),A=new Map((D.dash?.accountsByDay||[]).map(x=>[x.date,x])),I=new Map((D.stats?.days||[]).map(x=>[x.day,x]));
 const days=[...new Set([...H.keys(),...A.keys(),...I.keys()])].filter(Boolean).sort();if(!days.length){toast("Ainda não há números diários para baixar","","info");return}
 csvDownload(`relatorio-${spToday()}.csv`,[["Dia","Receita recorrente (R$)","Assinaturas ativas","Contas na base","Conversas com o Pulsinho"],...days.map(d=>[d,H.has(d)?(H.get(d).mrrCents/100).toFixed(2).replace(".",","):"",H.get(d)?.activeSubscriptions??"",A.get(d)?.total??"",I.get(d)?.ai??""])]);toast(`Relatório com ${plural(days.length,"dia","dias")} baixado`,"","download")};
ACTS.reload=()=>$("#reload")?.click();
ACTS.me=()=>popAt($("#meBtn"),`<div class="mepop"><div class="me">${$("#railMe").innerHTML}</div><div class="mews"><span class="sdot ${PREVIEW?"wa":"ok"}"></span><b>${esc($("#wsName").textContent)}</b><span class="muted">${esc($("#wsSub").textContent)}</span></div><div class="usage">${$("#railUse").innerHTML}</div><div class="mebtns"><button class="btn sm" type="button" data-act="ttheme">${ic(curTheme()==="light"?"moon":"sun")}${curTheme()==="light"?"Tema "+THEME_NAME[darkPick()]:"Tema claro"}</button><button class="btn sm" type="button" data-act="reload">${ic("repeat")}Atualizar dados</button></div><a class="opt2" href="/app"><span class="row">${ic("external")}Abrir meu PulseNote</span></a></div>`);
ACTS.pal=()=>palOpen();
ACTS.ttheme=()=>{closeAll();setTimeout(()=>toggleTheme(),120)};

/* ============================ CLIQUES ============================ */
const SW={moved:false};
document.addEventListener("click",e=>{const t=e.target;
 if(!t.closest("#popv")&&!t.closest("#bell,#wsBtn,#colBtn,#meBtn"))$("#popv").classList.remove("on");
 if(SW.moved){SW.moved=false;return}
 const ws=t.closest("[data-wset]");if(ws&&WZ){WZ.st[ws.dataset.wset]=ws.dataset.v===""?null:isNaN(+ws.dataset.v)?ws.dataset.v:+ws.dataset.v;drawWz();const sl=$(".slides .slide");if(sl)sl.style.animation="none";wzSync();return}
 const wt=t.closest("[data-wtog]");if(wt&&WZ){WZ.st[wt.dataset.wtog]=!WZ.st[wt.dataset.wtog];drawWz();const sl=$(".slides .slide");if(sl)sl.style.animation="none";wzSync();return}
 const wp=t.closest("[data-wpid]");if(wp&&WZ){WZ.st.pid=+wp.dataset.wpid;$$("#wzpl button").forEach(b=>b.classList.toggle("on",b===wp));wzSync();return}
 if(t.closest("[data-hold]"))return;
 const ar=t.closest("[data-area]");if(ar){const g=ar.dataset.area;go(areaLast[g]||PAGES.find(p=>p.g===g).id);return}
 const g=t.closest("[data-go]");if(g){if(g.dataset.wz==="x"){$("#modal").classList.remove("on");WZ=null}$("#popv").classList.remove("on");go(g.dataset.go);return}
 const md=t.closest("[data-mode]");if(md){setMode(md.dataset.mode==="simple");return}
 const rg=t.closest("[data-range]");if(rg){setRange(rg.dataset.range);return}
 const sel=t.closest("[data-sel]");if(sel){const i=+sel.dataset.sel;S.sel.has(i)?S.sel.delete(i):S.sel.add(i);peopleRows(false);return}
 const ap=t.closest("[data-appr]");if(ap){const[id,dec]=ap.dataset.appr.split(":");decideApproval(id,dec,ap);return}
 const a=t.closest("[data-act]");if(a){if(a.disabled)return;act(a.dataset.act,a.dataset.id,a);return}
 const o=t.closest("[data-open]");if(o){openDrawer(+o.dataset.open);return}
 const mb=t.closest("[data-member]");if(mb){openMember(+mb.dataset.member);return}
 const dt=t.closest("[data-dtab]");if(dt){const order=["resumo","plano","hist"],dir=order.indexOf(dt.dataset.dtab)-order.indexOf(S.dtab);S.dtab=dt.dataset.dtab;drawDrawer(Math.sign(dir));return}
 const vw=t.closest("[data-view]");if(vw){S.view=vw.dataset.view;S.page=1;render("pessoas");return}
 const qf=t.closest("[data-qf]");if(qf){const k=qf.dataset.qf;S.qf.has(k)?S.qf.delete(k):S.qf.add(k);qf.classList.toggle("on");$("#vsave").hidden=!S.qf.size;S.page=1;peopleRows();return}
 const ctl=t.closest("[data-colt]");if(ctl){const k=ctl.dataset.colt;PREFS.pcols[k]=PREFS.pcols[k]===0?1:0;ctl.setAttribute("aria-checked",PREFS.pcols[k]!==0);savePrefs();peopleRows(false);return}
 const so=t.closest("[data-sort]");if(so){const k=so.dataset.sort;S.sort=[k,S.sort[0]===k?-S.sort[1]:1];peopleRows();return}
 const dn=t.closest("[data-dense]");if(dn){S.dense=dn.dataset.dense==="1";PREFS.density=S.dense?"compact":"cozy";savePrefs();segPick(dn);$("#ptable")?.classList.toggle("dense",S.dense);return}
 const af=t.closest("[data-accf]");if(af){accF=af.dataset.accf;$$("[data-accf]").forEach(c=>c.classList.toggle("on",c===af));accRows();return}
 const ct=t.closest("[data-ctab]");if(ct){S.ctab=ct.dataset.ctab;$$("#ctabs button").forEach(b=>b.classList.toggle("on",b===ct));thumbs($("#main"));chargeRows();return}
 const auf=t.closest("[data-audf]");if(auf){S.audF=auf.dataset.audf;$$("#achips .chip").forEach(c=>c.classList.toggle("on",c===auf));drawAudit();return}
 const ev=t.closest("[data-ev]");if(ev){const box=ev.parentElement;box.classList.toggle("open");ev.setAttribute("aria-expanded",box.classList.contains("open"));return}
 const np=t.closest("[data-noplan]");if(np){if(!can("config.manage")||np.classList.contains("on"))return;const ac=D.config?.access||{},free=activePlans().filter(p=>!p.price);const k=np.dataset.noplan;if(k==="plan"&&!free.length){toast("Crie um plano com preço zero antes","","info");return}
  $$("[data-noplan]").forEach(x=>{const on=x===np;x.classList.toggle("on",on);x.setAttribute("aria-checked",on)});saveConfig({access:{noPlan:k,noPlanPlanId:k==="plan"?(free.find(p=>p.id===ac.noPlanPlanId)||free[0]).id:(ac.noPlanPlanId||"")}},k==="full"?"Quem está sem plano agora tem acesso completo":"Quem está sem plano agora segue o plano gratuito");return}
 const td=t.closest("[data-tdays]");if(td){const tr=D.config?.trial||{};const planId=tr.planId||defPlan(true);segPick(td);saveConfig({trial:{enabled:!!tr.enabled,planId,days:+td.dataset.tdays}},`Teste automático: ${td.dataset.tdays} dias`);return}
 const ps=t.closest("[data-psel]");if(ps&&!t.closest("[data-grip]")){S.planSel=ps.dataset.psel;drawPlans();return}
 const pv=t.closest("[data-pv]");if(pv){const from={};PLANS.forEach(p=>from[p.id]=S.pv==="year"&&p.year?p.year:p.price);S.pv=pv.dataset.pv;segPick(pv);drawPreview();$$("[data-pp]").forEach(el=>{const pl=plan(el.dataset.pp),to=S.pv==="year"&&pl.interval==="month"&&pl.year?pl.year:pl.price,fr=from[pl.id]||to;tween(600,k=>el.textContent=brl(Math.round(fr+(to-fr)*k)))});return}
 if(S.route==="planos"&&can("plans.manage")){
  const pc=t.closest("[data-pcolor]");if(pc){plan(S.planSel).col=+pc.dataset.pcolor;drawPlans(S.planSel);return}
  const pt=t.closest("[data-ptog]");if(pt){const p=plan(S.planSel);p[pt.dataset.ptog]=!p[pt.dataset.ptog];pt.setAttribute("aria-checked",p[pt.dataset.ptog]);setTimeout(()=>drawPlans(S.planSel),260);return}
  const pg=t.closest("[data-pseg]");if(pg){const p=plan(S.planSel),k=pg.dataset.pseg,v=pg.dataset.v;p[k]=k==="interval"?v:k==="ai"?(v===""?null:+v):+v;if(k==="interval"&&v==="year"){p.year=0;p.stripeY=""}segPick(pg);setTimeout(()=>drawPlans(S.planSel),k==="interval"?0:300);return}
  const pf=t.closest("[data-pfeat]");if(pf){const p=plan(S.planSel);p.f[pf.dataset.pfeat]=!p.f[pf.dataset.pfeat];pf.setAttribute("aria-checked",p.f[pf.dataset.pfeat]);setTimeout(()=>drawPlans(),260);return}
  const bd=t.closest("[data-bdel]");if(bd){const row=bd.parentElement;row.animate([{opacity:1},{opacity:0,transform:"translateX(-12px)"}],{duration:200}).onfinish=()=>{plan(S.planSel).benefits.splice(+bd.dataset.bdel,1);drawPlans(S.planSel)};return}}
 const gf=t.closest("[data-gf]");if(gf&&!gf.disabled){const k="g:"+gf.dataset.gf,cur=S.dirty[k]??GLOBAL[gf.dataset.gf],nv=!cur;if(nv===GLOBAL[gf.dataset.gf])delete S.dirty[k];else S.dirty[k]=nv;gf.setAttribute("aria-checked",nv);setTimeout(drawMx,240);return}
 const mf=t.closest("[data-mf]");if(mf&&!mf.disabled){const key=mf.dataset.mf,i=key.indexOf(":"),pid=key.slice(0,i),k=key.slice(i+1),orig=!!SAVED.find(p=>p.id===pid)?.f[k],cur=S.dirty[key]??orig,nv=!cur;if(nv===orig)delete S.dirty[key];else S.dirty[key]=nv;mf.setAttribute("aria-checked",nv);setTimeout(drawMx,240);return}
 const pm=t.closest("[data-perm]");if(pm){const k=pm.dataset.perm,[role,p]=k.split("|"),orig=permOf(role,p),cur=S.permDirty[k]??orig,nv=!cur;if(nv===orig)delete S.permDirty[k];else S.permDirty[k]=nv;pm.setAttribute("aria-checked",nv);setTimeout(drawPerms,240);return}
 const ru=t.closest("[data-rule]");if(ru&&!ru.disabled){const r=RULES.find(x=>x[0]===ru.dataset.rule);const nv=!r[2];ru.setAttribute("aria-checked",nv);teamSettings({approvalRules:{[r[0]]:nv}},nv?`“${r[1]}” agora pede aprovação`:`“${r[1]}” não pede mais aprovação`);return}
 const idl=t.closest("[data-idle]");if(idl&&!idl.disabled){segPick(idl);const m=+idl.dataset.idle;teamSettings({idleMinutes:m},m?`Sessões paradas por ${idleLabel(m)} serão encerradas`:"Sessões paradas não são mais encerradas");return}
 const mr=t.closest("[data-mrole]");if(mr&&!mr.disabled){const m=TEAM.find(x=>x.id===S.member);if(!m||mr.classList.contains("on"))return;$$("[data-mrole]").forEach(b=>b.classList.toggle("on",b===mr));teamOp(m,"role",{role:mr.dataset.mrole},`${firstName(m.name)} agora é ${roleName(mr.dataset.mrole)}. As sessões foram renovadas.`);return}
 const mu=t.closest("[data-muntil]");if(mu){const m=TEAM.find(x=>x.id===S.member);if(!m)return;const d=mu.dataset.muntil;segPick(mu);teamOp(m,"until",{until:d?addDays(spToday(),+d):null},d?`Acesso de ${firstName(m.name)} vale até ${fmtDay(addDays(spToday(),+d))}`:"Acesso sem prazo");return}
 const ma=t.closest("[data-mallow]");if(ma){if(!MDRAFT)return;MDRAFT.allowAdmins=!MDRAFT.allowAdmins;ma.setAttribute("aria-checked",MDRAFT.allowAdmins);if(D.config?.maintenance?.enabled)toast("Toque em Atualizar mensagem para aplicar","","info");return}
 const pa=t.closest("[data-palert]");if(pa){const k=pa.dataset.palert;PREFS.alerts[k]=PREFS.alerts[k]?0:1;pa.setAttribute("aria-checked",!!PREFS.alerts[k]);savePrefs();flashSaved();drawBellDot();return}
 const pf2=t.closest("[data-pref]");if(pf2){const k=pf2.dataset.pref,v=pf2.dataset.v;
  if(k==="theme"){if(v==="auto"){delete document.documentElement.dataset.theme;try{localStorage.removeItem("pn-console-theme")}catch(x){}$("#theme").innerHTML=ic(curTheme()==="light"?"moon":"sun");themeBar(curTheme())}else applyTheme(v)}
  if(k==="density"){PREFS.density=v;S.dense=v==="compact"}
  if(k==="motion"){PREFS.motion=v;document.documentElement.classList.toggle("reduce",v==="reduced")}
  if(k==="live"){PREFS.live=v;liveStart();if(S.route==="aovivo")refresh()}
  segPick(pf2);savePrefs();flashSaved();return}
 const sb=t.closest(".seg button");if(sb&&!sb.disabled&&!sb.closest("#mbox")){segPick(sb);return}
 if(t.id==="scrim")closeAll();
});
let PFT=null;
document.addEventListener("input",e=>{const t=e.target;if(S.route!=="planos"||!can("plans.manage"))return;
 if(t.dataset.pf){const p=plan(S.planSel),k=t.dataset.pf;if(k==="price"||k==="year")p[k]=Math.max(0,centsIn(t.value));else p[k]=t.value;drawPreview(S.planSel);clearTimeout(PFT);PFT=setTimeout(()=>{const f=document.activeElement,id=f?.dataset?.pf,pos=f?.selectionStart;drawPlans();if(id){const n=$(`[data-pf="${id}"]`);n?.focus();try{n.setSelectionRange(pos,pos)}catch(x){}}},650)}
 if(t.dataset.ben){plan(S.planSel).benefits[+t.dataset.ben]=t.value;drawPreview()}});
document.addEventListener("change",e=>{const t=e.target;
 if(t.id==="homeSel"){PREFS.home=t.value;savePrefs();flashSaved()}
 if(t.id==="tplan"){const tr=D.config?.trial||{};saveConfig({trial:{enabled:!!tr.enabled,planId:t.value,days:+tr.days||7}},`Teste automático agora é do ${plan(t.value).name}`)}
 if(t.id==="npplan"){saveConfig({access:{noPlan:"plan",noPlanPlanId:t.value}},`Quem está sem plano segue o ${plan(t.value).name}`)}});

/* ============================ TECLADO ============================ */
let gKey=0;
document.addEventListener("keydown",e=>{const typing=/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName||"");
 if(document.body.classList.contains("locked"))return;
 if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==="k"){e.preventDefault();palOpen();return}
 if(e.key==="Escape"){palClose();if(WZ){$("#modal").classList.remove("on");WZ=null}closeAll();return}
 const r=e.target.closest?.("[data-noplan]");if(r&&(e.key===" "||e.key==="Enter")){e.preventDefault();r.click();return}
 if(typing||e.ctrlKey||e.metaKey||e.altKey)return;
 if(e.key==="/"){const s=$("#pq,#aq,#cq,#accq");if(s){e.preventDefault();s.focus()}return}
 if(e.key==="?"){act("keys");return}
 if(S.drawer&&(e.key==="j"||e.key==="k")){act(e.key==="j"?"dnext":"dprev");return}
 if(e.key==="g"){gKey=Date.now();return}
 if(Date.now()-gKey<900){const p=PAGES.find(x=>x.k===e.key.toLowerCase());if(p){gKey=0;go(p.id)}}});

/* ============================ GESTOS ============================ */
// deslizar linhas (toque) e segurar para selecionar
let rowG=null;
document.addEventListener("pointerdown",e=>{if(e.pointerType!=="touch")return;const tr=e.target.closest(".trw .tr");if(!tr||e.target.closest("[data-sel]"))return;
 $$(".trw .tr").forEach(x=>{if(x!==tr&&x.style.transform){x.style.transform="";x.dataset.ox=0}});const hasSa=!!tr.parentElement.querySelector(".sa");
 rowG={tr,hasSa,x:e.clientX,y:e.clientY,base:parseFloat(tr.dataset.ox||0),dx:0,lock:null,lp:setTimeout(()=>{if(rowG&&!rowG.lock){const id=+tr.closest(".trw").dataset.k;buzz(12);S.sel.has(id)?S.sel.delete(id):S.sel.add(id);tr.animate([{transform:"scale(1)"},{transform:"scale(.97)"},{transform:"scale(1)"}],{duration:300});SW.moved=true;peopleRows(false);rowG=null}},480)}},{passive:true});
document.addEventListener("pointermove",e=>{if(!rowG)return;const dx=e.clientX-rowG.x,dy=e.clientY-rowG.y;if(!rowG.lock&&(Math.abs(dx)>8||Math.abs(dy)>8)){clearTimeout(rowG.lp);rowG.lock=Math.abs(dx)>Math.abs(dy)&&rowG.hasSa?"x":"y"}
 if(rowG.lock==="x"){rowG.dx=Math.min(0,Math.max(-200,rowG.base+dx));rowG.tr.style.transition="none";rowG.tr.style.transform=`translateX(${rowG.dx}px)`}},{passive:true});
document.addEventListener("pointerup",()=>{if(!rowG)return;clearTimeout(rowG.lp);if(rowG.lock==="x"){SW.moved=true;setTimeout(()=>SW.moved=false,50);const w=rowG.tr.parentElement.querySelector(".sa")?.offsetWidth||168;const open=rowG.dx<-70;rowG.tr.style.transition="";rowG.tr.style.transform=open?`translateX(-${w}px)`:"";rowG.tr.dataset.ox=open?-w:0}rowG=null});
// arrastar para fechar (ficha da pessoa)
// Fecha ao passar de 120px ou com um "arremesso" rápido (velocidade do dedo).
function dragClose(el,handleSel,axisFn){let d=null;el.addEventListener("pointerdown",e=>{if(!e.target.closest(handleSel)||e.target.closest("button:not(.grab),input,select,a"))return;d={y:e.clientY,x:e.clientX,m:0,t:e.timeStamp,sp:0};el.classList.add("drag");try{el.setPointerCapture(e.pointerId)}catch{}});
 el.addEventListener("pointermove",e=>{if(!d)return;const ax=axisFn()==="y",m=ax?Math.max(0,e.clientY-d.y):Math.max(0,e.clientX-d.x),dt=Math.max(1,e.timeStamp-d.t);d.sp=.8*((m-d.m)/dt)+.2*d.sp;d.m=m;d.t=e.timeStamp;el.style.setProperty(ax?"--dy":"--dx",m+"px")});
 const end=e=>{if(!d)return;el.classList.remove("drag");const far=e.type!=="pointercancel"&&(d.m>120||(d.sp>.55&&d.m>24));el.style.removeProperty("--dy");el.style.removeProperty("--dx");d=null;if(far)closeAll()};el.addEventListener("pointerup",end);el.addEventListener("pointercancel",end)}
dragClose($("#drawer"),".grab,.dh",()=>innerWidth<1024?"y":"x");
// quadro de acompanhamento: arrastar cartões para pausar/retomar
let KD=null;
document.addEventListener("pointerdown",e=>{const c=e.target.closest(".kc");if(!c||c.dataset.nodrag||e.target.closest("button"))return;KD={c,x:e.clientX,y:e.clientY,go:false}});
document.addEventListener("pointermove",e=>{if(!KD)return;if(!KD.go){if(Math.hypot(e.clientX-KD.x,e.clientY-KD.y)<7)return;KD.go=true;const r=KD.c.getBoundingClientRect();KD.ox=KD.x-r.left;KD.oy=KD.y-r.top;KD.cl=KD.c.cloneNode(true);KD.cl.classList.add("lift");KD.cl.style.width=r.width+"px";document.body.append(KD.cl);buzz(8);KD.c.classList.add("ghost");KD.from=KD.c.closest(".kcol").dataset.col}
 KD.cl.style.left=e.clientX-KD.ox+"px";KD.cl.style.top=e.clientY-KD.oy+"px";const col=document.elementFromPoint(e.clientX,e.clientY)?.closest(".kcol");$$(".kcol").forEach(k=>k.classList.toggle("over",k===col&&k.dataset.col!==KD.from));KD.to=col?.dataset.col});
document.addEventListener("pointerup",async()=>{if(!KD)return;const k=KD;KD=null;if(!k.go)return;SW.moved=true;setTimeout(()=>SW.moved=false,50);$$(".kcol").forEach(x=>x.classList.remove("over"));const p=P(k.c.dataset.kc);
 const finish=()=>{k.cl.remove();k.c.classList.remove("ghost")};
 if(!p||!k.to||k.to===k.from){k.cl.animate([{transform:"rotate(-2deg) scale(1.03)",opacity:1},{transform:"none",opacity:.4}],{duration:200}).onfinish=finish;return}
 if(k.to==="paused"||k.from==="paused"){const op=k.to==="paused"?"pause":"resume";k.cl.style.opacity=".6";try{const r=await accessApply(op,[p]);finish();if(!r.pendingApproval)toast(r.applied?.length?(op==="pause"?`${firstName(p.name)} pausado`:`${firstName(p.name)} voltou a ter acesso`):`Nada mudou.${skippedTxt(r)}`,"",op==="pause"?"pause":"play");else refresh()}catch(e){finish();toast(errText(e),"","alert")}return}
 finish();k.c.animate([{transform:"translateX(0)"},{transform:"translateX(-6px)"},{transform:"translateX(6px)"},{transform:"translateX(0)"}],{duration:300});toast("Use os botões do cartão para essa mudança","","info")});
// planos: arrastar para reordenar
let PD=null;
document.addEventListener("pointerdown",e=>{const g=e.target.closest("[data-grip]");if(!g||!can("plans.manage"))return;e.preventDefault();const el=g.closest(".pi");PD={el,y:e.clientY,id:g.dataset.grip};el.classList.add("lift");el.setPointerCapture?.(e.pointerId)});
document.addEventListener("pointermove",e=>{if(!PD)return;const dy=e.clientY-PD.y;PD.el.style.transform=`translateY(${dy}px) scale(1.02)`;const items=$$("#plist .pi").filter(x=>x!==PD.el);const mid=PD.el.getBoundingClientRect().top+PD.el.offsetHeight/2;
 const i=PLANS.findIndex(p=>p.id===PD.id);let j=0;items.forEach(x=>{const r=x.getBoundingClientRect();if(mid>r.top+r.height/2)j++});if(j!==i){const first=flipFirst("#plist .pi");const[m]=PLANS.splice(i,1);PLANS.splice(j,0,m);const before=PD.el.getBoundingClientRect().top;
  const list=$("#plist");PLANS.map(p=>$(`#plist [data-k="${CSS.escape(p.id)}"]`)).forEach(n=>n&&list.append(n));const after=PD.el.getBoundingClientRect().top;PD.y+=after-before;PD.el.style.transform=`translateY(${e.clientY-PD.y}px) scale(1.02)`;flipLast("#plist .pi:not(.lift)",first);PD.moved=true}});
document.addEventListener("pointerup",()=>{if(!PD)return;const el=PD.el,moved=PD.moved;PD=null;el.classList.remove("lift");el.style.transform="";if(moved){SW.moved=true;setTimeout(()=>SW.moved=false,50);savePlanOrder()}});
// exportar CSV: o botão vira uma barra que enche e mostra "Baixado"
document.addEventListener("click",e=>{const b=e.target.closest('[data-act="export"],[data-act="audit-csv"],[data-act="charges-csv"]');if(!b||b.classList.contains("pbar")||RM)return;
 const tn=[...b.childNodes].reverse().find(n=>n.nodeType===3&&n.textContent.trim()),old=tn?.textContent;b.classList.add("pbar");b.style.setProperty("--pb","0");void b.offsetWidth;b.style.setProperty("--pb","1");
 setTimeout(()=>{b.classList.add("pdone");if(tn)tn.textContent="Baixado"},460);setTimeout(()=>{b.classList.remove("pbar","pdone");b.style.removeProperty("--pb");if(tn)tn.textContent=old},1500)},true);
// botão principal que segue o cursor de leve (computador, mouse)
let MAG=null;const magOff=()=>{if(MAG){MAG.style.translate="";MAG.classList.remove("magl");MAG=null}};
document.addEventListener("pointermove",e=>{if(e.pointerType!=="mouse"||RM)return;const b=e.target.closest?.(".btn.p");if(MAG&&MAG!==b)magOff();if(!b||b.disabled)return;const r=b.getBoundingClientRect();if(r.width>320)return;
 MAG=b;b.classList.add("mag","magl");b.style.translate=`${((e.clientX-r.left-r.width/2)/(r.width/2)*4).toFixed(1)}px ${((e.clientY-r.top-r.height/2)/(r.height/2)*3).toFixed(1)}px`},{passive:true});
document.addEventListener("pointerleave",e=>{if(e.target===MAG||e.target===document.documentElement)magOff()},true);
