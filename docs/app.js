/* Alertes CAC 40 — application mobile (PWA sur GitHub Pages)
   Données publiées par GitHub Actions dans data/ : quotes.json, hist/<valeur>.json, news.json, agenda.json, state.json, status.json
   Tes actions et alertes restent sur ce téléphone (localStorage) + secret GitHub « ALERTES » (ou fichier chiffré pour un invité). */
{
// ---------- Valeurs (chargées depuis valeurs.json) ----------
let GROUPS = [], NAMES = {}, GROUP_OF = {}, ORDER = [];
const INDEX = "^FCHI";
const nameOf = s => NAMES[s] || s;
const safe = s => s.replace(/[^A-Za-z0-9.-]/g, "_");

// ---------- Données locales ----------
const KEY = "cac40-mobile-v1";
let cfg = {portfolio:{}, alerts:[], synced:"", repo:"", profile:{mode:"owner", name:"", key:"", email:""}, topic:"", group:"cac40"};
try{ cfg = {...cfg, ...JSON.parse(localStorage.getItem(KEY)||"{}")}; }catch(e){}
const rnd = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b=>"abcdefghjkmnpqrstuvwxyz23456789"[b%31]).join("");
cfg.profile = {mode:"owner", name:"", key:"", email:"", ...(cfg.profile||{})};
if(!cfg.topic) cfg.topic = "cac40-" + rnd(12);
if(!cfg.profile.key) cfg.profile.key = rnd(24);
const guest = () => cfg.profile.mode === "guest" && !!cfg.profile.name;
const save = ()=>{ try{ localStorage.setItem(KEY, JSON.stringify(cfg)); }catch(e){} };

let Q = {}, S = {alerts:{}, history:[]}, ST = {}, NEWS = null, AG = null, updated = 0, timer = null;
const HIST = new Map();   // valeur -> {t, data}

