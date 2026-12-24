/* =====================================================================
   PulseNote · Console · data.js
   Conversa com /api/admin, guarda o estado real e converte as respostas
   para o formato que as telas usam. Nada aqui é inventado: quando um
   número ainda não existe, a tela mostra "coletando desde…".
   ===================================================================== */

// Prévia (QA visual) só com ?designPreview=1 em localhost ou nas prévias do
// projeto. No domínio oficial isto é sempre falso.
const PREVIEW=(()=>{try{const h=location.hostname||"";const f=new URLSearchParams(location.search||"").get("designPreview")==="1";return f&&(/^(?:localhost|127\.0\.0\.1)$/.test(h)||/^(?:pulse-note-5erj|pulsenote)-[a-z0-9-]+-douglas-projects-c831a9fc\.vercel\.app$/i.test(h))}catch(e){return false}})();
const AUTH={user:null,seq:0,previewRequest:null,signOut:null};

const ERRORS={permission_denied:"Seu papel não permite essa ação.",owner_required:"Só o proprietário pode fazer isso.",cannot_change_owner:"O proprietário e a sua própria conta não podem ser alterados aqui.",
 role_managed_by_server:"Essa pessoa é administradora pela configuração do servidor e não pode ser alterada aqui.",verified_email_required:"A conta precisa ter o e-mail confirmado.",
 "auth/user-not-found":"Não existe conta com esse e-mail.",user_not_found:"Conta não encontrada.",plan_required:"Escolha um plano.",plan_unavailable:"Esse plano não está ativo.",
 invalid_days:"Informe uma quantidade de dias válida.",invalid_valid_until:"A data precisa ser hoje ou depois.",too_many_users:"Selecione no máximo 200 pessoas por vez.",uids_required:"Selecione ao menos uma pessoa.",
 invalid_charge:"Confira o valor, o vencimento e o prazo da cobrança.",charge_already_finalized:"Essa cobrança já foi finalizada.",charge_not_found:"Cobrança não encontrada.",charge_request_conflict:"Essa cobrança já foi criada com outros dados.",
 invalid_access_policy:"Escolha um plano gratuito ativo.",invalid_trial:"Escolha um plano ativo e de 1 a 90 dias.",invalid_plan:"Confira o identificador e o nome do plano.",
 invalid_plan_billing:"Confira o preço do plano.",invalid_plan_ai_limit:"Conversas com IA: número de 0 a 5000.",invalid_plan_trial:"O teste do plano vai de 0 a 60 dias.",invalid_plan_showcase:"Confira os textos da vitrine (até 12 benefícios).",
 cannot_disable_admin:"Não é possível desativar um administrador.",cannot_disable_self:"Você não pode desativar a própria conta.",invalid_admin_role:"Escolha um papel válido.",
 member_not_active:"Essa pessoa já está suspensa.",member_not_suspended:"Essa pessoa não está suspensa.",member_not_found:"Pessoa não encontrada na equipe.",invalid_access_until:"A data precisa ser hoje ou depois.",
 role_in_use:"Há pessoas com esse papel. Troque o papel delas antes de apagar.",too_many_roles:"Limite de papéis criados atingido.",invalid_role_label:"Dê um nome ao papel.",
 approval_not_pending:"Esse pedido já foi decidido.",approval_already_decided:"Esse pedido já foi decidido.",invalid_idle_minutes:"Escolha um tempo válido.",unknown_role:"Papel desconhecido.",nothing_to_update:"Nada para salvar.",invalid_role_permissions:"Permissões inválidas.",owner_permissions_fixed:"As permissões do proprietário não mudam.",approval_not_found:"Pedido não encontrado.",access_expired:"Seu acesso ao painel terminou.",
 payment_methods_empty:"Deixe pelo menos uma forma de pagamento ligada.",internal_error:"Erro no servidor. Tente de novo em instantes.",unauthorized:"Sua sessão expirou. Entre novamente.",network:"Sem conexão com o servidor. Tente de novo."};
