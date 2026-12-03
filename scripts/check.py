#!/usr/bin/env python3
"""
Vérification des alertes CAC 40 — lancé par GitHub Actions (toutes les 5 à 15 min).

Chaque passage :
 1. récupère les cours de toutes les valeurs de docs/valeurs.json (Yahoo Finance, gratuit)
 2. met à jour les historiques (1 jour, 5 jours, 1 an + dividendes) pour les graphiques
 3. met à jour les actualités (Google Actualités, toutes les heures) et le calendrier (1 fois par jour)
 4. vérifie les alertes de chacun et envoie les notifications (ntfy) et e-mails
 5. écrit tout dans docs/data/ ; le workflow publie ensuite le dossier docs/ sur GitHub Pages
    (seul docs/data/state.json est enregistré dans le dépôt, pour ne pas le faire grossir)

Secrets GitHub (Settings > Secrets and variables > Actions) :
  ALERTES        tes alertes, copiées depuis l'appli
  NTFY_TOPIC     ton nom secret ntfy
  MAIL_USER, MAIL_PASSWORD, MAIL_TO, SMTP_HOST, SMTP_PORT   (facultatif) e-mails
  AMI1 … AMI5    fiches des invités ; leurs alertes sont chiffrées dans alertes/<nom>.txt
Variables (onglet Variables, facultatif) :
  SEUIL_MOUVEMENT  % de variation du jour d'une valeur du CAC 40 qui déclenche « gros mouvement » (défaut 10 ; 0 = off)
  RECAP            0 pour ne plus recevoir le récap de clôture
Dépendance : « cryptography » (installée par le workflow) pour les alertes des invités.
"""
import base64, hashlib, http.cookiejar, json, os, re, smtplib, ssl, sys, time
import urllib.parse, urllib.request
import xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
from email.message import EmailMessage
from email.utils import parsedate_to_datetime
from zoneinfo import ZoneInfo

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS = os.path.join(ROOT, "docs")
DATA = os.path.join(DOCS, "data")
PARIS = ZoneInfo("Europe/Paris")
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64)"}   # forme acceptée par Yahoo (une signature complète de navigateur est souvent refusée)
NOW = time.time()

# ------------------------------------------------------------------ valeurs suivies
with open(os.path.join(DOCS, "valeurs.json"), encoding="utf-8") as _f:
    GROUPES = json.load(_f)["groupes"]
ALL = {}
GROUP = {}
for _g in GROUPES:
    for _s, _n in _g["valeurs"]:
        ALL.setdefault(_s, _n)
        GROUP.setdefault(_s, _g["id"])
STOCKS = {s: n for g in GROUPES if g["id"] == "cac40" for s, n in g["valeurs"]}   # CAC 40 : récap, gros mouvements
INDEX = "^FCHI"
ALL.setdefault(INDEX, "CAC 40")
EQUITY_GROUPS = {"cac40", "sbf", "monde"}       # valeurs qui ont des résultats / dividendes
NEWS_GROUPS = {"cac40", "monde"}                # actualités par valeur


# ------------------------------------------------------------------ utilitaires
def env(name, default=""):
    return (os.environ.get(name) or default).strip()


def load(path, default):
    try:
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return default


def save(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))


def fr(v, d=2):
    return f"{v:,.{d}f}".replace(",", " ").replace(".", ",")


def money(v, cur="EUR"):
    sym = {"EUR": "€", "USD": "$", "GBP": "£", "CHF": "CHF", "DKK": "DKK", "JPY": "¥"}.get(cur or "EUR", cur or "")
    return f"{fr(v)} {sym}".strip()


def safe(sym):
    """Nom de fichier pour une valeur (^FCHI -> _FCHI, GC=F -> GC_F)."""
    return re.sub(r"[^A-Za-z0-9.-]", "_", sym)


def market_window(now):
    m = now.hour * 60 + now.minute
    return now.weekday() < 5 and 8 * 60 + 55 <= m <= 17 * 60 + 50


def page_url():
    repo = env("GITHUB_REPOSITORY")
    if "/" not in repo:
        return ""
    owner, name = repo.split("/", 1)
    return f"https://{owner.lower()}.github.io/{name}/"


