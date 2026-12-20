/* =====================================================================
   PulseNote · Console de administração
   core.js: utilidades, movimento, gráficos e janelas (sem dados).
   Os arquivos do console são scripts clássicos que dividem o mesmo escopo
   global; boot.js (módulo) faz o login e liga tudo no fim.
   ===================================================================== */
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const ic=(n,c="i")=>`<svg class="${c}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const brl=c=>(c/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL"});
const brl0=c=>(c/100).toLocaleString("pt-BR",{style:"currency",currency:"BRL",maximumFractionDigits:0});
const int=v=>Math.round(v).toLocaleString("pt-BR");
const pct=v=>`${Math.round(v)}%`;
const FMT={brl:v=>brl(Math.round(v)),brl0:v=>brl0(Math.round(v)),int,pct,pct1:v=>`${(v).toFixed(1).replace(".",",")}%`};
const RM=matchMedia("(prefers-reduced-motion: reduce)").matches;
const buzz=(ms=10)=>{try{navigator.vibrate?.(ms)}catch(e){}};
const FINE=matchMedia("(hover:hover) and (pointer:fine)").matches;
const DAY=864e5,NOW=new Date();
const dfmt=d=>d.toLocaleDateString("pt-BR",{day:"2-digit",month:"short"}).replace(".","");
const mfmt=d=>d.toLocaleDateString("pt-BR",{month:"short"}).replace(".","");
const sd=d=>`${d.getDate()} ${mfmt(d)}`;
const ago=d=>d==null?"nunca":d<=0?"hoje":d===1?"ontem":`há ${d} dias`;
const AVC=["#2b3fd6","#1aa785","#c47f2a","#3a8de0","#d4537a","#2a9fb8","#6f7fd0","#6b3fd1"];
const ini=n=>String(n||"?").trim().split(/\s+/).map(p=>p[0]).slice(0,2).join("").toUpperCase()||"?";
const avatar=(p,c="",on=false)=>{const ph=/^https:\/\//.test(p.photo||"")?p.photo:"";return`<span class="av ${c}${ph?" ph":""}" style="background:${ph?`url(&quot;${esc(ph)}&quot;) center/cover,`:""}${AVC[(p.id||0)%AVC.length]}" aria-hidden="true">${ph?"":esc(ini(p.name||"?"))}${on?`<span class="on"></span>`:""}</span>`};
const plural=(n,a,b)=>`${n} ${n===1?a:b}`;
const MASCOT=`<svg viewBox="0 0 40 40" aria-hidden="true"><g class="ey"><circle cx="14" cy="15" r="2.6" fill="#fff"/><circle cx="26" cy="15" r="2.6" fill="#fff"/></g><path d="M5 26h8l2.5-4 3.5 8 3-6 2 2h11" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path class="pu" d="M5 26h8l2.5-4 3.5 8 3-6 2 2h11" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
$$("[data-mascot]").forEach(m=>m.innerHTML=MASCOT);

/* ============================ MOVIMENTO ============================ */
/* ============================ MOVIMENTO ============================ */
const ease={out:t=>1-(1-t)**3,io:t=>t<.5?4*t*t*t:1-(-2*t+2)**3/2,back:t=>1+2.2*(t-1)**3+1.2*(t-1)**2};
function tween(ms,fn,e=ease.out){if(RM){fn(1);return Promise.resolve()}return new Promise(r=>{const t0=performance.now();const step=t=>{const k=Math.min(1,(t-t0)/ms);fn(e(k));k<1?requestAnimationFrame(step):r()};requestAnimationFrame(step)})}
function counts(root=document){$$("[data-count]",root).forEach(el=>{const to=+el.dataset.count,f=FMT[el.dataset.fmt||"int"],from=+(el.dataset.from||0);el.removeAttribute("data-count");tween(1100,k=>{el.textContent=f(from+(to-from)*k)})})}
function slideInd(wrap,ind,btn,axis="y"){if(!wrap||!ind||!btn){if(ind)ind.style.opacity=0;return}const w=wrap.getBoundingClientRect(),b=btn.getBoundingClientRect();ind.style.opacity=1;if(axis==="y"){ind.style.transform=`translateY(${b.top-w.top+wrap.scrollTop}px)`;ind.style.height=b.height+"px"}else{ind.style.transform=`translateX(${b.left-w.left+wrap.scrollLeft}px)`;ind.style.width=b.width+"px"}}
function thumbs(root=document){$$(".seg",root).forEach(s=>{let t=$(".thm",s);if(!t){t=document.createElement("span");t.className="thm";s.prepend(t)}const on=$("button.on",s);if(!on){t.style.opacity=0;return}t.style.opacity=1;t.style.width=on.offsetWidth+"px";t.style.transform=`translateX(${on.offsetLeft}px)`});
 $$(".tabs",root).forEach(s=>{let u=$(".ul",s);if(!u){u=document.createElement("span");u.className="ul";s.append(u)}const on=$("button.on",s);if(on){u.style.width=on.offsetWidth+"px";u.style.transform=`translateX(${on.offsetLeft}px)`}})}
