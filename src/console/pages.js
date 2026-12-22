/* =====================================================================
   PulseNote · Console · pages.js
   Estado da interface, preferências, navegação, roteador, Central e
   Acessos ao vivo (com atualização automática pelo servidor).
   ===================================================================== */

/* ============================ ESTADO ============================ */
const S={route:"central",sel:new Set(),view:"todas",q:"",sort:["last",1],dense:false,page:1,drawer:null,dtab:"resumo",planSel:"",pv:"month",ctab:"todas",cq:"",dirty:{},audF:"todos",audQ:"",range:"30",read:false,qf:new Set(),permDirty:{},member:null};
const PREF_KEY="pn-console-prefs";
const PREFS=Object.assign({simple:false,home:"central",live:"real",motion:"full",density:"cozy",pcols:{plan:1,st:1,h:1,act:1,last:1,chan:1},views:[],
 alerts:{online:0,appr:1,fail:1,late:1,trial:1}},(()=>{try{return JSON.parse(localStorage.getItem(PREF_KEY))||{}}catch(e){return{}}})());
if(!["real","60s","pause"].includes(PREFS.live))PREFS.live="real";
delete PREFS.blocks;
if(!PREFS.alerts||typeof PREFS.alerts!=="object")PREFS.alerts={online:0,appr:1,fail:1,late:1,trial:1};
const savePrefs=()=>{try{localStorage.setItem(PREF_KEY,JSON.stringify(PREFS))}catch(e){}};
S.dense=PREFS.density==="compact";
document.documentElement.classList.toggle("reduce",PREFS.motion==="reduced");
document.body.classList.toggle("simple",!!PREFS.simple);

/* ============================ NAVEGAÇÃO ============================ */
// Cinco áreas, as mesmas no topo (computador) e na barra de baixo (celular).
const PAGES=[
 {g:"Início",id:"central",n:"Início",s:"Início",ic:"home",k:"c"},
 {g:"Início",id:"relatorios",n:"Relatórios",s:"Relatórios",ic:"bars",k:"d"},
 {g:"Pessoas",id:"pessoas",n:"Pessoas",s:"Pessoas",ic:"users",k:"p",b:()=>people.length},
 {g:"Pessoas",id:"acessos",n:"Testes e acessos",s:"Testes",ic:"gift",k:"a",b:()=>trialSoon().length,bc:"w"},
 {g:"Pessoas",id:"aovivo",n:"Ao vivo",s:"Ao vivo",ic:"pulse",k:"v",b:()=>D.live?.online?.length||0,bc:"g"},
 {g:"Planos",id:"vitrine",n:"Vitrine e lançamentos",s:"Vitrine",ic:"rocket",k:"t"},
 {g:"Planos",id:"planos",n:"Estúdio de planos",s:"Estúdio",ic:"layers",k:"l"},
 {g:"Planos",id:"recursos",n:"Recursos por plano",s:"Recursos",ic:"sliders",k:"r"},
 {g:"Cobranças",id:"cobrancas",n:"Cobranças",s:"Cobranças",ic:"wallet",k:"b",b:()=>overdue().length,bc:"b"},
 {g:"Sistema",id:"pulsinho",n:"Pulsinho e integrações",s:"Pulsinho",ic:"sparkle",k:"i",b:()=>SVCS.filter(s=>s.st!=="ok").length,bc:"w"},
 {g:"Sistema",id:"equipe",n:"Equipe e segurança",s:"Equipe",ic:"shield",k:"e",b:()=>ME.isOwner?APPR.length:0,bc:"w"},
 {g:"Sistema",id:"operacao",n:"Operação",s:"Operação",ic:"wrench",k:"o",b:()=>D.config?.maintenance?.enabled?"!":0,bc:"b"},
 {g:"Sistema",id:"auditoria",n:"Auditoria",s:"Auditoria",ic:"list",k:"u"},
 {g:"Sistema",id:"ajustes",n:"Ajustes do painel",s:"Ajustes",ic:"gear",k:"j"}];
