#!/usr/bin/env python3
"""
Vérification des alertes CAC 40 — lancé automatiquement par GitHub Actions toutes les 15 min.

1. Récupère les cours des 40 valeurs + l'indice (Yahoo Finance, gratuit)
2. Écrit docs/data/quotes.json (lu par la page installée sur le téléphone)
3. Vérifie TES alertes (lues dans le secret GitHub « ALERTES », donc invisibles du public)
4. Envoie une notification sur le téléphone (ntfy) et/ou un e-mail quand une alerte se déclenche

Secrets GitHub utilisés (Settings > Secrets and variables > Actions) :
  ALERTES        tes alertes, copiées depuis la page (bouton « Copier pour GitHub »)
  NTFY_TOPIC     le nom secret de ton canal ntfy (notifications sur le téléphone)
  MAIL_USER, MAIL_PASSWORD, MAIL_TO   (facultatif) pour recevoir aussi un e-mail
  SMTP_HOST, SMTP_PORT                (facultatif) par défaut Gmail : smtp.gmail.com / 465
Aucune dépendance : bibliothèque standard Python uniquement.
"""
import json, os, smtplib, ssl, sys, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from email.message import EmailMessage
from zoneinfo import ZoneInfo

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, "docs", "data")
QUOTES_FILE = os.path.join(DATA, "quotes.json")
STATE_FILE = os.path.join(DATA, "state.json")

INDEX = "^FCHI"
STOCKS = {
    "AC.PA": "Accor", "AI.PA": "Air Liquide", "AIR.PA": "Airbus", "MT.AS": "ArcelorMittal", "CS.PA": "AXA",
    "BNP.PA": "BNP Paribas", "EN.PA": "Bouygues", "BVI.PA": "Bureau Veritas", "CAP.PA": "Capgemini",
    "CA.PA": "Carrefour", "ACA.PA": "Crédit Agricole", "BN.PA": "Danone", "DSY.PA": "Dassault Systèmes",
    "FGR.PA": "Eiffage", "ENGI.PA": "Engie", "EL.PA": "EssilorLuxottica", "ERF.PA": "Eurofins Scientific",
    "ENX.PA": "Euronext", "RMS.PA": "Hermès", "KER.PA": "Kering", "LR.PA": "Legrand", "OR.PA": "L'Oréal",
    "MC.PA": "LVMH", "ML.PA": "Michelin", "ORA.PA": "Orange", "RI.PA": "Pernod Ricard", "PUB.PA": "Publicis",
    "RNO.PA": "Renault", "SAF.PA": "Safran", "SGO.PA": "Saint-Gobain", "SAN.PA": "Sanofi",
    "SU.PA": "Schneider Electric", "GLE.PA": "Société Générale", "STLAP.PA": "Stellantis",
    "STMPA.PA": "STMicroelectronics", "HO.PA": "Thales", "TTE.PA": "TotalEnergies",
    "URW.PA": "Unibail-Rodamco-Westfield", "VIE.PA": "Veolia", "DG.PA": "Vinci",
}
PARIS = ZoneInfo("Europe/Paris")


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


def market_window(now):
    """Vrai pendant la séance de Paris (lun–ven), avec une marge pour la clôture."""
    m = now.hour * 60 + now.minute
    return now.weekday() < 5 and 8 * 60 + 55 <= m <= 17 * 60 + 50


def page_url():
    repo = env("GITHUB_REPOSITORY")  # « proprietaire/depot », fourni par GitHub
    if "/" not in repo:
        return ""
    owner, name = repo.split("/", 1)
    return f"https://{owner.lower()}.github.io/{name}/"


# ------------------------------------------------------------------ cours
def fetch(symbol):
    last_err = None
    for host in ("query1", "query2"):
        url = (f"https://{host}.finance.yahoo.com/v8/finance/chart/"
               + urllib.parse.quote(symbol) + "?range=1d&interval=5m")
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (X11; Linux x86_64)"})
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                res = json.load(r)["chart"]["result"][0]
            meta = res["meta"]
            closes = [c for c in (res.get("indicators", {}).get("quote", [{}])[0].get("close") or []) if c is not None]
            price = meta.get("regularMarketPrice") or (closes[-1] if closes else None)
            prev = meta.get("chartPreviousClose") or meta.get("previousClose")
            if price is None:
                raise ValueError("pas de cours")
            r2 = lambda x: round(x, 3) if isinstance(x, (int, float)) else None
            return symbol, {
                "price": r2(price), "prev": r2(prev),
                "chg": r2(price - prev) if prev else None,
                "pct": round((price - prev) / prev * 100, 3) if prev else None,
                "low": r2(meta.get("regularMarketDayLow")), "high": r2(meta.get("regularMarketDayHigh")),
                "t": meta.get("regularMarketTime"),
                "spark": [round(c, 2) for c in closes[-48:]],
            }
        except Exception as e:
            last_err = e
            time.sleep(1)
    print(f"  ! {symbol} : {last_err}")
    return symbol, None


def fetch_all():
    syms = [INDEX] + list(STOCKS)
    with ThreadPoolExecutor(max_workers=6) as ex:
        return {s: q for s, q in ex.map(fetch, syms) if q}


