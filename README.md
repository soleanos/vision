# Vision — Briefing quotidien Tech Lead, Finance & Sorties FR

Site de veille technologique, financière et culturelle **100 % statique** (sans backend), alimenté automatiquement chaque matin via **GitHub Actions + API Gemini**, et conçu avec **Anthony Design System (ADS 1.0 — Atlas × Blueprint)**.

## Ce que couvre chaque édition

1. **Veille Tech Lead**
   - **Intelligence Artificielle** : modèles, agents, outils dev, benchmarks crédibles, gouvernance.
   - **Écosystème Java** : OpenJDK, JVM/ZGC, Spring, performance, qualité & bonnes pratiques.
   - **Radar Tech Lead** : architecture logicielle, cloud/infra, sécurité, observabilité, engineering management.
2. **Monde Financier** : marchés, macroéconomie, taux, investissements et capitaux tech expliqués clairement.
3. **Sorties France (Culture)** : futurs films, livres/romans et animés à venir en France, avec priorité sur la **fantasy**, l'univers **Harry Potter**, les **animés** et le cinéma de genre.

Chaque synthèse est rédigée en français naturel façon **Tech Lead → Junior** : *En 30 secondes (TL;DR)*, explication claire sans jargon superflu, **analogie concrète du quotidien**, et impact actionnable.

## Architecture du pipeline agentique (sobre en tokens)

Aucune dépendance externe Python requise (`urllib`, `xml.etree.ElementTree`, `concurrent.futures` en stdlib Python 3.12).

| Étage | Rôle | Modèle | Coût / tokens |
|---|---|---|---|
| **0 · Collecteur** | Agrège 32 flux RSS/Atom, nettoie le HTML, dédoublonne sur 10 jours et équilibre les sources | Python stdlib | `0 token` |
| **1 · Agent Curateur** | Filtre le bruit et sélectionne ~17 sujets à fort signal à partir d'un index ultra-compact | `gemini-flash-lite-latest` | Très faible |
| **2 · Enrichisseur** | Extrait les paragraphes utiles **uniquement** sur les 17 articles retenus | Python stdlib | `0 token` |
| **3 · Agents Rédacteurs** | 2 appels groupés JSON structurés (Tech Lead + Finance/Sorties FR) avec vulgarisation & analogies | `gemini-flash-latest` | Optimisé (2 lots au lieu de 17 appels) |
| **4 · Rédacteur en Chef** | Titre de Une, chapeau exécutif et 3 points clés avant le stand-up | `gemini-flash-lite-latest` | Minimal |
| **5 · Publication** | Écrit `docs/data/latest.json`, archive `docs/data/editions/YYYY-MM-DD.json` et déploie sur GitHub Pages | GitHub Actions | `0 serveur` |

Budget constaté lors de la première édition complète (442 articles scannés → 17 synthèses publiées) : **~24 700 tokens (~0,024 $ / jour)**.

## Mise en service sur GitHub

### 1. Ajouter la clé Gemini dans les secrets GitHub
Dans le dépôt GitHub :
1. Ouvrir **Settings → Secrets and variables → Actions**.
2. Cliquer sur **New repository secret**.
3. Nom : `GEMINI_API_KEY` — Valeur : votre clé Google AI Studio.

### 2. Vérifier GitHub Pages
Dans **Settings → Pages** :
- **Source** : `GitHub Actions` (le workflow `.github/workflows/deploy-pages.yml` publie automatiquement le dossier `docs/` à chaque mise à jour et après chaque briefing quotidien).

### 3. Lancer une génération manuelle à la demande
Dans l'onglet **Actions → Veille quotidienne Vision (Gemini) → Run workflow** :
- Possibilité d'ignorer l'historique (`ignore_history`) ou de changer `triage_model` / `writer_model`.
- Par défaut, le cron tourne tous les jours à **05h30 UTC** (06h30 hiver / 07h30 été à Paris).

## Utilisation en local

### Prévisualiser le site
```bash
python3 -m http.server -d docs 8080
```
Puis ouvrir `http://localhost:8080`.

### Exécuter le pipeline manuellement
```bash
export GEMINI_API_KEY="votre_cle_api"
python3 pipeline/run_daily.py
```

Options utiles :
- `--ignore-history` : autorise la régénération le jour même sans filtrer les URLs déjà publiées.
- `--triage-model` / `--writer-model` : surcharger les modèles Gemini utilisés.

## Structure du dépôt

```text
.
├── .github/workflows/
│   ├── daily-briefing.yml     # Exécution quotidienne (05:30 UTC) + commit docs/data/
│   └── deploy-pages.yml       # Publication statique ./docs sur GitHub Pages
├── pipeline/
│   ├── sources.json           # Catalogue des 32 flux RSS/Atom vérifiés
│   ├── collector.py           # Collecte, nettoyage, dédoublonnage et enrichissement sélectif
│   ├── gemini_client.py       # Client stdlib API Gemini avec retry, fallback et comptage tokens
│   └── run_daily.py           # Orchestrateur multi-agents
└── docs/                      # Racine statique GitHub Pages
    ├── index.html
    ├── assets/                # ADS 1.0 (tokens.css, components.css, app.js, favicon.svg)
    └── data/                  # Éditions JSON générées (latest.json, index.json, editions/)
```