def http_get(url, timeout=15, opener=None, headers=None):
    req = urllib.request.Request(url, headers={**UA, **(headers or {})})
    with (opener.open(req, timeout=timeout) if opener else urllib.request.urlopen(req, timeout=timeout)) as r:
        return r.read()


def pmap(fn, items, workers=8):
    with ThreadPoolExecutor(max_workers=workers) as ex:
        return list(ex.map(fn, items))


# ------------------------------------------------------------------ données déjà publiées (servent de cache)
def fetch_previous(rel):
    """Lit un fichier déjà publié sur le site (évite de tout retélécharger chez Yahoo à chaque passage)."""
    base = page_url()
    if not base:
        return load(os.path.join(DATA, rel), None)
    try:
        return json.loads(http_get(base + "data/" + rel + f"?t={int(NOW)}", timeout=10))
    except Exception:
        return load(os.path.join(DATA, rel), None)


# ------------------------------------------------------------------ Yahoo Finance
def chart(symbol, rng, interval, events=False):
    q = f"?range={rng}&interval={interval}" + ("&events=div" if events else "")
    last = None
    for host in ("query1", "query2"):
        try:
            data = json.loads(http_get(f"https://{host}.finance.yahoo.com/v8/finance/chart/{urllib.parse.quote(symbol)}{q}"))
            return data["chart"]["result"][0]
        except Exception as e:
            last = e
            time.sleep(0.8)
    raise last


def series(res, ndigits=4):
    ts = res.get("timestamp") or []
    closes = (res.get("indicators", {}).get("quote", [{}])[0].get("close")) or []
    return [[t, round(c, ndigits)] for t, c in zip(ts, closes) if c is not None]


