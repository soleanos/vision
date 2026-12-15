"""Génère le corps Markdown de l'issue « brief du jour » (notification mail GitHub)."""
import json, pathlib, sys
d = json.loads(pathlib.Path("docs/data/latest.json").read_text(encoding="utf-8"))
LABELS = {"ia": "IA", "java": "Java", "tech-lead": "Ingénierie", "finance": "Finance", "culture": "Sorties FR"}
SITE = "https://soleanos.github.io/vision/"
out = [f"## {d['headline']}", "", d.get("lead", ""), "", "### L'essentiel en 3 points", ""]
out += [f"- {p}" for p in d.get("standup_brief", [])]
for key, label in LABELS.items():
    items = [a for a in d["articles"] if a["category"] == key]
    if not items:
        continue
    out += ["", f"### {label}", ""]
    for a in items:
        out.append(f"- **[{a['title']}]({a['source_url']})** — {a.get('takeaway') or a.get('summary','')}")
out += ["", f"👉 Édition complète : {SITE}", "", "@soleanos"]
title = f"📰 Vision n°{d['edition_number']:03d} — {d['headline']}"
pathlib.Path("brief.md").write_text("\n".join(out), encoding="utf-8")
pathlib.Path("brief_title.txt").write_text(title, encoding="utf-8")
print(title)