/* Antes de redesenhar a mesma página, guarda onde estavam os marcadores das abas (.thm/.ul); depois eles partem dali e deslizam até a aba nova. */
function thumbSnap(root){return $$(".seg,.tabs",root).map(s=>{const t=$(":scope>.thm,:scope>.ul",s);return t?{tr:t.style.transform,w:t.style.width,o:t.style.opacity}:null})}
function thumbsFrom(root,snap){$$(".seg,.tabs",root).forEach((s,i)=>{const o=snap[i];if(!o)return;const seg=s.classList.contains("seg"),cls=seg?"thm":"ul";let t=$(`:scope>.${cls}`,s);if(!t){t=document.createElement("span");t.className=cls;seg?s.prepend(t):s.append(t)}
 t.style.transition="none";t.style.transform=o.tr;t.style.width=o.w;t.style.opacity=o.o;t.getBoundingClientRect();t.style.transition=""});thumbs(root)}
function segPick(btn){const s=btn.parentElement;$$("button",s).forEach(b=>b.classList.toggle("on",b===btn));thumbs(s.parentElement)}
function flipFirst(sel){const m=new Map();$$(sel).forEach(el=>m.set(el.dataset.k,el.getBoundingClientRect().top));return m}
function flipLast(sel,first){if(RM)return;$$(sel).forEach(el=>{const t=first.get(el.dataset.k);if(t==null){el.animate([{opacity:0,transform:"translateY(8px)"},{opacity:1,transform:"none"}],{duration:380,easing:"cubic-bezier(.2,.8,.2,1)"});return}const d=t-el.getBoundingClientRect().top;if(Math.abs(d)>1)el.animate([{transform:`translateY(${d}px)`},{transform:"none"}],{duration:520,easing:"cubic-bezier(.2,.8,.2,1)"})})}
function vt(fn){if(!RM&&document.startViewTransition){try{return document.startViewTransition(fn)}catch(e){}}fn()}
document.addEventListener("pointerdown",e=>{const b=e.target.closest(".btn");if(!b||RM)return;const r=b.getBoundingClientRect(),s=Math.max(r.width,r.height)*2.2,rp=document.createElement("span");rp.className="rp";rp.style.cssText=`width:${s}px;height:${s}px;left:${e.clientX-r.left-s/2}px;top:${e.clientY-r.top-s/2}px`;b.append(rp);setTimeout(()=>rp.remove(),650)});
if(FINE){let raf=0;document.addEventListener("pointermove",e=>{if(raf)return;raf=requestAnimationFrame(()=>{raf=0;const c=e.target.closest?.(".card.glow");if(!c)return;const r=c.getBoundingClientRect();c.style.setProperty("--mx",e.clientX-r.left+"px");c.style.setProperty("--my",e.clientY-r.top+"px")})})}
/* segurar para confirmar */
document.addEventListener("pointerdown",e=>{const b=e.target.closest("[data-hold]");if(!b||b.disabled)return;e.preventDefault();const f=$(".fill",b),lab=$("span:not(.fill)",b),orig=lab.textContent;let done=false;lab.textContent=b.dataset.holding||"Segure…";
 const anim=f.animate([{transform:"scaleX(0)"},{transform:"scaleX(1)"}],{duration:RM?10:1300,easing:"linear",fill:"forwards"});
 anim.onfinish=()=>{done=true;buzz(18);lab.textContent=orig;f.animate([{opacity:1},{opacity:0}],{duration:300}).onfinish=()=>anim.cancel();act(b.dataset.hold,b.dataset.id,b)};
 const stop=()=>{window.removeEventListener("pointerup",stop);window.removeEventListener("pointercancel",stop);if(!done){anim.reverse();lab.textContent=orig}};
 window.addEventListener("pointerup",stop);window.addEventListener("pointercancel",stop)});

/* ============================ GRÁFICOS ============================ */
function nice(lo,hi,n=4){const span=hi-lo||1,s0=span/n,mag=10**Math.floor(Math.log10(s0)),e=s0/mag,step=(e>=7.5?10:e>=3.5?5:e>=1.5?2:1)*mag;const a=Math.floor(lo/step)*step,b=Math.ceil(hi/step)*step,t=[];for(let v=a;v<=b+step/2;v+=step)t.push(v);return{a,b,t}}
function mono(p){const n=p.length;if(n<2)return"";const dx=[],m=[],t=[];for(let i=0;i<n-1;i++){dx[i]=p[i+1][0]-p[i][0];m[i]=(p[i+1][1]-p[i][1])/(dx[i]||1)}t[0]=m[0];t[n-1]=m[n-2];for(let i=1;i<n-1;i++)t[i]=m[i-1]*m[i]<=0?0:(m[i-1]+m[i])/2;
 for(let i=0;i<n-1;i++){if(m[i]===0){t[i]=t[i+1]=0;continue}const a=t[i]/m[i],b=t[i+1]/m[i],s=a*a+b*b;if(s>9){const k=3/Math.sqrt(s);t[i]=k*a*m[i];t[i+1]=k*b*m[i]}}
 let d=`M${p[0][0].toFixed(1)},${p[0][1].toFixed(1)}`;for(let i=0;i<n-1;i++){const h=dx[i]/3;d+=`C${(p[i][0]+h).toFixed(1)},${(p[i][1]+t[i]*h).toFixed(1)} ${(p[i+1][0]-h).toFixed(1)},${(p[i+1][1]-t[i+1]*h).toFixed(1)} ${p[i+1][0].toFixed(1)},${p[i+1][1].toFixed(1)}`}return d}
