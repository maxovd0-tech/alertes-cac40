/* Alertes CAC 40 — application mobile (PWA hébergée sur GitHub Pages)
   - Les cours viennent de data/quotes.json, mis à jour par GitHub Actions toutes les 15 min.
   - Tes actions et alertes restent sur ce téléphone (localStorage) et dans le secret GitHub « ALERTES ».
   - Rien de personnel n'est publié sur le site. */
{
const STOCKS = [
  ["AC.PA","Accor"],["AI.PA","Air Liquide"],["AIR.PA","Airbus"],["MT.AS","ArcelorMittal"],["CS.PA","AXA"],
  ["BNP.PA","BNP Paribas"],["EN.PA","Bouygues"],["BVI.PA","Bureau Veritas"],["CAP.PA","Capgemini"],["CA.PA","Carrefour"],
  ["ACA.PA","Crédit Agricole"],["BN.PA","Danone"],["DSY.PA","Dassault Systèmes"],["FGR.PA","Eiffage"],["ENGI.PA","Engie"],
  ["EL.PA","EssilorLuxottica"],["ERF.PA","Eurofins Scientific"],["ENX.PA","Euronext"],["RMS.PA","Hermès"],["KER.PA","Kering"],
  ["LR.PA","Legrand"],["OR.PA","L'Oréal"],["MC.PA","LVMH"],["ML.PA","Michelin"],["ORA.PA","Orange"],
  ["RI.PA","Pernod Ricard"],["PUB.PA","Publicis"],["RNO.PA","Renault"],["SAF.PA","Safran"],["SGO.PA","Saint-Gobain"],
  ["SAN.PA","Sanofi"],["SU.PA","Schneider Electric"],["GLE.PA","Société Générale"],["STLAP.PA","Stellantis"],
  ["STMPA.PA","STMicroelectronics"],["HO.PA","Thales"],["TTE.PA","TotalEnergies"],["URW.PA","Unibail-Rodamco-Westfield"],
  ["VIE.PA","Veolia"],["DG.PA","Vinci"]
].map(([sym,name])=>({sym,name}));
const INDEX = "^FCHI";
const byS = Object.fromEntries(STOCKS.map(s=>[s.sym,s]));

// ---------- Données locales ----------
const KEY = "cac40-mobile-v1";
let cfg = {portfolio:{}, alerts:[], synced:"", repo:"", profile:{mode:"owner", name:"", key:"", email:""}, topic:""};
try{ cfg = {...cfg, ...JSON.parse(localStorage.getItem(KEY)||"{}")}; }catch(e){}
const rnd = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b=>"abcdefghjkmnpqrstuvwxyz23456789"[b%31]).join("");
cfg.profile = {mode:"owner", name:"", key:"", email:"", ...(cfg.profile||{})};
if(!cfg.topic) cfg.topic = "cac40-" + rnd(12);
if(!cfg.profile.key) cfg.profile.key = rnd(24);
const guest = () => cfg.profile.mode === "guest" && !!cfg.profile.name;
const save = ()=>{ try{ localStorage.setItem(KEY, JSON.stringify(cfg)); }catch(e){} };

let Q = {}, S = {alerts:{}, history:[]}, updated = 0, timer = null;