# ------------------------------------------------------------------ alertes
TYPES = {
    "above": lambda v: f"cours > {fr(v)} €", "below": lambda v: f"cours < {fr(v)} €",
    "dayUp": lambda v: f"hausse du jour > +{fr(v)} %", "dayDown": lambda v: f"baisse du jour > -{fr(v)} %",
    "gainPct": lambda v: f"plus-value > +{fr(v)} %", "lossPct": lambda v: f"moins-value > -{fr(v)} %",
}


def condition(a, q, portfolio):
    price, pct, v = q["price"], q.get("pct"), float(a["value"])
    pru = float((portfolio.get(a["sym"]) or {}).get("pru") or 0)
    t = a["type"]
    if t == "above": return price >= v
    if t == "below": return price <= v
    if t == "dayUp" and pct is not None: return pct >= v
    if t == "dayDown" and pct is not None: return pct <= -v
    if t == "gainPct" and pru: return (price / pru - 1) * 100 >= v
    if t == "lossPct" and pru: return (price / pru - 1) * 100 <= -v
    return None


def check_alerts(quotes, config, state):
    portfolio = config.get("portfolio") or {}
    fired = []
    seen = set()
    for a in config.get("alerts") or []:
        if not isinstance(a, dict) or a.get("type") not in TYPES or not a.get("id"):
            continue
        aid = str(a["id"])
        seen.add(aid)
        st = state["alerts"].setdefault(aid, {"lastMet": False, "firedAt": None})
        if not a.get("repeat") and st.get("firedAt"):
            continue  # alerte « une fois » déjà déclenchée
        q = quotes.get(a.get("sym"))
        if not q:
            continue
        met = condition(a, q, portfolio)
        if met is None:
            continue
        if met and not st.get("lastMet"):
            st["firedAt"] = int(time.time() * 1000)
            name = a.get("name") or STOCKS.get(a["sym"], a["sym"])
            pct = q.get("pct") or 0
            msg = f"{name} : {TYPES[a['type']](float(a['value']))} — cours {fr(q['price'])} € ({'+' if pct >= 0 else ''}{fr(pct)} %)"
            fired.append({"id": aid, "name": name, "msg": msg, "note": a.get("note", ""),
                          "down": a["type"] in ("below", "dayDown", "lossPct")})
            state["history"].append({"id": aid, "t": st["firedAt"], "price": q["price"]})
        st["lastMet"] = met
    # oublie les alertes supprimées
    state["alerts"] = {k: v for k, v in state["alerts"].items() if k in seen}
    state["history"] = state["history"][-100:]
    return fired


# ------------------------------------------------------------------ envois
def send_ntfy(title, message, down=False, priority=4):
    topic = env("NTFY_TOPIC")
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


def send_mail(subject, text):
    user, pw, to = env("MAIL_USER"), env("MAIL_PASSWORD").replace(" ", ""), env("MAIL_TO")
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


# ------------------------------------------------------------------ programme
def main():
    now = datetime.now(PARIS)
    manual = env("MANUAL") == "1"
    test = env("TEST") == "1"

    if test:
        print("Test des notifications…")
        print(" ", send_ntfy("✅ Test – Alertes CAC 40", "Si tu vois ceci, les notifications fonctionnent !", priority=3))
        print(" ", send_mail("✅ Test – Alertes CAC 40", "Si tu lis ceci, les e-mails d'alerte fonctionnent."))

    if not manual and not market_window(now):
        print(f"{now:%d/%m %H:%M} : Bourse fermée, rien à faire.")
        return 0

    print(f"{now:%d/%m %H:%M} : récupération des cours…")
    quotes = fetch_all()
    if len(quotes) < 5:
        print("Trop peu de cours récupérés (Yahoo indisponible ?). On réessaiera au prochain passage.")
        return 0 if not test else 1
    print(f"  {len(quotes)} cours récupérés.")
    save(QUOTES_FILE, {"updated": int(time.time()), "open": market_window(now), "quotes": quotes})

    raw = env("ALERTES")
    try:
        config = json.loads(raw) if raw else {}
    except json.JSONDecodeError:
        print("⚠ Le secret ALERTES n'est pas valide : recopie-le depuis la page (bouton « Copier pour GitHub »).")
        config = {}
    state = load(STATE_FILE, {"alerts": {}, "history": []})
    state.setdefault("alerts", {}); state.setdefault("history", [])
    fired = check_alerts(quotes, config, state)
    state["checked"] = int(time.time())
    state["count"] = len(config.get("alerts") or [])
    save(STATE_FILE, state)

    print(f"  {state['count']} alerte(s) surveillée(s), {len(fired)} déclenchée(s).")
    for f in fired:
        text = f["msg"] + (f"\nNote : {f['note']}" if f["note"] else "")
        print("  🔔", f["msg"])
        print("    ", send_ntfy(f"🔔 {f['name']}", text, down=f["down"], priority=5 if f["down"] else 4))
        print("    ", send_mail(f"🔔 Alerte CAC 40 : {f['msg'][:90]}", text))
    return 0


if __name__ == "__main__":
    sys.exit(main())
