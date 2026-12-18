/* =====================================================================
   PulseNote · Console · vitrine.js
   Vitrine e lançamentos: quais planos aparecem no app (lançar / tirar)
   e quais formas de pagamento o app aceita (Pix, cartão, boleto).
   Usa o que já está publicado (SAVED); rascunhos ficam no Estúdio.
   ===================================================================== */

const PAY_KEYS=["pix","card","boleto"];
const payMethods=()=>{const m=D.config?.payment?.methods||{};return{pix:m.pix!==false,card:m.card!==false,boleto:m.boleto===true}};
// Como cada forma funciona hoje (mesma regra do servidor em availableMethods).
function payState(){const m=payMethods(),pay=D.config?.payment||{},stripe=!!D.stripe;
 return{pix:m.pix?(stripe?"stripe":pay.pixKey?"manual":"nokey"):"off",card:m.card?(stripe?"on":"nostripe"):"off",boleto:m.boleto?(stripe?"on":"nostripe"):"off"}}
// Situação de cada plano na vitrine.
function tierOf(p){if(p.isNew)return{k:"draft",l:"Rascunho",c:""};if(!p.active)return{k:"off",l:"Desativado",c:"ba"};if(p.pub)return{k:"live",l:"No ar",c:"ok"};return{k:"ready",l:"Pronto",c:"wa"}}
// Formas de pagamento que valem para o plano (preço no cartão, Pix ligado, boleto só anual).
function planPays(p){const st=payState(),paid=p.price>0||p.year>0;if(!paid)return[];const out=[];
 if(st.pix==="stripe"||st.pix==="manual")out.push("Pix");
 if(st.card==="on"&&(p.stripe||p.stripeY))out.push("Cartão");
 if(st.boleto==="on"&&(p.interval==="year"||p.year))out.push("Boleto");return out}
const vtPrice=p=>!p.price&&!p.year?"Grátis":p.interval==="year"?`${brl(p.price)}<small>/ano</small>`:`${brl(p.price)}<small>/mês</small>`;
const vtAlt=p=>{const b=[];if(p.interval==="month"&&p.year)b.push(`ou ${brl(p.year)}/ano`);if(p.trial)b.push(`${p.trial} dias grátis no cartão`);if(!p.price&&!p.year)b.push("Sem cobrança");return b.join(" · ")||"&nbsp;"};