// ---------- Utilitaires ----------
const $ = s => document.querySelector(s);
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const fmt = (v,d=2) => v==null||isNaN(v) ? "—" : (+v).toLocaleString("fr-FR",{minimumFractionDigits:d,maximumFractionDigits:d});
const eur = (v,d=2) => v==null||isNaN(v) ? "—" : fmt(v,d)+" €";
const pct = v => v==null||isNaN(v) ? "—" : (v>0?"+":"")+fmt(v)+" %";
const cls = v => v>0 ? "up" : v<0 ? "down" : "";
const uid = () => Math.random().toString(36).slice(2,10);
const when = t => new Date(t).toLocaleString("fr-FR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
function toast(title, body=""){
  const t = document.createElement("div"); t.className = "toast";
  t.innerHTML = `<b>${esc(title)}</b>${esc(body)}`;
  $("#toasts").appendChild(t); setTimeout(()=>t.remove(), 5000); t.onclick = ()=>t.remove();
}
async function copy(txt, okMsg){
  try{ await navigator.clipboard.writeText(txt); toast(okMsg); return true; }
  catch(e){ const box = $("#ioBox"); box.hidden = false; box.value = txt; box.select(); toast("Copie manuelle", "Le texte est dans la zone Sauvegarde (Réglages)."); return false; }
}

// ---------- Dépôt GitHub (déduit de l'adresse du site) ----------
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

// ---------- Ce qui part dans le secret GitHub ----------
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
let encCache = {h:"", txt:""};
async function prepareEncrypted(){
  const h = hash(secretPayload()) + cfg.profile.key;
  if(encCache.h === h) return;
  const txt = await encrypt(secretPayload(), cfg.profile.key);
  encCache = {h, txt};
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
const hash = s => { let h = 0; for(const c of s) h = (h*31 + c.charCodeAt(0))|0; return String(h); };
const needSync = () => hash(secretPayload()) !== cfg.synced && (cfg.alerts.length > 0 || cfg.synced !== "");

// ---------- Chargement des cours ----------
async function load(){
  try{
    const [q, s] = await Promise.all([
      fetch("data/quotes.json?t="+Date.now()).then(r=>r.ok?r.json():null),
      fetch("data/state.json?t="+Date.now()).then(r=>r.ok?r.json():null).catch(()=>null)
    ]);
    if(q){ Q = q.quotes||{}; updated = q.updated||0; }
    if(s) S = {alerts:{}, history:[], ...s};
    const b = $("#banner");
    if(!q){ b.hidden = false; b.innerHTML = `Pas encore de cours. Lance une première vérification sur GitHub : <a href="${esc(actionsUrl())}" target="_blank" rel="noopener">onglet Actions</a> → « Alertes CAC 40 » → Run workflow.`; }
    else b.hidden = true;
  }catch(e){
    const b = $("#banner"); b.hidden = false; b.textContent = "Hors connexion : affichage des derniers cours connus.";
  }
  render();
}

function marketOpen(){
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB",{timeZone:"Europe/Paris",weekday:"short",hour:"2-digit",minute:"2-digit",hour12:false})
    .formatToParts(new Date()).map(x=>[x.type,x.value]));
  const m = (+p.hour)*60 + (+p.minute);
  return !["Sat","Sun"].includes(p.weekday) && m >= 540 && m < 1050;
}

function spark(arr, up){
  if(!arr || arr.length < 2) return `<span></span>`;
  const w=64,h=26, mn=Math.min(...arr), mx=Math.max(...arr), rg=(mx-mn)||1;
  const pts = arr.map((v,i)=>`${(i/(arr.length-1)*w).toFixed(1)},${(h-2-(v-mn)/rg*(h-4)).toFixed(1)}`).join(" ");
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><polyline fill="none" stroke="${up?"var(--up)":"var(--down)"}" stroke-width="1.6" points="${pts}"/></svg>`;
}

// ---------- Affichage ----------
function render(){ renderHeader(); renderMarket(); renderPortfolio(); renderAlerts(); renderSettings(); }

function renderHeader(){
  const q = Q[INDEX];
  $("#idxPrice").textContent = q ? fmt(q.price) : "—";
  const c = $("#idxChg"); c.textContent = q ? pct(q.pct) : "—";
  const o = marketOpen(), m = $("#marketState");
  m.textContent = o ? "Séance ouverte" : "Bourse fermée"; m.className = "pill" + (o ? " open" : "");
  $("#lastCheck").textContent = updated ? "Cours du " + when(updated*1000) : "En attente des premiers cours";
  $("#syncDot").hidden = !needSync();
}

function renderMarket(){
  const term = $("#search").value.trim().toLowerCase();
  let list = STOCKS.filter(s => !term || s.name.toLowerCase().includes(term) || s.sym.toLowerCase().includes(term));
  const sort = $("#sortBy").value, ch = s => Q[s.sym]?.pct ?? 0;
  if(sort==="chgDesc") list.sort((a,b)=>ch(b)-ch(a));
  else if(sort==="chgAsc") list.sort((a,b)=>ch(a)-ch(b));
  else list.sort((a,b)=>a.name.localeCompare(b.name,"fr"));
  $("#marketList").innerHTML = list.map(s=>{
    const q = Q[s.sym] || {}, own = !!cfg.portfolio[s.sym], n = cfg.alerts.filter(a=>a.sym===s.sym).length;
    return `<li>
      <button class="ib ${own?"on":""}" data-pf="${esc(s.sym)}" aria-label="${own?"Modifier":"Ajouter à mes actions"}">${own?"★":"☆"}</button>
      <div class="nm">${esc(s.name)}${n?`<span class="bell">🔔${n}</span>`:""}<small>${esc(s.sym)}</small></div>
      ${spark(q.spark, (q.pct??0)>=0)}
      <div class="px"><b>${eur(q.price)}</b><span class="chg ${cls(q.pct)}">${pct(q.pct)}</span></div>
      <button class="ib" data-al="${esc(s.sym)}" aria-label="Créer une alerte">🔔</button>
    </li>`;
  }).join("");
}

function renderPortfolio(){
  const syms = Object.keys(cfg.portfolio);
  $("#pfEmpty").hidden = syms.length > 0;
  let tv=0, tc=0, tday=0;
  $("#pfList").innerHTML = syms.map(sym=>{
    const p = cfg.portfolio[sym], q = Q[sym] || {}, qty = +p.qty||0, pru = +p.pru||0;
    let pv = null, pvp = null;
    if(qty && pru && q.price!=null){ pv = (q.price-pru)*qty; pvp = (q.price/pru-1)*100; tv += q.price*qty; tc += pru*qty; }
    if(qty && q.chg!=null) tday += q.chg*qty;
    return `<li>
      <div class="nm" style="padding-left:10px">${esc(byS[sym]?.name||sym)}<small>${qty?fmt(qty,0)+" × "+(pru?eur(pru):"—"):"suivi"}</small></div>
      <div class="px"><b>${eur(q.price)}</b><span class="chg ${cls(q.pct)}">${pct(q.pct)}</span>
        ${pv!=null?`<div class="pv ${cls(pv)}">${eur(pv,0)} (${pct(pvp)})</div>`:""}</div>
      <button class="ib" data-pf="${esc(sym)}" aria-label="Modifier">✎</button>
    </li>`;
  }).join("");
  $("#pfList").className = "list pf";
  const t = $("#pfTotal"); t.hidden = !tc;
  if(tc) t.innerHTML = `<div><b>${eur(tv,0)}</b><span>Valeur</span></div>
    <div><b class="${cls(tv-tc)}">${eur(tv-tc,0)}</b><span>${pct((tv/tc-1)*100)}</span></div>
    <div><b class="${cls(tday)}">${eur(tday,0)}</b><span>Aujourd'hui</span></div>`;
}

const TXT = {
  above:v=>`cours > ${eur(v)}`, below:v=>`cours < ${eur(v)}`,
  dayUp:v=>`hausse du jour > +${fmt(v)} %`, dayDown:v=>`baisse du jour > -${fmt(v)} %`,
  gainPct:v=>`plus-value > +${fmt(v)} %`, lossPct:v=>`moins-value > -${fmt(v)} %`
};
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
  $("#alertList").className = "list al";
  $("#alertList").innerHTML = cfg.alerts.map(a=>{
    const st = S.alerts?.[a.id], q = Q[a.sym];
    let status, c = "", done = false;
    if(st?.firedAt && !a.repeat){ status = "✓ Déclenchée le " + when(st.firedAt); c = "fired"; done = true; }
    else if(st?.firedAt){ status = "Surveillée · dernière alerte le " + when(st.firedAt); }
    else if(st){ status = "Surveillée par GitHub ✓"; }
    else status = sync ? "À envoyer à GitHub" : "Prise en compte à la prochaine vérification";
    return `<li class="${done?"done":""}">
      <div><b>${esc(a.name)} — ${TXT[a.type](a.value)}</b>
        <div class="st ${c}">${esc(status)}${a.repeat?" · à chaque fois":""}</div>
        ${q?`<div class="st">Actuel : ${eur(q.price)} (${pct(q.pct)})</div>`:""}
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
  $("#checkInfo").textContent = S.checked ? `Dernière vérification des alertes : ${when(S.checked*1000)} · ${(S.counts?.[guest() ? cfg.profile.name : "proprietaire"] ?? (guest() ? 0 : S.count)) ?? 0} alerte(s) de toi dans GitHub.` : "";
}

// ---------- Onglets ----------
function tab(name){
  document.querySelectorAll(".view").forEach(v=>v.hidden = v.id !== "v-"+name);
  document.querySelectorAll(".tabs button").forEach(b=>b.classList.toggle("on", b.dataset.tab===name));
  window.scrollTo(0,0);
  if(location.hash !== "#"+name) history.replaceState(null, "", "#"+name);
}
document.querySelectorAll(".tabs button").forEach(b=>b.onclick = ()=>tab(b.dataset.tab));

// ---------- Alerte ----------
const dA = $("#dlgAlert");
function openAlert(sym){
  $("#faSymbol").innerHTML = STOCKS.slice().sort((a,b)=>a.name.localeCompare(b.name,"fr"))
    .map(s=>`<option value="${esc(s.sym)}" ${s.sym===sym?"selected":""}>${esc(s.name)}</option>`).join("");
  $("#faValue").value = ""; $("#faNote").value = ""; $("#faRepeat").checked = false;
  hint(); dA.showModal();
}
function hint(){
  const sym = $("#faSymbol").value, q = Q[sym], p = cfg.portfolio[sym], t = $("#faType").value;
  $("#faCurrent").textContent = q ? `Cours : ${eur(q.price)} (${pct(q.pct)})${+p?.pru?" · ton PRU : "+eur(+p.pru):""}` : "";
  $("#faValue").placeholder = q && (t==="above"||t==="below") ? fmt(q.price*(t==="above"?1.05:0.95)) : "ex : 5";
}
$("#faSymbol").onchange = hint; $("#faType").onchange = hint;
$("#formAlert").onsubmit = e=>{
  e.preventDefault();
  const sym = $("#faSymbol").value, type = $("#faType").value, value = parseFloat($("#faValue").value);
  if(isNaN(value)) return;
  if((type==="gainPct"||type==="lossPct") && !(+cfg.portfolio[sym]?.pru)) toast("PRU manquant", "Ajoute ton prix de revient (★) pour cette alerte.");
  cfg.alerts.push({id:uid(), sym, name:byS[sym]?.name||sym, type, value, repeat:$("#faRepeat").checked, note:$("#faNote").value.trim()});
  save(); dA.close(); render(); tab("alerts");
  toast("Alerte créée", "Dernière étape : envoie-la à GitHub (encadré jaune).");
};

// ---------- Portefeuille ----------
const dP = $("#dlgPf"); let pfSym = null;
function openPf(sym){
  pfSym = sym; const p = cfg.portfolio[sym];
  $("#fpTitle").textContent = (p?"Modifier ":"Ajouter ") + (byS[sym]?.name||sym);
  $("#fpQty").value = p?.qty ?? ""; $("#fpPru").value = p?.pru ?? "";
  $("#fpPru").placeholder = Q[sym] ? fmt(Q[sym].price) : "";
  $("#fpRemove").hidden = !p; dP.showModal();
}
$("#formPf").onsubmit = e=>{ e.preventDefault(); cfg.portfolio[pfSym] = {qty:$("#fpQty").value, pru:$("#fpPru").value}; save(); dP.close(); render(); };
$("#fpRemove").onclick = ()=>{ delete cfg.portfolio[pfSym]; save(); dP.close(); render(); };
document.querySelectorAll("[data-close]").forEach(b=>b.onclick = ()=>b.closest("dialog").close());

// ---------- Clics dans les listes ----------
document.addEventListener("click", e=>{
  const b = e.target.closest("button"); if(!b) return;
  if(b.dataset.pf) openPf(b.dataset.pf);
  else if(b.dataset.al) openAlert(b.dataset.al);
  else if(b.dataset.del){ cfg.alerts = cfg.alerts.filter(a=>a.id!==b.dataset.del); save(); render(); }
  else if(b.dataset.rearm){ const a = cfg.alerts.find(x=>x.id===b.dataset.rearm); if(a){ a.id = uid(); save(); render(); toast("Alerte réarmée","Envoie la mise à jour à GitHub."); } }
});
$("#btnNewAlert").onclick = ()=>openAlert(Object.keys(cfg.portfolio)[0] || "MC.PA");
$("#search").oninput = renderMarket; $("#sortBy").onchange = renderMarket;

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

// ---------- Profil (propriétaire / invité) ----------
function renderProfile(){
  const g = cfg.profile.mode === "guest";
  $("#modeOwner").checked = !g; $("#modeGuest").checked = g;
  $("#guestBox").hidden = !g;
  $("#topicSuggest").closest(".card").hidden = g;
  $("#gName").value = cfg.profile.name; $("#gEmail").value = cfg.profile.email;
}
document.querySelectorAll("input[name=mode]").forEach(r=>r.onchange = ()=>{
  cfg.profile.mode = r.value; cfg.synced = ""; save(); renderProfile(); render(); checkGuestFile();
});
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

// Installation sur l'écran d'accueil
const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone;
$("#installHelp").innerHTML = standalone ? "✓ L'application est installée."
  : ios ? "Sur iPhone : ouvre cette page dans <b>Safari</b>, touche le bouton <b>Partager</b> (carré avec une flèche) puis <b>« Sur l'écran d'accueil »</b>."
  : "Sur Android : dans <b>Chrome</b>, touche le menu <b>⋮</b> puis <b>« Installer l'application »</b> (ou « Ajouter à l'écran d'accueil »).";
let deferred = null;
addEventListener("beforeinstallprompt", e=>{ e.preventDefault(); deferred = e; $("#btnInstall").hidden = false; });
$("#btnInstall").onclick = async ()=>{ if(!deferred) return; deferred.prompt(); await deferred.userChoice; deferred = null; $("#btnInstall").hidden = true; };

if("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(()=>{});

// ---------- Démarrage : ne recharge que quand l'appli est à l'écran (économie de batterie) ----------
const start = ()=>{ clearInterval(timer); timer = setInterval(load, 3*60*1000); };
document.addEventListener("visibilitychange", ()=>{ if(document.hidden) clearInterval(timer); else { load(); start(); } });
const first = location.hash.slice(1);
tab(["market","portfolio","alerts","settings"].includes(first) ? first : "market");
save(); renderProfile(); render(); load(); start(); checkGuestFile();
}