const errText=e=>{const c=e?.message||"";return ERRORS[c]||(c.startsWith("HTTP")?"Falha de comunicação com o servidor.":c||"Algo deu errado.")};
const reqId=()=>globalThis.crypto?.randomUUID?crypto.randomUUID():"xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx".replace(/x/g,()=>Math.floor(Math.random()*16).toString(16));

async function request(action,body,query={}){
 if(PREVIEW)return AUTH.previewRequest(action,body,query);
 if(!AUTH.user){const e=new Error("unauthorized");e.status=401;throw e}
 const token=await AUTH.user.getIdToken();
 let res;try{res=await fetch(`/api/admin?${new URLSearchParams({action,...query})}`,{method:body===undefined?"GET":"POST",cache:"no-store",
  headers:{Authorization:`Bearer ${token}`,...(body===undefined?{}:{"Content-Type":"application/json"})},body:body===undefined?undefined:JSON.stringify(body)})}
 catch(err){const e=new Error("network");e.status=0;throw e}
 const out=await res.json().catch(()=>({}));
 if(!res.ok){const e=new Error(out.error||`HTTP ${res.status}`);e.status=res.status;throw e}
 return out}
// POST que pode virar pedido de aprovação do proprietário.
async function post(action,body){const r=await request(action,body);if(r.pendingApproval)toast("Enviado para aprovação do proprietário","","hourglass");return r}

