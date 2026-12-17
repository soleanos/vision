#!/usr/bin/env python3
"""Vision — Pipeline agentique quotidien de veille technologique, finance et sorties FR.

Architecture économe en tokens (4 étages) :
  0. Collecteur déterministe (0 token)     -> 32 flux RSS/Atom, déduplication & équilibrage
  1. Agent Curateur (Flash-Lite)           -> Triage, filtrage du bruit & sélection (~15-17 sujets)
  2. Enrichisseur déterministe (0 token)   -> Extraction ciblée uniquement sur les articles retenus
  3. Agents Rédacteurs (Flash, 2 lots)     -> Vulgarisation Tech Lead -> Junior + analogies + Finance/Sorties FR
  4. Agent Rédacteur en Chef (Flash-Lite)  -> Titre éditorial, synthèse 90s & top 3 avant stand-up
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import os
import pathlib
import sys
from typing import Any

from collector import RawItem, collect_candidates, enrich_selected_items
from gemini_client import GeminiClient
import extras

ROOT_DIR = pathlib.Path(__file__).resolve().parent.parent
PIPELINE_DIR = ROOT_DIR / "pipeline"
DATA_DIR = ROOT_DIR / "docs" / "data"
EDITIONS_DIR = DATA_DIR / "editions"
HISTORY_FILE = DATA_DIR / "history.json"
INDEX_FILE = DATA_DIR / "index.json"
LATEST_FILE = DATA_DIR / "latest.json"

FRENCH_DAYS = [
    "Lundi",
    "Mardi",
    "Mercredi",
    "Jeudi",
    "Vendredi",
    "Samedi",
    "Dimanche",
]
FRENCH_MONTHS = [
    "",
    "janvier",
    "février",
    "mars",
    "avril",
    "mai",
    "juin",
    "juillet",
    "août",
    "septembre",
    "octobre",
    "novembre",
    "décembre",
]

TRIAGE_SYSTEM = """Tu es l'Agent Curateur de Vision, un briefing matinal exigeant destiné à un ingénieur logiciel senior français.
Ta mission : filtrer le bruit et sélectionner UNIQUEMENT les actualités réellement utiles, concrètes et à forte valeur.

Règles de sélection par rubrique :
- ia (4 articles) : nouveaux modèles, outils développeurs, agents, architectures LLM, benchmarks crédibles, réglementation concrète. Évite les tribunes vides ou le buzz sans substance.
- java (3 articles) : JDK, Java, Spring, Quarkus, performance, sécurité, bonnes pratiques ou évolutions majeures de l'écosystème Java.
- tech-lead (3 articles) : architecture logicielle, cloud/infra, sécurité, observabilité, fiabilité en prod, décisions d'ingénierie.
- finance (3 articles) : macroéconomie, taux/banques centrales, résultats ou capex tech/IA, tendances marchés européens et US qui comptent vraiment.
- culture (4 articles) : PRIORITÉ ABSOLUE aux futurs films, séries, livres/romans et animés qui vont sortir en France, dans le registre de la FANTASY et des littératures de l'imaginaire (grandes sagas magiques et romans d'apprentissage/épiques dans l'esprit de Robin Hobb, Brandon Sanderson, etc.), des ANIMÉS et du grand cinéma/séries de genre. Privilégie les annonces de sorties, parutions VF, dates françaises, trailers et adaptations. EXCLU les simples produits dérivés, figurines ou gadgets commerciaux.

