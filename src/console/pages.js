/* =====================================================================
   PulseNote · Console · pages.js
   Estado da interface, preferências, navegação, roteador, Central e
   Acessos ao vivo (com atualização automática pelo servidor).
   ===================================================================== */

/* ============================ ESTADO ============================ */
const S={route:"central",sel:new Set(),view:"todas",q:"",sort:["last",1],dense:false,page:1,drawer:null,dtab:"resumo",planSel:"",pv:"month",ctab:"todas",cq:"",dirty:{},audF:"todos",audQ:"",range:"30",read:false,qf:new Set(),permDirty:{},member:null};
const PREF_KEY="pn-console-prefs";
const PREFS=Object.assign({simple:false,home:"central",live:"real",motion:"full",density:"cozy",pcols:{plan:1,st:1,h:1,act:1,last:1,chan:1},views:[],
 blocks:[["receita",1],["numeros",1],["aovivo",1],["acoes",1],["planos",1],["funil",1],["uso",1]],alerts:{online:0,appr:1,fail:1,late:1,trial:1}},(()=>{try{return JSON.parse(localStorage.getItem(PREF_KEY))||{}}catch(e){return{}}})());
if(!["real","60s","pause"].includes(PREFS.live))PREFS.live="real";
if(!PREFS.alerts||typeof PREFS.alerts!=="object")PREFS.alerts={online:0,appr:1,fail:1,late:1,trial:1};
const savePrefs=()=>{try{localStorage.setItem(PREF_KEY,JSON.stringify(PREFS))}catch(e){}};
const BLOCKS={receita:["Receita e resumo","trend"],numeros:["Números principais","bars"],aovivo:["Agora no app","pulse"],acoes:["Fila de ações e saúde do sistema","bolt"],planos:["Receita por plano e uso do Pulsinho","layers"],funil:["Marcos e retenção","filter"],uso:["Horários de uso e atividade recente","clock"]};
PREFS.blocks=PREFS.blocks.filter(b=>BLOCKS[b[0]]);for(const k in BLOCKS)if(!PREFS.blocks.some(b=>b[0]===k))PREFS.blocks.push([k,1]);
S.dense=PREFS.density==="compact";
document.documentElement.classList.toggle("reduce",PREFS.motion==="reduced");
document.body.classList.toggle("simple",!!PREFS.simple);

/* ============================ NAVEGAÇÃO ============================ */
const PAGES=[
 {g:"Visão",id:"central",n:"Central de comando",s:"Central",ic:"home",k:"c"},
 {g:"Visão",id:"aovivo",n:"Acessos ao vivo",s:"Ao vivo",ic:"pulse",k:"v",b:()=>D.live?.online?.length||0,bc:"g"},
 {g:"Clientes",id:"pessoas",n:"Pessoas",s:"Pessoas",ic:"users",k:"p",b:()=>people.length},
 {g:"Clientes",id:"acessos",n:"Acessos e testes",s:"Acessos",ic:"gift",k:"a",b:()=>trialSoon().length,bc:"w"},
 {g:"Receita",id:"vitrine",n:"Vitrine e lançamentos",s:"Vitrine",ic:"rocket",k:"t"},
 {g:"Receita",id:"planos",n:"Estúdio de planos",s:"Planos",ic:"layers",k:"l"},
 {g:"Receita",id:"cobrancas",n:"Cobranças",s:"Cobranças",ic:"wallet",k:"b",b:()=>overdue().length,bc:"b"},
 {g:"Produto",id:"recursos",n:"Recursos por plano",s:"Recursos",ic:"sliders",k:"r"},
 {g:"Produto",id:"pulsinho",n:"Pulsinho e integrações",s:"Pulsinho",ic:"sparkle",k:"i",b:()=>SVCS.filter(s=>s.st!=="ok").length,bc:"w"},
 {g:"Sistema",id:"equipe",n:"Equipe e segurança",s:"Equipe",ic:"shield",k:"e",b:()=>ME.isOwner?APPR.length:0,bc:"w"},
 {g:"Sistema",id:"operacao",n:"Operação",s:"Operação",ic:"wrench",k:"o",b:()=>D.config?.maintenance?.enabled?"!":0,bc:"b"},
 {g:"Sistema",id:"auditoria",n:"Auditoria",s:"Auditoria",ic:"list",k:"u"},
 {g:"Sistema",id:"ajustes",n:"Ajustes do painel",s:"Ajustes",ic:"gear",k:"j"}];
const TABS=["central","aovivo","pessoas"];
function drawNav(){let g="",h=`<span class="ind"></span><span class="hov"></span>`;for(const p of PAGES){if(p.g!==g){g=p.g;h+=`<div class="navg">${g}</div>`}const b=p.b?p.b():0;h+=`<button type="button" data-go="${p.id}" class="${S.route===p.id?"on":""}" title="${p.n}">${ic(p.ic)}<span>${p.n}</span>${b?`<span class="nb ${p.bc||""}">${b}</span>`:""}</button>`}
 $("#nav").innerHTML=h;placeNav();
 const tab=id=>{const p=PAGES.find(x=>x.id===id);return`<button type="button" data-go="${id}" class="${S.route===id?"on":""}"${S.route===id?' aria-current="page"':""}>${ic(p.ic)}<span>${p.s}</span></button>`};
 const moreAlert=PAGES.some(p=>!TABS.includes(p.id)&&p.b&&(p.bc==="b"||p.bc==="w")&&p.b());
 $("#tabbar").innerHTML=`<span class="blob"></span>`+tab("central")+tab("aovivo")+`<button type="button" class="fab" data-act="pal" aria-label="Busca rápida">${ic("search")}</button>`+tab("pessoas")+`<button type="button" data-act="sheet" class="${TABS.includes(S.route)?"":"on"}">${ic("dots-h")}<span>Mais</span>${moreAlert?'<i class="tdot"></i>':""}</button>`;
 requestAnimationFrame(()=>{const bb=$("#tabbar button.on");slideInd($("#tabbar"),$("#tabbar .blob"),bb,"x")});drawBellDot();drawAreas()}
/* Cockpit: as áreas ficam no topo (pílula deslizante) e as páginas da área numa faixa logo abaixo. */
const AREAS=[["Visão","home"],["Clientes","users"],["Receita","wallet"],["Produto","sparkle"],["Sistema","shield"]];
const areaLast={};
const areaAlert=g=>PAGES.some(p=>p.g===g&&p.id!==S.route&&p.b&&(p.bc==="b"||p.bc==="w")&&p.b());
function drawAreas(){const cur=PAGES.find(x=>x.id===S.route)||PAGES[0];areaLast[cur.g]=cur.id;const box=$("#ckAreas");if(!box)return;
 box.innerHTML=AREAS.map(([g,i])=>`<button type="button" data-area="${g}" class="${cur.g===g?"on":""}"${cur.g===g?' aria-current="true"':""}>${ic(i)}<span>${g}</span>${cur.g!==g&&areaAlert(g)?'<i class="adot"></i>':""}</button>`).join("");
 $("#ckSub").innerHTML=`<div class="subin"><span class="sg">${esc(cur.g)}</span>`+PAGES.filter(p=>p.g===cur.g).map(p=>{const b=p.b?p.b():0;return`<button type="button" data-go="${p.id}" class="${p.id===S.route?"on":""}"${p.id===S.route?' aria-current="page"':""}>${ic(p.ic)}<span>${p.n}</span>${b?`<span class="nb ${p.bc||""}">${b}</span>`:""}</button>`}).join("")+`</div>`;
 requestAnimationFrame(()=>{slideInd($("#ckAreasWrap"),$("#ckPill"),box.querySelector("button.on"),"x");const s=$("#ckSub button.on");if(s&&s.offsetLeft+s.offsetWidth>$("#ckSub").clientWidth)$("#ckSub").scrollLeft=s.offsetLeft-24})}