const axisBrl=v=>v>=100000?`R$ ${(v/100000).toFixed(1).replace(".",",")} mil`:`R$ ${Math.round(v/100)}`;
const resample=(a,n)=>Array.from({length:n},(_,i)=>{const x=i*(a.length-1)/(n-1),j=Math.floor(x),f=x-j;return a[j]+(a[Math.min(a.length-1,j+1)]-a[j])*f});
function lineChart(el,cfg){
 const svg=el.querySelector("svg"),tip=el.querySelector(".tip");let st={...cfg},geo=null,gid="lg"+Math.random().toString(36).slice(2,7);
 const draw=anim=>{const w=svg.clientWidth||640,h=st.h||250,pl=2,pr=58,pt=16,pb=28;const v=st.values,f=st.fc||[],b=st.band||[],n=v.length+f.length;
  const all=[...v,...f,...b.flat()];const sc=nice(Math.min(...all)*.94,Math.max(...all)*1.02,4);
  const X=i=>pl+(w-pl-pr)*i/(n-1),Y=x=>pt+(h-pt-pb)*(1-(x-sc.a)/(sc.b-sc.a));const li=v.length-1;
  const P=v.map((x,i)=>[X(i),Y(x)]),F=[[X(li),Y(v[li])],...f.map((x,i)=>[X(li+1+i),Y(x)])];
  const line=mono(P),area=`${line}L${X(li).toFixed(1)},${h-pb}L${X(0)},${h-pb}Z`;
  const bandP=b.length?`M${X(li)},${Y(v[li])}`+b.map((r,i)=>`L${X(li+1+i).toFixed(1)},${Y(r[1]).toFixed(1)}`).join("")+b.map((r,i)=>[i,r]).reverse().map(([i,r])=>`L${X(li+1+i).toFixed(1)},${Y(r[0]).toFixed(1)}`).join("")+"Z":"";
  const labs=[...st.labels,...(st.flabels||[])];const step=Math.ceil(n/(w<520?4:7));
  let s=`<defs><linearGradient id="${gid}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${st.color}" stop-opacity=".28"/><stop offset=".7" stop-color="${st.color}" stop-opacity=".04"/><stop offset="1" stop-color="${st.color}" stop-opacity="0"/></linearGradient></defs>`;
  s+=sc.t.map(t=>`<line class="gl" x1="0" x2="${w-pr+6}" y1="${Y(t)}" y2="${Y(t)}"/><text class="ax" x="${w}" y="${Y(t)+3.5}" text-anchor="end">${st.axis(t)}</text>`).join("");
  for(let i=0;i<n;i+=step)s+=`<text class="ax" x="${X(i)}" y="${h-8}" text-anchor="${i===0?"start":"middle"}">${labs[i]||""}</text>`;
  if(f.length)s+=`<rect x="${X(li)}" y="${pt}" width="${X(n-1)-X(li)}" height="${h-pt-pb}" fill="var(--hover)" rx="6"/><text class="ax" x="${(X(li)+X(n-1))/2}" y="${pt+12}" text-anchor="middle">previsão</text>`;
  s+=`<path d="${area}" fill="url(#${gid})" class="${anim?"ar":""}"/>`;
  if(bandP)s+=`<path d="${bandP}" fill="${st.color}" opacity=".1"/>`;
  s+=`<path class="ln ${anim?"draw":""}" d="${line}" stroke="${st.color}"/>`;
  if(f.length)s+=`<path class="fc" d="${mono(F)}" stroke="${st.color}" opacity=".8"/>`;
  s+=`<line x1="${X(li)}" x2="${X(li)}" y1="${pt}" y2="${h-pb}" stroke="var(--line3)" stroke-dasharray="2 3"/><circle cx="${X(li)}" cy="${Y(v[li])}" r="4.5" fill="${st.color}" stroke="var(--panel)" stroke-width="2.5"/>`;
  (st.events||[]).forEach(ev=>{if(ev.i<v.length)s+=`<g class="ev"><line x1="${X(ev.i)}" x2="${X(ev.i)}" y1="${Y(v[ev.i])-8}" y2="${pt+2}"/><circle cx="${X(ev.i)}" cy="${pt+2}" r="4"/><title>${esc(ev.t)}</title></g>`});
  s+=`<line class="xh" y1="${pt}" y2="${h-pb}" opacity="0"/><circle class="xd" r="5" fill="${st.color}" stroke="var(--panel)" stroke-width="2.5" opacity="0"/>`;
  svg.setAttribute("viewBox",`0 0 ${w} ${h}`);svg.style.height=h+"px";svg.innerHTML=s;
  if(anim&&!RM){const p=svg.querySelector(".ln.draw");const L=p.getTotalLength();p.style.strokeDasharray=L;p.style.setProperty("--len",L)}
  geo={X,Y,n,li,pl,pr,w,labs}};
 svg.addEventListener("pointermove",e=>{if(!geo)return;const r=svg.getBoundingClientRect(),sx=geo.w/r.width;const i=Math.max(0,Math.min(geo.n-1,Math.round(((e.clientX-r.left)*sx-geo.pl)/((geo.w-geo.pl-geo.pr)/(geo.n-1)))));
  const isF=i>geo.li,val=isF?st.fc[i-geo.li-1]:st.values[i],prev=i>0?(i-1>geo.li?st.fc[i-geo.li-2]:st.values[i-1]):null;const X=geo.X(i),Y=geo.Y(val);
  const xh=svg.querySelector(".xh"),xd=svg.querySelector(".xd");xh.setAttribute("x1",X);xh.setAttribute("x2",X);xh.setAttribute("opacity",1);xd.setAttribute("cx",X);xd.setAttribute("cy",Y);xd.setAttribute("opacity",1);
  const dl=prev?((val-prev)/prev*100):0;const band=isF&&st.band?st.band[i-geo.li-1]:null;
  tip.innerHTML=`<div class="tt">${esc(geo.labs[i])}${isF?" · previsão":""}</div><div class="tv">${st.fmt(val)}</div>${band?`<div class="tt" style="margin:4px 0 0">entre ${st.fmt(band[0])} e ${st.fmt(band[1])}</div>`:prev?`<div class="tt" style="margin:4px 0 0;color:${dl>=0?"var(--good)":"var(--bad)"}">${dl>=0?"▲":"▼"} ${Math.abs(dl).toFixed(1).replace(".",",")}% no ${st.unit==="m"?"mês":"dia"}</div>`:""}`;
  const px=X/sx,py=Y/sx;tip.style.opacity=1;tip.style.transform=`translate(${Math.max(70,Math.min(r.width-70,px))}px,${py}px) translate(-50%,calc(-100% - 14px))`});
 svg.addEventListener("pointerleave",()=>{tip.style.opacity=0;svg.querySelector(".xh")?.setAttribute("opacity",0);svg.querySelector(".xd")?.setAttribute("opacity",0)});
 draw(true);const ro=new ResizeObserver(()=>draw(false));ro.observe(svg);
 return{update(nc){const ov=st.values,ofc=st.fc||[];const target={...st,...nc};const N=target.values.length,NF=(target.fc||[]).length;const a=resample(ov,N),af=resample(ofc.length?ofc:[ov[ov.length-1]],Math.max(1,NF));
  st={...target};tween(700,k=>{st.values=a.map((x,i)=>x+(target.values[i]-x)*k);st.fc=NF?af.map((x,i)=>x+(target.fc[i]-x)*k):[];st.band=target.band;draw(false)},ease.io).then(()=>{st={...target};draw(false)})},ro}}
