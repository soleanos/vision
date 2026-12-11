# Vision — Briefing quotidien IA, Java, Ingénierie, Finance & Sorties FR

Site de veille quotidienne **100 % statique** (sans backend), alimenté automatiquement chaque matin via **GitHub Actions + API Gemini**, et conçu avec **Anthony Design System (ADS 1.0 — Atlas × Blueprint)**.

- **Site en ligne** : https://soleanos.github.io/vision/

## Ce que couvre chaque édition

1. **IA** : nouveaux modèles, agents, outils développeurs, benchmarks crédibles et gouvernance.
2. **Java** : évolutions du JDK, performance, frameworks (Spring, etc.) et bonnes pratiques.
3. **Ingénierie** : architecture logicielle, cloud/infra, sécurité, observabilité et fiabilité en production.
4. **Finance** : marchés, macroéconomie, taux et investissements tech expliqués sans jargon bancaire.
5. **Sorties FR** : futurs romans, sagas, films, séries et animés à venir en France, orienté **fantasy littéraire & épique** (dans l'esprit de Robin Hobb, grandes sagas magiques et littératures de l'imaginaire), **animés** et cinéma de genre — sans produits dérivés et sans spoiler.

Chaque synthèse est vulgarisée clairement en français : *En 30 secondes (TL;DR)*, explication directe sans superflu, **analogie concrète du quotidien**, et point *À retenir*.

## Expérience & design (ADS 1.0 — Atlas × Blueprint)

- **Lecture progressive sans surcharge** : la page d'accueil **`À la une`** affiche uniquement **5 essentiels** (1 sélection majeure par domaine) accompagnés d'un bloc cliquable **`À lire en premier · Top 3 du matin`** et d'un bouton **`Lancer le briefing · 5 essentiels →`** pour lire l'édition pas à pas.
- **Navigation par rubriques** : onglets dédiés (`À la une`, `IA`, `Java`, `Ingénierie`, `Finance`, `Sorties FR`, `Système`) avec indicateur glissant animé et transitions fluides (`View Transitions API`).
- **Animations soignées & accessibles** : tracés Blueprint animés dans le Hero, halo lumineux réactif au pointeur sur les cartes, anneau circulaire SVG de progression de lecture, modale de lecture animée (`@starting-style` + glissement latéral entre articles) et respect strict de `prefers-reduced-motion`.
- **Thèmes clair & sombre** : bleu glacier (`#F3F8FC` / `#006E82`) et bleu nuit (`#081A29` / `#67D3E2`), recherche instantanée `⌘K`, suivi des articles lus, favoris persistés par date, et **archives sur 30 jours** accessibles depuis le sélecteur d'édition et l'onglet `Système`.

## Architecture du pipeline agentique (sobre en tokens)

Zéro dépendance externe Python (uniquement la stdlib Python 3.12).

| Étage | Rôle | Modèle | Coût / tokens |
|---|---|---|---|
| **0 · Collecteur** | Agrège 33 flux RSS/Atom vérifiés, nettoie le HTML, dédoublonne sur 10 jours et équilibre les sources | Python stdlib | `0 token` |
| **1 · Agent Curateur** | Filtre le bruit et sélectionne ~17 sujets à fort signal à partir d'un index compact | `gemini-flash-lite-latest` | Très faible |
| **2 · Enrichisseur** | Extrait les paragraphes utiles **uniquement** sur les articles retenus | Python stdlib | `0 token` |
| **3 · Agents Rédacteurs** | 2 appels JSON groupés (Tech + Finance/Sorties FR) avec vulgarisation & analogies | `gemini-flash-latest` | Optimisé (2 lots au lieu de 17 appels) |
| **4 · Rédacteur en Chef** | Titre de Une, chapeau exécutif et Top 3 du matin | `gemini-flash-lite-latest` | Minimal |
| **5 · Publication** | Écrit `docs/data/latest.json`, archive `docs/data/editions/YYYY-MM-DD.json` (30 jours) et déploie sur GitHub Pages | GitHub Actions | `0 serveur` |

Budget mesuré sur une édition complète (~440 items scannés → 17 synthèses publiées) : **~25 000 tokens (~0,024 $ / jour)**.

## Mise en service sur GitHub

### 1. Ajouter la clé Gemini dans les secrets GitHub
1. Ouvrir **Settings → Secrets and variables → Actions** (`https://github.com/soleanos/vision/settings/secrets/actions/new`).
2. Nom : `GEMINI_API_KEY` — Valeur : votre clé Google AI Studio.

### 2. Automatisation quotidienne & GitHub Pages
- [daily-briefing.yml](.github/workflows/daily-briefing.yml) tourne automatiquement chaque matin à **05h30 UTC** (06h30 hiver / 07h30 été à Paris) et peut être déclenché manuellement via **Actions → Run workflow**.
- [deploy-pages.yml](.github/workflows/deploy-pages.yml) republie automatiquement `docs/` sur GitHub Pages après chaque mise à jour et dès la fin du briefing quotidien.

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
│   ├── sources.json           # Catalogue des 33 flux RSS/Atom vérifiés
│   ├── collector.py           # Collecte, nettoyage, dédoublonnage et enrichissement sélectif
│   ├── gemini_client.py       # Client stdlib API Gemini avec retry, fallback et comptage tokens
│   └── run_daily.py           # Orchestrateur multi-agents
└── docs/                      # Racine statique GitHub Pages
    ├── index.html
    ├── assets/                # ADS 1.0 (tokens.css, components.css, app.js, favicon.svg)
    └── data/                  # Éditions JSON générées (latest.json, index.json, editions/)
```