const AREAS=[["Início","home"],["Pessoas","users"],["Planos","layers"],["Cobranças","wallet"],["Sistema","shield"]];
const areaLast={};
const curPage=()=>PAGES.find(x=>x.id===S.route)||PAGES[0];
const areaAlert=g=>PAGES.some(p=>p.g===g&&p.id!==S.route&&p.b&&(p.bc==="b"||p.bc==="w")&&p.b());
/* Troca os botões de uma barra sem recriar os marcadores (.ind/.hov/.blob): assim eles deslizam da aba anterior até a nova em vez de voltar para a esquerda. */
function fillKeep(box,keep,html){if(!box)return;const k=keep.map(c=>{let el=box.querySelector(`:scope>.${c}`);if(!el){el=document.createElement("span");el.className=c;box.prepend(el)}return el});
 [...box.children].forEach(c=>{if(!k.includes(c))c.remove()});box.insertAdjacentHTML("beforeend",html)}
function drawNav(){let g="",h="";for(const p of PAGES){if(p.g!==g){g=p.g;h+=`<div class="navg">${g}</div>`}const b=p.b?p.b():0;h+=`<button type="button" data-go="${p.id}" class="${S.route===p.id?"on":""}" title="${p.n}">${ic(p.ic)}<span>${p.n}</span>${b?`<span class="nb ${p.bc||""}">${b}</span>`:""}</button>`}
 fillKeep($("#nav"),["ind","hov"],h);placeNav();
 const cg=curPage().g;
 fillKeep($("#tabbar"),["blob"],AREAS.map(([a,i])=>`<button type="button" data-area="${a}" class="${cg===a?"on":""}"${cg===a?' aria-current="page"':""}>${ic(i)}<span>${a}</span>${cg!==a&&areaAlert(a)?'<i class="tdot"></i>':""}</button>`).join(""));
 requestAnimationFrame(()=>{const bb=$("#tabbar button.on");slideInd($("#tabbar"),$("#tabbar .blob"),bb,"x")});drawBellDot();drawAreas()}
/* As áreas ficam no topo (pílula deslizante) e as páginas da área numa faixa logo abaixo. */
function drawAreas(){const cur=curPage();areaLast[cur.g]=cur.id;const box=$("#ckAreas");if(!box)return;
 box.innerHTML=AREAS.map(([g,i])=>`<button type="button" data-area="${g}" class="${cur.g===g?"on":""}"${cur.g===g?' aria-current="true"':""}>${ic(i)}<span>${g}</span>${cur.g!==g&&areaAlert(g)?'<i class="adot"></i>':""}</button>`).join("");
 const list=PAGES.filter(p=>p.g===cur.g),sub=$("#ckSub"),sameG=sub.dataset.g===cur.g,sl=sub.scrollLeft;sub.hidden=list.length<2;sub.dataset.g=cur.g;
 sub.innerHTML=`<div class="subin">`+list.map(p=>{const b=p.b?p.b():0;return`<button type="button" data-go="${p.id}" class="${p.id===S.route?"on":""}"${p.id===S.route?' aria-current="page"':""}>${ic(p.ic)}<span>${p.n}</span>${b?`<span class="nb ${p.bc||""}">${b}</span>`:""}</button>`}).join("")+`</div>`;if(sameG)sub.scrollLeft=sl;
 requestAnimationFrame(()=>{slideInd($("#ckAreasWrap"),$("#ckPill"),box.querySelector("button.on"),"x");const s=$("#ckSub button.on");if(!s)return;const l=sub.scrollLeft,r=l+sub.clientWidth;if(s.offsetLeft<l||s.offsetLeft+s.offsetWidth>r)sub.scrollTo({left:Math.max(0,s.offsetLeft-24),behavior:sameG&&!RM?"smooth":"auto"})})}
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
function render(id){if(!V[id])id="central";const same=booted&&id===S.route,main=$("#main"),snap=same?thumbSnap(main):null;S.route=id;
 // Redesenho da mesma página (filtro, aba, salvar) não repete as animações de entrada; numa troca com transição, quem anima é o deslize.
 main.classList.toggle("calm",same);main.classList.toggle("sbk",same&&!!$(".savebar",main));main.classList.toggle("navd",!same&&booted&&!!document.startViewTransition&&!RM);const p=PAGES.find(x=>x.id===id);$("#crumb").innerHTML=`<span class="cg">${p.g}</span>${ic("chev-right")}<b>${p.n}</b>`;
 try{$("#main").innerHTML=V[id]();V[id].after?.()}catch(err){console.error(err);$("#main").innerHTML=ph(p.n,"Não foi possível mostrar esta página")+`<div class="empty">${ic("alert")}Algo deu errado ao desenhar esta tela.<button class="btn sm" type="button" data-act="reload">Tentar de novo</button></div>`}
 if(same)$$("[data-count]",main).forEach(el=>{el.textContent=FMT[el.dataset.fmt||"int"](+el.dataset.count);el.removeAttribute("data-count")});
 drawNav();drawBulk();snap?thumbsFrom(main,snap):thumbs(main);counts(main);rings(main);booted=true;document.title=`${p.n} · PulseNote`}
