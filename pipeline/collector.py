"""Deterministic Stage 0 RSS/Atom collector & Stage 2 selective article enricher (0 LLM tokens)."""

from __future__ import annotations

import concurrent.futures
import datetime as dt
import email.utils
import hashlib
import html
import re
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from typing import Any

USER_AGENT = "Mozilla/5.0 (compatible; VisionVeilleBot/1.0; +https://github.com/soleanos/vision)"
ATOM_NS = "{http://www.w3.org/2005/Atom}"
DC_NS = "{http://purl.org/dc/elements/1.1/}"
CONTENT_NS = "{http://purl.org/rss/1.0/modules/content/}"

TAG_RE = re.compile(r"<[^>]+>")
SCRIPT_STYLE_RE = re.compile(
    r"<(script|style|noscript|svg|nav|header|footer)[^>]*>.*?</\1>",
    re.IGNORECASE | re.DOTALL,
)
WS_RE = re.compile(r"\s+")
NON_ALNUM_RE = re.compile(r"[^a-z0-9]+")


@dataclass
class RawItem:
    item_id: str
    category: str
    source: str
    title: str
    url: str
    published_at: str
    published_ts: float
    snippet: str
    enriched_text: str = ""


def clean_html(raw: str | None, max_len: int = 320) -> str:
    if not raw:
        return ""
    text = SCRIPT_STYLE_RE.sub(" ", raw)
    text = TAG_RE.sub(" ", text)
    text = html.unescape(text)
    text = WS_RE.sub(" ", text).strip()
    if len(text) > max_len:
        text = text[: max_len - 1].rsplit(" ", 1)[0] + "…"
    return text


def normalize_url(url: str) -> str:
    url = url.strip()
    if not url:
        return ""
    parsed = urllib.parse.urlsplit(url)
    # Strip UTM / tracking params deterministically
    query_pairs = [
        (k, v)
        for k, v in urllib.parse.parse_qsl(parsed.query, keep_blank_values=False)
        if not k.lower().startswith(("utm_", "fbclid", "gclid", "mc_", "ref"))
    ]
    clean_query = urllib.parse.urlencode(query_pairs)
    return urllib.parse.urlunsplit(
        (parsed.scheme or "https", parsed.netloc.lower(), parsed.path.rstrip("/"), clean_query, "")
    )


def title_fingerprint(title: str) -> str:
    tokens = [t for t in NON_ALNUM_RE.sub(" ", title.lower()).split() if len(t) > 2]
    return " ".join(tokens[:8])


def parse_date(raw: str | None, fallback: dt.datetime) -> dt.datetime:
    if not raw:
        return fallback
    raw = raw.strip()
    # RFC 2822 (RSS)
    try:
        parsed = email.utils.parsedate_to_datetime(raw)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.timezone.utc)
        return parsed.astimezone(dt.timezone.utc)
    except (TypeError, ValueError):
        pass
    # ISO 8601 (Atom)
    try:
        iso = raw.replace("Z", "+00:00")
        parsed = dt.datetime.fromisoformat(iso)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.timezone.utc)
        return parsed.astimezone(dt.timezone.utc)
    except ValueError:
        return fallback