function stackCols(el,{labels,series,fcFrom,fmt,axis=axisBrl,ticks=null}){const tot=labels.map((_,i)=>series.reduce((s,x)=>s+x.values[i],0));const sc=nice(0,Math.max(...tot)*1.05,4);
 el.innerHTML=`<div class="gls" style="grid-template-rows:repeat(${sc.t.length-1},1fr)">${sc.t.slice(1).reverse().map(t=>`<div style="position:relative"><span>${axis(t)}</span></div>`).join("")}</div>`+labels.map((l,i)=>`<div class="col2 ${i>=fcFrom?"fc":""}" style="--d:${i}" data-ci="${i}"><span style="height:${(1-tot[i]/sc.b)*100}%;order:99"></span>${series.map(s=>`<i style="height:${s.values[i]/sc.b*100}%;background:${s.color}"></i>`).join("")}<span class="xl" ${ticks&&!ticks(i)?'style="visibility:hidden"':""}>${l}</span></div>`).join("")+`<div class="tip"></div>`;
 el.style.paddingRight="58px";const tip=$(".tip",el);
 el.onpointermove=e=>{const c=e.target.closest(".col2");$$(".col2",el).forEach(x=>x.classList.toggle("dim",c&&x!==c));if(!c){tip.style.opacity=0;return}const i=+c.dataset.ci,r=el.getBoundingClientRect(),cr=c.getBoundingClientRect();
  tip.innerHTML=`<div class="tt">${labels[i]}${i>=fcFrom?" · previsão":""}</div>${series.map(s=>`<div class="tq"><i style="background:${s.color}"></i>${s.name}<b>${fmt(s.values[i])}</b></div>`).join("")}${series.length>1?`<div class="tq" style="border-top:1px solid var(--line2);margin-top:4px;padding-top:5px"><span>Total</span><b>${fmt(tot[i])}</b></div>`:""}`;
  tip.style.opacity=1;tip.style.transform=`translate(${Math.max(80,Math.min(r.width-80,cr.left-r.left+cr.width/2))}px,${cr.top-r.top+(1-tot[i]/sc.b)*cr.height}px) translate(-50%,calc(-100% - 10px))`};
 el.onpointerleave=()=>{tip.style.opacity=0;$$(".col2",el).forEach(x=>x.classList.remove("dim"))}}