function go(id,push=true){if(id===S.route&&booted){closeAll();return}closeAll();
 // Direção da troca: páginas mais à frente no menu entram pela direita, as anteriores pela esquerda.
 const a=PAGES.findIndex(x=>x.id===S.route),b=PAGES.findIndex(x=>x.id===id);document.documentElement.dataset.nav=b<a?"back":"fwd";
 preNav(id);const top0=$("#main").getBoundingClientRect().top;vt(()=>{render(id);window.scrollTo({top:0});vtClip(top0)});if(push)try{history.replaceState(null,"","#"+id)}catch(e){}}
/* Marca a área nova na hora do toque: a pílula de cima e a bolinha de baixo já saem andando enquanto a página troca. */
function preNav(id){const g=PAGES.find(x=>x.id===id)?.g;if(!g)return;
 for(const[wrap,box,ind]of[["#tabbar","#tabbar","#tabbar .blob"],["#ckAreasWrap","#ckAreas","#ckPill"]]){const b=$(`${box} [data-area="${g}"]`);if(!b)continue;$$(`${box} [data-area]`).forEach(x=>x.classList.toggle("on",x===b));slideInd($(wrap),$(ind),b,"x")}
 $$("#ckSub [data-go]").forEach(x=>x.classList.toggle("on",x.dataset.go===id))}
/* Na transição: a página que sai fica onde estava (mesmo rolada) e nenhuma das duas desenha por cima da barra de cima ou da de baixo. */
function vtClip(top0){const r=$("#main").getBoundingClientRect(),st=document.documentElement.style,tb=$("#top")?.getBoundingClientRect(),bar=$("#tabbar");
 const barTop=bar&&getComputedStyle(bar).display!=="none"?bar.getBoundingClientRect().top:innerHeight;
 st.setProperty("--vt-dy",Math.round(top0-r.top)+"px");st.setProperty("--vt-ct",Math.max(0,Math.round((tb?tb.bottom:0)-r.top))+"px");st.setProperty("--vt-cb",Math.max(0,Math.round(r.bottom-Math.min(innerHeight,barTop)))+"px")}
function refresh(){const y=scrollY;render(S.route);window.scrollTo({top:y});if(S.drawer)drawDrawer();if(S.member)drawMember()}
window.addEventListener("hashchange",()=>{const id=location.hash.slice(1);if(booted&&id&&id!==S.route)go(id,false)});
/* celular: o topo recolhe ao descer e volta ao subir (só desloca, nada muda de tamanho) */
let topA=0;
addEventListener("scroll",()=>{const t=$("#top"),y=scrollY,on=t.classList.contains("tuck");t.classList.toggle("sc",y>4);
 if(innerWidth>760||y<110||t.querySelector(":focus-visible")||$("#popv").classList.contains("on")){topA=Math.max(0,y);t.classList.remove("tuck");return}
 if(y>document.documentElement.scrollHeight-innerHeight)return;
 if(on?y>topA:y<topA)topA=y;
 if(Math.abs(y-topA)>=14){t.classList.toggle("tuck",y>topA);topA=y}},{passive:true});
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