// ---------- Utilitaires ----------
const $ = s => document.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt = (v,d=2) => v==null||isNaN(v) ? "—" : (+v).toLocaleString("fr-FR",{minimumFractionDigits:d,maximumFractionDigits:d});
const CUR = {EUR:"€", USD:"$", GBP:"£", CHF:"CHF", DKK:"DKK", JPY:"¥"};
const curOf = s => Q[s]?.cur || "EUR";
const isIdx = s => s.startsWith("^");
const money = (v, cur="EUR", d=2) => v==null||isNaN(v) ? "—" : fmt(v, d) + (cur ? " " + (CUR[cur] ?? cur) : "");
const px = (s, v, d) => isIdx(s) ? fmt(v, d ?? 2) + " pts" : money(v, curOf(s), d ?? (Math.abs(v) < 1 ? 4 : 2));
const eur = (v,d=2) => money(v, "EUR", d);
const pct = v => v==null||isNaN(v) ? "—" : (v>0?"+":"")+fmt(v)+" %";
const cls = v => v>0 ? "up" : v<0 ? "down" : "";
const uid = () => Math.random().toString(36).slice(2,10);
const DAY = 86400;
const dFmt = (t, o) => new Date(t*1000).toLocaleString("fr-FR", o);
const when = t => new Date(t).toLocaleString("fr-FR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
function ago(t){
  const s = Date.now()/1000 - t;
  if(s < 3600) return `il y a ${Math.max(1, Math.round(s/60))} min`;
  if(s < DAY) return `il y a ${Math.round(s/3600)} h`;
  return dFmt(t, {day:"numeric", month:"short"});
}
// Conversion en euros (dollars via le cours Euro/Dollar)
const toEur = (v, cur) => cur === "USD" && Q["EURUSD=X"]?.price ? v / Q["EURUSD=X"].price : v;
function toast(title, body=""){
  const t = document.createElement("div"); t.className = "toast";
  t.innerHTML = `<b>${esc(title)}</b>${esc(body)}`;
  $("#toasts").appendChild(t); setTimeout(()=>t.remove(), 5000); t.onclick = ()=>t.remove();
}
async function copy(txt, okMsg){
  try{ await navigator.clipboard.writeText(txt); toast(okMsg); return true; }
  catch(e){ const box = $("#ioBox"); box.hidden = false; box.value = txt; box.select(); toast("Copie manuelle", "Le texte est dans la zone Sauvegarde (Réglages)."); return false; }
}
const getJSON = (u) => fetch(u + (u.includes("?") ? "&" : "?") + "t=" + Date.now()).then(r => r.ok ? r.json() : null).catch(()=>null);

// ---------- Dépôt GitHub ----------
function repo(){
  if(cfg.repo) return cfg.repo;
  const h = location.hostname;
  if(h.endsWith(".github.io")){
    const owner = h.replace(".github.io",""), name = location.pathname.split("/").filter(Boolean)[0];
    return name ? owner + "/" + name : owner + "/" + h;
  }
  return "";
}
const secretsUrl = () => repo() ? `https://github.com/${repo()}/settings/secrets/actions` : "https://github.com";
const actionsUrl = () => repo() ? `https://github.com/${repo()}/actions` : "https://github.com";

// ---------- Ce qui part dans GitHub ----------
function secretPayload(){
  const portfolio = {};
  for(const [s,p] of Object.entries(cfg.portfolio)) if(+p.pru) portfolio[s] = {pru:+p.pru};
  return JSON.stringify({portfolio, alerts: cfg.alerts.map(({id,sym,name,type,value,repeat,note})=>({id,sym,name,type,value,repeat,note}))});
}
async function encrypt(text, pass){
  const enc = new TextEncoder(), salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const base = await crypto.subtle.importKey("raw", enc.encode(pass), "PBKDF2", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey({name:"PBKDF2", salt, iterations:150000, hash:"SHA-256"}, base, {name:"AES-GCM", length:256}, false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM", iv}, key, enc.encode(text)));
  const all = new Uint8Array(28 + ct.length); all.set(salt); all.set(iv, 16); all.set(ct, 28);
  let bin = ""; all.forEach(b=>bin += String.fromCharCode(b));
  return "CAC40v1:" + btoa(bin).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
const hash = s => { let h = 0; for(const c of s) h = (h*31 + c.charCodeAt(0))|0; return String(h); };
const needSync = () => hash(secretPayload()) !== cfg.synced && (cfg.alerts.length > 0 || cfg.synced !== "");
let encCache = {h:"", txt:""};
async function prepareEncrypted(){
  const h = hash(secretPayload()) + cfg.profile.key;
  if(encCache.h === h) return;
  encCache = {h, txt: await encrypt(secretPayload(), cfg.profile.key)};
}
const guestFile = () => `alertes/${cfg.profile.name}.txt`;
let guestFileExists = null;
async function checkGuestFile(){
  if(!guest() || !repo()) return;
  try{ const r = await fetch(`https://raw.githubusercontent.com/${repo()}/main/${guestFile()}?t=${Date.now()}`, {cache:"no-store"}); guestFileExists = r.ok; }
  catch(e){ guestFileExists = null; }
  renderAlerts();
}
const fileUrl = () => guestFileExists
  ? `https://github.com/${repo()}/edit/main/${guestFile()}`
  : `https://github.com/${repo()}/new/main?filename=${encodeURIComponent(guestFile())}`;

// ---------- Chargement ----------
async function loadValeurs(){
  const v = await getJSON("valeurs.json");
  if(!v) return;
  GROUPS = v.groupes; NAMES = {}; GROUP_OF = {}; ORDER = [];
  for(const g of GROUPS) for(const [s,n] of g.valeurs){ if(!NAMES[s]){ NAMES[s] = n; GROUP_OF[s] = g.id; ORDER.push(s); } }
  if(!GROUPS.some(g=>g.id===cfg.group)) cfg.group = GROUPS[0].id;
}
async function load(){
  const [q, s, st] = await Promise.all([getJSON("data/quotes.json"), getJSON("data/state.json"), getJSON("data/status.json")]);
  if(q){ Q = q.quotes||{}; updated = q.updated||0; }
  if(s) S = {alerts:{}, history:[], ...s};
  if(st) ST = st;
  const b = $("#banner");
  if(!q && !updated){ b.hidden = false; b.innerHTML = `Pas encore de cours. Lance une vérification sur GitHub : <a href="${esc(actionsUrl())}" target="_blank" rel="noopener">onglet Actions</a> → « Alertes CAC 40 » → Run workflow.`; }
  else if(!q){ b.hidden = false; b.textContent = "Hors connexion : affichage des derniers cours connus."; }
  else b.hidden = true;
  render();
  if(!$("#v-infos").hidden || !NEWS) loadInfos();
}
async function loadInfos(){
  const [n, a] = await Promise.all([getJSON("data/news.json"), getJSON("data/agenda.json")]);
  if(n) NEWS = n; if(a) AG = a;
  renderInfos(); renderDividends();
}
async function hist(s){
  const c = HIST.get(s);
  if(c && Date.now() - c.t < 5*60*1000) return c.data;
  const d = await getJSON(`data/hist/${safe(s)}.json`);
  if(d) HIST.set(s, {t:Date.now(), data:d});
  return d || c?.data || null;
}

function marketOpen(){
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Paris",weekday:"short",hour:"2-digit",minute:"2-digit",hour12:false})
    .formatToParts(new Date()).map(x=>[x.type,x.value]));
  const m = (+p.hour)*60 + (+p.minute);
  return !["Sat","Sun"].includes(p.weekday) && m >= 540 && m < 1050;
}

// ---------- Graphiques ----------
function spark(arr, up){
  if(!arr || arr.length < 2) return `<span></span>`;
  const w=64,h=26, mn=Math.min(...arr), mx=Math.max(...arr), rg=(mx-mn)||1;
  const pts = arr.map((v,i)=>`${(i/(arr.length-1)*w).toFixed(1)},${(h-2-(v-mn)/rg*(h-4)).toFixed(1)}`).join(" ");
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><polyline fill="none" stroke="${up?"var(--up)":"var(--down)"}" stroke-width="1.6" points="${pts}"/></svg>`;
}
/* Courbe interactive : series = [{pts:[[t,v]], color, dash}], fmtV(v), fmtT(t) */
function chart(fig, series, {fmtV, fmtT, base} = {}){
  const svg = fig.querySelector("svg"), tip = fig.querySelector(".tip");
  fig.querySelector(".empty-fig")?.remove();
  const main = series[0]?.pts || [];
  if(main.length < 2){ svg.innerHTML = ""; tip.hidden = true; fig.insertAdjacentHTML("beforeend", `<div class="empty-fig">Pas encore de données pour cette période</div>`); return; }
  const draw = ()=>{
    const W = fig.clientWidth, H = fig.clientHeight, padL = 4, padR = 56, padT = 26, padB = 20;
    if(!W) return;
    const all = series.flatMap(s=>s.pts.map(p=>p[1])).concat(base!=null?[base]:[]);
    let mn = Math.min(...all), mx = Math.max(...all); if(mn===mx){ mn*=.99; mx*=1.01; }
    const t0 = main[0][0], t1 = main[main.length-1][0];
    // axe X en « index » pour éviter les trous des nuits et week-ends
    const X = (i,n) => padL + i/(n-1)*(W-padL-padR), Y = v => padT + (1-(v-mn)/(mx-mn))*(H-padT-padB);
    const up = main[main.length-1][1] >= (base ?? main[0][1]);
    const col = series[0].color || (up ? "var(--up)" : "var(--down)");
    const path = (pts) => pts.map((p,i)=>(i?"L":"M")+X(i,pts.length).toFixed(1)+","+Y(p[1]).toFixed(1)).join("");
    const area = path(main) + `L${X(main.length-1,main.length).toFixed(1)},${H-padB}L${X(0,main.length).toFixed(1)},${H-padB}Z`;
    const ticks = [mx, (mn+mx)/2, mn];
    svg.innerHTML = `<defs><linearGradient id="g${fig.id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".22"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
      ${ticks.map(v=>`<line x1="${padL}" x2="${W-padR}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text class="ax" x="${W-padR+6}" y="${Y(v)+4}">${esc(fmtV(v,true))}</text>`).join("")}
      ${base!=null?`<line x1="${padL}" x2="${W-padR}" y1="${Y(base)}" y2="${Y(base)}" stroke="var(--muted)" stroke-dasharray="3 4"/>`:""}
      <path d="${area}" fill="url(#g${fig.id})"/>
      ${series.slice(1).map(s=>`<path d="${path(s.pts)}" fill="none" stroke="${s.color||"var(--muted)"}" stroke-width="1.6" ${s.dash?`stroke-dasharray="${s.dash}"`:""}/>`).join("")}
      <path d="${path(main)}" fill="none" stroke="${col}" stroke-width="2" stroke-linejoin="round"/>
      <text class="ax" x="${padL}" y="${H-4}">${esc(fmtT(t0))}</text><text class="ax" x="${W-padR}" y="${H-4}" text-anchor="end">${esc(fmtT(t1))}</text>
      <line class="cross" x1="0" x2="0" y1="${padT}" y2="${H-padB}" stroke="var(--muted)" visibility="hidden"/><circle class="dot" r="4" fill="${col}" visibility="hidden"/>`;
    const cross = svg.querySelector(".cross"), dot = svg.querySelector(".dot");
    const show = (e)=>{
      const r = fig.getBoundingClientRect(), x = e.clientX - r.left;
      const i = Math.max(0, Math.min(main.length-1, Math.round((x-padL)/(W-padL-padR)*(main.length-1))));
      const p = main[i], cx = X(i,main.length), cy = Y(p[1]);
      cross.setAttribute("x1",cx); cross.setAttribute("x2",cx); cross.setAttribute("visibility","visible");
      dot.setAttribute("cx",cx); dot.setAttribute("cy",cy); dot.setAttribute("visibility","visible");
      tip.hidden = false; tip.textContent = `${fmtT(p[0], true)} · ${fmtV(p[1])}` + (series[1] ? ` (investi ${fmtV(series[1].pts[i]?.[1])})` : "");
      tip.style.left = Math.max(70, Math.min(W-70, cx)) + "px";
    };
    const hide = ()=>{ cross.setAttribute("visibility","hidden"); dot.setAttribute("visibility","hidden"); tip.hidden = true; };
    fig.onpointerdown = fig.onpointermove = show; fig.onpointerleave = fig.onpointerup = hide;
  };
  draw();
  fig._ro?.disconnect(); fig._ro = new ResizeObserver(draw); fig._ro.observe(fig);
}

// ---------- Affichage ----------
function render(){ renderHeader(); renderGroups(); renderMarket(); renderPortfolio(); renderAlerts(); renderSettings(); }

function renderHeader(){
  const q = Q[INDEX];
  $("#idxPrice").textContent = q ? fmt(q.price) : "—";
  $("#idxChg").textContent = q ? pct(q.pct) : "—";
  const o = marketOpen(), m = $("#marketState");
  m.textContent = o ? "Séance ouverte" : "Bourse fermée"; m.className = "pill" + (o ? " open" : "");
  $("#lastCheck").textContent = updated ? "Cours du " + when(updated*1000) : "En attente des premiers cours";
  $("#syncDot").hidden = !needSync();
}

function renderGroups(){
  const el = $("#groups");
  if(el.childElementCount !== GROUPS.length)
    el.innerHTML = GROUPS.map(g=>`<button data-g="${esc(g.id)}" role="tab">${esc(g.nom)}</button>`).join("");
  el.querySelectorAll("button").forEach(b=>b.classList.toggle("on", b.dataset.g===cfg.group && !$("#search").value.trim()));
}

function row(s){
  const q = Q[s] || {}, own = !!cfg.portfolio[s], n = cfg.alerts.filter(a=>a.sym===s).length;
  return `<li>
    <button class="ib ${own?"on":""}" data-pf="${esc(s)}" aria-label="${own?"Modifier":"Ajouter à mes actions"}">${own?"★":"☆"}</button>
    <button class="nm nmbtn" data-detail="${esc(s)}">${esc(nameOf(s))}${n?`<span class="bell">🔔${n}</span>`:""}<small>${esc(s)}${q.cur && q.cur!=="EUR" && !isIdx(s) ? " · "+esc(q.cur) : ""}</small></button>
    ${spark(q.spark, (q.pct??0)>=0)}
    <div class="px"><b>${q.price!=null ? esc(px(s, q.price)) : "—"}</b><span class="chg ${cls(q.pct)}">${pct(q.pct)}</span></div>
    <button class="ib" data-al="${esc(s)}" aria-label="Créer une alerte">🔔</button>
  </li>`;
}
function renderMarket(){
  const term = $("#search").value.trim().toLowerCase();
  let list = term ? ORDER.filter(s => nameOf(s).toLowerCase().includes(term) || s.toLowerCase().includes(term))
                  : (GROUPS.find(g=>g.id===cfg.group)?.valeurs || []).map(v=>v[0]);
  list = list.filter(s => Q[s]);   // valeurs sans cours (symbole inconnu) masquées
  const sort = $("#sortBy").value, ch = s => Q[s]?.pct ?? 0;
  if(sort==="chgDesc") list.sort((a,b)=>ch(b)-ch(a));
  else if(sort==="chgAsc") list.sort((a,b)=>ch(a)-ch(b));
  else if(cfg.group !== "indices" || term) list.sort((a,b)=>nameOf(a).localeCompare(nameOf(b),"fr"));
  $("#marketList").innerHTML = list.map(row).join("") || `<li class="muted" style="display:block;padding:20px;text-align:center">Aucune valeur trouvée.</li>`;
}

// ----- Portefeuille -----
function holdings(){
  return Object.entries(cfg.portfolio).map(([s,p])=>({s, qty:+p.qty||0, pru:+p.pru||0, date:p.date||"", q:Q[s]||{}, cur:curOf(s)}));
}
function renderPortfolio(){
  const H = holdings();
  $("#pfEmpty").hidden = H.length > 0;
  let tv=0, tc=0, tday=0;
  $("#pfList").innerHTML = H.map(h=>{
    const {s, qty, pru, q, cur} = h;
    let pv = null, pvp = null;
    if(qty && pru && q.price!=null){ pv = (q.price-pru)*qty; pvp = (q.price/pru-1)*100; tv += toEur(q.price*qty, cur); tc += toEur(pru*qty, cur); }
    if(qty && q.chg!=null) tday += toEur(q.chg*qty, cur);
    return `<li>
      <button class="nm nmbtn" style="padding-left:10px" data-detail="${esc(s)}">${esc(nameOf(s))}<small>${qty?fmt(qty, qty%1?2:0)+" × "+(pru?esc(money(pru,cur)):"—"):"suivi"}</small></button>
      <div class="px"><b>${q.price!=null?esc(px(s,q.price)):"—"}</b><span class="chg ${cls(q.pct)}">${pct(q.pct)}</span>
        ${pv!=null?`<div class="pv ${cls(pv)}">${esc(money(pv,cur,0))} (${pct(pvp)})</div>`:""}</div>
      <button class="ib" data-pf="${esc(s)}" aria-label="Modifier">✎</button>
    </li>`;
  }).join("");
  const t = $("#pfTotal"); t.hidden = !tc;
  if(tc) t.innerHTML = `<div><b>${eur(tv,0)}</b><span>Valeur</span></div>
    <div><b class="${cls(tv-tc)}">${eur(tv-tc,0)}</b><span>${pct((tv/tc-1)*100)}</span></div>
    <div><b class="${cls(tday)}">${eur(tday,0)}</b><span>Aujourd'hui</span></div>`;
  $("#pfChartCard").hidden = !H.some(h=>h.qty);
  if(!$("#v-portfolio").hidden) { drawPortfolio(); renderDividends(); }
}
let pfRange = "1A";
async function drawPortfolio(){
  const H = holdings().filter(h=>h.qty);
  if(!H.length) return;
  const hs = await Promise.all(H.map(h=>hist(h.s)));
  const fx = await hist("EURUSD=X");
  const fxAt = mkLookup(fx?.d), now = Date.now()/1000;
  const from = now - ({"1M":31,"3M":92,"1A":366})[pfRange]*DAY;
  // dates : union des jours de cotation
  const days = [...new Set(hs.flatMap(h=>(h?.d||[]).map(p=>Math.floor(p[0]/DAY))))].sort((a,b)=>a-b).filter(d=>d*DAY >= from);
  const looks = hs.map(h=>mkLookup(h?.d));
  const val = [], inv = [];
  let missing = false;
  for(const d of days){
    let v = 0, c = 0;
    H.forEach((h,i)=>{
      const start = h.date ? Date.parse(h.date)/1000 : 0;
      if(d*DAY + DAY <= start) return;
      const close = looks[i](d*DAY); if(close==null){ missing = true; return; }
      const rate = h.cur==="USD" ? (fxAt(d*DAY) || Q["EURUSD=X"]?.price) : 1;
      v += close*h.qty/(rate||1); c += (h.pru||close)*h.qty/(rate||1);
    });
    val.push([d*DAY+12*3600, v]); inv.push([d*DAY+12*3600, c]);
  }
  // point du jour
  const tv = H.reduce((a,h)=>a + (h.q.price!=null ? toEur(h.q.price*h.qty, h.cur) : 0), 0);
  const tc = H.reduce((a,h)=>a + toEur((h.pru||h.q.price||0)*h.qty, h.cur), 0);
  if(tv) { val.push([now, tv]); inv.push([now, tc]); }
  chart($("#pfFig"), [{pts:val, color:"var(--accent2)"}, {pts:inv, color:"var(--muted)", dash:"4 4"}],
    {fmtV:(v,short)=> short ? fmt(v/1000, 1)+" k€" : eur(v,0), fmtT:(t,full)=>dFmt(t, full ? {day:"numeric",month:"short",year:"2-digit"} : {month:"short", year:"2-digit"})});
  const noDate = H.some(h=>!h.date);
  $("#pfChartNote").textContent = [noDate ? "Sans date d'achat, l'action est comptée sur toute la période (✎ pour l'ajouter)." : "",
    H.some(h=>!["EUR","USD"].includes(h.cur)) ? "Valeurs hors euro/dollar non converties." : ""].filter(Boolean).join(" ");
}
function mkLookup(pts){   // clôture du jour (ou du dernier jour coté avant)
  if(!pts?.length) return ()=>null;
  return t => { let lo = 0, hi = pts.length-1, r = null; while(lo<=hi){ const m = (lo+hi)>>1; if(pts[m][0] <= t+DAY-1){ r = pts[m][1]; lo = m+1; } else hi = m-1; } return r; };
}
async function renderDividends(){
  const H = holdings().filter(h=>h.qty);
  const card = $("#divCard"); card.hidden = !H.length; if(!H.length) return;
  const now = Date.now()/1000, yearAgo = now - 365*DAY;
  const hs = await Promise.all(H.map(h=>hist(h.s)));
  let total = 0; const got = [], next = [];
  H.forEach((h,i)=>{
    const start = Math.max(yearAgo, h.date ? Date.parse(h.date)/1000 : 0);
    const divs = hs[i]?.divs || [];
    const sum = divs.filter(d=>d[0] >= start).reduce((a,d)=>a + d[1]*h.qty, 0);
    if(sum){ total += toEur(sum, h.cur); got.push([nameOf(h.s), toEur(sum, h.cur)]); }
    const a = AG?.par?.[h.s];
    const last = divs[divs.length-1];
    for(const [k,lab] of [["exdiv","détachement"],["paie","paiement"]])
      if(a?.[k] && a[k] > now - DAY) next.push({t:a[k], name:nameOf(h.s), lab, est: last ? toEur(last[1]*h.qty, h.cur) : null});
    if(a?.divAn) h.divAn = toEur(a.divAn*h.qty, h.cur);
  });
  const yearly = H.reduce((a,h)=>a + (h.divAn||0), 0);
  next.sort((a,b)=>a.t-b.t);
  $("#divBox").innerHTML = `
    <div class="stats" style="margin-bottom:10px">
      <div><span>Reçus sur 12 mois (estimé)</span><b class="big">${eur(total,0)}</b></div>
      <div><span>Dividende annuel attendu</span><b class="big">${yearly ? eur(yearly,0) : "—"}</b></div>
    </div>
    ${got.sort((a,b)=>b[1]-a[1]).map(([n,v])=>`<div class="divrow"><span>${esc(n)}</span><b>${esc(eur(v))}</b></div>`).join("")}
    ${next.length ? `<h4>À venir</h4>` + next.slice(0,6).map(e=>`<div class="divrow"><span>${esc(dFmt(e.t,{day:"numeric",month:"short"}))} · ${esc(e.name)} (${esc(e.lab)})</span><b>${e.est?"≈ "+esc(eur(e.est)):""}</b></div>`).join("") : ""}
    <p class="muted small" style="margin:8px 0 0">Calcul : dividendes versés × nombre d'actions détenues (depuis la date d'achat), avant impôts.</p>`;
}

// ----- Infos : actualités + agenda -----
let infoSeg = "news";
function mySyms(){ return [...new Set([...Object.keys(cfg.portfolio), ...cfg.alerts.map(a=>a.sym)])]; }
function newsList(items, tag){
  return `<ul class="news">${items.map(n=>`<li><a href="${esc(n.lien)}" target="_blank" rel="noopener">
    <b>${tag&&n.sym?`<span class="tag">${esc(nameOf(n.sym))}</span>`:""}${esc(n.titre)}</b><small>${esc(n.source)} · ${esc(ago(n.t))}</small></a></li>`).join("")}</ul>`;
}
function renderInfos(){
  $("#newsBox").hidden = infoSeg !== "news"; $("#agendaBox").hidden = infoSeg !== "agenda";
  document.querySelectorAll("#infoSeg button").forEach(b=>b.classList.toggle("on", b.dataset.s===infoSeg));
  if(!NEWS){ $("#newsBox").innerHTML = `<p class="empty">Les actualités arrivent à la prochaine vérification.</p>`; }
  else {
    const mine = mySyms().flatMap(s=>(NEWS.par?.[s]||[]).map(n=>({...n, sym:s}))).sort((a,b)=>b.t-a.t).slice(0,15);
    $("#newsBox").innerHTML = (mine.length ? `<p class="secth">Mes valeurs</p>${newsList(mine, true)}` : "")
      + `<p class="secth">Marché</p>${newsList(NEWS.general||[])}`
      + `<p class="muted small center">Actualités Google Actualités, mises à jour toutes les heures.${mySyms().some(s=>!NEWS.par?.[s]) ? " Actualités par valeur disponibles pour le CAC 40 et le groupe Monde." : ""}</p>`;
  }
  // agenda
  const now = Date.now()/1000, mine = new Set(mySyms());
  const ev = [];
  for(const [s,a] of Object.entries(AG?.par || {})){
    if(a.res && a.res > now - DAY && a.res < now + 75*DAY) ev.push({t:a.res, s, lab:"Publication des résultats"});
    if(a.exdiv && a.exdiv > now - DAY && a.exdiv < now + 75*DAY) ev.push({t:a.exdiv, s, lab:"Détachement du dividende" + (a.divAn ? ` (≈ ${money(a.divAn, curOf(s))} par an)` : "")});
    if(a.paie && a.paie > now - DAY && a.paie < now + 75*DAY) ev.push({t:a.paie, s, lab:"Paiement du dividende"});
  }
  ev.sort((a,b)=>a.t-b.t);
  const show = [...ev.filter(e=>mine.has(e.s)), ...ev.filter(e=>!mine.has(e.s) && GROUP_OF[e.s]==="cac40")].sort((a,b)=>a.t-b.t);
  $("#agendaBox").innerHTML = !AG ? `<p class="empty">L'agenda arrive à la prochaine vérification.</p>`
    : !show.length ? `<p class="empty">Aucun événement prévu dans les prochaines semaines.</p>`
    : `<ul class="ag">${show.map(e=>`<li class="${mine.has(e.s)?"mine":""}"><div class="dt"><b>${esc(dFmt(e.t,{day:"numeric"}))}</b><small>${esc(dFmt(e.t,{month:"short"}))}</small></div>
        <div><b>${mine.has(e.s)?"★ ":""}${esc(nameOf(e.s))}</b><div class="small muted">${esc(e.lab)}</div></div></li>`).join("")}</ul>
      <p class="muted small center">Tes valeurs (★) et celles du CAC 40, 75 prochains jours. Dates fournies par les sociétés via Yahoo Finance, parfois estimées.</p>`;
}

// ----- Alertes -----
const TXT = {
  above:(v,c)=>`cours > ${money(v,c)}`, below:(v,c)=>`cours < ${money(v,c)}`,
  dayUp:v=>`hausse du jour > +${fmt(v)} %`, dayDown:v=>`baisse du jour > -${fmt(v)} %`,
  weekUp:v=>`hausse sur 5 jours > +${fmt(v)} %`, weekDown:v=>`baisse sur 5 jours > -${fmt(v)} %`,
  yearHigh:()=>"nouveau plus haut sur 1 an", yearLow:()=>"nouveau plus bas sur 1 an",
  gainPct:v=>`plus-value > +${fmt(v)} %`, lossPct:v=>`moins-value > -${fmt(v)} %`
};
const NOVAL = new Set(["yearHigh","yearLow"]);
function renderAlerts(){
  const sync = needSync();
  $("#syncCard").hidden = !sync;
  $("#btnCopyCfg").disabled = cfg.profile.mode === "guest" && !cfg.profile.name;
  if(cfg.profile.mode === "guest" && !cfg.profile.name){
    $("#syncHow").textContent = "Indique d'abord ton prénom dans Réglages → Mon profil.";
  } else if(guest()){
    if(sync) prepareEncrypted();
    $("#lnkSecret").href = fileUrl();
    $("#lnkSecret").textContent = guestFileExists ? "2. Ouvrir mon fichier" : "2. Créer mon fichier";
    $("#syncHow").innerHTML = guestFileExists
      ? `→ fichier <b>${esc(guestFile())}</b> : efface tout le texte, colle, puis <i>Commit changes</i> (deux fois)`
      : `→ le nom <b>${esc(guestFile())}</b> est déjà rempli : colle le texte, puis <i>Commit changes</i> (deux fois)`;
  } else {
    $("#lnkSecret").href = secretsUrl();
    $("#lnkSecret").textContent = "2. Ouvrir GitHub";
    $("#syncHow").innerHTML = "→ secret <b>ALERTES</b> → ✎ → colle → <i>Update secret</i> (la 1re fois : <i>New repository secret</i>)";
  }
  $("#alEmpty").hidden = cfg.alerts.length > 0;
  $("#alertList").innerHTML = cfg.alerts.map(a=>{
    const st = S.alerts?.[a.id], q = Q[a.sym];
    let status, c = "", done = false;
    if(st?.firedAt && !a.repeat){ status = "✓ Déclenchée le " + when(st.firedAt); c = "fired"; done = true; }
    else if(st?.firedAt){ status = "Surveillée · dernière alerte le " + when(st.firedAt); }
    else if(st){ status = "Surveillée par GitHub ✓"; }
    else status = sync ? "À envoyer à GitHub" : "Prise en compte à la prochaine vérification";
    return `<li class="${done?"done":""}">
      <div><b>${esc(a.name)} — ${esc(TXT[a.type]?.(a.value, curOf(a.sym)) ?? a.type)}</b>
        <div class="st ${c}">${esc(status)}${a.repeat?" · à chaque fois":""}</div>
        ${q?`<div class="st">Actuel : ${esc(px(a.sym,q.price))} (${pct(q.pct)})</div>`:""}
        ${a.note?`<div class="st">📝 ${esc(a.note)}</div>`:""}</div>
      <div>${done?`<button class="ib" data-rearm="${esc(a.id)}" aria-label="Réarmer">↻</button>`:""}<button class="ib" data-del="${esc(a.id)}" aria-label="Supprimer">✕</button></div>
    </li>`;
  }).join("");
}

function renderSettings(){
  $("#ghRepo").value = repo();
  $("#ghInfo").innerHTML = repo()
    ? `Dépôt : <b>${esc(repo())}</b> · <a href="${esc(actionsUrl())}" target="_blank" rel="noopener">voir les vérifications</a> · <a href="${esc(secretsUrl())}" target="_blank" rel="noopener">secrets</a>`
    : "Ouvre cette page depuis ton adresse GitHub Pages, ou indique ton dépôt ci-dessous.";
  const n = ST.counts?.[guest() ? cfg.profile.name : "proprietaire"];
  $("#checkInfo").textContent = ST.checked ? `Dernière vérification : ${when(ST.checked*1000)} · ${n ?? 0} alerte(s) de toi dans GitHub · ${ST.nb ?? "?"} valeurs suivies.` : "";
}

// ---------- Fiche détaillée ----------
const dD = $("#dlgDetail"); let dSym = null, dRange = "1J";
async function openDetail(s){
  dSym = s; dRange = "1J";
  const q = Q[s] || {};
  $("#dName").textContent = nameOf(s);
  $("#dSym").textContent = s + (GROUPS.find(g=>g.id===GROUP_OF[s]) ? " · " + GROUPS.find(g=>g.id===GROUP_OF[s]).nom : "");
  $("#dPrice").textContent = q.price!=null ? px(s, q.price) : "—";
  const c = $("#dChg"); c.textContent = pct(q.pct) + (q.chg!=null ? ` (${q.chg>0?"+":""}${fmt(q.chg)})` : ""); c.className = "chg " + cls(q.pct);
  $("#dPf").textContent = cfg.portfolio[s] ? "★ Modifier" : "☆ Mes actions";
  $("#dPf").hidden = isIdx(s);
  document.querySelectorAll("#dRange button").forEach(b=>b.classList.toggle("on", b.dataset.r===dRange));
  $("#dStats").innerHTML = ""; $("#dEvents").innerHTML = ""; $("#dNews").innerHTML = ""; $("#dPerf").textContent = "";
  if(!dD.open) dD.showModal();
  dD.scrollTop = 0;
  const h = await hist(s);
  if(dSym !== s) return;
  drawDetail(h); renderDetailInfo(s, h);
}
function drawDetail(h){
  const s = dSym, q = Q[s] || {}, now = Date.now()/1000;
  let pts = [], base = null;
  if(dRange === "1J"){ pts = h?.j || []; base = q.prev; }
  else if(dRange === "1S") pts = h?.w || [];
  else { const n = {"1M":31,"3M":92,"1A":366}[dRange]; pts = (h?.d || []).filter(p=>p[0] >= now - n*DAY); if(q.price!=null && pts.length) pts = [...pts, [now, q.price]]; }
  const intraday = dRange === "1J" || dRange === "1S";
  chart($("#dFig"), [{pts}], {base,
    fmtV:(v,short)=> short ? fmt(v, v>=1000?0:2) : px(s, v),
    fmtT:(t,full)=> intraday ? dFmt(t, dRange==="1J" ? {hour:"2-digit",minute:"2-digit"} : (full?{weekday:"short",hour:"2-digit",minute:"2-digit"}:{weekday:"short",day:"numeric"}))
                             : dFmt(t, full ? {day:"numeric",month:"short",year:"numeric"} : {day:"numeric",month:"short"})});
  if(pts.length > 1){
    const first = base ?? pts[0][1], last = pts[pts.length-1][1], v = (last/first-1)*100;
    $("#dPerf").innerHTML = `Sur la période : <b class="${cls(v)}">${pct(v)}</b>`;
  } else $("#dPerf").textContent = "";
}
function renderDetailInfo(s, h){
  const q = Q[s] || {}, a = AG?.par?.[s] || {}, perf = h?.perf || {};
  const divs12 = (h?.divs||[]).filter(d=>d[0] > Date.now()/1000 - 365*DAY).reduce((x,d)=>x+d[1], 0);
  const cell = (l, v) => `<div><span>${esc(l)}</span><b>${v}</b></div>`;
  $("#dStats").innerHTML = [
    cell("Séance : plus bas / haut", `${esc(fmt(q.low))} / ${esc(fmt(q.high))}`),
    cell("1 an : plus bas / haut", h?.lo52 ? `${esc(fmt(Math.min(h.lo52, q.price ?? h.lo52)))} / ${esc(fmt(Math.max(h.hi52, q.price ?? h.hi52)))}` : "—"),
    cell("Sur 5 jours", `<span class="${cls(perf.w)}">${pct(perf.w)}</span>`),
    cell("Sur 1 mois", `<span class="${cls(perf.m)}">${pct(perf.m)}</span>`),
    cell("Sur 1 an", `<span class="${cls(perf.y)}">${pct(perf.y)}</span>`),
    cell("Clôture veille", esc(q.prev!=null ? px(s, q.prev) : "—")),
    ...(isIdx(s) || !(divs12 || a.rdt) ? [] : [cell("Dividendes 12 mois", esc(divs12 ? money(divs12, curOf(s)) : "—")), cell("Rendement", a.rdt ? esc(fmt(a.rdt*100))+" %" : "—")])
  ].join("");
  const now = Date.now()/1000, ev = [];
  if(a.res && a.res > now - DAY) ev.push([a.res, "Publication des résultats"]);
  if(a.exdiv && a.exdiv > now - DAY) ev.push([a.exdiv, "Détachement du dividende"]);
  if(a.paie && a.paie > now - DAY) ev.push([a.paie, "Paiement du dividende"]);
  ev.sort((x,y)=>x[0]-y[0]);
  $("#dEvents").innerHTML = ev.length ? `<h4>Agenda</h4><ul class="ag">${ev.map(([t,l])=>`<li><div class="dt"><b>${esc(dFmt(t,{day:"numeric"}))}</b><small>${esc(dFmt(t,{month:"short"}))}</small></div><div>${esc(l)}</div></li>`).join("")}</ul>` : "";
  const n = NEWS?.par?.[s] || (s === INDEX ? NEWS?.general : null);
  $("#dNews").innerHTML = n?.length ? `<h4>Actualités</h4>${newsList(n.slice(0,6))}` : "";
}
document.querySelectorAll("#dRange button").forEach(b=>b.onclick = async ()=>{
  dRange = b.dataset.r; document.querySelectorAll("#dRange button").forEach(x=>x.classList.toggle("on", x===b));
  drawDetail(await hist(dSym));
});
$("#dPf").onclick = ()=>{ dD.close(); openPf(dSym); };
$("#dAl").onclick = ()=>{ dD.close(); openAlert(dSym); };
$("#idxBtn").onclick = ()=>openDetail(INDEX);

// ---------- Onglets ----------
function tab(name){
  document.querySelectorAll(".view").forEach(v=>v.hidden = v.id !== "v-"+name);
  document.querySelectorAll(".tabs button").forEach(b=>b.classList.toggle("on", b.dataset.tab===name));
  window.scrollTo(0,0);
  if(location.hash !== "#"+name) history.replaceState(null, "", "#"+name);
  if(name === "portfolio"){ drawPortfolio(); renderDividends(); }
  if(name === "infos") loadInfos();
}
document.querySelectorAll(".tabs button").forEach(b=>b.onclick = ()=>tab(b.dataset.tab));
$("#groups").onclick = e=>{ const b = e.target.closest("button"); if(!b) return; cfg.group = b.dataset.g; $("#search").value = ""; save(); renderGroups(); renderMarket(); };
document.querySelectorAll("#infoSeg button").forEach(b=>b.onclick = ()=>{ infoSeg = b.dataset.s; renderInfos(); });
document.querySelectorAll("#pfRange button").forEach(b=>b.onclick = ()=>{
  pfRange = b.dataset.r; document.querySelectorAll("#pfRange button").forEach(x=>x.classList.toggle("on", x===b)); drawPortfolio();
});

// ---------- Alerte ----------
const dA = $("#dlgAlert");
function openAlert(sym){
  $("#faSymbol").innerHTML = GROUPS.map(g=>`<optgroup label="${esc(g.nom)}">${g.valeurs.filter(([s])=>Q[s]||s===sym)
    .map(([s,n])=>`<option value="${esc(s)}" ${s===sym?"selected":""}>${esc(n)}</option>`).join("")}</optgroup>`).join("");
  $("#faValue").value = ""; $("#faNote").value = ""; $("#faRepeat").checked = false;
  hint(); dA.showModal();
}
function hint(){
  const sym = $("#faSymbol").value, q = Q[sym], p = cfg.portfolio[sym], t = $("#faType").value;
  $("#faCurrent").textContent = q ? `Cours : ${px(sym, q.price)} (${pct(q.pct)})${+p?.pru?" · ton PRU : "+money(+p.pru, curOf(sym)):""}` : "";
  $("#faValueWrap").hidden = NOVAL.has(t);
  $("#faValue").required = !NOVAL.has(t);
  $("#faUnit").textContent = (t==="above"||t==="below") ? `Prix (${isIdx(sym) ? "points" : CUR[curOf(sym)] ?? curOf(sym)})` : "Seuil (%)";
  $("#faValue").placeholder = q && (t==="above"||t==="below") ? fmt(q.price*(t==="above"?1.05:0.95)) : "ex : 5";
}
$("#faSymbol").onchange = hint; $("#faType").onchange = hint;
$("#formAlert").onsubmit = e=>{
  e.preventDefault();
  const sym = $("#faSymbol").value, type = $("#faType").value, value = NOVAL.has(type) ? 0 : parseFloat($("#faValue").value);
  if(isNaN(value)) return;
  if((type==="gainPct"||type==="lossPct") && !(+cfg.portfolio[sym]?.pru)) toast("PRU manquant", "Ajoute ton prix de revient (★) pour cette alerte.");
  cfg.alerts.push({id:uid(), sym, name:nameOf(sym), type, value, repeat:$("#faRepeat").checked, note:$("#faNote").value.trim()});
  save(); dA.close(); render(); tab("alerts");
  toast("Alerte créée", "Dernière étape : envoie-la à GitHub (encadré jaune).");
};

// ---------- Portefeuille (saisie) ----------
const dP = $("#dlgPf"); let pfSym = null;
function openPf(sym){
  pfSym = sym; const p = cfg.portfolio[sym];
  $("#fpTitle").textContent = (p?"Modifier ":"Ajouter ") + nameOf(sym);
  $("#fpQty").value = p?.qty ?? ""; $("#fpPru").value = p?.pru ?? ""; $("#fpDate").value = p?.date ?? "";
  $("#fpDate").max = new Date().toISOString().slice(0,10);
  $("#fpPru").placeholder = Q[sym] ? fmt(Q[sym].price) : "";
  $("#fpRemove").hidden = !p; dP.showModal();
}
$("#formPf").onsubmit = e=>{ e.preventDefault(); cfg.portfolio[pfSym] = {qty:$("#fpQty").value, pru:$("#fpPru").value, date:$("#fpDate").value}; save(); dP.close(); render(); };
$("#fpRemove").onclick = ()=>{ delete cfg.portfolio[pfSym]; save(); dP.close(); render(); };
document.querySelectorAll("[data-close]").forEach(b=>b.onclick = ()=>b.closest("dialog").close());

// ---------- Clics dans les listes ----------
document.addEventListener("click", e=>{
  const b = e.target.closest("button"); if(!b) return;
  if(b.dataset.detail) openDetail(b.dataset.detail);
  else if(b.dataset.pf) openPf(b.dataset.pf);
  else if(b.dataset.al) openAlert(b.dataset.al);
  else if(b.dataset.del){ cfg.alerts = cfg.alerts.filter(a=>a.id!==b.dataset.del); save(); render(); }
  else if(b.dataset.rearm){ const a = cfg.alerts.find(x=>x.id===b.dataset.rearm); if(a){ a.id = uid(); save(); render(); toast("Alerte réarmée","Envoie la mise à jour à GitHub."); } }
});
$("#btnNewAlert").onclick = ()=>openAlert(Object.keys(cfg.portfolio)[0] || "MC.PA");
$("#search").oninput = ()=>{ renderGroups(); renderMarket(); }; $("#sortBy").onchange = renderMarket;

// ---------- Synchronisation avec GitHub ----------
$("#btnCopyCfg").onclick = async ()=>{
  if(!guest()) return copy(secretPayload(), "Alertes copiées ✓ Colle-les dans le secret ALERTES.");
  const h = hash(secretPayload()) + cfg.profile.key;
  if(encCache.h !== h) await prepareEncrypted();
  copy(encCache.txt, "Alertes chiffrées copiées ✓ Colle-les dans ton fichier sur GitHub.");
};
$("#btnSynced").onclick = ()=>{ cfg.synced = hash(secretPayload()); save(); render(); toast("Parfait !", "GitHub surveillera tes alertes dès la prochaine vérification."); setTimeout(checkGuestFile, 4000); };

// ---------- Réglages ----------
$("#topicSuggest").textContent = cfg.topic;
$("#btnCopyTopic").onclick = ()=>copy(cfg.topic, "Nom copié ✓");
$("#gTopic").textContent = cfg.topic;
$("#btnCopyGTopic").onclick = ()=>copy(cfg.topic, "Nom copié ✓ Colle-le dans l'appli ntfy.");
function renderProfile(){
  const g = cfg.profile.mode === "guest";
  $("#modeOwner").checked = !g; $("#modeGuest").checked = g;
  $("#guestBox").hidden = !g; $("#ntfyCard").hidden = g;
  $("#gName").value = cfg.profile.name; $("#gEmail").value = cfg.profile.email;
}
document.querySelectorAll("input[name=mode]").forEach(r=>r.onchange = ()=>{ cfg.profile.mode = r.value; cfg.synced = ""; save(); renderProfile(); render(); checkGuestFile(); });
$("#gName").onchange = e=>{
  cfg.profile.name = e.target.value.toLowerCase().normalize("NFD").replace(/[^a-z0-9-]/g,"").slice(0,20);
  e.target.value = cfg.profile.name; cfg.synced = ""; save(); render(); checkGuestFile();
};
$("#gEmail").onchange = e=>{ cfg.profile.email = e.target.value.trim(); save(); };
$("#btnFiche").onclick = ()=>{
  if(!cfg.profile.name) return toast("Prénom manquant", "Indique d'abord ton prénom.");
  copy(JSON.stringify({nom:cfg.profile.name, cle:cfg.profile.key, ntfy:cfg.topic, email:cfg.profile.email}), "Fiche copiée ✓ Envoie-la au propriétaire du dépôt.");
};
$("#ghRepo").onchange = e=>{ cfg.repo = e.target.value.trim().replace(/^https?:\/\/github\.com\//,"").replace(/\/$/,""); save(); render(); };
$("#btnExport").onclick = ()=>copy(JSON.stringify({portfolio:cfg.portfolio, alerts:cfg.alerts, profile:cfg.profile, topic:cfg.topic}), "Sauvegarde copiée ✓");
$("#btnImport").onclick = ()=>{
  const box = $("#ioBox");
  if(box.hidden || !box.value.trim()){ box.hidden = false; box.value = ""; box.focus(); return; }
  try{ const d = JSON.parse(box.value); cfg.portfolio = d.portfolio||{}; cfg.alerts = d.alerts||[]; if(d.profile) cfg.profile = {...cfg.profile, ...d.profile}; if(d.topic) cfg.topic = d.topic; cfg.synced = ""; save(); renderProfile(); render(); box.hidden = true; toast("Sauvegarde restaurée ✓"); }
  catch(err){ toast("Erreur", "Ce texte n'est pas une sauvegarde valide."); }
};

// Installation
const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
$("#installHelp").innerHTML = standalone ? "✓ L'application est installée."
  : ios ? "Sur iPhone : ouvre cette page dans <b>Safari</b>, touche le bouton <b>Partager</b> (carré avec une flèche) puis <b>« Sur l'écran d'accueil »</b>."
  : "Sur Android : dans <b>Chrome</b>, touche le menu <b>⋮</b> puis <b>« Installer l'application »</b> (ou « Ajouter à l'écran d'accueil »).";
let deferred = null;
addEventListener("beforeinstallprompt", e=>{ e.preventDefault(); deferred = e; $("#btnInstall").hidden = false; });
$("#btnInstall").onclick = async ()=>{ if(!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; $("#btnInstall").hidden = true; };
if("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(()=>{});

// ---------- Démarrage (ne recharge que quand l'appli est à l'écran : économie de batterie) ----------
const start = ()=>{ clearInterval(timer); timer = setInterval(load, 3*60*1000); };
document.addEventListener("visibilitychange", ()=>{ if(document.hidden) clearInterval(timer); else { HIST.clear(); load(); start(); } });
(async ()=>{
  save(); renderProfile();
  await loadValeurs();
  const first = location.hash.slice(1);
  tab(["market","portfolio","infos","alerts","settings"].includes(first) ? first : "market");
  render(); await load(); start(); checkGuestFile(); loadInfos();
})();
}