function spark(svg,data,color){if(!svg)return;data=(data||[]).map(v=>+v||0);if(data.length<2){svg.innerHTML="";return}const w=200,h=40,mx=Math.max(...data),mn=Math.min(...data),id="sp"+Math.random().toString(36).slice(2,6);const P=data.map((v,i)=>[w*i/(data.length-1),4+(h-10)*(1-(v-mn)/(mx-mn||1))]);const l=mono(P),last=P[P.length-1];
 svg.setAttribute("viewBox",`0 0 ${w} ${h}`);svg.setAttribute("preserveAspectRatio","none");svg.innerHTML=`<defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".22"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs><path d="${l}L${w},${h}L0,${h}Z" fill="url(#${id})" class="ar"/><path d="${l}" fill="none" stroke="${color}" stroke-width="1.8" vector-effect="non-scaling-stroke" class="ln"/>`;
 const p=svg.querySelector(".ln");if(!RM){const L=p.getTotalLength();p.style.strokeDasharray=L;p.animate([{strokeDashoffset:L},{strokeDashoffset:0}],{duration:1400,easing:"cubic-bezier(.2,.8,.2,1)",fill:"both"})}
 const dot=document.createElement("span");dot.style.cssText=`position:absolute;right:-3px;top:${last[1]/h*100}%;width:7px;height:7px;margin-top:-3.5px;border-radius:50%;background:${color};box-shadow:0 0 0 2.5px var(--panel)`;svg.parentElement.style.position="relative";svg.parentElement.append(dot)}