/* ============================ INÍCIO ============================ */
// Só o que pede decisão: quatro números, o que precisa de você, os planos do app e a saúde do sistema.
// Gráficos e análises ficam em Relatórios.
let HERO=null;
const TASKS_FIRST=4; // o resto da fila abre com "Ver todos"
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
const pctTxt=v=>`${v>=0?"+":"−"}${Math.abs(v).toFixed(1).replace(".",",")}%`;
// Cartão de número que leva para a página com o detalhe.
const kpiLink=([l,v,f,i,to,chip,note,up],k)=>`<a class="card glow kpi kgo rise" href="#${to}" data-go="${to}" style="--d:${1+k}"><div class="lab">${ic(i)}<span>${l}</span>${ic("arrow-right","i kar")}</div><div class="val"><span data-count="${v}" data-fmt="${f}">0</span></div><div class="foot">${chip?`<span class="delta ${up?"":"dn"}">${esc(chip)}</span>`:""}<span>${esc(note)}</span></div></a>`;
// Planos do app com o interruptor da vitrine (a confirmação é a mesma da página Vitrine).
function homePlans(){const ed=can("plans.manage");const L=SAVED.filter(p=>!p.isNew).slice().sort((a,b)=>a.order-b.order);const n={live:0,ready:0,draft:0,off:0};L.forEach(p=>n[tierOf(p).k]++);
 const row=p=>{const t=tierOf(p),paid=p.price>0||p.year>0,price=paid?(p.interval==="year"?`${brl(p.price)}/ano`:`${brl(p.price)}/mês`):"Grátis",subs=p.subs?.active||0;
  const right=t.k==="off"?`<button class="btn sm g" type="button" data-act="vt-edit" data-id="${esc(p.id)}">Editar</button>`
   :`<span class="hpl-st ${t.k==="live"?"on":""}">${t.k==="live"?"No ar":"Fora"}</span><button class="sw" type="button" role="switch" aria-checked="${t.k==="live"}" data-act="vt-toggle" data-id="${esc(p.id)}" aria-label="${esc(p.name)} na vitrine do app" ${ed?"":"disabled"}></button>`;
  return`<div class="hpl-r is-${t.k}" style="--pc:var(--c${p.col})"><span class="hpl-d"></span><span class="hpl-n"><b>${esc(p.name)}</b><small>${price} · ${subs?plural(subs,"assinante","assinantes"):"sem assinantes"}</small></span>${right}</div>`};
 return`<section class="card rise hplans" style="--d:6"><div class="hd"><span class="hico">${ic("rocket")}</span><div><h2>Planos no app</h2><p class="sub">${plural(n.live,"plano no ar","planos no ar")}${n.ready?` · ${plural(n.ready,"pronto para lançar","prontos para lançar")}`:""}</p></div></div>
  ${L.length?`<div class="hpl">${L.map(row).join("")}</div>`:`<div class="empty">${ic("layers")}Nenhum plano criado ainda.${ed?`<button class="btn sm p" type="button" data-act="vt-starter">${ic("sparkle")}Usar planos prontos</button>`:""}</div>`}
  <div class="hpl-f"><button class="btn sm p" type="button" data-go="vitrine">${ic("rocket")}Vitrine e pagamentos</button><button class="btn sm g" type="button" data-go="planos">${ic("layers")}Estúdio de planos</button></div></section>`}
