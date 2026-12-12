import json, pathlib
latest = json.loads(pathlib.Path("docs/data/latest.json").read_text(encoding="utf-8"))
assert latest.get("articles"), "Aucun article dans latest.json"
stats = latest.get("pipeline_stats", {})
print(f"OK: Édition n°{latest.get('edition_number')} — {len(latest['articles'])} articles, {stats.get('total_tokens')} tokens.")