function placeNav(){const on=$("#nav button.on");slideInd($("#nav"),$("#nav .ind"),on,"y")}
$("#nav").addEventListener("pointerover",e=>{const b=e.target.closest("button");const hv=$("#nav .hov");if(!b||!hv){if(hv)hv.style.opacity=0;return}slideInd($("#nav"),hv,b,"y")});
$("#nav").addEventListener("pointerleave",()=>{const hv=$("#nav .hov");if(hv)hv.style.opacity=0});

/* ============================ PEÇAS ============================ */
const V={};
const segName={pago:"Com plano",teste:"Em teste",gratis:"Sem plano",vencido:"Vencido",pausado:"Pausado",desativado:"Desativada"};
const segPill=p=>{const m={pago:"ok",teste:"inf",gratis:"",vencido:"ba",pausado:"wa",desativado:"ba"}[p.seg];let t=segName[p.seg];if(p.seg==="pago")t=plan(p.planId).price?"Assinante":"Com plano";if(p.seg==="teste")t=p.left===null?"Em teste":p.left<=0?"Teste acaba hoje":`Teste · ${plural(p.left,"dia","dias")}`;if(p.seg==="vencido")t=p.left===null?"Vencido":`Venceu ${ago(-p.left)}`;if(p.seg==="pausado"&&p.segRaw==="cancelled")t="Cancelado";return`<span class="pill ${m}"><i></i>${t}</span>`};
const planPill=p=>{if(!p.planId)return`<span class="muted small">${esc(freeName())}</span>`;const c=plan(p.planId).col;return`<span class="pill" style="background:color-mix(in srgb,var(--c${c}) 13%,transparent);color:var(--c${c});box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--c${c}) 28%,transparent)">${esc(plan(p.planId).name||p.planName)}</span>`};
const hsCell=v=>`<div class="hs">${ring(v)}<span>${v}</span></div>`;
const ph=(t,s,acts="")=>`<header class="ph rise"><div><h1>${t}</h1><p>${s}</p></div><div class="acts">${acts}</div></header>`;
const collect=(msg,icon="clock")=>`<div class="collect">${ic(icon)}<span>${msg}</span></div>`;
const since=()=>D.stats?.trackingSince?`coletando desde ${fmtDay(D.stats.trackingSince)}`:"coletando a partir de hoje";
const ro=(perm,html)=>can(perm)?html:"";
const AREA_N={dashboard:"Início",finances:"Finanças",planner:"Planner",notes:"Notas",settings:"Configurações",profile:"Perfil",autopilot:"Sugestões",whatsapp:"WhatsApp"};
const AREA_I={dashboard:"home",finances:"wallet",planner:"calendar",notes:"note",settings:"gear",profile:"user",autopilot:"sparkle",whatsapp:"whatsapp"};
const DEV_N={ios:"iPhone",android:"Android",desktop:"Computador",other:"Outro",whatsapp:"WhatsApp"};
const DEV_I={ios:"phone",android:"phone",desktop:"monitor",other:"monitor",whatsapp:"whatsapp"};
const areaN=a=>AREA_N[a]||(a?a[0].toUpperCase()+a.slice(1):"—"),areaI=a=>AREA_I[a]||"grid";
const devLabel=(d,c)=>c==="whatsapp"?"WhatsApp":DEV_N[d]||"—",devIcon=(d,c)=>c==="whatsapp"?"whatsapp":DEV_I[d]||"monitor";

/* ============================ ROTEADOR ============================ */
let booted=false;
function render(id){if(!V[id])id="central";S.route=id;const p=PAGES.find(x=>x.id===id);$("#crumb").innerHTML=`<span class="cg">${p.g}</span>${ic("chev-right")}<b>${p.n}</b>`;
 try{$("#main").innerHTML=V[id]();V[id].after?.()}catch(err){console.error(err);$("#main").innerHTML=ph(p.n,"Não foi possível mostrar esta página")+`<div class="empty">${ic("alert")}Algo deu errado ao desenhar esta tela.<button class="btn sm" type="button" data-act="reload">Tentar de novo</button></div>`}
 drawNav();drawBulk();thumbs($("#main"));counts($("#main"));rings($("#main"));booted=true;document.title=`${p.n} · PulseNote`}
function go(id,push=true){if(id===S.route&&booted){closeAll();return}closeAll();vt(()=>{render(id);window.scrollTo({top:0})});if(push)try{history.replaceState(null,"","#"+id)}catch(e){}}
function refresh(){const y=scrollY;render(S.route);window.scrollTo({top:y});if(S.drawer)drawDrawer();if(S.member)drawMember()}
window.addEventListener("hashchange",()=>{const id=location.hash.slice(1);if(booted&&id&&id!==S.route)go(id,false)});
addEventListener("scroll",()=>$("#top").classList.toggle("sc",scrollY>4),{passive:true});
addEventListener("resize",()=>{placeNav();thumbs();slideInd($("#ckAreasWrap"),$("#ckPill"),$("#ckAreas button.on"),"x");const bb=$("#tabbar button.on");slideInd($("#tabbar"),$("#tabbar .blob"),bb,"x")});

/* ============================ SÉRIES REAIS ============================ */
// Receita recorrente diária a partir das fotografias gravadas em adminMetricsDaily.
function mrrSeries(range){const H=(D.dash?.mrrHistory||[]).filter(x=>x.day);if(!H.length)return null;const map=new Map(H.map(x=>[x.day,x]));const today=spToday();
 if(range==="365"){const out=[];let last=null;const first=H[0].day.slice(0,7);for(let i=11;i>=0;i--){const d=new Date(Date.UTC(+today.slice(0,4),+today.slice(5,7)-1-i,15));const m=d.toISOString().slice(0,7);if(m<first)continue;const inMonth=H.filter(x=>x.day.startsWith(m));if(inMonth.length)last=inMonth[inMonth.length-1];if(last)out.push({lab:mfmt(new Date(d)),v:last.mrrCents,subs:last.activeSubscriptions})}
  return out.length>=2?{values:out.map(x=>x.v),labels:out.map(x=>x.lab),subs:out.map(x=>x.subs),unit:"m"}:null}
 const n=+range,start=addDays(today,-(n-1)),from=H[0].day>start?H[0].day:start;const out=[];let last=[...H].reverse().find(x=>x.day<=from)||H[0];
 for(let d=from;d<=today;d=addDays(d,1)){if(map.has(d))last=map.get(d);out.push({lab:sd(new Date(Date.parse(d+"T12:00:00"))),v:last.mrrCents,subs:last.activeSubscriptions})}
 return out.length>=2?{values:out.map(x=>x.v),labels:out.map(x=>x.lab),subs:out.map(x=>x.subs),unit:"d"}:null}
// Tendência linear dos últimos pontos (só com histórico suficiente).
function trend(values,unit){const k=unit==="m"?3:14;if(values.length<k)return{};const ys=values.slice(-k),n=ys.length,xm=(n-1)/2,ym=ys.reduce((a,b)=>a+b,0)/n;let num=0,den=0;ys.forEach((y,i)=>{num+=(i-xm)*(y-ym);den+=(i-xm)**2});const sl=den?num/den:0;
 const res=Math.sqrt(ys.reduce((a,y,i)=>a+(y-(ym+sl*(i-xm)))**2,0)/n);const fcN=unit==="m"?2:Math.round(values.length/4);const last=values[values.length-1];
 const fc=Array.from({length:fcN},(_,i)=>Math.max(0,Math.round(last+sl*(i+1))));const band=fc.map((v,i)=>[Math.max(0,Math.round(v-res*Math.sqrt(i+1)*1.5)),Math.round(v+res*Math.sqrt(i+1)*1.5)]);
 const today=spToday();const flab=fc.map((_,i)=>unit==="m"?mfmt(new Date(Date.UTC(+today.slice(0,4),+today.slice(5,7)+i,15))):sd(new Date(Date.parse(addDays(today,i+1)+"T12:00:00"))));return{fc,band,flab}}