def _fetch_single_feed(
    category: str,
    feed_name: str,
    feed_url: str,
    now_utc: dt.datetime,
    max_age_days: int,
) -> tuple[list[RawItem], bool]:
    """Fetch and parse one RSS or Atom feed safely."""
    items: list[RawItem] = []
    cutoff_ts = (now_utc - dt.timedelta(days=max_age_days)).timestamp()

    try:
        req = urllib.request.Request(feed_url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = resp.read(2_800_000)
        root = ET.fromstring(data)
    except Exception:
        return ([], False)

    rss_items = root.findall(".//item")
    if rss_items:
        for idx, node in enumerate(rss_items[:35]):
            title = clean_html(node.findtext("title"), max_len=180)
            link = normalize_url(node.findtext("link") or "")
            if not title or not link:
                continue
            pub_raw = node.findtext("pubDate") or node.findtext(f"{DC_NS}date")
            pub_dt = parse_date(pub_raw, now_utc - dt.timedelta(hours=idx + 1))
            if pub_dt.timestamp() < cutoff_ts:
                continue
            desc = (
                node.findtext("description")
                or node.findtext(f"{CONTENT_NS}encoded")
                or ""
            )
            snippet = clean_html(desc, max_len=280)
            item_hash = hashlib.sha1(link.encode("utf-8")).hexdigest()[:8]
            items.append(
                RawItem(
                    item_id=f"{category[:2]}-{item_hash}",
                    category=category,
                    source=feed_name,
                    title=title,
                    url=link,
                    published_at=pub_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
                    published_ts=pub_dt.timestamp(),
                    snippet=snippet,
                )
            )
        return (items, True)

    atom_entries = root.findall(f".//{ATOM_NS}entry")
    for idx, entry in enumerate(atom_entries[:35]):
        title = clean_html(entry.findtext(f"{ATOM_NS}title"), max_len=180)
        link = ""
        for lnode in entry.findall(f"{ATOM_NS}link"):
            rel = lnode.attrib.get("rel", "alternate")
            href = lnode.attrib.get("href", "")
            if href and rel == "alternate":
                link = normalize_url(href)
                break
            if href and not link:
                link = normalize_url(href)
        if not title or not link:
            continue
        pub_raw = (
            entry.findtext(f"{ATOM_NS}published")
            or entry.findtext(f"{ATOM_NS}updated")
        )
        pub_dt = parse_date(pub_raw, now_utc - dt.timedelta(hours=idx + 1))
        if pub_dt.timestamp() < cutoff_ts:
            continue
        desc = (
            entry.findtext(f"{ATOM_NS}summary")
            or entry.findtext(f"{ATOM_NS}content")
            or ""
        )
        snippet = clean_html(desc, max_len=280)
        item_hash = hashlib.sha1(link.encode("utf-8")).hexdigest()[:8]
        items.append(
            RawItem(
                item_id=f"{category[:2]}-{item_hash}",
                category=category,
                source=feed_name,
                title=title,
                url=link,
                published_at=pub_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
                published_ts=pub_dt.timestamp(),
                snippet=snippet,
            )
        )
    return (items, True)


def collect_candidates(
    sources_cfg: dict[str, Any],
    seen_urls: set[str],
    now_utc: dt.datetime,
    skip_feeds: set[str] | None = None,
) -> tuple[dict[str, list[RawItem]], dict[str, Any]]:
    """Collect, deduplicate, and pre-rank RSS/Atom candidates across all categories."""
    tasks: list[tuple[str, str, str, int]] = []
    for cat_key, cat_cfg in sources_cfg["categories"].items():
        max_age = int(cat_cfg.get("max_age_days", 7))
        for feed in cat_cfg["feeds"]:
            if skip_feeds and feed["url"] in skip_feeds:
                continue
            tasks.append((cat_key, feed["name"], feed["url"], max_age))

    raw_by_cat: dict[str, list[RawItem]] = {k: [] for k in sources_cfg["categories"]}
    feeds_ok = 0
    feeds_total = len(tasks)
    raw_scanned = 0

    with concurrent.futures.ThreadPoolExecutor(max_workers=14) as pool:
        futs = {
            pool.submit(_fetch_single_feed, cat, name, url, now_utc, max_age): (cat, name, url)
            for cat, name, url, max_age in tasks
        }
        feed_report: list[dict[str, Any]] = []
        for fut in concurrent.futures.as_completed(futs):
            cat, fname, furl = futs[fut]
            feed_items, ok = fut.result()
            feed_report.append({"name": fname, "url": furl, "category": cat, "ok": bool(ok), "items": len(feed_items)})
            if ok:
                feeds_ok += 1
            raw_scanned += len(feed_items)
            raw_by_cat[cat].extend(feed_items)

    # Deterministic dedupe & round-robin source diversity per category
    curated_candidates: dict[str, list[RawItem]] = {}
    global_urls: set[str] = set(seen_urls)
    global_titles: set[str] = set()

    for cat_key, cat_cfg in sources_cfg["categories"].items():
        max_candidates = int(cat_cfg.get("max_candidates", 20))
        items = sorted(raw_by_cat[cat_key], key=lambda x: x.published_ts, reverse=True)

        # Group by source to guarantee balanced representation (no single noisy feed floods the LLM)
        by_source: dict[str, list[RawItem]] = {}
        for item in items:
            if item.url in global_urls:
                continue
            fp = title_fingerprint(item.title)
            if fp and fp in global_titles:
                continue
            global_urls.add(item.url)
            if fp:
                global_titles.add(fp)
            by_source.setdefault(item.source, []).append(item)

        # Round-robin pick across sources
        selected: list[RawItem] = []
        source_queues = list(by_source.values())
        while source_queues and len(selected) < max_candidates:
            next_round: list[list[RawItem]] = []
            for queue in source_queues:
                if queue and len(selected) < max_candidates:
                    selected.append(queue.pop(0))
                if queue:
                    next_round.append(queue)
            source_queues = next_round

        # Assign short compact IDs (e.g., ia1, ia2...) to minimize triage prompt tokens
        prefix = {
            "ia": "ia",
            "java": "jv",
            "tech-lead": "tl",
            "finance": "fn",
            "culture": "cu",
        }.get(cat_key, cat_key[:2])
        for idx, item in enumerate(selected, start=1):
            item.item_id = f"{prefix}{idx}"
        curated_candidates[cat_key] = selected

    stats = {
        "feeds_total": feeds_total,
        "feeds_ok": feeds_ok,
        "feed_report": feed_report,
        "raw_items_scanned": raw_scanned,
        "candidates_sent_to_triage": sum(len(v) for v in curated_candidates.values()),
    }
    return curated_candidates, stats


def _extract_article_excerpt(url: str, fallback: str, max_chars: int = 1600) -> str:
    """Fetch readable paragraph text only for already-selected articles."""
    try:
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": USER_AGENT,
                "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
                "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.8",
            },
        )
        with urllib.request.urlopen(req, timeout=8) as resp:
            ctype = resp.headers.get("Content-Type", "")
            if "html" not in ctype.lower():
                return fallback
            raw_html = resp.read(280_000).decode("utf-8", errors="ignore")
    except Exception:
        return fallback

    cleaned = SCRIPT_STYLE_RE.sub(" ", raw_html)
    # Extract <p> blocks with meaningful prose
    paragraphs = re.findall(r"<p[^>]*>(.*?)</p>", cleaned, flags=re.IGNORECASE | re.DOTALL)
    kept: list[str] = []
    total = 0
    for p in paragraphs:
        text = clean_html(p, max_len=450)
        if len(text) < 45:
            continue
        lower = text.lower()
        if any(
            noise in lower
            for noise in (
                "cookie",
                "javascript",
                "subscribe",
                "newsletter",
                "privacy policy",
                "abonnez-vous",
                "accept all",
            )
        ):
            continue
        kept.append(text)
        total += len(text)
        if total >= max_chars:
            break

    joined = " ".join(kept)
    if len(joined) < 120:
        return fallback
    return joined[:max_chars]


def enrich_selected_items(items: list[RawItem]) -> None:
    """Concurrently enrich ONLY the final selected articles (zero tokens spent)."""
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        futs = {
            pool.submit(_extract_article_excerpt, item.url, item.snippet): item
            for item in items
        }
        for fut in concurrent.futures.as_completed(futs):
            item = futs[fut]
            try:
                item.enriched_text = fut.result() or item.snippet
            except Exception:
                item.enriched_text = item.snippet