/* ============================ ESTADO ============================ */
const D={me:null,dash:null,dir:null,config:null,integ:null,admins:null,stats:null,live:null,search:null,stripe:false,at:{}};
let ME={uid:"",name:"",email:"",role:"viewer",roleLabel:"Leitura",isOwner:false,permissions:["view"],idleMinutes:0,photo:""};
let people=[],PLANS=[],SAVED=[],charges=[],TEAM=[],AUD=[],SVCS=[],ROLES=[],PERMS=[],APPR=[],RULES=[],GLOBAL={};
const byUid=new Map();
const can=p=>ME.isOwner||ME.permissions.includes(p);
const spToday=()=>new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo"}).format(new Date());
const isoDay=d=>{const t=d instanceof Date?d:new Date(d||0);return isNaN(t)?"":new Intl.DateTimeFormat("en-CA",{timeZone:"America/Sao_Paulo"}).format(t)};
const dayNum=s=>Date.UTC(+s.slice(0,4),+s.slice(5,7)-1,+s.slice(8,10))/DAY;
const diffDays=s=>s&&/^\d{4}-\d{2}-\d{2}/.test(s)?Math.round(dayNum(s.slice(0,10))-dayNum(spToday())):null;
const addDays=(s,n)=>new Date((dayNum(s)+n)*DAY).toISOString().slice(0,10);
const daysAgo=iso=>{const t=Date.parse(iso||"");return isNaN(t)?null:Math.max(0,Math.floor(dayNum(isoDay(new Date()))-dayNum(isoDay(new Date(t)))))};
const fmtDay=s=>s?dfmt(new Date(Date.parse(s.length===10?s+"T12:00:00":s))):"—";
const fmtTime=iso=>{const t=Date.parse(iso||"");return isNaN(t)?"":new Date(t).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit",timeZone:"America/Sao_Paulo"})};
const relTime=iso=>{const t=Date.parse(iso||"");if(isNaN(t))return"—";const m=Math.max(0,Math.round((Date.now()-t)/60e3));return m<1?"agora":m<60?`há ${m} min`:m<1440?`há ${Math.floor(m/60)} h`:ago(daysAgo(iso))};
const durTxt=s=>{s=Math.round(+s||0);if(s<60)return`${s} s`;const m=Math.floor(s/60);return m<60?`${m} min${s%60&&m<10?` ${s%60} s`:""}`:`${Math.floor(m/60)} h ${m%60} min`};
const firstName=n=>String(n||"").trim().split(/\s+/)[0]||"";
const mask=e=>{const[a,b]=String(e||"").split("@");return b?`${a.slice(0,2)}${"•".repeat(Math.max(1,Math.min(6,a.length-2)))}@${b}`:e};

/* ---------- recursos ---------- */
const FEATS=[["whatsapp","Pulsinho no WhatsApp","Comandos, lançamentos e consultas por mensagem"],["aiParsing","Lançamento com IA","“gastei 30 no mercado” vira lançamento"],["mediaRecognition","Foto, áudio e PDF","Lê comprovantes, boletos, documentos e áudios"],["reminders","Lembretes","Agenda notificações e avisos"],["whatsappReminders","Lembretes no WhatsApp","Avisos enviados para o número vinculado"],["pushNotifications","Notificações push","Avisos mesmo com o app fechado"],["pdfReports","Relatórios em PDF","Relatório financeiro gerado e enviado"],["autopilot","Sugestões inteligentes","Comando “sugestões” no WhatsApp, sempre com confirmação"]];
const featOn=(raw,k)=>{const f=raw?.features||{};if(typeof f[k]==="boolean")return f[k];if(k==="mediaRecognition")return f.aiParsing===true&&f.whatsapp===true;if(k==="whatsappReminders")return f.reminders===true&&f.whatsapp===true;return false};

/* ---------- planos ---------- */
const ACC_COL={violet:1,green:2,amber:3,blue:4,rose:5,slate:6},COL_ACC=["","violet","green","amber","blue","rose","slate"],COL_NAME=["","violeta","verde","âmbar","azul","rosa","cinza"];
function toPlan(r){return{id:r.id,name:r.name||r.id,tag:r.tagline||"",desc:r.description||"",price:+r.priceCents||0,year:+r.yearlyPriceCents||0,col:ACC_COL[r.accent]||1,trial:+r.trialDays||0,
 ai:r.aiDailyLimit===null||r.aiDailyLimit===undefined||r.aiDailyLimit===""?null:+r.aiDailyLimit,badge:r.badge||"",pub:r.visibility!=="private",hl:r.highlight===true,benefits:[...(r.benefits||[])],
 f:Object.fromEntries(FEATS.map(([k])=>[k,featOn(r,k)])),active:r.active!==false,interval:r.billingInterval==="year"?"year":"month",cta:r.ctaLabel||"",order:Number.isInteger(+r.order)?+r.order:100,
 stripe:r.stripePriceId||"",stripeY:r.stripePriceIdYear||"",subs:r.subscribers||{active:0,trial:0},isNew:false}}
const planBody=p=>({id:p.id,name:p.name.trim(),description:p.desc||"",active:p.active,features:{...p.f},priceCents:p.price,billingInterval:p.interval,stripePriceId:p.stripe||"",aiDailyLimit:p.ai,
 visibility:p.pub?"public":"private",tagline:p.tag,benefits:p.benefits.map(b=>b.trim()).filter(Boolean).slice(0,12),badge:p.badge,highlight:p.hl,accent:COL_ACC[p.col]||"violet",ctaLabel:p.cta,order:p.order,
 trialDays:p.trial,yearlyPriceCents:p.interval==="month"&&p.year?p.year:null,stripePriceIdYear:p.interval==="month"&&p.year?p.stripeY||"":""});
const NOPLAN={id:"",name:"Sem plano",col:6,price:0,year:0,ai:null,f:{},benefits:[],pub:false,subs:{active:0,trial:0}};
const plan=id=>PLANS.find(p=>p.id===id)||(id?{...NOPLAN,id,name:id}:NOPLAN);
const monthly=p=>p.interval==="year"?Math.round(p.price/12):p.price;
// Regra de quem está sem plano (configuração real).
const freePlan=()=>D.config?.access?.noPlan==="plan"?PLANS.find(p=>p.id===D.config.access.noPlanPlanId)||null:null;
const freeName=()=>freePlan()?.name||(D.config?.access?.noPlan==="full"?"Acesso completo":"Sem plano");
const aiLimitOf=p=>{const pl=p.planId?plan(p.planId):freePlan();if(pl&&pl.ai!==null&&pl.ai!==undefined)return pl.ai;return p.planId&&p.seg!=="gratis"?200:50};

/* ---------- pessoas ---------- */
const SEG={plan:"pago",trial:"teste",none:"gratis",expired:"vencido",trial_ended:"vencido",paused:"pausado",cancelled:"pausado",disabled:"desativado"};
const SRC={stripe:"Assinatura no Stripe",trial:"Teste grátis",charge:"Cobrança paga",manual:"Dado pela equipe"};
// Saúde 0–100: último acesso (até 45) + dias de uso no mês (até 35) + WhatsApp (10) + plano (10).
function healthOf(r,last){if(r.disabled)return 0;const rec=last==null?0:last<=1?45:last<=3?38:last<=7?28:last<=14?16:last<=30?8:0;const freq=Math.min(35,Math.round((+r.activeDays30||0)/20*35));
 return Math.max(0,Math.min(100,rec+freq+(r.whatsappLinked?10:0)+(["plan","trial"].includes(r.segment)?10:0)))}
function toPerson(r,i){const lastIso=r.lastActiveAt||r.lastSignInAt||null,last=daysAgo(lastIso);return{id:i+1,uid:r.uid,name:(r.displayName||"").trim()||(r.email||"").split("@")[0]||"Sem nome",email:r.email||"",photo:r.photoURL||"",
 created:daysAgo(r.createdAt)??0,createdAt:r.createdAt,last,lastIso,tracked:!!r.lastActiveAt,seg:SEG[r.segment]||"gratis",segRaw:r.segment,planId:r.planId||null,planName:r.planName||"",left:r.daysLeft??null,validUntil:r.validUntil||null,
 status:r.status,source:r.source||null,src:SRC[r.source]||"",health:healthOf(r,last),wa:!!r.whatsappLinked,google:r.provider==="google",verified:!!r.emailVerified,pend:+r.pending?.cents||0,pendN:+r.pending?.count||0,
 disabled:!!r.disabled,admin:!!r.admin,act:(r.activity14||[]).map(v=>+v||0),days30:+r.activeDays30||0,dev:r.lastDevice||null,chan:r.lastChannel||null,area:r.lastArea||null,views:+r.totalViews||0,waMsgs:+r.whatsappMessages||0}}
const hydratePeople=dir=>{people=(dir?.users||[]).map(toPerson);byUid.clear();people.forEach(p=>byUid.set(p.uid,p))};
const personOf=uid=>byUid.get(uid)||null;

/* ---------- cobranças ---------- */
const CST={manual_pending:"pendente",manual_received:"paga",paid:"paga",manual_cancelled:"cancelada",failed:"falhou"};
function toCharge(c){const p=personOf(c.uid);return{id:c.id,uid:c.uid,pid:p?.id||0,email:c.email||p?.email||"",desc:c.note||(c.planId?`Plano ${plan(c.planId).name}`:"Cobrança"),cents:+c.amountCents||0,dueDate:c.dueDate||null,due:diffDays(c.dueDate),
 st:CST[c.status]||"pendente",manual:c.source==="manual"||(c.source==="plan_pix"&&c.provider==="pix_manual"),fromApp:c.source==="plan_pix"||c.source==="plan_boleto",method:c.method==="boleto"?"Boleto":c.method==="card"?"Cartão":c.method==="pix"?(c.provider==="stripe"?"Pix (Stripe)":"Pix direto"):c.provider==="stripe"||c.status==="paid"?"Stripe":"Pix direto",planId:c.planId||null,grantDays:c.grantDays||null,createdAt:c.createdAt||"",paidAt:c.paidAt||""}}
const who=c=>personOf(c.uid)||{id:0,uid:c.uid,name:c.email?c.email.split("@")[0]:"Conta removida",email:c.email||"",photo:""};
const pendSum=()=>charges.filter(c=>c.st==="pendente").reduce((s,c)=>s+c.cents,0);
const overdue=()=>charges.filter(c=>c.st==="pendente"&&c.due!==null&&c.due<0);
const trialSoon=()=>people.filter(p=>p.seg==="teste"&&p.left!==null&&p.left<=3);
const expSoon=()=>people.filter(p=>p.seg==="pago"&&p.left!==null&&p.left<=7);
const segs=()=>{const c=k=>people.filter(p=>p.seg===k).length;return{todos:people.length,pago:c("pago"),teste:c("teste"),gratis:c("gratis"),vencido:c("vencido"),pausado:c("pausado"),desativado:c("desativado")}};
const mrr=()=>D.dash?.metrics?.mrrCents??0;

/* ---------- equipe ---------- */
function hydrateTeam(a){if(!a)return;TEAM=(a.admins||[]).map((x,i)=>({id:i+1,uid:x.uid,name:(x.displayName||"").trim()||(x.email||"").split("@")[0],email:x.email||"",photo:x.photoURL||"",role:x.role,roleLabel:x.roleLabel||"",owner:!!x.owner,
 status:x.status||"active",until:x.accessUntil||null,source:x.source,lastPanelAt:x.lastPanelAt||null,dev:x.lastPanelDevice||null,lastSignInAt:x.lastSignInAt||null,me:x.uid===ME.uid}));
 ROLES=Object.entries(a.roles||{}).map(([k,v])=>[k,v.label,v]);PERMS=Object.entries(a.permissionLabels||{}).filter(([k])=>k!=="admins.manage");
 RULES=Object.entries(a.approvalRuleLabels||{}).map(([k,l])=>[k,l,!!a.approvalRules?.[k]])}
const roleName=k=>(ROLES.find(r=>r[0]===k)||[,k==="owner"?"Proprietário":"—"])[1];
const teamBy=email=>TEAM.find(t=>t.email.toLowerCase()===String(email||"").toLowerCase());

/* ---------- integrações ---------- */
/* Logos oficiais (CC0, gilbarbara/logos) das integrações; sem logo, fica o ícone do painel. */
const SVC_LOGO={firebase:"firebase",whatsapp:"whatsapp",gemini:"gemini","ai-gateway":"vercel",qstash:"upstash",stripe:"stripe"};
const svcLogo=v=>SVC_LOGO[v.id]?`<img src="/src/icons/integrations/${SVC_LOGO[v.id]}.svg" alt="" width="24" height="24" loading="lazy">`:ic(v.ic);
// Hub do Cockpit: o PulseNote no centro e cada integração na órbita, com o estado real do servidor.
function svcHub(){const L=SVCS.length,N=SVCS.map((v,i)=>{const a=-Math.PI/2+i/L*Math.PI*2;return{v,x:(50+Math.cos(a)*37).toFixed(2),y:(50+Math.sin(a)*34).toFixed(2)}});
 return`<div class="hub"><svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><ellipse class="orb" cx="50" cy="50" rx="37" ry="34"/><ellipse class="orb" cx="50" cy="50" rx="19" ry="17"/>${N.map(({v,x,y},i)=>`<line class="lk ${v.st}" x1="50" y1="50" x2="${x}" y2="${y}"/>${v.st==="ok"?`<line class="fl" style="animation-delay:${(i*.45).toFixed(2)}s" x1="50" y1="50" x2="${x}" y2="${y}"/>`:""}`).join("")}</svg>`
  +`<span class="core"><span class="mascot">${MASCOT}</span>PulseNote</span>`
  +N.map(({v,x,y})=>`<button type="button" class="hn ${v.st}" style="left:${x}%;top:${y}%" data-go="pulsinho" title="${esc(v.n)}: ${esc(v.m)}"><span class="hl">${svcLogo(v)}</span><span class="hnm">${esc(v.n)}</span></button>`).join("")+`</div>`}
const SVC_IC={firebase:"database",whatsapp:"whatsapp",gemini:"bolt","web-search":"globe","ai-gateway":"sparkle",qstash:"clock",stripe:"card"};
const SVC_D={firebase:"Login e banco de dados",whatsapp:"Mensagens do Pulsinho",gemini:"Leitura de texto e mídia","web-search":"Parallel, Gemini, Tavily e Google Notícias","ai-gateway":"Respostas do Pulsinho (Vercel AI Gateway)",qstash:"Lembretes a cada 5 min",stripe:"Cartão e Pix automáticos"};
function hydrateSvcs(x){SVCS=(x?.integrations||[]).map(s=>{let st=s.configured?"ok":"wa",m=s.configured?"Configurado no servidor":"Não configurado";
 if(s.id==="whatsapp"&&s.configured){m=s.lastEventAt?`Última mensagem recebida ${relTime(s.lastEventAt)}`:"Nenhuma mensagem registrada ainda";if(s.recentFailures)st="wa",m+=` · ${plural(s.recentFailures,"falha recente","falhas recentes")}`}
 if(s.id==="qstash"&&s.configured){m=s.lastRunAt?`Última execução ${relTime(s.lastRunAt)}`:"Ainda não executou";if(s.runStatus&&!["ok","unknown"].includes(s.runStatus))st="ba",m+=` · estado: ${s.runStatus}`;else if(s.lastRunAt&&Date.now()-Date.parse(s.lastRunAt)>20*60e3)st="wa",m+=" · atrasado"}
 if(s.id==="stripe"&&!s.configured)m="Sem cobrança automática: as cobranças são por Pix direto";
 if(s.id==="web-search")m="Use “Testar pesquisa” para conferir cada fonte agora";
 return{id:s.id,n:s.label,d:SVC_D[s.id]||s.detail||"",ic:SVC_IC[s.id]||"link",st,m,detail:s.detail||"",at:s.lastEventAt||s.lastRunAt||null}})}

/* ---------- auditoria ---------- */
const AUDK={people:["users","var(--c4)","Pessoas"],plan:["layers","var(--c1)","Planos"],charge:["receipt","var(--c3)","Cobranças"],config:["sliders","var(--c2)","Configuração"],team:["shield","var(--bad)","Equipe"]};
const OPN={trial_auto:"liberou o teste automático de",assign:"trocou o plano de",trial:"deu teste para",extend:"estendeu o plano de",pause:"pausou o acesso de",resume:"retomou o acesso de",remove:"tirou o plano de"};
function describe(e){const d=e.details||{},a=String(e.action||""),tp=personOf(e.target),tn=tp?.name||(d.email?d.email.split("@")[0]:"");const pn=id=>id?plan(id).name:"—";
 if(a.startsWith("access_")){const op=a.slice(7);const diff=[];if(d.planId)diff.push(["Plano","",pn(d.planId)]);if(d.validUntil)diff.push(["Validade","",fmtDay(d.validUntil)]);if(d.days)diff.push(["Dias","",String(d.days)]);if(op==="pause")diff.push(["Situação","Ativo","Pausado"]);if(op==="resume")diff.push(["Situação","Pausado","Ativo"]);if(op==="remove")diff.push(["Plano",pn(d.planId),"Sem plano"]);return["people",`${OPN[op]||"mudou o acesso de"} ${tn||"uma conta"}`,diff]}
 if(a==="entitlement_set")return["people",`definiu o plano de ${tn||"uma conta"}`,[["Plano","",pn(d.planId)],["Situação","",d.status||"active"],...(d.validUntil?[["Validade","",fmtDay(d.validUntil)]]:[])]];
 if(a==="user_disabled"||a==="user_enabled")return["people",`${a==="user_disabled"?"desativou":"reativou"} a conta de ${tn||"alguém"}`,[["Conta",a==="user_disabled"?"Ativa":"Desativada",a==="user_disabled"?"Desativada":"Ativa"]]];
 if(a==="manual_charge_created"){const p=personOf(d.uid);return["charge",`criou cobrança para ${p?.name||(d.email||"").split("@")[0]||"uma conta"}`,[["Valor","",brl(+d.amountCents||0)],...(d.planId?[["Libera","",pn(d.planId)]]:[])]]}
 if(a==="manual_charge_updated"){const lab={manual_received:"Recebida",manual_cancelled:"Cancelada",manual_pending:"Pendente"}[d.status]||d.status;return["charge",`marcou uma cobrança como ${String(lab).toLowerCase()}`,[["Situação","Pendente",lab],...(d.planId?[["Plano liberado","",pn(d.planId)+(d.validUntil?` até ${fmtDay(d.validUntil)}`:"")]]:[])]]}
 if(a==="plan_saved")return["plan",`salvou o plano ${pn(e.target)}`,[["Preço","",d.priceCents!=null?brl(+d.priceCents):"—"],["Vitrine","",d.visibility==="private"?"privado":"pública"],["Ativo","",d.active===false?"não":"sim"]]];
 if(a==="plans_reordered")return["plan","reordenou a vitrine de planos",[["Ordem","",(d.ids||[]).map(pn).join(", ")||"—"]]];
 if(a==="maintenance_enabled"||a==="maintenance_disabled")return["config",a==="maintenance_enabled"?"ativou a manutenção":"encerrou a manutenção",[["Manutenção",a==="maintenance_enabled"?"Desligada":"Ativa",a==="maintenance_enabled"?"Ativa":"Desligada"]]];
 if(a==="config_updated"){const L={features:"Recursos",maintenance:"Manutenção",access:"Quem está sem plano",trial:"Teste automático",payment:"Pagamento"};const sec=d.sections||[];return["config",`mudou ${sec.length===1?(L[sec[0]]||sec[0]).toLowerCase():"a configuração do app"}`,sec.map(k=>[L[k]||k,"","alterado"])]}
 if(a==="admin_access_granted")return["team",`deu acesso ao painel para ${(d.email||"").split("@")[0]||"alguém"}`,[["Papel","—",roleName(d.role)]]];
 if(a==="admin_access_revoked")return["team",`tirou o acesso de ${(d.email||"").split("@")[0]||"alguém"}`,[["Painel","Com acesso","Sem acesso"]]];
 if(a.startsWith("team_member_")){const op=a.slice(12),t=TEAM.find(x=>x.uid===e.target),n=t?.name||(d.email||"").split("@")[0]||"alguém";const m={role:`mudou o papel de ${n}`,until:`mudou o prazo de ${n}`,suspend:`suspendeu ${n}`,resume:`reativou ${n}`,remove:`tirou ${n} da equipe`,signout:`encerrou as sessões de ${n}`}[op]||`alterou ${n}`;
  return["team",m,[...(d.role?[["Papel","",roleName(d.role)]]:[]),...(op==="until"?[["Acesso até","",d.accessUntil?fmtDay(d.accessUntil):"sem prazo"]]:[])]]}
 if(a==="team_settings_updated")return["team","mudou as regras da equipe",(d.sections||[]).map(s=>[{rolePermissions:"Permissões",createRole:"Papel criado",deleteRole:"Papel apagado",approvalRules:"Aprovações",idleMinutes:"Inatividade"}[s]||s,"","alterado"])];
 if(a.startsWith("approval_")){const st=a.slice(9);return["team",st==="requested"?"pediu aprovação para uma ação":st==="approved"?"aprovou um pedido":st==="rejected"?"recusou um pedido":"decidiu um pedido",[["Pedido","",{requested:"Pendente",approved:"Aprovado",rejected:"Recusado",failed:"Falhou"}[st]||st]]]}
 return["config",a.replace(/_/g," "),[]]}
function hydrateAudit(list){AUD=(list||[]).map(e=>{const[k,what,diff]=describe(e);const t=teamBy(e.actorEmail);return{id:e.id,k,who:t?firstName(t.name):(e.actorEmail||"").split("@")[0]||"Sistema",email:e.actorEmail||"",what,diff,action:e.action||"",at:e.at||"",day:daysAgo(e.at),hr:fmtTime(e.at),target:e.target||""}})}

/* ---------- aprovações ---------- */
const APPR_IC={disableAccount:"user",cancelCharge:"receipt",planPrice:"layers",longAccess:"gift"};
function apprText(a){const s=a.summary||{};if(a.rule==="disableAccount")return`desativar a conta de ${personOf(s.uid)?.name||"uma pessoa"}`;if(a.rule==="cancelCharge"){const c=charges.find(x=>x.id===s.chargeId);return`cancelar ${c?`a cobrança de ${brl(c.cents)} de ${who(c).name}`:"uma cobrança"}`}
 if(a.rule==="planPrice")return`mudar o preço do plano ${plan(s.planId).name} para ${brl(+s.priceCents||0)}`;if(a.rule==="longAccess")return`${s.op==="trial"?"dar teste":"estender"} de ${s.days} dias para ${plural(+s.count||1,"pessoa","pessoas")}`;return a.action}

/* ============================ CARGA ============================ */
const LOADERS={
 dash:async()=>{D.dash=await request("dashboard");return D.dash},
 dir:async()=>{D.dir=await request("directory");hydratePeople(D.dir);charges=charges.map(c=>({...toCharge(c.raw||c),raw:c.raw||c}));return D.dir},
 plans:async()=>{const r=await request("plans");const fresh=(r.plans||[]).map(toPlan),ids=new Set(fresh.map(p=>p.id));
  // mantém rascunhos e edições ainda não publicadas de outros planos
  const keep=new Map(PLANS.filter(p=>!p._published&&(p.isNew?!ids.has(p.id):typeof planDiff==="function"&&planDiff(p).length)).map(p=>[p.id,p]));
  SAVED=structuredClone(fresh);PLANS=[...fresh.map(p=>keep.has(p.id)?{...keep.get(p.id),subs:p.subs}:p),...[...keep.values()].filter(p=>p.isNew)];return r},
 charges:async()=>{const r=await request("charges");D.stripe=!!r.stripeConfigured;charges=(r.charges||[]).map(c=>({...toCharge(c),raw:c}));return r},
 config:async()=>{const r=await request("settings");D.config=r.config;GLOBAL=Object.fromEntries(FEATS.map(([k])=>[k,r.config?.features?.[k]!==false]));return r},
 integ:async()=>{D.integ=await request("integrations");hydrateSvcs(D.integ);return D.integ},
 admins:async()=>{D.admins=await request("admins");hydrateTeam(D.admins);return D.admins},
 audit:async()=>{const r=await request("audit");hydrateAudit(r.events);return r},
 stats:async()=>{D.stats=await request("access-stats");return D.stats},
 approvals:async()=>{const r=await request("approvals");APPR=(r.approvals||[]).filter(a=>a.status==="pending");return r}};
const loadApprovals=()=>LOADERS.approvals().then(()=>{drawNav();if(S.route==="equipe"&&$("#appr"))refresh()});
async function load(keys){const res=await Promise.allSettled(keys.map(k=>LOADERS[k]().then(()=>{D.at[k]=Date.now()})));
 const bad=res.map((r,i)=>[keys[i],r]).filter(([,r])=>r.status==="rejected");
 if(bad.length&&bad.length<keys.length)toast(`Parte do painel não carregou: ${errText(bad[0][1].reason)}`,"","alert");
 return bad}
async function loadAll(){
 await load(["dash","dir","plans","charges","config","integ","stats","admins"]);
 // cobranças e auditoria apontam para pessoas, planos e equipe: hidratam depois
 charges=charges.map(c=>({...toCharge(c.raw||c),raw:c.raw||c}));
 await load(["audit",...(ME.isOwner?["approvals"]:[])])}
async function reloadSome(keys){await load(keys);if(keys.includes("dir")||keys.includes("plans"))charges=charges.map(c=>({...toCharge(c.raw||c),raw:c.raw||c}))}