const serK=k=>{const s=mrrSeries(k);if(!s)return null;const t=trend(s.values,s.unit);return{values:s.values,labels:s.labels,fc:t.fc||[],band:t.band||[],flabels:t.flab||[],unit:s.unit}};
const mrrAgo=days=>{const H=D.dash?.mrrHistory||[];const target=addDays(spToday(),-days);const x=[...H].reverse().find(h=>h.day<=target);return x||null};

/* ============================ CENTRAL ============================ */
let HERO=null;
function centralTasks(){const T=[];
 trialSoon().slice(0,3).forEach(p=>T.push({k:"t"+p.id,ic:"hourglass",c:"info",t:`Teste de ${p.name} ${p.left<=0?"acaba hoje":`acaba em ${plural(p.left,"dia","dias")}`}`,s:`${plan(p.planId).name} · ${p.wa?"WhatsApp ligado · ":""}${plural(p.days30,"dia de uso","dias de uso")} no mês`,a:[...(can("users.access")?[["+7 dias","extend7",p.id]]:[]),...(can("charges.manage")?[["Cobrar","charge",p.id]]:[])]}));
 expSoon().slice(0,2).forEach(p=>T.push({k:"e"+p.id,ic:"clock",c:"warn",t:`Plano de ${p.name} ${p.left<=0?"vence hoje":`vence em ${plural(p.left,"dia","dias")}`}`,s:`${plan(p.planId).name} · ${p.src||"acesso manual"}`,a:[...(can("users.access")?[["+30 dias","extend30",p.id]]:[]),...(can("charges.manage")?[["Cobrar","charge",p.id]]:[])]}));
 overdue().slice(0,2).forEach(c=>{const p=who(c);T.push({k:"c"+c.id,ic:"receipt",c:"bad",t:`Cobrança de ${p.name} venceu ${ago(-c.due)}`,s:`${brl(c.cents)} · ${c.desc}`,a:[["Copiar lembrete","remind",c.id],...(can("charges.manage")?[["Recebida","paid",c.id]]:[])]})});
 SVCS.filter(s=>s.st!=="ok").slice(0,2).forEach(s=>T.push({k:"s"+s.id,ic:"alert",c:"warn",t:`${s.n}: ${s.m}`,s:s.d,a:[["Ver detalhes","go:pulsinho"]]}));
 if(ME.isOwner&&APPR.length)T.push({k:"ap",ic:"key",c:"warn",t:`${plural(APPR.length,"pedido espera","pedidos esperam")} sua aprovação`,s:apprText(APPR[0]),a:[["Ver pedidos","go:equipe"]]});
 return T.filter(t=>t.a.length)}
const taskHtml=(t,i,d0=8,primary=false)=>`<div class="task fade" style="--d:${d0+i}" data-k="${t.k}"><span class="ico" style="background:var(--${t.c}-soft);color:var(--${t.c})">${ic(t.ic)}</span><div style="flex:1;min-width:0"><b>${esc(t.t)}</b><small>${esc(t.s)}</small></div><div class="acts">${t.a.map(([l,a,id],k)=>`<button type="button" class="btn sm ${k===0?(primary?"p":""):"g"}" data-act="${a}" data-id="${id??""}" data-task="${t.k}">${l}</button>`).join("")}</div></div>`;
const greet=()=>{const h=+new Intl.DateTimeFormat("pt-BR",{hour:"numeric",hour12:false,timeZone:"America/Sao_Paulo"}).format(new Date());return`${h<12?"Bom dia":h<18?"Boa tarde":"Boa noite"}${firstName(ME.name)?`, ${esc(firstName(ME.name))}`:""}`};
const todayLong=()=>new Date().toLocaleDateString("pt-BR",{weekday:"long",day:"numeric",month:"long",timeZone:"America/Sao_Paulo"});
function mrrDelta(){const m=mrr(),a=mrrAgo(30);if(!a||!a.mrrCents)return null;return(m-a.mrrCents)/a.mrrCents*100}
const deltaPill=(v,txt)=>v===null||v===undefined||!isFinite(v)?`<span class="pill">${esc(txt||since())}</span>`:`<span class="delta ${v<0?"dn":""}">${ic(v<0?"arrow-down":"arrow-up")}${Math.abs(v).toFixed(1).replace(".",",")}%</span>`;