function homeHealth(){const ok=SVCS.filter(s=>s.st==="ok").length,bad=SVCS.filter(s=>s.st!=="ok");
 return`<section class="card hsys rise" style="--d:7"><span class="hico" style="color:${bad.length?"var(--warn)":"var(--good)"}">${ic(bad.length?"alert":"check-circle")}</span><div class="hsys-t"><b>${SVCS.length?`${ok} de ${SVCS.length} serviços em ordem`:"Sem dados das integrações"}</b><small>${bad.length?`${esc(bad.map(s=>s.n).join(", "))} ${bad.length>1?"pedem":"pede"} atenção`:"Pulsinho, WhatsApp, pagamentos e avisos sem falhas agora"}</small></div><span class="hsys-d" aria-hidden="true">${SVCS.map(v=>`<i class="sdot ${v.st}" title="${esc(v.n)}"></i>`).join("")}</span><button class="btn sm g" type="button" data-go="pulsinho">Detalhes${ic("arrow-right")}</button></section>`}
V.central=()=>{if(PREFS.simple)return simpleCentral();const m=D.dash?.metrics||{},sg=D.dash?.segments||{},s=segs(),tasks=centralTasks(),od=overdue(),odSum=od.reduce((a,c)=>a+c.cents,0),ts=trialSoon(),dl=mrrDelta(),a30=mrrAgo(30);
 const subs=m.activeSubscriptions||0,subsD=a30?subs-a30.activeSubscriptions:null;
 const K=[["Receita mensal",mrr(),"brl","wallet","relatorios",dl!==null?pctTxt(dl):"",dl!==null?"em 30 dias":`${brl0(mrr()*12)} por ano`,dl===null||dl>=0],
  ["Assinantes",subs,"int","crown","pessoas",subsD?`${subsD>0?"+":"−"}${Math.abs(subsD)}`:"",subsD!==null?"em 30 dias":`${int(m.users||people.length)} contas na base`,!subsD||subsD>0],
  ["Em teste",sg.trial??s.teste,"int","gift","acessos",ts.length?plural(ts.length,"acaba","acabam"):"",ts.length?"em 3 dias":"nenhum acabando",!ts.length],
  ["A receber",pendSum(),"brl0","receipt","cobrancas",od.length?plural(od.length,"vencida","vencidas"):"",od.length?brl0(odSum):"nada vencido",!od.length]];
 return`${ph(greet(),`${todayLong()} · ${tasks.length?plural(tasks.length,"item pede","itens pedem")+" sua atenção":"tudo em dia por enquanto"}`,ro("charges.manage",`<button class="btn p" type="button" data-act="charge">${ic("plus")}Nova cobrança</button>`))}
 <div class="kpis">${K.map(kpiLink).join("")}</div>
 <div class="grid g-h mb">
  <section class="card rise" style="--d:5"><div class="hd"><span class="hico">${ic("bolt")}</span><div><h2>Precisa de você</h2><p class="sub">Resolva daqui. Cada ação entra na auditoria.</p></div><span class="pill br" id="tcount">${plural(tasks.length,"pendente","pendentes")}</span></div>
   <div class="list" id="tasks">${tasks.map((t,i)=>taskHtml(t,i,6)).join("")||`<div class="empty">${ic("check-circle")}Tudo em dia por agora.</div>`}</div>${tasks.length>TASKS_FIRST?`<button class="btn sm g tmore" type="button" data-act="tasks-all">${ic("chev-down")}Ver todos (${tasks.length})</button>`:""}</section>
  ${homePlans()}</div>
 ${homeHealth()}`};