const ring=(v,size=22,sw=3,color)=>{const r=(size-sw)/2,c=2*Math.PI*r,col=color||(v>=70?"var(--good)":v>=40?"var(--warn)":"var(--bad)");return`<svg class="ring" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}"><circle cx="${size/2}" cy="${size/2}" r="${r}" fill="none" stroke="var(--line2)" stroke-width="${sw}"/><circle class="rg" cx="${size/2}" cy="${size/2}" r="${r}" fill="none" stroke="${col}" stroke-width="${sw}" stroke-linecap="round" stroke-dasharray="${c}" stroke-dashoffset="${c}" data-off="${c*(1-v/100)}"/></svg>`};
const rings=(root=document)=>requestAnimationFrame(()=>requestAnimationFrame(()=>$$(".rg[data-off]",root).forEach(r=>{r.style.strokeDashoffset=r.dataset.off;r.removeAttribute("data-off")})));
const gauge=(v,max,label,color="var(--brand)")=>{const R=80,C=Math.PI*R*1.5,k=Math.min(1,v/max);return`<div class="gauge"><svg viewBox="0 0 200 170"><g transform="rotate(135 100 100)"><circle cx="100" cy="100" r="${R}" fill="none" stroke="var(--panel2)" stroke-width="14" stroke-dasharray="${C} 999" stroke-linecap="round"/><circle cx="100" cy="100" r="${R}" fill="none" stroke="var(--line)" stroke-width="14" stroke-dasharray="${C} 999" stroke-linecap="round" opacity=".6"/><circle class="arc rg" cx="100" cy="100" r="${R}" fill="none" stroke="${color}" stroke-width="14" stroke-linecap="round" stroke-dasharray="${C} 999" stroke-dashoffset="${C}" data-off="${C*(1-k)}"/></g>${Array.from({length:11},(_,i)=>{const a=(135+i*27)*Math.PI/180;return`<line x1="${100+Math.cos(a)*62}" y1="${100+Math.sin(a)*62}" x2="${100+Math.cos(a)*(i%5?66:69)}" y2="${100+Math.sin(a)*(i%5?66:69)}" stroke="var(--faint)" stroke-width="${i%5?1:1.5}"/>`}).join("")}</svg><div class="gt"><b class="num" data-count="${v}" data-fmt="int">0</b><small>${label}</small></div></div>`};
/* gráfico de várias linhas e mini barras */
function multiLine(el,cfg){const svg=$("svg",el),tip=$(".tip",el);let geo=null;
 const draw=anim=>{const w=svg.clientWidth||600,h=cfg.h||230,pl=2,pr=46,pt=14,pb=26,n=cfg.labels.length;const all=cfg.series.flatMap(s=>s.values);const sc=nice(0,Math.max(...all)*1.08,4);
  const X=i=>pl+(w-pl-pr)*i/(n-1),Y=v=>pt+(h-pt-pb)*(1-(v-sc.a)/(sc.b-sc.a));
  let s=`<defs><linearGradient id="${cfg.id}g" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="${cfg.series[0].color}" stop-opacity=".26"/><stop offset="1" stop-color="${cfg.series[0].color}" stop-opacity="0"/></linearGradient></defs>`;
  s+=sc.t.map(t=>`<line class="gl" x1="0" x2="${w-pr+6}" y1="${Y(t)}" y2="${Y(t)}"/><text class="ax" x="${w}" y="${Y(t)+3.5}" text-anchor="end">${cfg.axis(t)}</text>`).join("");
  const step=Math.ceil(n/(w<520?5:8));for(let i=0;i<n;i+=step)s+=`<text class="ax" x="${X(i)}" y="${h-8}" text-anchor="${i===0?"start":"middle"}">${cfg.labels[i]}</text>`;
  [...cfg.series].reverse().forEach(se=>{const P=se.values.map((v,i)=>[X(i),Y(v)]);const d=mono(P);const first=se===cfg.series[0];
   if(first)s+=`<path class="ar" d="${d}L${X(se.values.length-1)},${h-pb}L${X(0)},${h-pb}Z" fill="url(#${cfg.id}g)"/>`;
   s+=`<path class="ln ${anim&&first?"draw":""}" d="${d}" stroke="${se.color}" ${se.dash?'stroke-dasharray="4 4" opacity=".8"':""}/>`;
   if(first&&cfg.now){const L=P[P.length-1];s+=`<line x1="${L[0]}" x2="${L[0]}" y1="${pt}" y2="${h-pb}" stroke="var(--line3)" stroke-dasharray="2 3"/><text class="ax" x="${L[0]}" y="${pt-3}" text-anchor="middle">agora</text><circle class="nowr" cx="${L[0]}" cy="${L[1]}" r="5" fill="none" stroke="${se.color}" stroke-width="2"/><circle cx="${L[0]}" cy="${L[1]}" r="4.5" fill="${se.color}" stroke="var(--panel)" stroke-width="2.5"/>`}});
  s+=`<line class="xh" y1="${pt}" y2="${h-pb}" opacity="0"/>`;
  svg.setAttribute("viewBox",`0 0 ${w} ${h}`);svg.style.height=h+"px";svg.innerHTML=s;
  if(anim&&!RM){const p=$(".ln.draw",svg);if(p){const L=p.getTotalLength();p.style.strokeDasharray=L;p.style.setProperty("--len",L)}}
  geo={X,n,w,pl,pr}};
 svg.onpointermove=e=>{if(!geo)return;const r=svg.getBoundingClientRect(),sx=geo.w/r.width;const i=Math.max(0,Math.min(geo.n-1,Math.round(((e.clientX-r.left)*sx-geo.pl)/((geo.w-geo.pl-geo.pr)/(geo.n-1)))));const xh=$(".xh",svg);xh.setAttribute("x1",geo.X(i));xh.setAttribute("x2",geo.X(i));xh.setAttribute("opacity",1);
  tip.innerHTML=`<div class="tt">${cfg.labels[i]}</div>`+cfg.series.map(se=>`<div class="tq"><i style="background:${se.color}"></i>${se.name}<b>${se.values[i]!=null?cfg.fmt(se.values[i]):"ainda não"}</b></div>`).join("");
  tip.style.opacity=1;tip.style.transform=`translate(${Math.max(84,Math.min(r.width-84,geo.X(i)/sx))}px,6px) translate(-50%,0)`};
 svg.onpointerleave=()=>{tip.style.opacity=0;$(".xh",svg)?.setAttribute("opacity",0)};
 draw(true);new ResizeObserver(()=>draw(false)).observe(svg);return{redraw:()=>draw(false)}}
let HOURLY=null;
const minibars=a=>{const m=Math.max(...a,.01);return`<span class="mbs">${a.map((v,i)=>`<i style="height:${Math.max(8,v/m*100)}%;--d:${i}" class="${v<.35?"lo":""}"></i>`).join("")}</span>`};
const splitBar=parts=>`<div class="split">${parts.map(([l,v,c],i)=>`<i style="flex:${v};background:${c};--d:${i}" title="${l} · ${v}%"></i>`).join("")}</div><div class="slist">${parts.map(([l,v,c,ico])=>`<div><span><i style="background:${c}"></i>${ico?ic(ico):""}${l}</span><b>${v}%</b></div>`).join("")}</div>`;

/* ============================ JANELAS ============================ */
/* ============================ OVERLAYS ============================ */
function toast(msg,undo,icon="check-circle"){const t=document.createElement("div");t.className="toast";t.innerHTML=`${ic(icon)}<span>${esc(msg)}</span>${undo?`<button type="button">Desfazer</button><span class="tb"></span>`:""}`;$("#toasts").append(t);
 const kill=()=>{t.classList.add("out");setTimeout(()=>t.remove(),300)};if(undo)t.querySelector("button").onclick=()=>{undo();kill();toast("Desfeito","", "repeat")};setTimeout(kill,undo?5000:3600);if($("#toasts").children.length>3)$("#toasts").firstElementChild.remove()}