V.central=()=>{if(PREFS.simple)return simpleCentral();const m=D.dash?.metrics||{},sg=D.dash?.segments||{},s=segs(),tasks=centralTasks(),od=overdue(),odSum=od.reduce((a,c)=>a+c.cents,0),ts=trialSoon();
 const newDay=people.filter(p=>p.created<=1).length,online=D.live?.online?.length||0,today=D.live?.today||D.stats?.days?.at(-1)||{};const ser=serK(S.range),dl=mrrDelta();
 const R12=D.dash?.revenueByMonth||[];const rev30=+m.revenueCents30d||0,rev30p=+m.revenuePrevCents30d||0;
 const J=D.dash?.journey||{};const F=[["Criaram conta",J.accounts||0],["Salvaram algo no app",J.savedData||0],["Ligaram o WhatsApp",J.whatsappLinked||0],["Configuraram lembretes",J.remindersConfigured||0],["Têm plano ativo",J.planAssigned||0]];
 const coh=(D.stats?.cohorts||[]).filter(c=>c.size>0),heat=D.stats?.heat,hmax=heat?Math.max(1,...heat.flat()):1;let peak=null;if(heat){let best=-1;heat.forEach((r,d)=>r.forEach((v,h)=>{if(v>best){best=v;peak=[d,h]}}));if(best<=0)peak=null}
 const DW=["seg","ter","qua","qui","sex","sáb","dom"];const aiDays=(D.stats?.days||[]).slice(-14),ai30=(D.stats?.days||[]).reduce((a,d)=>a+d.ai,0),aiToday=today.ai||0;
 return`${ph(greet(),`${todayLong()} · ${tasks.length?plural(tasks.length,"item pede","itens pedem")+" sua atenção":"tudo em dia por enquanto"}`,`<button class="btn" type="button" data-act="customize">${ic("sliders")}Personalizar</button><button class="btn" type="button" data-act="report">${ic("download")}Resumo em CSV</button>${ro("charges.manage",`<button class="btn p" type="button" data-act="charge">${ic("plus")}Nova cobrança</button>`)}`)}
 <div class="hero" data-blk="receita">
  <section class="card glow mrr rise" style="--d:1"><div class="row w" style="align-items:flex-start"><div><div class="muted small" style="font-weight:550">Receita mensal recorrente</div>
   <div class="row" style="margin-top:10px;align-items:center;gap:12px"><span class="big"><span data-count="${mrr()}" data-fmt="brl">R$ 0,00</span></span>${deltaPill(dl,"sem histórico de 30 dias")}</div>
   <div class="row w small" style="margin-top:10px;gap:18px;color:var(--mute)"><span>Anual <b class="num" style="color:var(--ink)" data-count="${mrr()*12}" data-fmt="brl0">0</b></span><span>Ticket médio <b class="num" style="color:var(--ink)">${brl(Math.round(mrr()/Math.max(1,m.activeSubscriptions||0)))}</b></span><span>Recebido em 30 dias <b class="num" style="color:var(--ink)">${brl0(rev30)}</b></span></div></div>
   <span class="sp"></span><div class="seg" role="group" aria-label="Período">${[["30","30 dias"],["90","90 dias"],["365","12 meses"]].map(([k,l])=>`<button type="button" data-range="${k}" class="${S.range===k?"on":""}">${l}</button>`).join("")}</div></div>
   <div id="heroBox" style="margin-top:16px">${ser?`<div class="chart" id="hero"><svg role="img" aria-label="Receita recorrente no período"></svg><div class="tip"></div></div><div class="legend" style="margin-top:6px"><span><i style="background:var(--brand)"></i>Receita recorrente</span>${ser.fc.length?`<span><i class="dsh"></i>Tendência</span><span><i style="background:var(--brand);opacity:.18"></i>Faixa provável</span>`:""}</div>`:collect(`O gráfico usa uma fotografia diária da receita, gravada sempre que a Central abre. A primeira foi em <b>${fmtDay((D.dash?.mrrHistory||[])[0]?.day||spToday())}</b>; a linha aparece a partir do segundo dia.`,"trend")}</div></section>
  <section class="card brief rise" style="--d:2"><div class="bh"><span class="mascot" data-mascot>${MASCOT}</span><div style="flex:1"><h2>Resumo de agora</h2><p class="sub">Calculado com os números reais do painel</p></div></div>
   <p style="margin:14px 0 6px;font-size:14px;line-height:1.5"><span id="typed" class="typed"></span></p>
   <div>
    <div class="bitem fade" style="--d:6"><span class="ico" style="background:var(--good-soft);color:var(--good)">${ic("trend")}</span><span><b>${plural(newDay,"conta nova","contas novas")}</b> desde ontem · <b>${m.activeUsers30d||0}</b> pessoas ativas no mês (${pct((m.activeUsers30d||0)/Math.max(1,m.users||people.length)*100)}).</span></div>
    <div class="bitem fade" style="--d:7"><span class="ico" style="background:var(--info-soft);color:var(--info)">${ic("hourglass")}</span><span><b>${plural(ts.length,"teste acaba","testes acabam")}</b> em até 3 dias · ${plural(sg.trial||s.teste,"pessoa","pessoas")} em teste agora.</span><button class="btn sm" data-go="acessos" type="button">Ver</button></div>
    <div class="bitem fade" style="--d:8"><span class="ico" style="background:var(--bad-soft);color:var(--bad)">${ic("receipt")}</span><span><b>${plural(od.length,"cobrança vencida","cobranças vencidas")}</b>${od.length?` somam ${brl(odSum)}`:""}.</span><button class="btn sm" data-go="cobrancas" type="button">Ver</button></div>
    <div class="bitem fade" style="--d:9"><span class="ico" style="background:var(--brand-soft);color:var(--brand-ink)">${ic("sparkle")}</span><span><b>${plural(aiToday,"conversa","conversas")}</b> com o Pulsinho hoje · <b>${int(m.whatsappReceived30d||0)}</b> mensagens no WhatsApp em 30 dias.</span></div>
   </div></section></div>
 <div class="kpis" data-blk="numeros">${[["Pessoas na base",m.users||people.length,"int","users","var(--c4)",(D.dash?.accountsByDay||[]).slice(-30).map(x=>x.total),`+${m.newUsers30d||0}`,"em 30 dias",true],
  ["Assinaturas ativas",m.activeSubscriptions||0,"int","crown","var(--c1)",(D.dash?.mrrHistory||[]).slice(-30).map(x=>x.activeSubscriptions),(()=>{const a=mrrAgo(30);return a?`${(m.activeSubscriptions||0)-a.activeSubscriptions>=0?"+":""}${(m.activeSubscriptions||0)-a.activeSubscriptions}`:""})(),mrrAgo(30)?"em 30 dias":since(),true],
  ["Em teste",sg.trial??s.teste,"int","gift","var(--c2)",null,plural(ts.length,"acaba","acabam"),"em até 3 dias",ts.length===0],
  ["A receber",pendSum(),"brl0","wallet","var(--c3)",null,plural(od.length,"vencida","vencidas"),od.length?brl0(odSum):"",od.length===0]].map(([l,v,f,i,c,d,dl2,ds,up],k)=>`<article class="card glow kpi rise" style="--d:${3+k}"><div class="lab">${ic(i)}${l}</div><div class="val"><span data-count="${v}" data-fmt="${f}">0</span></div><div class="foot">${dl2?`<span class="delta ${up?"":"dn"}" style="height:20px">${up&&dl2.startsWith("+")?ic("arrow-up"):""}${esc(dl2)}</span>`:""}${esc(ds)}</div>${d&&d.length>1?`<div style="margin-top:10px"><svg class="spark" data-sp="${k}" aria-hidden="true"></svg></div>`:""}</article>`).join("")}</div>
 <section class="card glow clive rise mb" id="cLive" data-blk="aovivo" style="--d:3"><div class="row w" style="gap:16px;align-items:center"><span class="hico" style="color:var(--good)">${ic("pulse")}</span><div><div class="small muted">Agora no app</div><div class="row" style="gap:10px;align-items:baseline"><b class="num" id="cLiveN" style="font-size:26px;letter-spacing:-.04em">${online}</b><span class="live"><i></i>${PREFS.live==="pause"?"pausado":"ao vivo"}</span></div></div><div class="avs" id="cLiveAv">${avStack()}</div><div class="cspark"><svg class="spark" id="cLiveSp" aria-hidden="true"></svg><small class="muted">acessos por hora, hoje</small></div><span class="sp"></span><button class="btn" type="button" data-go="aovivo">Ver ao vivo${ic("arrow-right")}</button></div></section>
 <div class="grid g-a mb" data-blk="acoes">
  <section class="card rise" style="--d:7"><div class="hd"><span class="hico">${ic("bolt")}</span><div><h2>Fila de ações</h2><p class="sub">Resolva daqui. Cada ação entra na auditoria.</p></div><span class="pill br" id="tcount">${plural(tasks.length,"pendente","pendentes")}</span></div>
   <div class="list" id="tasks">${tasks.map((t,i)=>taskHtml(t,i)).join("")||`<div class="empty">${ic("check-circle")}Tudo em dia por agora.</div>`}</div></section>
  <section class="card rise" style="--d:8"><div class="hd"><span class="hico">${ic("pulse")}</span><div><h2>Saúde do sistema</h2><p class="sub"><b class="num" style="color:${SVCS.every(s=>s.st==="ok")?"var(--good)":"var(--warn)"}">${SVCS.filter(s=>s.st==="ok").length} de ${SVCS.length}</b> serviços em ordem · estado real do servidor</p></div><button class="btn sm g" data-go="pulsinho" type="button">Detalhes${ic("arrow-right")}</button></div>
   ${SVCS.length?svcHub():""}<div class="svlist">${SVCS.map(v=>`<div class="svl ${v.st}"><span class="nm"><span class="sdot ${v.st}"></span>${esc(v.n)}</span><span class="svm">${esc(v.m)}</span><span class="pill ${v.st}"><i></i>${v.st==="ok"?"Ok":v.st==="ba"?"Falha":"Atenção"}</span></div>`).join("")||`<div class="empty">${ic("info")}Sem dados das integrações.</div>`}</div></section></div>
 <div class="grid g-c mb" data-blk="planos">
  <section class="card rise" style="--d:9"><div class="hd"><span class="hico">${ic("bars")}</span><div><h2>Receita recebida por plano</h2><p class="sub">Últimos 12 meses · cobranças pagas (Pix e Stripe)</p></div></div>
   ${R12.some(x=>x.totalCents>0)?`<div class="legend" style="margin-bottom:14px" id="revleg"></div><div class="cols" id="revcols"></div>`:collect("Nenhuma cobrança paga nos últimos 12 meses. Quando houver, a receita aparece aqui separada por plano.","receipt")}</section>
  <section class="card rise" style="--d:10"><div class="hd"><span class="hico">${ic("sparkle")}</span><div><h2>Uso do Pulsinho</h2><p class="sub">Conversas com a IA por dia · 14 dias</p></div><b class="num">${int(ai30)}<small class="muted" style="font-weight:400"> em 30 dias</small></b></div>
   ${ai30?`<div class="cols" id="aicols" style="height:170px"></div>`:collect(`Nenhuma conversa registrada ainda (${since()}).`,"sparkle")}
   <div class="dash"></div><div class="row small w" style="gap:16px"><span class="muted">Hoje</span><b class="num">${int(aiToday)}</b><span class="muted">Por pessoa ativa (30 dias)</span><b class="num">${(ai30/Math.max(1,D.stats?.mau||0)).toFixed(1).replace(".",",")}</b><span class="sp"></span><span class="tiny muted">Custo em R$ fica no painel da Vercel</span></div></section></div>
 <div class="grid g2 mb" data-blk="funil">
  <section class="card rise" style="--d:11"><div class="hd"><span class="hico">${ic("filter")}</span><div><h2>Marcos de uso</h2><p class="sub">Quantas contas chegaram a cada marco</p></div></div>
   <div class="fun">${F.map(([l,v],i)=>`<div class="st"><span>${l}</span><div class="tr2"><i style="width:${Math.max(6,v/Math.max(1,F[0][1])*100)}%;--d:${i}">${int(v)}</i></div><span class="v">${pct(v/Math.max(1,F[0][1])*100)}<small>da base</small></span></div>`).join("")}</div></section>
  <section class="card rise" style="--d:12"><div class="hd"><span class="hico">${ic("grid")}</span><div><h2>Retenção por semana de entrada</h2><p class="sub">Quem chegou em cada semana e voltou nas seguintes</p></div></div>
   ${coh.length?`<div class="coh"><span></span>${Array.from({length:8},(_,i)=>`<span class="h">S${i+1}</span>`).join("")}${(D.stats.cohorts||[]).map((c,r)=>{const lab=fmtDay(c.week);return`<span class="l">${lab}<small>${plural(c.size,"pessoa","pessoas")}</small></span>${Array.from({length:8},(_,i)=>{if(c.retained[i]==null||!c.size)return`<span></span>`;const v=Math.round(c.retained[i]/c.size*100);return`<span class="c" style="--d:${r*8+i};background:color-mix(in srgb,var(--brand) ${Math.round(12+v*.78)}%,var(--panel2));color:${v>52?"#fff":"var(--ink2)"}" title="${lab} · semana ${i+1}: ${v}% (${c.retained[i]} de ${c.size})">${v}</span>`}).join("")}`}).join("")}</div>
   <div class="ramp" style="margin-top:12px"><span>0%</span><div>${[15,35,55,75,95].map(x=>`<i style="background:color-mix(in srgb,var(--brand) ${Math.round(12+x*.78)}%,var(--panel2))"></i>`).join("")}</div><span>100% voltaram</span></div>`:collect(`A retenção usa a primeira visita registrada de cada pessoa (${since()}). As semanas aparecem conforme novas contas chegam.`,"grid")}</section></div>
 <div class="grid g-c" data-blk="uso">
  <section class="card rise" style="--d:13"><div class="hd"><span class="hico">${ic("clock")}</span><div><h2>Quando as pessoas usam</h2><p class="sub">Aberturas do app por dia da semana e hora · 30 dias</p></div></div>
   ${heat&&peak?`<div class="heat"><span></span>${Array.from({length:24},(_,h)=>`<span class="h">${h}</span>`).join("")}${DW.map((d,r)=>`<span class="l">${d}</span>${heat[r].map((v,h)=>`<span class="c" style="--d:${h+r*3};background:color-mix(in srgb,var(--brand) ${Math.round(6+v/hmax*90)}%,var(--panel2))" title="${d} ${h}h · ${plural(v,"abertura","aberturas")}"></span>`).join("")}`).join("")}</div>
   <div class="row" style="margin-top:12px;justify-content:space-between"><div class="ramp"><span>menos</span><div>${[.1,.3,.5,.7,.9].map(x=>`<i style="background:color-mix(in srgb,var(--brand) ${Math.round(6+x*90)}%,var(--panel2))"></i>`).join("")}</div><span>mais</span></div><span class="small muted">Pico: <b style="color:var(--ink)">${DW[peak[0]]}, ${peak[1]}h</b> · boa hora para lembretes</span></div>`:collect(`O mapa aparece com os primeiros acessos registrados (${since()}).`,"clock")}</section>
  <section class="card rise" style="--d:14"><div class="hd"><span class="hico">${ic("bell")}</span><div><h2>Atividade recente</h2><p class="sub">Acessos ao app e ações da equipe, sem conteúdo pessoal</p></div><span class="live"><i></i>agora</span></div><div class="feed" id="feed"></div></section></div>`};
function feedItems(){const acc=(D.live?.log||[]).slice(0,10).map(r=>({t:r.startAt,c:r.channel==="whatsapp"?"good":"info",i:devIcon(r.device,r.channel),h:`<span class="who2">${esc(firstName(r.name)||mask(r.email)||"Alguém")}</span> ${r.channel==="whatsapp"?"conversou pelo WhatsApp":"abriu o app"}`,s:`${areaN(r.area)} · ${devLabel(r.device,r.channel)}`}));
 const aud=AUD.slice(0,10).map(a=>({t:a.at,c:"brand",i:AUDK[a.k][0],h:`<span class="who2">${esc(a.who)}</span> ${esc(a.what)}`,s:AUDK[a.k][2]}));
 return[...acc,...aud].filter(x=>x.t).sort((a,b)=>String(b.t).localeCompare(String(a.t))).slice(0,8)}
const feedItem=x=>`<div class="fe"><span class="d" style="background:var(--${x.c}-soft);color:var(--${x.c==="brand"?"brand-ink":x.c})">${ic(x.i)}</span><span>${x.h}<small>${esc(x.s)}</small></span><time data-iso="${esc(x.t)}">${relTime(x.t)}</time></div>`;
function drawFeed(){const f=$("#feed");if(!f)return;const L=feedItems();f.innerHTML=L.map(feedItem).join("")||`<div class="empty">${ic("bell")}Nada registrado ainda.</div>`}
V.central.after=()=>{if(PREFS.simple)return;const m=$("#main");const order=PREFS.blocks;const map=Object.fromEntries($$("[data-blk]",m).map(n=>[n.dataset.blk,n]));order.forEach(([k,on])=>{const n=map[k];if(n){n.hidden=!on;m.append(n)}});
 const ser=serK(S.range);HERO=ser?lineChart($("#hero"),{...ser,color:"var(--brand)",fmt:v=>brl(Math.round(v)),axis:axisBrl,h:260}):null;
 const R12=D.dash?.revenueByMonth||[];if($("#revcols")){const ids=[...new Set(R12.flatMap(x=>Object.keys(x.byPlan||{})))];const tot=id=>R12.reduce((a,x)=>a+(x.byPlan?.[id]||0),0);ids.sort((a,b)=>tot(b)-tot(a));
  const top=ids.slice(0,4),rest=ids.slice(4);const series=top.map(id=>({name:id==="avulsa"?"Avulsas":plan(id).name,color:id==="avulsa"?"var(--c6)":`var(--c${plan(id).col})`,values:R12.map(x=>x.byPlan?.[id]||0)}));if(rest.length)series.push({name:"Outros",color:"var(--c5)",values:R12.map(x=>rest.reduce((a,id)=>a+(x.byPlan?.[id]||0),0))});
  $("#revleg").innerHTML=series.map(s=>`<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join("");
  stackCols($("#revcols"),{labels:R12.map(x=>mfmt(new Date(Date.parse(x.month+"-15T12:00:00")))),fcFrom:99,fmt:v=>brl0(v),series})}
 const aiDays=(D.stats?.days||[]).slice(-14);if($("#aicols"))stackCols($("#aicols"),{labels:aiDays.map(d=>sd(new Date(Date.parse(d.day+"T12:00:00")))),ticks:i=>i%3===1,fcFrom:99,fmt:v=>plural(Math.round(v),"conversa","conversas"),axis:v=>Math.round(v),series:[{name:"Conversas",color:"var(--c1)",values:aiDays.map(d=>d.ai)}]});
 const kd=[(D.dash?.accountsByDay||[]).slice(-30).map(x=>x.total),(D.dash?.mrrHistory||[]).slice(-30).map(x=>x.activeSubscriptions)],kc=["var(--c4)","var(--c1)"];$$("[data-sp]").forEach(s=>spark(s,kd[s.dataset.sp],kc[s.dataset.sp]));
 const hrs=(D.live?.today?.hours||[]).slice(0,(D.live?.hour??new Date().getHours())+1);spark($("#cLiveSp"),hrs.length>1?hrs:[0,0],"var(--good)");
 drawFeed();
 const tt=$("#typed"),m2=D.dash?.metrics||{};const dl=mrrDelta();const txt=mrr()?`Receita recorrente de ${brl(mrr())} com ${plural(m2.activeSubscriptions||0,"assinatura ativa","assinaturas ativas")}${dl!==null?`, ${dl>=0?"alta":"queda"} de ${Math.abs(dl).toFixed(1).replace(".",",")}% em 30 dias`:""}.`:`Ainda sem receita recorrente. ${plural(m2.users||people.length,"conta criada","contas criadas")}, ${plural(m2.activeUsers30d||0,"ativa","ativas")} no mês.`;
 if(!tt)return;if(RM){tt.textContent=txt;tt.classList.remove("typed")}else{let i=0;const ty=setInterval(()=>{if(!document.body.contains(tt)){clearInterval(ty);return}tt.textContent=txt.slice(0,++i);if(i>=txt.length){clearInterval(ty);setTimeout(()=>tt.classList.remove("typed"),1500)}},16)}};
function setRange(k){S.range=k;$("#dateLab").textContent={"30":"30 dias","90":"90 dias","365":"12 meses"}[k];$$("[data-range]").forEach(b=>b.classList.toggle("on",b.dataset.range===k));thumbs($("#main"));const ser=serK(k);if(HERO&&ser&&$("#hero"))HERO.update(ser);else if(S.route==="central")refresh()}

/* ---------- modo simples ---------- */
function simpleCentral(){const ts=trialSoon(),od=overdue(),tasks=centralTasks().filter(t=>t.k[0]==="t"||t.k[0]==="c"||t.k[0]==="e"),dl=mrrDelta();
 return ph(greet(),`Modo simples · só o essencial, em poucas palavras`,`<button class="btn" type="button" data-mode="full">${ic("grid")}Ver painel completo</button>`)+
 `<div class="easy3"><article class="card glow ez rise" style="--d:1"><span class="ezi" style="background:var(--good-soft);color:var(--good)">${ic("wallet")}</span><small>Você recebe por mês</small><b data-count="${mrr()}" data-fmt="brl">0</b><p>${dl!==null?`${deltaPill(dl)} em 30 dias`:`${plural(D.dash?.metrics?.activeSubscriptions||0,"assinatura ativa","assinaturas ativas")}`}</p></article>
  <article class="card glow ez rise" style="--d:2"><span class="ezi" style="background:var(--brand-soft);color:var(--brand-ink)">${ic("pulse")}</span><small>Usando o app agora</small><b id="cLiveN">${D.live?.online?.length||0}</b><p class="avs" id="cLiveAv">${avStack()}</p></article>
  <article class="card glow ez rise" style="--d:3"><span class="ezi" style="background:var(--warn-soft);color:var(--warn)">${ic("bell")}</span><small>Precisam de você</small><b>${tasks.length}</b><p>${plural(ts.length,"teste acabando","testes acabando")} · ${plural(od.length,"pagamento atrasado","pagamentos atrasados")}</p></article></div>
 <h2 class="sh rise" style="--d:4">O que você quer fazer?</h2>
 <div class="tiles">${[["receipt","Cobrar alguém","Cria a cobrança e o lembrete para enviar","act:charge","charges.manage"],["gift","Dar teste grátis","Libera um plano por alguns dias","act:easy-trial","users.access"],["pulse","Ver quem está online","Acessos em tempo real","go:aovivo","view"],["wallet","Ver cobranças","Quem pagou e quem falta pagar","go:cobrancas","view"],["layers","Mudar preço de plano","Com prévia antes de publicar","go:planos","plans.manage"],["user-plus","Chamar alguém para ajudar","Dê acesso só ao que a pessoa precisa","act:invite-team","admins.manage"]].filter(x=>x[4]==="admins.manage"?ME.isOwner:can(x[4])).map(([i,t,d,a],k)=>{const[ty,v]=a.split(":");return`<button type="button" class="tile rise" style="--d:${5+k}" ${ty==="go"?`data-go="${v}"`:`data-act="${v}"`}><span class="ti">${ic(i)}</span><b>${t}</b><small>${d}</small>${ic("arrow-right","i go")}</button>`}).join("")}</div>
 <section class="card rise" style="--d:12"><div class="hd"><span class="hico">${ic("check-circle")}</span><div><h2>Para resolver hoje</h2><p class="sub">Um toque e pronto. Tudo fica registrado.</p></div><span class="pill br" id="tcount">${plural(tasks.length,"pendente","pendentes")}</span></div>
  <div class="list" id="tasks">${tasks.map((t,i)=>taskHtml(t,i,13,true)).join("")||`<div class="empty">${ic("check-circle")}Tudo em dia.</div>`}</div></section>`}

/* ============================ AO VIVO ============================ */
let liveT=null,accF="todos",accQ="",liveBusy=false,liveFails=0;
const LIVE_MS={real:20000,"60s":60000};
const avStack=()=>{const L=D.live?.online||[];return L.slice(0,6).map((o,i)=>avatar({id:personOf(o.uid)?.id||i,name:o.name||o.email,photo:o.photoURL},"s")).join("")+(L.length>6?`<span class="av s more">+${L.length-6}</span>`:"")};
const onItem=o=>{const p=personOf(o.uid);return`<div class="oli" data-on="${esc(o.uid)}" ${p?`data-open="${p.id}"`:""}>${avatar({id:p?.id||0,name:o.name||o.email,photo:o.photoURL},"s",true)}<div class="t"><b>${esc(o.name||mask(o.email)||"Sem nome")}</b><small>${ic(o.channel==="whatsapp"?"whatsapp":areaI(o.area))}${o.channel==="whatsapp"?"Conversa no WhatsApp":`${areaN(o.area)} · ${devLabel(o.device,o.channel)}`}</small></div><time data-iso="${esc(o.sessionStartAt||"")}">${relTime(o.sessionStartAt)}</time></div>`};
function liveStart(){clearInterval(liveT);liveT=null;if(PREFS.live!=="pause")liveT=setInterval(liveTick,LIVE_MS[PREFS.live]||20000);livePill()}
function livePill(){const n=D.live?.online?.length||0,b=$("#onN");if(b){const from=+b.textContent||0;if(from!==n&&!RM)tween(500,k=>b.textContent=Math.round(from+(n-from)*k));else b.textContent=n}$("#livePill")?.classList.toggle("paused",PREFS.live==="pause");const nb=$('#nav [data-go="aovivo"] .nb');if(nb)nb.textContent=n}
async function liveFetch(){const cur=D.live?.cursor||"";const r=await request("live",undefined,cur?{cursor:cur}:{});
 if(r.incremental&&D.live){const seen=new Set(D.live.log.map(x=>x.id));const fresh=r.log.filter(x=>!seen.has(x.id));const byId=new Map(r.log.map(x=>[x.id,x]));r.log=[...fresh,...D.live.log.map(x=>byId.get(x.id)||x)].slice(0,80);
  // sessões antigas que ainda estão abertas: atualiza a duração com quem está online
  const on=new Map(r.online.map(o=>[o.uid,o]));r.log=r.log.map(x=>{const o=on.get(x.uid);if(x.online&&!o)return{...x,online:false};if(o&&x.startAt&&o.sessionStartAt===x.startAt)return{...x,online:true,seconds:o.seconds};return x});r._fresh=fresh}
 else r._fresh=[];return r}
async function liveTick(force){if(liveBusy||(!force&&document.hidden))return;liveBusy=true;try{const prev=D.live;const r=await liveFetch();D.live=r;liveFails=0;
  const before=new Set((prev?.online||[]).map(o=>o.uid)),now=new Set(r.online.map(o=>o.uid));const joined=r.online.filter(o=>!before.has(o.uid)),left=[...before].filter(u=>!now.has(u));
  livePill();if(S.route==="aovivo")liveDraw(prev?joined:[],prev?left:[]);
  if(S.route==="central"){const c=$("#cLiveN");if(c)c.textContent=r.online.length;const av=$("#cLiveAv");if(av)av.innerHTML=avStack();drawFeed()}
  $$("time[data-iso]").forEach(t=>t.textContent=relTime(t.dataset.iso));
  if(prev&&PREFS.alerts.online&&joined.length&&!$("#modal.on"))toast(joined.length===1?`${firstName(joined[0].name)||"Alguém"} abriu o app agora`:`${joined.length} pessoas abriram o app agora`,"","pulse")}
 catch(err){liveFails++;if(liveFails===3)toast(`A atualização ao vivo falhou: ${errText(err)}`,"","alert");if(err.status===401||err.status===403){clearInterval(liveT);liveT=null}}
 finally{liveBusy=false}}
document.addEventListener("visibilitychange",()=>{if(!document.hidden&&booted&&PREFS.live!=="pause")liveTick()});
function liveDraw(joined,left){const L=$("#onlist");if(L){left.forEach(u=>{const el=$(`[data-on="${CSS.escape(u)}"]`,L);if(el){el.classList.add("bye");setTimeout(()=>el.remove(),420)}});
  joined.forEach(o=>{L.insertAdjacentHTML("afterbegin",onItem(o));L.firstElementChild.classList.add("hi")});$(".empty",L)?.remove();if(!(D.live.online||[]).length&&!left.length)L.innerHTML=`<div class="empty">${ic("moon")}Ninguém com o app aberto agora.</div>`}
 const k2=$("#kOn2");if(k2)k2.textContent=D.live.online.length;const k=$("#kOn");if(k){const from=+k.textContent||0,to=D.live.online.length;tween(500,x=>k.textContent=Math.round(from+(to-from)*x))}
 const t=$("#kToday");if(t)t.textContent=int(D.live.today.sessions);
 if((D.live._fresh||[]).length||joined.length||left.length)accRows(true);if(HOURLY&&$("#hourly")){HOURLY=hourlyChart()}}
const hourly=()=>{const h=D.live?.hour??new Date().getHours();return{today:(D.live?.today?.hours||[]).slice(0,h+1),yest:D.live?.yesterday?.hours||Array(24).fill(0)}};
function hourlyChart(){const{today,yest}=hourly();return multiLine($("#hourly"),{id:"hr",labels:Array.from({length:24},(_,h)=>`${h}h`),series:[{name:"Hoje",color:"var(--brand)",values:today.length>1?today:[...today,today[0]||0]},{name:"Ontem",color:"var(--mute)",values:yest,dash:true}],fmt:v=>plural(Math.round(v),"acesso","acessos"),axis:v=>Math.round(v),h:240,now:true})}
const pctParts=(obj,names,icons,colors)=>{const tot=Object.values(obj||{}).reduce((a,b)=>a+b,0);if(!tot)return null;return Object.entries(obj).filter(([,v])=>v>0).sort((a,b)=>b[1]-a[1]).slice(0,4).map(([k,v],i)=>[names[k]||areaN(k),Math.max(1,Math.round(v/tot*100)),colors[i],icons[k]||"grid"])};
V.aovivo=()=>{const L=D.live||{online:[],log:[],today:{hours:[]},yesterday:{hours:[]}},st=D.stats||{},T=L.today||{},Y=L.yesterday||{},hr=L.hour??new Date().getHours();
 const sumTo=(a,n)=>(a||[]).slice(0,n+1).reduce((x,y)=>x+y,0);const tNow=sumTo(T.hours,hr),yNow=sumTo(Y.hours,hr),vs=yNow?Math.round((tNow/yNow-1)*100):null;
 const avgT=T.sessions?T.sessionSeconds/T.sessions:0,avgY=Y.sessions?Y.sessionSeconds/Y.sessions:0;const days=st.days||[];const dauAvg=days.length?Math.round(days.reduce((a,d)=>a+d.users,0)/days.length):0;
 const cols=["var(--c1)","var(--c2)","var(--c4)","var(--c3)"];const devs=pctParts(st.devices,DEV_N,DEV_I,cols),chans=pctParts(st.channels,{app:"App",whatsapp:"WhatsApp"},{app:"phone",whatsapp:"whatsapp"},cols);
 const areasT=Object.entries(st.areas||{}).sort((a,b)=>b[1]-a[1]).slice(0,6),aMax=areasT[0]?.[1]||1,aTot=areasT.reduce((a,x)=>a+x[1],0)||1;
 return ph("Acessos em tempo real",`Quem está usando o PulseNote agora e como foi o dia · <span class="live"><i></i>${PREFS.live==="pause"?"pausado":PREFS.live==="60s"?"a cada 1 min":"a cada 20 s"}</span>`,`<div class="seg" role="group" aria-label="Atualização">${[["real","Tempo real"],["60s","1 min"],["pause","Pausar"]].map(([k,l])=>`<button type="button" data-pref="live" data-v="${k}" class="${PREFS.live===k?"on":""}">${l}</button>`).join("")}</div>`)+
 `<div class="kpis">${[["Online agora",L.online.length,"kOn","pulse","var(--good)","com o app aberto nos últimos 5 min"],["Acessos hoje",T.sessions||0,"kToday","bolt","var(--c1)",vs===null?"ontem não teve acesso até esta hora":`${vs>=0?"+":""}${vs}% sobre ontem neste horário`],["Pessoas únicas hoje",T.uniqueUsers||0,"","users","var(--c4)",`${pct((T.uniqueUsers||0)/Math.max(1,people.length)*100)} da base`],["Tempo médio por acesso",0,"","clock","var(--c3)",avgY?`ontem ${durTxt(avgY)}`:"sem acessos ontem"]].map(([l,v,id,i,c,s],k)=>`<article class="card glow stat rise" style="--d:${k}"><div class="lab"><span style="color:${c}">${ic(i)}</span>${l}${k===0?`<span class="live" style="margin-left:auto"><i></i></span>`:""}</div><div class="val">${k===3?esc(avgT?durTxt(avgT):"—"):`<span ${id?`id="${id}"`:""} data-count="${v}" data-fmt="int">0</span>`}</div><div class="small muted">${s}</div></article>`).join("")}</div>
 <div class="grid g-a mb"><section class="card rise" style="--d:4"><div class="hd"><span class="hico">${ic("trend")}</span><div><h2>Acessos por hora</h2><p class="sub">Hoje comparado com ontem · cada acesso é uma abertura do app ou conversa no WhatsApp</p></div></div>
  <div class="chart" id="hourly"><svg role="img" aria-label="Acessos por hora, hoje e ontem"></svg><div class="tip"></div></div>
  <div class="legend" style="margin-top:8px"><span><i style="background:var(--brand)"></i>Hoje</span><span><i class="dsh" style="border-color:var(--mute)"></i>Ontem</span>${Math.max(...(Y.hours||[0]))?`<span class="muted">Pico de ontem: <b style="color:var(--ink)">${(Y.hours||[]).indexOf(Math.max(...Y.hours))}h · ${plural(Math.max(...Y.hours),"acesso","acessos")}</b></span>`:""}</div></section>
 <section class="card rise" style="--d:5"><div class="hd"><span class="hico">${ic("users")}</span><div><h2>Online agora</h2><p class="sub">Área do app aberta e aparelho, sem conteúdo</p></div><span class="live"><i></i><b id="kOn2">${L.online.length}</b></span></div>
  <div class="onlist" id="onlist">${L.online.map(onItem).join("")||`<div class="empty">${ic("moon")}Ninguém com o app aberto agora.</div>`}</div></section></div>
 <div class="grid g-c mb"><section class="card rise" style="--d:6"><div class="hd"><span class="hico">${ic("bars")}</span><div><h2>Pessoas ativas por dia</h2><p class="sub">Últimos 30 dias · quem abriu o app ou conversou ao menos uma vez no dia</p></div></div>
  <div class="tri mb"><div><small>Por dia (média)</small><b class="num">${dauAvg}</b></div><div><small>Na semana</small><b class="num">${st.wau||0}</b></div><div><small>No mês</small><b class="num">${st.mau||0}</b></div><div><small>Fidelidade</small><b class="num" style="color:var(--good)">${st.mau?pct(Math.min(100,dauAvg/st.mau*100)):"—"}</b><em>volta todo dia</em></div></div>
  ${days.some(d=>d.users)?`<div class="cols" id="daucols" style="height:230px;gap:4px"></div>`:collect(`Os dias aparecem conforme os acessos são registrados (${since()}).`,"bars")}</section>
 <section class="card rise" style="--d:7"><div class="hd"><span class="hico">${ic("monitor")}</span><div><h2>Como acessam</h2><p class="sub">Últimos 30 dias</p></div></div>
  ${devs?`<h3 class="h3">Aparelho</h3>${splitBar(devs)}`:""}${chans?`<h3 class="h3" style="margin-top:18px">Por onde</h3>${splitBar(chans)}`:""}
  ${areasT.length?`<h3 class="h3" style="margin-top:18px">Áreas mais abertas</h3>${areasT.map(([a,v],i)=>`<div class="costrow" style="padding:5px 0"><div class="t"><span>${ic(areaI(a))} ${areaN(a)}</span><b>${pct(v/aTot*100)}</b></div><div class="bar"><i style="width:${v/aMax*100}%;--d:${i}"></i></div></div>`).join("")}`:""}
  ${!devs&&!chans&&!areasT.length?collect(`Sem acessos registrados ainda (${since()}).`,"monitor"):""}</section></div>
 <section class="card rise mb" style="--d:8;padding:0;overflow:clip"><div style="padding:18px 18px 0"><div class="hd" style="margin-bottom:12px"><span class="hico">${ic("list")}</span><div><h2>Últimos acessos <span class="new">Ao vivo</span></h2><p class="sub">Novos acessos entram no topo. Toque numa linha para abrir a ficha.</p></div></div>
  <div class="tools" style="margin-bottom:12px"><label class="srch" style="max-width:280px">${ic("search")}<input class="in" id="accq" placeholder="Buscar pessoa" value="${esc(accQ)}"></label><div class="chips">${[["todos","Todos"],["cel","Celular"],["pc","Computador"],["wa","WhatsApp"]].map(([k,l])=>`<button type="button" class="chip ${accF===k?"on":""}" data-accf="${k}">${l}</button>`).join("")}</div></div></div>
  <div id="acclist"></div></section>
 <div class="grid g2"><section class="card rise" style="--d:9"><div class="hd"><span class="hico">${ic("user-plus")}</span><div><h2>Novos e recorrentes</h2><p class="sub">Pessoas por dia nas últimas 2 semanas</p></div></div>
  ${days.slice(-14).some(d=>d.newUsers||d.returningUsers)?`<div class="legend" style="margin-bottom:12px"><span><i style="background:var(--c2)"></i>Voltaram</span><span><i style="background:var(--c1)"></i>Primeira vez</span></div><div class="cols" id="nrcols" style="height:236px;gap:6px"></div>`:collect(`Sem acessos nas últimas 2 semanas (${since()}).`,"user-plus")}</section>
 <section class="card rise" style="--d:10"><div class="hd"><span class="hico">${ic("whatsapp")}</span><div><h2>WhatsApp e Pulsinho</h2><p class="sub">Mensagens recebidas e conversas com a IA por dia · 14 dias</p></div></div>
  ${days.slice(-14).some(d=>d.messages||d.ai)?`<div class="legend" style="margin-bottom:12px"><span><i style="background:var(--c2)"></i>Mensagens no WhatsApp</span><span><i style="background:var(--c1)"></i>Conversas com a IA</span></div><div class="chart" id="wachart"><svg role="img" aria-label="Mensagens e conversas por dia"></svg><div class="tip"></div></div>`:collect(`Sem mensagens registradas ainda (${since()}).`,"whatsapp")}
  <div class="privacy" style="margin-top:12px">${ic("lock")}<span>Só contagens. O texto das mensagens e conversas nunca aparece no painel.</span></div></section></div>`};
function accRows(newTop){const box=$("#acclist");if(!box)return;const q=accQ.toLowerCase();const L=(D.live?.log||[]).filter(a=>(accF==="todos"||(accF==="wa"?a.channel==="whatsapp":accF==="pc"?a.device==="desktop"&&a.channel!=="whatsapp":["ios","android"].includes(a.device)&&a.channel!=="whatsapp"))&&(!q||(a.name+" "+a.email).toLowerCase().includes(q))).slice(0,20);
 box.innerHTML=`<div class="acr th"><span>Pessoa</span><span>Quando</span><span class="c-dev">Aparelho</span><span>Área</span><span class="c-dur">Duração</span><span class="c-14">Últimos 14 dias</span></div>`+(L.map((a,i)=>{const p=personOf(a.uid);const nm=a.name||p?.name||mask(a.email)||"Sem nome";return`<div class="acr ${newTop&&i===0&&(D.live?._fresh||[]).some(f=>f.id===a.id)?"hi":"ent"}" style="--d:${Math.min(i,14)}" ${p?`data-open="${p.id}"`:""}><div class="who">${avatar({id:p?.id||i,name:nm,photo:a.photoURL},"s",a.online)}<span><b>${esc(nm)}</b><small>${p?.planId?esc(plan(p.planId).name):esc(freeName())}</small></span></div><time class="num muted" data-iso="${esc(a.startAt||"")}">${relTime(a.startAt)}</time><span class="c-dev">${ic(devIcon(a.device,a.channel))}${devLabel(a.device,a.channel)}</span><span><span class="pill">${ic(a.channel==="whatsapp"?"whatsapp":areaI(a.area))}${a.channel==="whatsapp"?"WhatsApp":areaN(a.area)}</span></span><span class="c-dur num">${a.online?`<span class="live"><i></i>agora</span>`:durTxt(a.seconds)}</span><span class="c-14">${p?minibars(p.act):""}</span></div>`}).join("")||`<div class="empty">${ic("search")}${(D.live?.log||[]).length?"Nenhum acesso com esse filtro.":`Nenhum acesso registrado ainda (${since()}).`}</div>`)}
V.aovivo.after=()=>{HOURLY=hourlyChart();const days=D.stats?.days||[];const lab=d=>sd(new Date(Date.parse(d.day+"T12:00:00")));
 if($("#daucols"))stackCols($("#daucols"),{labels:days.map(lab),ticks:i=>i%6===5,fcFrom:99,fmt:v=>plural(v,"pessoa","pessoas"),axis:v=>Math.round(v),series:[{name:"Ativas",color:"var(--c4)",values:days.map(d=>d.users)}]});
 const d14=days.slice(-14);if($("#nrcols"))stackCols($("#nrcols"),{labels:d14.map(lab),ticks:i=>i%3===1,fcFrom:99,fmt:v=>plural(v,"pessoa","pessoas"),axis:v=>Math.round(v),series:[{name:"Voltaram",color:"var(--c2)",values:d14.map(x=>x.returningUsers)},{name:"Primeira vez",color:"var(--c1)",values:d14.map(x=>x.newUsers)}]});
 if($("#wachart"))multiLine($("#wachart"),{id:"wa",labels:d14.map(lab),series:[{name:"Mensagens no WhatsApp",color:"var(--c2)",values:d14.map(x=>x.messages)},{name:"Conversas com a IA",color:"var(--c1)",values:d14.map(x=>x.ai)}],fmt:v=>int(v),axis:v=>Math.round(v),h:220});
 accRows();$("#accq").oninput=e=>{accQ=e.target.value;accRows()}};