def get_quote(symbol):
    """Cours du jour (+ série intraday 5 min)."""
    try:
        res = chart(symbol, "1d", "5m")
    except Exception as e:
        if symbol in ("^FCHI", "MC.PA", "AAPL"):
            print(f"  ! {symbol} : {str(e)[:120]}")
        return symbol, None, None
    meta = res["meta"]
    j = series(res)
    price = meta.get("regularMarketPrice") or (j[-1][1] if j else None)
    prev = meta.get("chartPreviousClose") or meta.get("previousClose")
    if price is None:
        return symbol, None, None
    r = lambda x: round(x, 4) if isinstance(x, (int, float)) else None
    step = max(1, len(j) // 40)
    q = {"price": r(price), "prev": r(prev), "chg": r(price - prev) if prev else None,
         "pct": round((price - prev) / prev * 100, 3) if prev else None,
         "low": r(meta.get("regularMarketDayLow")), "high": r(meta.get("regularMarketDayHigh")),
         "t": meta.get("regularMarketTime"), "cur": meta.get("currency") or "EUR",
         "spark": [round(c, 4) for _, c in j[::step]][-40:]}
    return symbol, q, j


def update_hist(symbol, q, j, prev_h):
    """Historique pour les graphiques : 1 jour (à chaque passage), 5 jours (toutes les heures), 1 an (1 fois par jour)."""
    h = dict(prev_h or {})
    if j:
        h["j"] = j
    today = datetime.now(PARIS).date()
    if not h.get("uw") or NOW - h["uw"] > 55 * 60:
        try:
            h["w"] = series(chart(symbol, "5d", "30m"))
            h["uw"] = int(NOW)
        except Exception:
            pass
    if not h.get("ud") or datetime.fromtimestamp(h["ud"], PARIS).date() != today:
        try:
            res = chart(symbol, "1y", "1d", events=True)
            h["d"] = series(res)
            divs = (res.get("events") or {}).get("dividends") or {}
            h["divs"] = sorted([[int(v["date"]), round(v["amount"], 4)] for v in divs.values()])
            h["ud"] = int(NOW)
        except Exception:
            pass
    # Statistiques (calculées sur les clôtures des jours précédents)
    d = [p for p in (h.get("d") or []) if datetime.fromtimestamp(p[0], PARIS).date() < today]
    if d:
        closes = [c for _, c in d]
        h["hi52"], h["lo52"] = max(closes), min(closes)
        price = q["price"] if q else closes[-1]
        ref = lambda n: closes[-n] if len(closes) >= n else closes[0]
        h["perf"] = {"w": round((price / ref(5) - 1) * 100, 2), "m": round((price / ref(21) - 1) * 100, 2),
                     "y": round((price / closes[0] - 1) * 100, 2)}
    return h


# ------------------------------------------------------------------ actualités (Google Actualités, en français)
def news_for(query, n=6):
    url = "https://news.google.com/rss/search?" + urllib.parse.urlencode({"q": query, "hl": "fr", "gl": "FR", "ceid": "FR:fr"})
    try:
        root = ET.fromstring(http_get(url, timeout=12))
    except Exception:
        return None
    out, seen = [], set()
    for it in root.iter("item"):
        title = (it.findtext("title") or "").strip()
        src = (it.findtext("source") or "").strip()
        if src and title.endswith(" - " + src):
            title = title[: -len(src) - 3]
        try:
            t = int(parsedate_to_datetime(it.findtext("pubDate")).timestamp())
        except Exception:
            t = 0
        if not title or title in seen or NOW - t > 10 * 86400:
            continue
        seen.add(title)
        out.append({"t": t, "titre": title[:200], "source": src[:60], "lien": it.findtext("link") or ""})
    out.sort(key=lambda x: -x["t"])
    return out[:n]


def update_news(prev):
    if prev and NOW - prev.get("updated", 0) < 55 * 60:
        return prev
    print("  Actualités…")
    syms = [s for s in ALL if GROUP.get(s) in NEWS_GROUPS]
    par = dict((prev or {}).get("par") or {})

    def one(s):
        name = ALL[s]
        return s, news_for(f'"{name}" bourse' if GROUP[s] == "cac40" else f'"{name}" action')
    for s, items in pmap(one, syms, 6):
        if items is not None:
            par[s] = items
    general = news_for("CAC 40 Bourse de Paris", 15)
    return {"updated": int(NOW), "general": general if general is not None else (prev or {}).get("general", []), "par": par}


# ------------------------------------------------------------------ calendrier (résultats, dividendes) — 1 fois par jour
def yahoo_session():
    jar = http.cookiejar.CookieJar()
    op = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
    try:
        http_get("https://fc.yahoo.com", opener=op, timeout=10)
    except Exception:
        pass  # répond 404 mais dépose le cookie
    crumb = http_get("https://query2.finance.yahoo.com/v1/test/getcrumb", opener=op, timeout=10).decode().strip()
    if not crumb or "<" in crumb:
        raise ValueError("pas de jeton Yahoo")
    return op, crumb


def update_agenda(prev):
    today = datetime.now(PARIS).strftime("%Y-%m-%d")
    if prev and prev.get("date") == today and prev.get("ok"):
        return prev
    print("  Calendrier…")
    try:
        op, crumb = yahoo_session()
    except Exception as e:
        print(f"  ! calendrier indisponible ({e}) : on garde l'ancien")
        return {**(prev or {"par": {}}), "ok": False}
    syms = [s for s in ALL if GROUP.get(s) in EQUITY_GROUPS]

    def one(s):
        url = (f"https://query2.finance.yahoo.com/v10/finance/quoteSummary/{urllib.parse.quote(s)}"
               f"?modules=calendarEvents,summaryDetail&crumb={urllib.parse.quote(crumb)}")
        try:
            r = json.loads(http_get(url, opener=op, timeout=12))["quoteSummary"]["result"][0]
        except Exception:
            return s, None
        cal, sd = r.get("calendarEvents") or {}, r.get("summaryDetail") or {}
        raw = lambda x: (x or {}).get("raw") if isinstance(x, dict) else None
        ed = (cal.get("earnings") or {}).get("earningsDate") or []
        return s, {k: v for k, v in {
            "res": raw(ed[0]) if ed else None,
            "exdiv": raw(cal.get("exDividendDate")) or raw(sd.get("exDividendDate")),
            "paie": raw(cal.get("dividendDate")),
            "divAn": raw(sd.get("dividendRate")),
            "rdt": raw(sd.get("dividendYield")),
        }.items() if v is not None}
    par = dict((prev or {}).get("par") or {})
    ok = 0
    for s, v in pmap(one, syms, 6):
        if v is not None:
            par[s] = v
            ok += 1
    print(f"  Calendrier : {ok}/{len(syms)} valeurs")
    return {"date": today, "ok": ok > len(syms) // 3, "par": par}


# ------------------------------------------------------------------ alertes
TYPES = {
    "above": lambda v, c: f"cours > {money(v, c)}", "below": lambda v, c: f"cours < {money(v, c)}",
    "dayUp": lambda v, c: f"hausse du jour > +{fr(v)} %", "dayDown": lambda v, c: f"baisse du jour > -{fr(v)} %",
    "gainPct": lambda v, c: f"plus-value > +{fr(v)} %", "lossPct": lambda v, c: f"moins-value > -{fr(v)} %",
    "weekUp": lambda v, c: f"hausse sur 5 jours > +{fr(v)} %", "weekDown": lambda v, c: f"baisse sur 5 jours > -{fr(v)} %",
    "yearHigh": lambda v, c: "nouveau plus haut sur 1 an", "yearLow": lambda v, c: "nouveau plus bas sur 1 an",
}
DOWN_TYPES = {"below", "dayDown", "lossPct", "weekDown", "yearLow"}


def condition(a, q, portfolio, h):
    price, pct, v = q["price"], q.get("pct"), float(a.get("value") or 0)
    pru = float((portfolio.get(a["sym"]) or {}).get("pru") or 0)
    t, perf = a["type"], (h or {}).get("perf") or {}
    if t == "above": return price >= v
    if t == "below": return price <= v
    if t == "dayUp" and pct is not None: return pct >= v
    if t == "dayDown" and pct is not None: return pct <= -v
    if t == "gainPct" and pru: return (price / pru - 1) * 100 >= v
    if t == "lossPct" and pru: return (price / pru - 1) * 100 <= -v
    if t == "weekUp" and "w" in perf: return perf["w"] >= v
    if t == "weekDown" and "w" in perf: return perf["w"] <= -v
    if t == "yearHigh" and h and h.get("hi52"): return price > h["hi52"]
    if t == "yearLow" and h and h.get("lo52"): return price < h["lo52"]
    return None


def check_alerts(quotes, hist, config, state):
    portfolio = config.get("portfolio") or {}
    fired = []
    for a in config.get("alerts") or []:
        if not isinstance(a, dict) or a.get("type") not in TYPES or not a.get("id"):
            continue
        aid = str(a["id"])
        st = state["alerts"].setdefault(aid, {"lastMet": False, "firedAt": None})
        if not a.get("repeat") and st.get("firedAt"):
            continue
        q = quotes.get(a.get("sym"))
        if not q:
            continue
        met = condition(a, q, portfolio, hist.get(a["sym"]))
        if met is None:
            continue
        if met and not st.get("lastMet"):
            st["firedAt"] = int(time.time() * 1000)
            name = a.get("name") or ALL.get(a["sym"], a["sym"])
            pct = q.get("pct") or 0
            msg = (f"{name} : {TYPES[a['type']](float(a.get('value') or 0), q.get('cur'))} — "
                   f"cours {money(q['price'], q.get('cur'))} ({'+' if pct >= 0 else ''}{fr(pct)} %)")
            fired.append({"id": aid, "name": name, "msg": msg, "note": a.get("note", ""), "down": a["type"] in DOWN_TYPES})
            state["history"].append({"id": aid, "t": st["firedAt"], "price": q["price"]})
        st["lastMet"] = met
    return fired


def is_today(q, now):
    t = q.get("t") if q else None
    return bool(t) and datetime.fromtimestamp(t, PARIS).date() == now.date()


def seuil_mouvement():
    try:
        return float(env("SEUIL_MOUVEMENT", "10").replace(",", "."))
    except ValueError:
        return 10.0


def check_movers(quotes, state, now, seuil):
    if seuil <= 0:
        return []
    today = now.strftime("%Y-%m-%d")
    mv = state.get("movers") or {}
    if mv.get("date") != today:
        mv = {"date": today, "sent": []}
    out = []
    for sym, name in STOCKS.items():
        q = quotes.get(sym)
        if not q or q.get("pct") is None or not is_today(q, now) or abs(q["pct"]) < seuil:
            continue
        key = sym + ("+" if q["pct"] > 0 else "-")
        if key in mv["sent"]:
            continue
        mv["sent"].append(key)
        out.append({"name": name, "down": q["pct"] < 0,
                    "msg": f"{name} : {'+' if q['pct'] >= 0 else ''}{fr(q['pct'])} % aujourd'hui — cours {fr(q['price'])} €"})
    state["movers"] = mv
    return out


def recap_due(now, state):
    if env("RECAP", "1") == "0" or now.weekday() >= 5:
        return False
    m = now.hour * 60 + now.minute
    return 17 * 60 + 35 <= m <= 21 * 60 and state.get("recapDate") != now.strftime("%Y-%m-%d")


def build_recap(quotes, config, state, now, force=False):
    sign = lambda p: f"{'+' if p >= 0 else ''}{fr(p)} %"
    rows = [(STOCKS[s], quotes[s]) for s in STOCKS
            if quotes.get(s) and quotes[s].get("pct") is not None and (force or is_today(quotes[s], now))]
    if len(rows) < 5:
        return None
    rows.sort(key=lambda r: r[1]["pct"], reverse=True)
    lines = []
    idx = quotes.get(INDEX)
    if idx and idx.get("pct") is not None:
        lines.append(f"CAC 40 : {fr(idx['price'])} pts ({sign(idx['pct'])})")
    lines += ["", "📈 Plus fortes hausses :"]
    lines += [f"  {n} {sign(q['pct'])} ({fr(q['price'])} €)" for n, q in rows[:3]]
    lines.append("📉 Plus fortes baisses :")
    lines += [f"  {n} {sign(q['pct'])} ({fr(q['price'])} €)" for n, q in reversed(rows[-3:])]
    mine = []
    for a in (config.get("alerts") or []):
        if isinstance(a, dict) and a.get("sym") in ALL and a["sym"] not in mine:
            mine.append(a["sym"])
    for s in (config.get("portfolio") or {}):
        if s in ALL and s not in mine:
            mine.append(s)
    mine = [s for s in mine if quotes.get(s) and quotes[s].get("pct") is not None]
    if mine:
        lines += ["", "👀 Tes valeurs :"]
        lines += [f"  {ALL[s]} {sign(quotes[s]['pct'])} ({money(quotes[s]['price'], quotes[s].get('cur'))})" for s in mine]
    start = int(datetime(now.year, now.month, now.day, tzinfo=PARIS).timestamp() * 1000)
    ids = {str(a.get("id")) for a in (config.get("alerts") or []) if isinstance(a, dict)}
    n = sum(1 for h in state.get("history", []) if (h.get("t") or 0) >= start and str(h.get("id")) in ids)
    lines += ["", f"🔔 Alertes déclenchées aujourd'hui : {n}"]
    return "\n".join(lines)


# ------------------------------------------------------------------ envois
def send_ntfy(title, message, down=False, priority=4, topic=None):
    topic = topic if topic is not None else env("NTFY_TOPIC")
    if not topic:
        return "pas de NTFY_TOPIC"
    body = {"topic": topic, "title": title, "message": message, "priority": priority,
            "tags": ["chart_with_downwards_trend" if down else "chart_with_upwards_trend"]}
    if page_url():
        body["click"] = page_url()
    req = urllib.request.Request(env("NTFY_SERVER", "https://ntfy.sh"), data=json.dumps(body).encode(),
                                 headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return f"ntfy OK ({r.status})"
    except Exception as e:
        return f"ntfy ÉCHEC : {e}"


def send_mail(subject, text, to=None):
    user, pw = env("MAIL_USER"), env("MAIL_PASSWORD").replace(" ", "")
    to = to if to is not None else env("MAIL_TO")
    if not (user and pw and to):
        return "e-mail non configuré"
    host, port = env("SMTP_HOST", "smtp.gmail.com"), int(env("SMTP_PORT", "465"))
    msg = EmailMessage()
    msg["Subject"], msg["From"], msg["To"] = subject, user, to
    msg.set_content(text + (f"\n\nOuvrir l'appli : {page_url()}" if page_url() else "")
                    + "\n\nCours avec environ 15 min de différé. Pas un conseil en investissement.")
    try:
        ctx = ssl.create_default_context()
        if port == 465:
            with smtplib.SMTP_SSL(host, port, context=ctx, timeout=20) as s:
                s.login(user, pw); s.send_message(msg)
        else:
            with smtplib.SMTP(host, port, timeout=20) as s:
                s.starttls(context=ctx); s.login(user, pw); s.send_message(msg)
        return "e-mail OK"
    except Exception as e:
        return f"e-mail ÉCHEC : {e}"


# ------------------------------------------------------------------ utilisateurs (toi + invités)
def decrypt(text, key):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    text = re.sub(r"\s+", "", text)
    if not text.startswith("CAC40v1:"):
        raise ValueError("format inconnu")
    raw = base64.urlsafe_b64decode(text[8:] + "=" * (-len(text[8:]) % 4))
    salt, iv, ct = raw[:16], raw[16:28], raw[28:]
    k = hashlib.pbkdf2_hmac("sha256", key.encode(), salt, 150000, 32)
    return json.loads(AESGCM(k).decrypt(iv, ct, None).decode())


def load_users():
    users = []
    raw = env("ALERTES")
    try:
        config = json.loads(raw) if raw else {}
    except json.JSONDecodeError:
        print("⚠ Le secret ALERTES n'est pas valide : recopie-le depuis l'appli (bouton « Copier mes alertes »).")
        config = {}
    users.append({"nom": "proprietaire", "config": config, "ntfy": None, "email": None})
    for i in range(1, 6):
        fiche = env(f"AMI{i}")
        if not fiche:
            continue
        try:
            f = json.loads(fiche)
            nom = re.sub(r"[^a-z0-9-]", "", str(f.get("nom", "")).lower())
            if not nom or not f.get("cle"):
                raise ValueError("nom ou clé manquant")
        except Exception as e:
            print(f"⚠ Secret AMI{i} invalide ({e}) : recopie la fiche de l'invité.")
            continue
        path = os.path.join(ROOT, "alertes", nom + ".txt")
        config = {}
        if os.path.exists(path):
            try:
                with open(path, encoding="utf-8") as fh:
                    config = decrypt(fh.read(), f["cle"])
            except Exception as e:
                print(f"⚠ Alertes de {nom} illisibles ({type(e).__name__}) : il doit recopier ses alertes depuis l'appli.")
        else:
            print(f"  {nom} : pas encore de fichier alertes/{nom}.txt")
        users.append({"nom": nom, "config": config,
                      "ntfy": str(f.get("ntfy") or "").strip(), "email": str(f.get("email") or "").strip()})
    return users


# ------------------------------------------------------------------ programme
def main():
    now = datetime.now(PARIS)
    manual = env("MANUAL") == "1"
    test = env("TEST") == "1"
    force_recap = env("FORCE_RECAP") == "1"
    state_path = os.path.join(DATA, "state.json")

    if test:
        print("Test des notifications…")
        print(" ", send_ntfy("✅ Test – Alertes CAC 40", "Si tu vois ceci, les notifications fonctionnent !", priority=3))
        print(" ", send_mail("✅ Test – Alertes CAC 40", "Si tu lis ceci, les e-mails d'alerte fonctionnent."))

    state = load(state_path, {"alerts": {}, "history": []})
    state.setdefault("alerts", {}); state.setdefault("history", [])

    # Données déjà publiées : on repart d'elles (le site garde les cours même si Yahoo ne répond pas)
    print(f"{now:%d/%m %H:%M} : lecture des données publiées…")
    prev_quotes = fetch_previous("quotes.json") or {"quotes": {}}
    prev_hist = dict(zip(ALL, pmap(lambda s: fetch_previous(f"hist/{safe(s)}.json"), list(ALL), 12)))
    prev_news, prev_agenda = fetch_previous("news.json"), fetch_previous("agenda.json")
    save(os.path.join(DATA, "quotes.json"), prev_quotes)
    for s, h in prev_hist.items():
        if h:
            save(os.path.join(DATA, "hist", safe(s) + ".json"), h)
    for name, d in (("news.json", prev_news), ("agenda.json", prev_agenda)):
        if d:
            save(os.path.join(DATA, name), d)

    if not manual and not market_window(now) and not recap_due(now, state):
        print("Bourse fermée, rien à faire.")
        return 0

    print(f"  récupération des cours ({len(ALL)} valeurs)…")
    res = pmap(get_quote, list(ALL), 6)
    quotes = {s: q for s, q, _ in res if q}
    if len(quotes) < 5:
        print("⚠ Trop peu de cours récupérés (Yahoo indisponible ?). On garde les derniers cours publiés.")
        return 0
    print(f"  {len(quotes)} cours récupérés.")
    # une valeur momentanément indisponible garde son dernier cours connu
    for s, q in (prev_quotes.get("quotes") or {}).items():
        if s in ALL and s not in quotes:
            quotes[s] = {**q, "stale": True}
    save(os.path.join(DATA, "quotes.json"), {"updated": int(time.time()), "open": market_window(now), "quotes": quotes})

    print("  historiques…")
    jmap = {s: j for s, _, j in res}
    hist = dict(pmap(lambda s: (s, update_hist(s, quotes.get(s), jmap.get(s), prev_hist.get(s))), list(ALL), 6))
    for s, h in hist.items():
        if h:
            save(os.path.join(DATA, "hist", safe(s) + ".json"), h)

    news = update_news(prev_news)
    save(os.path.join(DATA, "news.json"), news)
    agenda = update_agenda(prev_agenda)
    save(os.path.join(DATA, "agenda.json"), agenda)

    users = load_users()
    active = market_window(now) or manual
    fired_by = {u["nom"]: (check_alerts(quotes, hist, u["config"], state) if active else []) for u in users}
    movers = check_movers(quotes, state, now, seuil_mouvement()) if active else []
    seen = {str(a.get("id")) for u in users for a in (u["config"].get("alerts") or []) if isinstance(a, dict)}
    state["alerts"] = {k: v for k, v in state["alerts"].items() if k in seen}
    state["history"] = state["history"][-200:]
    for k in ("checked", "count", "counts"):   # anciennes clés : maintenant dans status.json
        state.pop(k, None)

    do_recap = force_recap or recap_due(now, state)
    for u in users:
        topic, to, who = u["ntfy"], u["email"], u["nom"]
        fired = fired_by[who]
        print(f"  [{who}] {len(u['config'].get('alerts') or [])} alerte(s) surveillée(s), {len(fired)} déclenchée(s).")
        for f in fired:
            text = f["msg"] + (f"\nNote : {f['note']}" if f["note"] else "")
            print("    🔔", f["msg"])
            print("      ", send_ntfy(f"🔔 {f['name']}", text, down=f["down"], priority=5 if f["down"] else 4, topic=topic))
            print("      ", send_mail(f"🔔 Alerte CAC 40 : {f['msg'][:90]}", text, to=to))
        for f in movers:
            print("    🚀" if not f["down"] else "    💥", f["msg"])
            print("      ", send_ntfy(f"{'💥' if f['down'] else '🚀'} Gros mouvement : {f['name']}", f["msg"],
                                      down=f["down"], priority=4, topic=topic))
            print("      ", send_mail(f"Gros mouvement CAC 40 : {f['msg'][:90]}", f["msg"], to=to))
        if do_recap:
            recap = build_recap(quotes, u["config"], state, now, force=force_recap)
            if recap:
                print(f"    📊 Récap de clôture envoyé à {who}")
                print("      ", send_ntfy(f"📊 Clôture du {now:%d/%m}", recap, priority=3, topic=topic))
                print("      ", send_mail(f"📊 Récap CAC 40 – clôture du {now:%d/%m}", recap, to=to))
    if do_recap and not force_recap:
        state["recapDate"] = now.strftime("%Y-%m-%d")

    save(state_path, state)
    save(os.path.join(DATA, "status.json"), {
        "checked": int(time.time()), "counts": {u["nom"]: len(u["config"].get("alerts") or []) for u in users},
        "nb": len(quotes), "agendaOk": bool(agenda.get("ok")), "news": news.get("updated")})
    return 0


if __name__ == "__main__":
    sys.exit(main())