/* assistente em etapas */
let WZ=null;
function wizard(cfg){WZ={cfg,i:0,st:cfg.state||{},dir:1};$("#modal").classList.add("on");drawWz()}
function drawWz(){const{cfg,i,st}=WZ;const step=cfg.steps[i],last=i===cfg.steps.length-1,n=cfg.steps.length;
 $("#mbox").innerHTML=`<header><div class="row"><h2 id="mt" style="flex:1">${cfg.title}</h2><button class="ib" type="button" data-wz="x" aria-label="Fechar" style="width:32px;height:32px">${ic("x")}</button></div>${n>1?`<p>Etapa ${i+1} de ${n} · ${step.name}</p><div class="prog">${cfg.steps.map((_,k)=>`<i class="${k<=i?"on":""}"></i>`).join("")}</div>`:cfg.sub?`<p>${cfg.sub}</p>`:""}</header>
 <div class="slides"><div class="slide ${WZ.dir<0?"back":""}">${step.html(st)}</div></div>
 <footer>${i>0?`<button class="btn g" type="button" data-wz="back">${ic("arrow-left")}Voltar</button>`:`<button class="btn g" type="button" data-wz="x">Cancelar</button>`}<span class="sp"></span><button class="btn ${cfg.danger&&last?"d":"p"}" type="button" data-wz="next" ${step.ok&&!step.ok(st)?"disabled":""}>${last?(cfg.ok||"Confirmar"):"Continuar"}${last?"":ic("arrow-right")}</button></footer>`;
 $("#modal").setAttribute("aria-labelledby","mt");step.after?.(st);thumbs($("#mbox"));setTimeout(()=>($("#mbox [autofocus]")||$("#mbox [data-wz=next]")||$("#mbox .hold")||$("#mbox [data-wz=x]"))?.focus(),60)}
function wzDone(title,msg,extra=""){$("#mbox").innerHTML=`<div class="done"><span class="okc"><svg class="i"><use href="#i-check"/></svg></span><h2>${title}</h2><p class="muted" style="margin:0;max-width:320px">${msg}</p>${extra}</div><footer style="justify-content:center;border:0"><button class="btn" type="button" data-wz="x">Fechar</button></footer>`}
const wzSync=()=>{const s=WZ?.cfg.steps[WZ.i];const b=$("[data-wz=next]");if(b&&s?.ok)b.disabled=!s.ok(WZ.st)};
$("#mbox").addEventListener("click",async e=>{const b=e.target.closest("[data-wz]");if(!b||!WZ)return;const a=b.dataset.wz;
 if(a==="x"){$("#modal").classList.remove("on");WZ=null;return}
 if(a==="back"){WZ.i--;WZ.dir=-1;drawWz();return}
 if(a==="next"){if(WZ.i<WZ.cfg.steps.length-1){WZ.i++;WZ.dir=1;drawWz()}else{if(b.disabled)return;const lab=b.innerHTML;b.disabled=true;b.innerHTML=`<span class="spin"></span>Salvando…`;let r;try{r=await WZ.cfg.finish(WZ.st)}catch(err){b.disabled=false;b.innerHTML=lab;toast(errText(err),"","alert");return}if(!WZ)return;if(r)wzDone(r[0],r[1],r[2]||"");else{$("#modal").classList.remove("on");WZ=null}}}});
$("#modal").addEventListener("click",e=>{if(e.target.id==="modal"){$("#modal").classList.remove("on");WZ=null}});
const daysOpts=(key,opts,cur,unit="dias")=>`<div class="seg" style="flex-wrap:wrap">${opts.map(d=>`<button type="button" data-wset="${key}" data-v="${d}" class="${String(cur)===String(d)?"on":""}">${d} ${unit}</button>`).join("")}</div>`;
const until=d=>dfmt(new Date(+NOW+d*DAY));
/* paleta de comandos */
let pIdx=0,pItems=[];
const hl=(t,q)=>{if(!q)return esc(t);const i=t.toLowerCase().indexOf(q);return i<0?esc(t):esc(t.slice(0,i))+"<mark>"+esc(t.slice(i,i+q.length))+"</mark>"+esc(t.slice(i+q.length))};
function palInd(){const b=$(`#pres [data-pi="${pIdx}"]`),ind=$("#pres .ind2");if(!b){ind.style.opacity=0;return}ind.style.opacity=1;ind.style.transform=`translateY(${b.offsetTop}px)`;$$("#pres [data-pi]").forEach(x=>x.classList.toggle("on",+x.dataset.pi===pIdx));b.scrollIntoView({block:"nearest"})}
function palOpen(){$("#pal").classList.add("on");$("#pin").value="";pIdx=0;palRender();$("#pin").focus();setTimeout(()=>$("#pin").focus(),40)}
const palClose=()=>$("#pal").classList.remove("on");
$("#pin").oninput=()=>{pIdx=0;palRender()};
$("#pin").onkeydown=e=>{if(e.key==="ArrowDown"){pIdx=Math.min(pItems.length-1,pIdx+1);palInd();e.preventDefault()}if(e.key==="ArrowUp"){pIdx=Math.max(0,pIdx-1);palInd();e.preventDefault()}if(e.key==="Enter"&&pItems[pIdx]){palClose();pItems[pIdx].run()}};
$("#pres").onclick=e=>{const b=e.target.closest("[data-pi]");if(b){palClose();pItems[+b.dataset.pi].run()}};
$("#pres").onpointermove=e=>{const b=e.target.closest("[data-pi]");if(b&&+b.dataset.pi!==pIdx){pIdx=+b.dataset.pi;palInd()}};
$("#pal").onclick=e=>{if(e.target.id==="pal")palClose()};
$("#cmdk").onclick=palOpen;
/* popovers */
// Menus soltos (avisos, conta, colunas): sempre inteiros dentro da tela, alinhados ao botão quando cabe.
function popAt(btn,html){const p=$("#popv");if(p.classList.contains("on")&&p.dataset.for===btn.id){p.classList.remove("on");return}p.innerHTML=html;p.dataset.for=btn.id;
 const r=btn.getBoundingClientRect(),vw=document.documentElement.clientWidth,vh=innerHeight,m=12;p.style.right="auto";p.style.maxHeight="";p.style.width=vw<600?(vw-m*2)+"px":"";
 const w=Math.min(p.offsetWidth||380,vw-m*2),alignLeft=btn.id==="wsBtn";
 const left=Math.round(Math.min(Math.max(m,alignLeft?r.left:r.right-w),vw-w-m));
 const tb=$("#tabbar"),tbh=tb&&getComputedStyle(tb).display!=="none"?tb.getBoundingClientRect().height:0;
 p.style.left=left+"px";p.style.top=Math.round(r.bottom+8)+"px";p.style.maxHeight=Math.max(200,vh-r.bottom-8-tbh-m)+"px";
 p.style.transformOrigin=`${Math.round(Math.min(Math.max(r.left+r.width/2-left,16),w-16))}px top`;p.classList.add("on")}