/* ============================ RELATÓRIOS ============================ */
V.relatorios=()=>{const m=D.dash?.metrics||{},ser=serK(S.range),dl=mrrDelta(),hasLine=!!ser&&ser.values.some(v=>v>0);
 const R12=D.dash?.revenueByMonth||[];const rev30=+m.revenueCents30d||0;const today=D.live?.today||D.stats?.days?.at(-1)||{};
 const J=D.dash?.journey||{};const F=[["Criaram conta",J.accounts||0],["Salvaram algo no app",J.savedData||0],["Ligaram o WhatsApp",J.whatsappLinked||0],["Configuraram lembretes",J.remindersConfigured||0],["Têm plano ativo",J.planAssigned||0]];
 const coh=(D.stats?.cohorts||[]).filter(c=>c.size>0),heat=D.stats?.heat,hmax=heat?Math.max(1,...heat.flat()):1;let peak=null;if(heat){let best=-1;heat.forEach((r,d)=>r.forEach((v,h)=>{if(v>best){best=v;peak=[d,h]}}));if(best<=0)peak=null}
 const DW=["seg","ter","qua","qui","sex","sáb","dom"];const ai30=(D.stats?.days||[]).reduce((a,d)=>a+d.ai,0),aiToday=today.ai||0;
 const acc=(D.dash?.accountsByDay||[]).slice(-30).map(x=>x.total);
 const tiles=[["Pessoas na base",m.users||people.length,"users",`+${int(m.newUsers30d||0)} em 30 dias`,acc.length>1?0:-1],["Ativas no mês",m.activeUsers30d||0,"pulse",`${pct((m.activeUsers30d||0)/Math.max(1,m.users||people.length)*100)} da base`,-1],["Conversas com o Pulsinho",ai30,"sparkle",`${int(aiToday)} hoje · 30 dias`,-1],["Mensagens no WhatsApp",m.whatsappReceived30d||0,"whatsapp","recebidas em 30 dias",-1]];
 return`${ph("Relatórios","Receita, uso e crescimento com os números reais do app",`<button class="btn" type="button" data-act="report">${ic("download")}Baixar CSV</button>`)}
 <div class="hero solo">
  <section class="card glow mrr rise" style="--d:1"><div class="row w" style="align-items:flex-start"><div><div class="muted small" style="font-weight:550">Receita mensal recorrente</div>
   <div class="row" style="margin-top:10px;align-items:center;gap:12px"><span class="big"><span data-count="${mrr()}" data-fmt="brl">R$ 0,00</span></span>${deltaPill(dl,"sem histórico de 30 dias")}</div>
   <div class="row w small" style="margin-top:10px;gap:8px 18px;color:var(--mute)"><span>Anual <b class="num" style="color:var(--ink)" data-count="${mrr()*12}" data-fmt="brl0">0</b></span><span>Ticket médio <b class="num" style="color:var(--ink)">${brl(Math.round(mrr()/Math.max(1,m.activeSubscriptions||0)))}</b></span><span>Recebido em 30 dias <b class="num" style="color:var(--ink)">${brl0(rev30)}</b></span></div></div>
   <span class="sp"></span>${hasLine?`<div class="seg" role="group" aria-label="Período">${[["30","30 dias"],["90","90 dias"],["365","12 meses"]].map(([k,l])=>`<button type="button" data-range="${k}" class="${S.range===k?"on":""}">${l}</button>`).join("")}</div>`:""}</div>
   <div id="heroBox" style="margin-top:16px">${hasLine?`<div class="chart" id="hero"><svg role="img" aria-label="Receita recorrente no período"></svg><div class="tip"></div></div><div class="legend" style="margin-top:6px"><span><i style="background:var(--brand)"></i>Receita recorrente</span>${ser.fc.length?`<span><i class="dsh"></i>Tendência</span><span><i style="background:var(--brand);opacity:.18"></i>Faixa provável</span>`:""}</div>`:collect(mrr()?`A linha do tempo aparece a partir do segundo dia de fotografias da receita (a primeira foi em <b>${fmtDay((D.dash?.mrrHistory||[])[0]?.day||spToday())}</b>).`:"Ainda sem receita recorrente. A linha aparece quando o primeiro plano pago estiver ativo.","trend")}</div></section></div>
 <div class="rtiles mb">${tiles.map(([l,v,i,s,sp],k)=>`<article class="card rtile rise" style="--d:${2+k}"><div class="lab">${ic(i)}<span>${l}</span></div><b class="num" data-count="${v}" data-fmt="int">0</b><small>${esc(s)}</small>${sp>=0?`<svg class="spark" data-sp="${sp}" aria-hidden="true"></svg>`:""}</article>`).join("")}</div>
 <div class="grid g-c mb">
  <section class="card rise" style="--d:6"><div class="hd"><span class="hico">${ic("bars")}</span><div><h2>Receita recebida por plano</h2><p class="sub">Últimos 12 meses · cobranças pagas (Pix e Stripe)</p></div></div>
   ${R12.some(x=>x.totalCents>0)?`<div class="legend" style="margin-bottom:14px" id="revleg"></div><div class="cols" id="revcols"></div>`:collect("Nenhuma cobrança paga nos últimos 12 meses. Quando houver, a receita aparece aqui separada por plano.","receipt")}</section>
  <section class="card rise" style="--d:7"><div class="hd"><span class="hico">${ic("sparkle")}</span><div><h2>Uso do Pulsinho</h2><p class="sub">Conversas com a IA por dia · 14 dias</p></div><b class="num">${int(ai30)}<small class="muted" style="font-weight:400"> em 30 dias</small></b></div>
   ${ai30?`<div class="cols" id="aicols" style="height:170px"></div>`:collect(`Nenhuma conversa registrada ainda (${since()}).`,"sparkle")}
   <div class="dash"></div><div class="row small w" style="gap:6px 16px"><span class="muted">Hoje</span><b class="num">${int(aiToday)}</b><span class="muted">Por pessoa ativa (30 dias)</span><b class="num">${(ai30/Math.max(1,D.stats?.mau||0)).toFixed(1).replace(".",",")}</b><span class="sp"></span><span class="tiny muted">Custo em R$ fica no painel da Vercel</span></div></section></div>
 <div class="grid g2 mb">
  <section class="card rise" style="--d:8"><div class="hd"><span class="hico">${ic("filter")}</span><div><h2>Marcos de uso</h2><p class="sub">Quantas contas chegaram a cada marco</p></div></div>
   <div class="fun">${F.map(([l,v],i)=>`<div class="st"><span>${l}</span><div class="tr2"><i style="width:${Math.max(6,v/Math.max(1,F[0][1])*100)}%;--d:${i}">${int(v)}</i></div><span class="v">${pct(v/Math.max(1,F[0][1])*100)}<small>da base</small></span></div>`).join("")}</div></section>
  <section class="card rise" style="--d:9"><div class="hd"><span class="hico">${ic("grid")}</span><div><h2>Retenção por semana de entrada</h2><p class="sub">Quem chegou em cada semana e voltou nas seguintes</p></div></div>
   ${coh.length?`<div class="cohw"><div class="coh"><span></span>${Array.from({length:8},(_,i)=>`<span class="h">S${i+1}</span>`).join("")}${(D.stats.cohorts||[]).map((c,r)=>{const lab=fmtDay(c.week);return`<span class="l">${lab}<small>${plural(c.size,"pessoa","pessoas")}</small></span>${Array.from({length:8},(_,i)=>{if(c.retained[i]==null||!c.size)return`<span></span>`;const v=Math.round(c.retained[i]/c.size*100);return`<span class="c" style="--d:${r*8+i};background:color-mix(in srgb,var(--brand) ${Math.round(12+v*.78)}%,var(--panel2));color:${v>52?"#fff":"var(--ink2)"}" title="${lab} · semana ${i+1}: ${v}% (${c.retained[i]} de ${c.size})">${v}</span>`}).join("")}`}).join("")}</div></div>
   <div class="ramp" style="margin-top:12px"><span>0%</span><div>${[15,35,55,75,95].map(x=>`<i style="background:color-mix(in srgb,var(--brand) ${Math.round(12+x*.78)}%,var(--panel2))"></i>`).join("")}</div><span>100% voltaram</span></div>`:collect(`A retenção usa a primeira visita registrada de cada pessoa (${since()}). As semanas aparecem conforme novas contas chegam.`,"grid")}</section></div>
 <section class="card rise" style="--d:10"><div class="hd"><span class="hico">${ic("clock")}</span><div><h2>Quando as pessoas usam</h2><p class="sub">Aberturas do app por dia da semana e hora · 30 dias</p></div></div>
  ${heat&&peak?`<div class="heatw"><div class="heat"><span></span>${Array.from({length:24},(_,h)=>`<span class="h">${h}</span>`).join("")}${DW.map((d,r)=>`<span class="l">${d}</span>${heat[r].map((v,h)=>`<span class="c" style="--d:${h+r*3};background:color-mix(in srgb,var(--brand) ${Math.round(6+v/hmax*90)}%,var(--panel2))" title="${d} ${h}h · ${plural(v,"abertura","aberturas")}"></span>`).join("")}`).join("")}</div></div>
  <div class="row w" style="margin-top:12px;justify-content:space-between;gap:10px"><div class="ramp"><span>menos</span><div>${[.1,.3,.5,.7,.9].map(x=>`<i style="background:color-mix(in srgb,var(--brand) ${Math.round(6+x*90)}%,var(--panel2))"></i>`).join("")}</div><span>mais</span></div><span class="small muted">Pico: <b style="color:var(--ink)">${DW[peak[0]]}, ${peak[1]}h</b> · boa hora para lembretes</span></div>`:collect(`O mapa aparece com os primeiros acessos registrados (${since()}).`,"clock")}</section>`};
V.relatorios.after=()=>{const ser=serK(S.range);HERO=ser&&$("#hero")?lineChart($("#hero"),{...ser,color:"var(--brand)",fmt:v=>brl(Math.round(v)),axis:axisBrl,h:260}):null;
 const R12=D.dash?.revenueByMonth||[];if($("#revcols")){const ids=[...new Set(R12.flatMap(x=>Object.keys(x.byPlan||{})))];const tot=id=>R12.reduce((a,x)=>a+(x.byPlan?.[id]||0),0);ids.sort((a,b)=>tot(b)-tot(a));
  const top=ids.slice(0,4),rest=ids.slice(4);const series=top.map(id=>({name:id==="avulsa"?"Avulsas":plan(id).name,color:id==="avulsa"?"var(--c6)":`var(--c${plan(id).col})`,values:R12.map(x=>x.byPlan?.[id]||0)}));if(rest.length)series.push({name:"Outros",color:"var(--c5)",values:R12.map(x=>rest.reduce((a,id)=>a+(x.byPlan?.[id]||0),0))});
  $("#revleg").innerHTML=series.map(s=>`<span><i style="background:${s.color}"></i>${esc(s.name)}</span>`).join("");
  stackCols($("#revcols"),{labels:R12.map(x=>mfmt(new Date(Date.parse(x.month+"-15T12:00:00")))),fcFrom:99,fmt:v=>brl0(v),series})}
 const aiDays=(D.stats?.days||[]).slice(-14);if($("#aicols"))stackCols($("#aicols"),{labels:aiDays.map(d=>sd(new Date(Date.parse(d.day+"T12:00:00")))),ticks:i=>i%3===1,fcFrom:99,fmt:v=>plural(Math.round(v),"conversa","conversas"),axis:v=>Math.round(v),series:[{name:"Conversas",color:"var(--c1)",values:aiDays.map(d=>d.ai)}]});
 const kd=[(D.dash?.accountsByDay||[]).slice(-30).map(x=>x.total)];$$("[data-sp]").forEach(s=>spark(s,kd[s.dataset.sp],"var(--c4)"))};
function setRange(k){S.range=k;$$("[data-range]").forEach(b=>b.classList.toggle("on",b.dataset.range===k));thumbs($("#main"));const ser=serK(k);if(HERO&&ser&&$("#hero"))HERO.update(ser);else if(S.route==="relatorios")refresh()}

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
  if(S.route==="central"){const c=$("#cLiveN");if(c)c.textContent=r.online.length;const av=$("#cLiveAv");if(av)av.innerHTML=avStack()}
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