V.vitrine=()=>{const ed=can("plans.manage"),edc=can("config.manage");
 const L=[...SAVED.filter(p=>!PLANS.some(x=>x.id===p.id&&x.isNew)),...PLANS.filter(p=>p.isNew)].sort((a,b)=>a.order-b.order);
 const n={live:0,ready:0,draft:0,off:0};L.forEach(p=>n[tierOf(p).k]++);
 const tiers=L.map((p,i)=>{const t=tierOf(p),pays=planPays(p),paid=p.price>0||p.year>0,warn=t.k!=="draft"&&paid&&!pays.length;const subs=p.subs||{active:0,trial:0};
  const ben=(p.benefits||[]).filter(Boolean).slice(0,2);
  let act;if(t.k==="draft")act=`<span class="muted small">Ainda não publicado</span><span class="sp"></span><button class="btn sm" type="button" data-act="vt-edit" data-id="${esc(p.id)}">Terminar</button>`;
  else if(t.k==="off")act=`<span class="muted small">Não pode ser assinado</span><span class="sp"></span><button class="btn sm" type="button" data-act="vt-edit" data-id="${esc(p.id)}">Editar</button>`;
  else act=`<button class="sw" type="button" role="switch" aria-checked="${t.k==="live"}" data-act="vt-toggle" data-id="${esc(p.id)}" aria-label="${esc(p.name)} na vitrine" ${ed?"":"disabled"}></button><b class="${t.k==="live"?"":"muted"}" style="font-weight:600">${t.k==="live"?"Na vitrine":"Fora"}</b><span class="sp"></span>${t.k==="ready"&&ed?`<button class="btn sm p" type="button" data-act="vt-launch" data-id="${esc(p.id)}">${ic("rocket")}Lançar</button>`:`<span class="muted small vt-subs">${subs.active?plural(subs.active,"pessoa","pessoas"):"Ninguém ainda"}${subs.trial?`<br>+${subs.trial} em teste`:""}</span>`}`;
  return`<article class="vt-tier is-${t.k}${p.hl&&t.k==="live"?" is-hl":""}" style="--d:${i+1};--pc:var(--c${p.col})">
   <div class="vt-body"><div class="vt-top"><span class="vt-sq">${ic(p.hl?"sparkle":"layers")}</span><h3>${esc(p.name)}</h3><span class="sp"></span><span class="pill ${t.c}">${t.k==="live"?"<i></i>":""}${t.l}</span></div>
   <div class="vt-pr num">${vtPrice(p)}</div><div class="vt-alt">${vtAlt(p)}</div>
   ${ben.length?`<ul>${ben.map(b=>`<li>${esc(b)}</li>`).join("")}</ul>`:`<ul><li class="muted">${esc(p.tag||p.desc||"Sem benefícios escritos")}</li></ul>`}
   ${paid&&t.k!=="draft"?`<div class="vt-pays">${pays.length?pays.map(x=>`<span>${x}</span>`).join(""):`<span class="is-warn">${ic("alert")}Sem forma de pagamento</span>`}</div>`:""}
   </div><div class="vt-act">${act}</div>${warn&&t.k==="live"?`<p class="vt-warn">${ic("info")}Aparece no app, mas ninguém consegue pagar. Ligue o Pix abaixo ou cadastre o preço no Stripe.</p>`:""}</article>`}).join("");
 const st=payState(),pay=D.config?.payment||{},m=payMethods();
 const payCard=(k,title,sub,desc,tags,ico)=>{const s=st[k],on=m[k];const need=s==="nostripe"?"Precisa do Stripe ativo":s==="nokey"?"Falta a chave Pix":"";
  return`<div class="vt-pay is-${k}${on?" is-on":""}"><div class="vt-ph"><span class="vt-pico">${ico}</span><div><h4>${title}</h4><small class="muted">${sub}</small></div><span class="sp"></span><button class="sw" type="button" role="switch" aria-checked="${on}" data-act="vt-pay" data-id="${k}" aria-label="Aceitar ${title}" ${edc?"":"disabled"}></button></div>
   <p>${desc}</p><div class="vt-meta">${need?`<span class="pill wa">${ic("alert")}${need}</span>`:""}${tags.map(([c,t])=>`<span class="pill ${c}">${t}</span>`).join("")}</div></div>`};
 const pixSub=st.pix==="stripe"?"QR Code pelo Stripe":st.pix==="manual"?"Copia e cola com a sua chave":"QR Code e copia e cola";
 const pixDesc=st.pix==="stripe"?"Aprovado na hora e o plano libera sozinho. Se o Pix do Stripe falhar, o app usa a sua chave."
  :st.pix==="manual"?"O app gera o QR com a sua chave. Você confere o depósito e marca como recebida em Cobranças."
  :"Libera o período pago e avisa 3 dias antes de vencer.";
 return ph("Vitrine e lançamentos","Escolha quais planos aparecem no app e como as pessoas podem pagar",`<button class="btn" type="button" data-go="planos">${ic("layers")}Estúdio de planos</button>`)+
 `<div class="vt-grid"><div class="vt-main">
  <div class="row w mb rise" style="--d:1"><span class="pill ok"><i></i>${plural(n.live,"no ar","no ar")}</span>${n.ready?`<span class="pill wa">${plural(n.ready,"pronto para lançar","prontos para lançar")}</span>`:""}${n.draft?`<span class="pill">${plural(n.draft,"rascunho","rascunhos")}</span>`:""}${n.off?`<span class="pill ba">${plural(n.off,"desativado","desativados")}</span>`:""}<span class="sp"></span><span class="muted small">Lançar coloca o plano no app na hora · quem já assina não muda</span></div>
  ${L.length?`<div class="vt-cat">${tiers}</div>`:`<div class="empty card">${ic("layers")}Nenhum plano criado ainda.<button class="btn sm p" type="button" data-go="planos">Criar no Estúdio</button></div>`}
  <div class="vt-sect rise" style="--d:8"><h2>Formas de pagamento aceitas</h2><span class="muted small">aparecem nos planos e na hora de pagar</span></div>
  <div class="vt-pays-grid rise" style="--d:9">
   ${payCard("pix","Pix",pixSub,pixDesc,[[st.pix==="stripe"?"ok":"",st.pix==="stripe"?"Confirmação automática":"Você confirma"],["","Mensal ou anual"]],`<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" stroke="none" d="M12 2.6 7.6 7a2 2 0 0 1 1.4.6l2.2 2.2a1.1 1.1 0 0 0 1.6 0l2.2-2.2A2 2 0 0 1 16.4 7L12 2.6Zm-6.4 6.3L2.6 12l3 3h1.6c.4 0 .8-.2 1.1-.5l2.2-2.2a2.1 2.1 0 0 1 3 0l2.2 2.2c.3.3.7.5 1.1.5h1.6l3-3-3-3.1h-1.6c-.4 0-.8.2-1.1.5l-2.2 2.2a2.1 2.1 0 0 1-3 0L8.3 9.4a1.6 1.6 0 0 0-1.1-.5H5.6Zm2 8.1L12 21.4l4.4-4.4a2 2 0 0 1-1.4-.6l-2.2-2.2a1.1 1.1 0 0 0-1.6 0L9 16.4a2 2 0 0 1-1.4.6Z"/></svg>`)}
   ${payCard("card","Cartão de crédito","Visa, Master, Elo e outros","Renova sozinho a cada período. É o único que oferece os dias grátis de teste.",[["inf","Renovação automática"]],ic("card"))}
   ${payCard("boleto","Boleto","Vence em 3 dias","Compensa em até 2 dias úteis e só então libera o plano. Disponível só no plano anual.",[["","Só anual"]],ic("receipt"))}
  </div>
  <section class="card vt-pixcfg rise" style="--d:10"><div class="hd"><span class="hico">${ic("qr")}</span><div><h2>Dados do Pix direto</h2><p class="sub">Usados no QR Code quando o Pix não passa pelo Stripe</p></div><span class="pill ${pay.pixKey?"ok":"wa"}"><i></i>${pay.pixKey?"Chave cadastrada":"Sem chave"}</span></div>
   <fieldset class="form" style="border:0;padding:0;margin:0;min-width:0" ${edc?"":"disabled"}><div class="f2"><label class="field">Chave Pix<input class="in" id="vtPixKey" maxlength="140" value="${esc(pay.pixKey||"")}" placeholder="E-mail, celular, CPF/CNPJ ou chave aleatória"></label><label class="field">Nome de quem recebe<input class="in" id="vtPixHolder" maxlength="80" value="${esc(pay.pixHolder||"")}" placeholder="Como aparece no banco"></label></div>
   <div class="f2"><label class="field">Cidade <small class="muted">vai no QR Code</small><input class="in" id="vtPixCity" maxlength="15" value="${esc(pay.pixCity||"")}" placeholder="São Paulo"></label><div class="field" style="justify-content:flex-end"><button class="btn" type="button" data-act="vt-pixsave">${ic("check")}Salvar dados do Pix</button></div></div></fieldset></section>
 </div>
 <aside class="vt-side rise" style="--d:3"><div class="vt-pvl">${ic("eye")}Como aparece no app<span class="sp"></span><span class="pill">ao vivo</span></div><div class="phone"><div class="screen" id="vtScreen"></div></div><p class="muted small" style="text-align:center;margin-top:12px">Muda na hora quando você liga ou desliga um plano ou uma forma de pagamento.</p></aside></div>`};

function drawVtPhone(){const sc=$("#vtScreen");if(!sc)return;const L=SAVED.filter(p=>p.active&&p.pub).sort((a,b)=>a.order-b.order);
 const sel=L.find(p=>p.hl&&(p.price||p.year))||L.find(p=>p.price||p.year)||L[0];const st=payState();
 const chips=[st.pix==="stripe"||st.pix==="manual"?"Pix":"",st.card==="on"?"Cartão":"",st.boleto==="on"?"Boleto":""].filter(Boolean);
 sc.innerHTML=`<div class="vt-app"><span class="vt-step">Passo 1 de 2</span><h4>Escolha o plano<br>certo para você</h4><p>Troque ou cancele quando quiser.</p>
  ${L.length?`<div class="vt-picks" data-n="${Math.min(L.length,4)}">${L.map(p=>`<div class="vt-pick${p===sel?" on":""}" style="--pc:var(--c${p.col})">${p.badge?`<em>${esc(p.badge)}</em>`:""}<b>${esc(p.name)}</b><small>${p.price||p.year?esc(p.tag||(p.trial?`${p.trial} dias grátis`:"")):"Para começar"}</small><strong>${p.price?brl(p.price).replace(/^R\$\s?/,""):p.year?brl(p.year).replace(/^R\$\s?/,""):"Grátis"}${p.price||p.year?`<i>/${p.interval==="year"||!p.price?"ano":"mês"}</i>`:""}</strong></div>`).join("")}</div>
  ${sel?`<div class="vt-rows">${(sel.benefits||[]).filter(Boolean).slice(0,4).map(b=>`<div>${ic("check")}<span>${esc(b)}</span></div>`).join("")||`<div class="muted">Sem benefícios escritos</div>`}</div>`:""}
  <div class="vt-acc">${chips.length?`Aceitamos ${chips.map(c=>`<span>${c}</span>`).join("")}`:`<span class="is-warn">Nenhuma forma de pagamento ligada</span>`}</div>
  ${sel?`<div class="vt-bar"><span><b>${esc(sel.name)}</b><small>${sel.price||sel.year?vtPrice(sel).replace(/<\/?small>/g,""):"Grátis"}</small></span><span class="vt-cta">Continuar</span></div>`:""}`
  :`<div class="vt-none">${ic("layers")}<b>A vitrine está vazia</b><small>Lance um plano para ele aparecer aqui.</small></div>`}</div>`}
V.vitrine.after=()=>{drawVtPhone();thumbs?.($("#main"))};

// Lançar ou tirar um plano da vitrine sempre passa por uma confirmação.
function vtSetPub(id,pub){const p=SAVED.find(x=>x.id===id);if(!p)return;const pays=planPays(p),paid=p.price>0||p.year>0,subs=p.subs||{active:0,trial:0};
 wizard({title:pub?`Lançar o plano ${esc(p.name)}`:`Tirar ${esc(p.name)} da vitrine`,ok:pub?"Lançar agora":"Tirar da vitrine",danger:!pub,
  steps:[{name:"Confirmar",html:()=>pub?`<p style="margin:0 0 12px">O plano passa a aparecer na hora para todo mundo em <b>Configurações → Plano</b> e na tela de assinatura do app.</p>
   <div class="diff" style="margin:0"><div class="mt"><span></span>Preço</div><div class="p"><span>+</span>${vtPrice(p).replace(/<\/?small>/g,"")}${p.interval==="month"&&p.year?` · ou ${brl(p.year)}/ano`:""}</div><div class="mt"><span></span>Formas de pagamento</div><div class="p"><span>+</span>${paid?(pays.join(", ")||"nenhuma ligada"):"sem cobrança"}</div></div>
   ${paid&&!pays.length?`<div class="privacy" style="margin-top:12px">${ic("alert")}<span>Nenhuma forma de pagamento vale para este plano agora. Ligue o Pix nesta página ou cadastre o preço no Stripe pelo Estúdio, senão ninguém consegue assinar.</span></div>`:""}`
   :`<p style="margin:0 0 12px">O plano some da vitrine do app. Ninguém novo consegue assinar.</p><div class="privacy">${ic("info")}<span>${subs.active?`${plural(subs.active,"pessoa continua","pessoas continuam")} com o plano até o fim do período pago.`:"Ninguém tem este plano agora."} Você pode lançar de novo quando quiser.</span></div>`}],
  finish:async()=>{const draft=PLANS.find(x=>x.id===id);const body=planBody({...p,pub});const r=await post("plan-save",body);if(r.pendingApproval)return["Pedido enviado","O proprietário precisa aprovar."];
   if(draft&&!draft.isNew)draft.pub=pub;await reloadSome(["plans","dash"]);if(S.route==="vitrine"||S.route==="central")refresh();
   return pub?["Plano no ar",`${esc(p.name)} já aparece na vitrine do app.`]:["Fora da vitrine",`${esc(p.name)} não aparece mais para novas assinaturas.`]}})}

Object.assign(ACTS,{
 "vt-launch":id=>vtSetPub(id,true),
 "vt-toggle":(id,el)=>{const p=SAVED.find(x=>x.id===id);if(!p||el?.disabled)return;vtSetPub(id,!p.pub)},
 "vt-edit":id=>{S.planSel=id;go("planos")},
 "vt-pay":async(k,el)=>{if(el?.disabled||!PAY_KEYS.includes(k))return;const cur=payMethods(),next={...cur,[k]:!cur[k]};
  if(!PAY_KEYS.some(x=>next[x])){toast("Deixe pelo menos uma forma de pagamento ligada","","info");return}
  el.setAttribute("aria-checked",String(next[k]));const name={pix:"Pix",card:"Cartão",boleto:"Boleto"}[k];
  await saveConfig({payment:{methods:next}},`${name} ${next[k]?"ligado":"desligado"} no app`)},
 "vt-pixsave":async()=>{const pixKey=$("#vtPixKey").value.trim(),pixHolder=$("#vtPixHolder").value.trim(),pixCity=$("#vtPixCity").value.trim();
  await saveConfig({payment:{pixKey,pixHolder,pixCity}},"Dados do Pix salvos")},
});