Règles strictes :
- Ne sélectionne JAMAIS deux fois le même sujet (dédoublonne les sujets identiques couverts par deux sources).
- Retourne UNIQUEMENT un objet JSON valide au format :
{
  "selected": [
    {"id": "ia1", "category": "ia", "angle": "Pourquoi c'est clé en 10 mots max"}
  ]
}"""

TECH_WRITER_SYSTEM = """Tu es un ingénieur senior français très pédagogue qui rédige une veille quotidienne limpide.
Ton style :
- Français naturel, vif, précis, humain et fluide (JAMAIS de ton robotique, jamais de "Dans un monde en constante évolution", jamais de "Révolutionnaire", ne mentionne jamais le titre "Tech Lead").
- Pédagogie lumineuse : tu extrais l'essentiel et tu expliques le mécanisme technique simplement, comme à un développeur junior curieux autour d'un café, sans jargon gratuit.
- Analogie concrète obligatoire : pour chaque article, propose une analogie du quotidien courte et lumineuse qui rend le concept évident en une lecture.
- Zéro superflu : synthétique, dense en information utile, lisible en 45 à 90 secondes.
- 100% fidèle aux faits fournis dans les extraits (n'invente ni chiffres ni citations absents).

Pour chaque article reçu, retourne un objet JSON dans {"articles": [...]} avec EXACTEMENT ces champs :
- id (string, identique à l'entrée)
- category ("ia" | "java" | "tech-lead")
- title (string, titre éditorial clair en français, max 88 caractères, informatif et engageant sans putaclic)
- summary (string, 2 phrases courtes et nettes qui donnent le cœur de l'info dès la carte)
- tldr (array de 3 strings courtes, max 110 caractères chacune : les 3 faits essentiels)
- explanation (string, 2 à 3 paragraphes courts séparés par \n\n : l'explication vulgarisée claire et fluide)
- analogy (string, 1 à 2 phrases : l'analogie concrète pour comprendre le concept immédiatement)
- takeaway (string, 1 à 2 phrases : ce que ça change concrètement au quotidien sur un projet)
- tags (array de 2 à 3 tags courts en français/technique, ex: ["Java", "Performance"])
- impact ("Fort" | "Modéré" | "Veille")"""

FINANCE_CULTURE_WRITER_SYSTEM = """Tu es le rédacteur Finance & Culture Imaginaire de Vision, un briefing matinal français.
Ton style :
- Français clair, élégant, vivant, zéro langue de bois, zéro blabla IA.
- Pour "finance" : vulgarise le sujet économique ou boursier comme un ami analyste lucide. Explique le mécanisme simplement, donne une analogie concrète si utile, et indique l'impact réel (marchés, tech, épargne ou entreprises).
- Pour "culture" : focus sur les sorties à venir en France (romans, sagas, films, séries, animés) dans le registre fantasy épique & littéraire (type Robin Hobb, grandes sagas magiques ou mondes immersifs), SFFF et animation. Précise la fenêtre ou date de sortie en France si mentionnée dans la source (sinon "À confirmer · FR"), le format exact ("Film", "Animé", "Livre", "Série" ou "Univers"), le pitch sans spoiler, et pourquoi le surveiller.
- 100% fidèle aux faits fournis dans les extraits.

Pour chaque article reçu, retourne un objet JSON dans {"articles": [...]} avec EXACTEMENT ces champs :
- id (string, identique à l'entrée)
- category ("finance" | "culture")
- title (string, titre éditorial clair en français, max 88 caractères)
- summary (string, 2 phrases courtes et nettes)
- tldr (array de 3 strings courtes : les 3 points essentiels)
- explanation (string, 2 paragraphes courts séparés par \n\n : explication claire et vulgarisée, sans spoiler pour la culture)
- analogy (string, 1 à 2 phrases : pour finance, une analogie simple du mécanisme ; pour culture, une accroche de comparaison du type "Si vous aimez les sagas à la Robin Hobb ou X, surveillez Y")
- takeaway (string, 1 à 2 phrases : pour finance ce que ça change concrètement ; pour culture pourquoi le surveiller)
- tags (array de 2 à 3 tags courts)
- impact ("Fort" | "Modéré" | "Veille")
- media_type (pour culture UNIQUEMENT : "Film" | "Animé" | "Livre" | "Série" | "Univers", sinon null)
- release_fr (pour culture UNIQUEMENT : ex "Printemps 2027", "Janvier 2027", "En salles FR", "À confirmer · FR", sinon null)
- universe (pour culture UNIQUEMENT : ex "Fantasy", "Imaginaire / SFFF", "Animé", "Cinéma", "Littérature", sinon null)"""

EDITOR_SYSTEM = """Tu es le Rédacteur en Chef de Vision, un briefing matinal sobre et exigeant en français.
À partir des titres et résumés déjà rédigés du jour, produis la synthèse de Une en français naturel et précis (zéro formule marketing creuse, zéro superlatif vide, ne mentionne jamais "Tech Lead").
Retourne UNIQUEMENT un objet JSON :
{
  "headline": "Titre éditorial du jour (max 68 caractères, concret et synthétique)",
  "lead": "Chapeau court d'une à deux phrases résumant le fil rouge de l'édition du jour.",
  "standup_brief": [
    "Point 1 ultra-synthétique à lire en premier (max 110 car.)",
    "Point 2 ultra-synthétique (max 110 car.)",
    "Point 3 ultra-synthétique (max 110 car.)"
  ]
}"""


def format_french_date(d: dt.datetime) -> str:
    return f"{FRENCH_DAYS[d.weekday()]} {d.day} {FRENCH_MONTHS[d.month]} {d.year}"


def load_history(now_utc: dt.datetime) -> dict[str, str]:
    if not HISTORY_FILE.exists():
        return {}
    try:
        data = json.loads(HISTORY_FILE.read_text(encoding="utf-8"))
    except (json.JSONDecodeError, OSError):
        return {}
    cutoff = (now_utc - dt.timedelta(days=10)).strftime("%Y-%m-%d")
    return {url: day for url, day in data.items() if day >= cutoff}


def save_history(history: dict[str, str]) -> None:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    HISTORY_FILE.write_text(
        json.dumps(history, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )


def estimate_read_minutes(article: dict[str, Any]) -> int:
    text = " ".join(
        [
            article.get("summary", ""),
            article.get("explanation", ""),
            article.get("analogy", ""),
            article.get("takeaway", ""),
            " ".join(article.get("tldr", [])),
        ]
    )
    words = len(text.split())
    return max(1, math.ceil(words / 210))


def build_triage_prompt(candidates: dict[str, list[RawItem]]) -> str:
    lines: list[str] = []
    for cat, items in candidates.items():
        lines.append(f"## {cat.upper()}")
        for it in items:
            day = it.published_at[:10]
            snip = it.snippet[:165]
            lines.append(f"[{it.item_id}] ({it.source}, {day}) {it.title} — {snip}")
        lines.append("")
    return "\n".join(lines)


def build_writer_prompt(items: list[tuple[RawItem, str]]) -> str:
    blocks: list[str] = []
    for it, angle in items:
        body = (it.enriched_text or it.snippet)[:1200]
        blocks.append(
            f"ID: {it.item_id}\n"
            f"CATEGORIE: {it.category}\n"
            f"SOURCE: {it.source}\n"
            f"DATE: {it.published_at[:10]}\n"
            f"ANGLE_CURATEUR: {angle}\n"
            f"TITRE_SOURCE: {it.title}\n"
            f"EXTRAIT: {body}\n"
        )
    return "\n---\n".join(blocks)


def sanitize_article(raw_art: dict[str, Any], src: RawItem) -> dict[str, Any]:
    tldr = raw_art.get("tldr") or []
    if isinstance(tldr, str):
        tldr = [tldr]
    tldr = [str(x).strip() for x in tldr if str(x).strip()][:3]

    tags = raw_art.get("tags") or []
    if isinstance(tags, str):
        tags = [tags]
    tags = [str(x).strip() for x in tags if str(x).strip()][:3]

    impact = str(raw_art.get("impact", "Veille")).strip()
    if impact not in ("Fort", "Modéré", "Veille"):
        impact = "Modéré"

    art = {
        "id": f"{src.category}-{src.item_id}",
        "category": src.category,
        "title": str(raw_art.get("title") or src.title).strip(),
        "summary": str(raw_art.get("summary") or src.snippet).strip(),
        "tldr": tldr,
        "explanation": str(raw_art.get("explanation") or src.snippet).strip(),
        "analogy": str(raw_art.get("analogy") or "").strip(),
        "takeaway": str(raw_art.get("takeaway") or "").strip(),
        "tags": tags,
        "impact": impact,
        "source": src.source,
        "source_url": src.url,
        "published_at": src.published_at,
        "media_type": raw_art.get("media_type") if src.category == "culture" else None,
        "release_fr": raw_art.get("release_fr") if src.category == "culture" else None,
        "universe": raw_art.get("universe") if src.category == "culture" else None,
    }
    art["read_minutes"] = estimate_read_minutes(art)
    return art


def compute_next_edition_number(edition_date: str) -> int:
    if not INDEX_FILE.exists():
        return 1
    try:
        idx = json.loads(INDEX_FILE.read_text(encoding="utf-8"))
        editions = idx.get("editions", [])
        for ed in editions:
            if ed.get("date") == edition_date and ed.get("edition_number"):
                return int(ed["edition_number"])
        if editions:
            return max(int(e.get("edition_number", 0)) for e in editions) + 1
    except (json.JSONDecodeError, OSError, ValueError):
        pass
    return 1


def update_index(edition: dict[str, Any]) -> None:
    editions: list[dict[str, Any]] = []
    if INDEX_FILE.exists():
        try:
            editions = json.loads(INDEX_FILE.read_text(encoding="utf-8")).get("editions", [])
        except (json.JSONDecodeError, OSError):
            editions = []

    meta = {
        "date": edition["date"],
        "date_label": edition["date_label"],
        "edition_number": edition["edition_number"],
        "headline": edition["headline"],
        "article_count": len(edition["articles"]),
        "read_minutes": edition["total_read_minutes"],
        "file": f"data/editions/{edition['date']}.json",
    }
    editions = [e for e in editions if e.get("date") != edition["date"]]
    editions.insert(0, meta)
    editions.sort(key=lambda e: e["date"], reverse=True)
    editions = editions[:30]

    INDEX_FILE.write_text(
        json.dumps(
            {
                "updated_at": edition["generated_at"],
                "latest": edition["date"],
                "editions": editions,
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )


def main() -> int:
    parser = argparse.ArgumentParser(description="Exécute le pipeline quotidien Vision.")
    parser.add_argument(
        "--ignore-history",
        action="store_true",
        help="Ignore l'historique des URLs déjà publiées (utile pour régénérer le jour même).",
    )
    parser.add_argument(
        "--triage-model",
        default=os.environ.get("GEMINI_TRIAGE_MODEL", "gemini-flash-lite-latest"),
        help="Modèle Gemini pour le triage et la synthèse finale.",
    )
    parser.add_argument(
        "--writer-model",
        default=os.environ.get("GEMINI_WRITER_MODEL", "gemini-flash-latest"),
        help="Modèle Gemini pour la rédaction vulgarisée et les analogies.",
    )
    args = parser.parse_args()

    now_utc = dt.datetime.now(dt.timezone.utc)
    edition_date = now_utc.strftime("%Y-%m-%d")

    sources_cfg = json.loads((PIPELINE_DIR / "sources.json").read_text(encoding="utf-8"))
    history = load_history(now_utc)
    seen_urls = set() if args.ignore_history else set(history.keys())

    print(f"[0/4] Collecte déterministe des flux RSS/Atom ({edition_date})...")
    candidates, collect_stats = collect_candidates(
        sources_cfg, seen_urls, now_utc, skip_feeds=extras.paused_feeds()
    )
    candidate_map: dict[str, RawItem] = {
        it.item_id: it for items in candidates.values() for it in items
    }
    print(
        f"      {collect_stats['feeds_ok']}/{collect_stats['feeds_total']} flux OK, "
        f"{collect_stats['raw_items_scanned']} items scannés -> "
        f"{collect_stats['candidates_sent_to_triage']} candidats compacts."
    )
    extras.update_feed_health(collect_stats.pop("feed_report"), edition_date)
    if not candidate_map:
        print("Aucun candidat collecté, arrêt sans écraser l'édition existante.", file=sys.stderr)
        return 1

    client = GeminiClient()

    # Stage 1: Agent Curateur (Flash-Lite)
    print(f"[1/4] Agent Curateur ({args.triage_model})...")
    triage_resp = client.call_json(
        stage="1 · Curateur",
        role="Triage, dédoublonnage et sélection des sujets à fort signal",
        model=args.triage_model,
        fallback_models=["gemini-3.5-flash-lite", "gemini-flash-latest"],
        system_prompt=TRIAGE_SYSTEM,
        user_prompt=build_triage_prompt(candidates),
        temperature=0.15,
        max_tokens=1800,
    )

    raw_selected = triage_resp.get("selected", [])
    selected_pairs: list[tuple[RawItem, str]] = []
    used_ids: set[str] = set()
    cat_counts: dict[str, int] = {k: 0 for k in sources_cfg["categories"]}

    for entry in raw_selected:
        iid = str(entry.get("id", "")).strip()
        if iid in candidate_map and iid not in used_ids:
            item = candidate_map[iid]
            target = int(sources_cfg["categories"][item.category]["target_count"])
            if cat_counts[item.category] < target:
                selected_pairs.append((item, str(entry.get("angle", "")).strip()))
                used_ids.add(iid)
                cat_counts[item.category] += 1

    # Guarantee minimum coverage per category if model under-selected any bucket
    for cat_key, cat_cfg in sources_cfg["categories"].items():
        min_needed = max(2, int(cat_cfg["target_count"]) - 1)
        for item in candidates.get(cat_key, []):
            if cat_counts[cat_key] >= min_needed:
                break
            if item.item_id not in used_ids:
                selected_pairs.append((item, "Actualité récente sélectionnée par continuité"))
                used_ids.add(item.item_id)
                cat_counts[cat_key] += 1

    print(f"      {len(selected_pairs)} sujets retenus : {cat_counts}")

    # Stage 2: Enrichisseur déterministe (0 token)
    print("[2/4] Enrichissement sélectif des articles retenus (0 token)...")
    enrich_selected_items([p[0] for p in selected_pairs])

    # Stage 3: Agents Rédacteurs spécialisés (Flash, 2 lots optimisés)
    tech_pairs = [p for p in selected_pairs if p[0].category in ("ia", "java", "tech-lead")]
    life_pairs = [p for p in selected_pairs if p[0].category in ("finance", "culture")]

    written_articles: list[dict[str, Any]] = []

    if tech_pairs:
        print(f"[3a/4] Agent Rédacteur Tech ({args.writer_model}, {len(tech_pairs)} articles)...")
        tech_resp = client.call_json(
            stage="3a · Rédacteur Tech",
            role="Vulgarisation IA, Java & Ingénierie avec analogies concrètes",
            model=args.writer_model,
            fallback_models=["gemini-3.5-flash", "gemini-flash-lite-latest"],
            system_prompt=TECH_WRITER_SYSTEM,
            user_prompt=build_writer_prompt(tech_pairs),
            temperature=0.35,
            max_tokens=8192,
        )
        by_id = {it.item_id: it for it, _ in tech_pairs}
        for art in tech_resp.get("articles", []):
            iid = str(art.get("id", "")).strip()
            if iid in by_id:
                written_articles.append(sanitize_article(art, by_id.pop(iid)))

    if life_pairs:
        print(f"[3b/4] Agent Rédacteur Finance & Sorties FR ({args.writer_model}, {len(life_pairs)} articles)...")
        life_resp = client.call_json(
            stage="3b · Rédacteur Finance & Culture",
            role="Décryptage marchés & radar sorties France (fantasy, imaginaire, livres, films & animés)",
            model=args.writer_model,
            fallback_models=["gemini-3.5-flash", "gemini-flash-lite-latest"],
            system_prompt=FINANCE_CULTURE_WRITER_SYSTEM,
            user_prompt=build_writer_prompt(life_pairs),
            temperature=0.35,
            max_tokens=7168,
        )
        by_id = {it.item_id: it for it, _ in life_pairs}
        for art in life_resp.get("articles", []):
            iid = str(art.get("id", "")).strip()
            if iid in by_id:
                written_articles.append(sanitize_article(art, by_id.pop(iid)))

    # Order articles cleanly by category then impact
    cat_order = {"ia": 0, "java": 1, "tech-lead": 2, "finance": 3, "culture": 4}
    impact_order = {"Fort": 0, "Modéré": 1, "Veille": 2}
    written_articles.sort(
        key=lambda a: (cat_order.get(a["category"], 9), impact_order.get(a["impact"], 9))
    )

    # Post-traitements déterministes (0 token)
    src_text = {}
    for it, _ in selected_pairs:
        src_text[f"{it.category}-{it.item_id}"] = f"{it.title} {it.snippet}"
    for a in written_articles:
        a["source_kind"] = extras.source_kind(a["source"])
        extras.flag_unverified_numbers(a, src_text.get(a["id"], ""))
    extras.attach_related(written_articles, edition_date)

    # Stage 4: Agent Rédacteur en Chef (Flash-Lite, tiny input!)
    print(f"[4/4] Agent Rédacteur en Chef ({args.triage_model})...")
    editor_input = "\n".join(
        f"- [{a['category'].upper()}] {a['title']} : {a['summary']}"
        for a in written_articles
    )
    editor_resp = client.call_json(
        stage="4 · Rédacteur en Chef",
        role="Titre de Une, chapeau exécutif et 3 points clés avant le stand-up",
        model=args.triage_model,
        fallback_models=["gemini-3.5-flash-lite", "gemini-flash-latest"],
        system_prompt=EDITOR_SYSTEM,
        user_prompt=editor_input,
        temperature=0.3,
        max_tokens=900,
    )

    edition_number = compute_next_edition_number(edition_date)
    total_read_minutes = sum(a["read_minutes"] for a in written_articles)
    # Compact morning scan takes ~half of reading every word in full
    quick_read_minutes = max(4, round(total_read_minutes * 0.45))

    usage_summary = client.summary()
    edition = {
        "schema_version": "1.0",
        "date": edition_date,
        "date_label": format_french_date(now_utc),
        "generated_at": now_utc.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "edition_number": edition_number,
        "headline": str(editor_resp.get("headline", "L'essentiel Tech, Finance et Sorties du jour")).strip(),
        "lead": str(editor_resp.get("lead", "")).strip(),
        "standup_brief": [
            str(x).strip()
            for x in (editor_resp.get("standup_brief") or [])
            if str(x).strip()
        ][:3],
        "total_read_minutes": quick_read_minutes,
        "full_read_minutes": total_read_minutes,
        "counts": {
            cat: sum(1 for a in written_articles if a["category"] == cat)
            for cat in ("ia", "java", "tech-lead", "finance", "culture")
        },
        "articles": written_articles,
        "pipeline_stats": {
            "feeds_total": collect_stats["feeds_total"],
            "feeds_ok": collect_stats["feeds_ok"],
            "raw_items_scanned": collect_stats["raw_items_scanned"],
            "candidates_triaged": collect_stats["candidates_sent_to_triage"],
            "articles_published": len(written_articles),
            "triage_model": args.triage_model,
            "writer_model": args.writer_model,
            **usage_summary,
        },
    }

    EDITIONS_DIR.mkdir(parents=True, exist_ok=True)
    edition_path = EDITIONS_DIR / f"{edition_date}.json"
    serialized = json.dumps(edition, ensure_ascii=False, indent=2) + "\n"
    edition_path.write_text(serialized, encoding="utf-8")
    LATEST_FILE.write_text(serialized, encoding="utf-8")
    update_index(edition)
    extras.build_trends()
    extras.build_rss()
    extras.budget_warning(usage_summary["estimated_cost_usd"])

    for art in written_articles:
        history[art["source_url"]] = edition_date
    save_history(history)

    print(
        f"✓ Édition n°{edition_number:03d} publiée ({len(written_articles)} articles) — "
        f"{usage_summary['total_tokens']} tokens total "
        f"(~${usage_summary['estimated_cost_usd']:.4f} USD)."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
