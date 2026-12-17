"""Étapes déterministes (0 token) : santé des flux, liens entre éditions, fiabilité, tendances, RSS."""
from __future__ import annotations

import datetime as dt
import html
import json
import pathlib
import re
from email.utils import format_datetime
from typing import Any

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA = ROOT / "docs" / "data"
EDITIONS = DATA / "editions"
SITE = "https://soleanos.github.io/vision/"
HEALTH_FILE = DATA / "feeds_health.json"
TRENDS_FILE = DATA / "trends.json"
FEED_FILE = ROOT / "docs" / "feed.xml"

MAX_FAILS = 7  # un flux en échec 7 jours de suite est mis en pause 7 jours

OFFICIAL = {"Inside.java", "Spring Blog", "Google AI", "DeepMind", "Hugging Face", "OpenAI",
            "Cloudflare Blog", "GitHub Engineering", "Stripe Blog", "Crunchyroll News FR"}
COMMUNITY = {"Simon Willison", "Foojay.io", "Baeldung", "Martin Fowler", "Hacker News",
             "Elbakin.net", "Reactor Fantasy", "Unification France", "Adala News", "MyAnimeList News"}


def source_kind(name: str) -> str:
    if name in OFFICIAL:
        return "Officiel"
    if name in COMMUNITY:
        return "Blog / communauté"
    return "Presse"


# ---------- Santé des flux ----------
def _load(path: pathlib.Path, default: Any) -> Any:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return default


def paused_feeds() -> set[str]:
    health = _load(HEALTH_FILE, {}).get("feeds", {})
    return {u for u, f in health.items() if f.get("fails", 0) >= MAX_FAILS and f.get("paused_runs", 0) < 7}


def update_feed_health(report: list[dict[str, Any]], today: str) -> dict[str, Any]:
    state = _load(HEALTH_FILE, {}).get("feeds", {})
    reported = {r["url"] for r in report}
    for u, f in state.items():  # flux en pause : on compte les jours de pause
        if u not in reported and f.get("fails", 0) >= MAX_FAILS:
            f["paused_runs"] = f.get("paused_runs", 0) + 1
    for r in report:
        f = state.setdefault(r["url"], {"name": r["name"], "category": r["category"], "fails": 0})
        f.update(name=r["name"], category=r["category"], last_items=r["items"], paused_runs=0)
        if r["ok"]:
            f["fails"], f["last_ok"] = 0, today
        else:
            f["fails"] += 1
    out = {"updated": today, "feeds": state,
           "broken": sorted(f["name"] for f in state.values() if f.get("fails", 0) >= 3)}
    HEALTH_FILE.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return out


# ---------- Contexte entre éditions ----------
def _norm_tag(t: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", t.lower())


def previous_articles(current_date: str, days: int = 14) -> list[dict[str, Any]]:
    cutoff = (dt.date.fromisoformat(current_date) - dt.timedelta(days=days)).isoformat()
    res = []
    for f in sorted(EDITIONS.glob("*.json")):
        if cutoff <= f.stem < current_date:
            ed = _load(f, {})
            for a in ed.get("articles", []):
                res.append({"date": ed.get("date", f.stem), "id": a["id"], "title": a["title"],
                            "category": a["category"], "tags": {_norm_tag(t) for t in a.get("tags", [])} - {""}})
    return res


def attach_related(articles: list[dict[str, Any]], current_date: str) -> None:
    prev = previous_articles(current_date)
    for a in articles:
        tags = {_norm_tag(t) for t in a.get("tags", [])} - {""}
        scored = []
        for p in prev:
            common = tags & p["tags"]
            if p["category"] == a["category"] and len(common) >= 2:
                scored.append((len(common), p["date"], p))
        scored.sort(key=lambda x: (x[0], x[1]), reverse=True)
        a["related"] = [{"date": p["date"], "id": p["id"], "title": p["title"]} for _, _, p in scored[:2]]


# ---------- Contrôle des chiffres ----------
NUM = re.compile(r"\d[\d\s.,]*\d|\d")


def flag_unverified_numbers(art: dict[str, Any], source_text: str) -> None:
    """Marque l'article si un chiffre (hors dates) du texte n'apparaît pas dans l'extrait source."""
    src = re.sub(r"\s", "", source_text)
    text = " ".join([art["title"], art["summary"]] + art.get("tldr", []))
    bad = []
    for m in NUM.findall(text):
        n = re.sub(r"\s", "", m).strip(".,")
        if len(n) < 2 or re.fullmatch(r"20\d\d", n):
            continue
        if n not in src and n.replace(",", ".") not in src and n.replace(".", ",") not in src:
            bad.append(n)
    art["unverified_numbers"] = bad[:4]


# ---------- Tendances ----------
def build_trends() -> dict[str, Any]:
    cutoff = (dt.date.today() - dt.timedelta(days=30)).isoformat()
    counts: dict[str, dict[str, Any]] = {}
    for f in sorted(EDITIONS.glob("*.json")):
        if f.stem < cutoff:
            continue
        for a in _load(f, {}).get("articles", []):
            for t in a.get("tags", []):
                k = _norm_tag(t)
                if not k:
                    continue
                c = counts.setdefault(k, {"tag": t, "count": 0, "days": set(), "category": a["category"]})
                c["count"] += 1
                c["days"].add(f.stem)
    top = sorted(counts.values(), key=lambda c: (len(c["days"]), c["count"]), reverse=True)[:15]
    out = {"generated": dt.date.today().isoformat(), "window_days": 30,
           "top": [{"tag": c["tag"], "count": c["count"], "days": len(c["days"]), "category": c["category"]} for c in top]}
    TRENDS_FILE.write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return out


# ---------- Flux RSS de Vision ----------
def build_rss() -> None:
    eds = []
    for f in sorted(EDITIONS.glob("*.json"), reverse=True)[:14]:
        ed = _load(f, {})
        if ed:
            eds.append(ed)
    esc = lambda s: html.escape(str(s), quote=True)
    items = []
    for ed in eds:
        body = [f"<p>{esc(ed.get('lead', ''))}</p><ul>"] + [f"<li>{esc(p)}</li>" for p in ed.get("standup_brief", [])] + ["</ul>"]
        for a in ed["articles"]:
            body.append(f"<h3>{esc(a['title'])}</h3><p>{esc(a['summary'])}</p>"
                        f"<p><em>{esc(a.get('takeaway', ''))}</em> — <a href=\"{esc(a['source_url'])}\">{esc(a['source'])}</a></p>")
        pub = dt.datetime.fromisoformat(ed["date"]).replace(hour=18, tzinfo=dt.timezone.utc)
        items.append(
            f"<item><title>{esc('Vision n°%03d — %s' % (ed['edition_number'], ed['headline']))}</title>"
            f"<link>{SITE}</link><guid isPermaLink=\"false\">vision-{ed['date']}</guid>"
            f"<pubDate>{format_datetime(pub)}</pubDate><description>{esc(''.join(body))}</description></item>")
    xml = ('<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Vision</title>'
           f"<link>{SITE}</link><description>Briefing quotidien IA, Java, ingénierie, finance et sorties FR</description>"
           "<language>fr</language>" + "".join(items) + "</channel></rss>\n")
    FEED_FILE.write_text(xml, encoding="utf-8")


def budget_warning(cost: float, limit: float = 0.10) -> None:
    if cost > limit:
        print(f"::warning::Coût du jour élevé : ${cost:.4f} (seuil ${limit:.2f})")