/* tema com revelação circular */
const THEME_BAR={light:"#f5f4fa",orbita:"#0a0a12",brisa:"#12122e"},THEME_NAME={light:"Claro",orbita:"Órbita",brisa:"Brisa do mar"};
function themeBar(t){const m=document.querySelector('meta[name="theme-color"]');if(m)m.setAttribute("content",THEME_BAR[t]||THEME_BAR.orbita)}
/* escuro preferido para o botão do topo: o último entre Órbita e Brisa do mar */
function darkPick(){try{const d=localStorage.getItem("pn-console-dark");if(d==="orbita"||d==="brisa")return d}catch(e){}return "orbita"}
function applyTheme(t){if(t==="dark")t="orbita";if(!THEME_BAR[t])t="orbita";document.documentElement.dataset.theme=t;$("#theme").innerHTML=ic(t==="light"?"moon":"sun");themeBar(t);try{localStorage.setItem("pn-console-theme",t);if(t!=="light")localStorage.setItem("pn-console-dark",t)}catch(e){}}
function curTheme(){return document.documentElement.dataset.theme||(matchMedia("(prefers-color-scheme: light)").matches?"light":"orbita")}
function toggleTheme(e){const next=curTheme()==="light"?darkPick():"light";const done=()=>{if(booted&&S.route==="planos")drawPreview();if(booted&&S.route==="central"&&$("#hero")){}};
 if(RM||!document.startViewTransition){applyTheme(next);done();return}const r=$("#theme").getBoundingClientRect(),x=e?.clientX||r.left+r.width/2,y=e?.clientY||r.top+r.height/2,R=Math.hypot(Math.max(x,innerWidth-x),Math.max(y,innerHeight-y));
 document.documentElement.classList.add("vt-theme");const t=document.startViewTransition(()=>{applyTheme(next)});t.ready.then(()=>document.documentElement.animate({clipPath:[`circle(0px at ${x}px ${y}px)`,`circle(${R}px at ${x}px ${y}px)`]},{duration:650,easing:"cubic-bezier(.2,.8,.2,1)",pseudoElement:"::view-transition-new(root)"})).catch(()=>{});t.finished.finally(()=>{document.documentElement.classList.remove("vt-theme");done()})}
$("#theme").onclick=toggleTheme;
$("#collapse").onclick=()=>{$("#shell").classList.toggle("mini");setTimeout(placeNav,460)};
/* Ao fechar a paleta, uma janela ou a ficha, o foco volta para onde estava (antes ficava preso num campo escondido). */
(()=>{const back=new Map();for(const id of["pal","modal","drawer"]){const el=$("#"+id);if(!el)continue;
 new MutationObserver(()=>{const on=el.classList.contains("on"),a=document.activeElement;
  if(on){if(!back.has(id))back.set(id,a&&a!==document.body&&!el.contains(a)?a:null);return}
  if(!back.has(id))return;const prev=back.get(id);back.delete(id);if(a&&a!==document.body&&!el.contains(a))return;
  if(prev&&prev.isConnected&&prev.getClientRects().length)prev.focus({preventScroll:true});else if(a&&el.contains(a))a.blur()}).observe(el,{attributes:true,attributeFilter:["class"]})}})();
