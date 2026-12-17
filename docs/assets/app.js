/* Vision — Interactive Digestible Editorial App with View Transitions & ADS Motion */
(() => {
  "use strict";

  const CATEGORY_META = {
    ia: {
      label: "IA",
      full: "Intelligence Artificielle",
      eyebrow: "RUBRIQUE · INTELLIGENCE ARTIFICIELLE",
      subtitle: "Modèles, agents, outils dev et gouvernance expliqués simplement.",
    },
    java: {
      label: "Java",
      full: "Java",
      eyebrow: "RUBRIQUE · JAVA",
      subtitle: "Évolutions du JDK, performances, frameworks et bonnes pratiques Java.",
    },
    "tech-lead": {
      label: "Ingénierie",
      full: "Ingénierie",
      eyebrow: "RUBRIQUE · INGÉNIERIE",
      subtitle: "Architecture logicielle, cloud, performance et fiabilité en production.",
    },
    finance: {
      label: "Finance",
      full: "Finance",
      eyebrow: "RUBRIQUE · MONDE FINANCIER",
      subtitle: "Marchés, macroéconomie et investissements tech décryptés sans jargon.",
    },
    culture: {
      label: "Sorties FR",
      full: "Sorties France",
      eyebrow: "RUBRIQUE · SORTIES EN FRANCE",
      subtitle: "Romans de fantasy & d'imaginaire, films, séries et animés à venir en France.",
    },
  };

  const RING_CIRCUMFERENCE = 2 * Math.PI * 16; // r = 16 -> ~100.53

  const state = {
    edition: null,
    archiveIndex: [],
    activeDate: null,
    activeTab: "une", // "une" | "all" | "ia" | "java" | "tech-lead" | "finance" | "culture" | "system"
    onlyUnread: false,
    onlyBookmarks: false,
    readSet: new Set(),
    bookmarkSet: new Set(),
    readerQueue: [],
    openArticleId: null,
    lastFocused: null,
  };

  const storage = {
    get(key) {
      try {
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    set(key, val) {
      try {
        localStorage.setItem(key, val);
      } catch {}
    },
    remove(key) {
      try {
        localStorage.removeItem(key);
      } catch {}
    },
  };

  function loadStoredSets() {
    try {
      const r = JSON.parse(storage.get("vision-read") || "[]");
      if (Array.isArray(r)) state.readSet = new Set(r);
    } catch {}
    try {
      const b = JSON.parse(storage.get("vision-bookmarks") || "[]");
      if (Array.isArray(b)) state.bookmarkSet = new Set(b);
    } catch {}
  }

  function saveStoredSets() {
    storage.set("vision-read", JSON.stringify([...state.readSet].slice(-400)));
    storage.set("vision-bookmarks", JSON.stringify([...state.bookmarkSet].slice(-200)));
  }

  let toastTimer = null;
  function showToast(message) {
    let el = document.getElementById("vision-toast");
    if (!el) {
      el = document.createElement("div");
      el.id = "vision-toast";
      el.className = "toast";
      el.setAttribute("role", "status");
      el.setAttribute("aria-live", "polite");
      document.body.append(el);
    }
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      el.hidden = true;
    }, 2500);
  }

  /* Safe inline italic renderer (*title* -> <em>title</em>) */
  function appendFormattedText(parent, text) {
    const str = String(text || "");
    const parts = str.split(/(\*[^*]+\*)/g);
    for (const part of parts) {
      if (part.startsWith("*") && part.endsWith("*") && part.length > 2) {
        const em = document.createElement("em");
        em.textContent = part.slice(1, -1);
        parent.append(em);
      } else if (part) {
        parent.append(document.createTextNode(part));
      }
    }
  }

  function cleanTakeaway(text) {
    const cleaned = String(text || "")
      .replace(/^Ce que ça change concrètement\s*:\s*/i, "")
      .replace(/^Pourquoi le mettre sur votre radar\s*:\s*/i, "")
      .trim();
    return cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : "";
  }

  function formatShortDate(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
    return new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short" }).format(d);
  }

  function formatNumber(n) {
    return new Intl.NumberFormat("fr-FR").format(Number(n || 0));
  }

  function formatCostCents(usd) {
    const val = Number(usd || 0);
    if (val < 0.001) return "< 0,001 $";
    return `${val.toFixed(4).replace(".", ",")} $`;
  }

  function impactClass(impact) {
    if (impact === "Fort") return "tag accent";
    if (impact === "Modéré") return "tag success";
    return "tag";
  }

  /* Modern Web Guidance: Top-layer dialog smooth exit helper */
  let supportsDisplayTransition;
  function canTransitionDisplay() {
    if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
    if (!window.CSS?.supports?.("transition-behavior", "allow-discrete") || !document.body) {
      return false;
    }
    const probe = document.createElement("div");
    probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
    document.body.appendChild(probe);
    getComputedStyle(probe).display;
    probe.style.display = "none";
    supportsDisplayTransition = getComputedStyle(probe).display === "block";
    probe.remove();
    return supportsDisplayTransition;
  }

  function supportsTopLayerExit() {
    return Boolean(window.CSS?.supports?.("overlay", "auto") && canTransitionDisplay());
  }

  async function closeTopLayer(dialog) {
    if (!dialog || !dialog.open) return;
    if (!supportsTopLayerExit()) {
      dialog.setAttribute("data-closing", "");
      const animations = dialog.getAnimations({ subtree: true });
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((a) => a.finished)),
          new Promise((r) => setTimeout(r, 400)),
        ]);
      }
      if (!dialog.hasAttribute("data-closing")) return;
      dialog.removeAttribute("data-closing");
    }
    dialog.close();
  }

  function enhanceDialog(dialog) {
    if (!dialog) return;
    // Animate Esc & light-dismiss cleanly on browsers lacking overlay exit
    dialog.addEventListener("cancel", (event) => {
      if (!supportsTopLayerExit()) {
        event.preventDefault();
        closeTopLayer(dialog);
      }
    });
    // Safari fallback for closedby="any"
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      dialog.addEventListener("click", (event) => {
        if (event.target !== dialog) return;
        const rect = dialog.getBoundingClientRect();
        const inside =
          rect.top <= event.clientY &&
          event.clientY <= rect.top + rect.height &&
          rect.left <= event.clientX &&
          event.clientX <= rect.left + rect.width;
        if (!inside) closeTopLayer(dialog);
      });
    }
  }

  /* Theme toggle (Modern Web Guidance two-state override semantics) */
  function initTheme() {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const meta = document.querySelector('meta[name="color-scheme"]');
    const btn = document.getElementById("theme-toggle");

    function getRenderedScheme() {
      const saved = storage.get("vision-theme");
      if (saved === "dark" || saved === "light") return saved;
      return media.matches ? "dark" : "light";
    }

    function applyTheme() {
      const saved = storage.get("vision-theme");
      const rendered = getRenderedScheme();
      document.documentElement.dataset.theme = rendered;
      if (meta) meta.content = saved === "dark" || saved === "light" ? saved : "light dark";
      if (btn) {
        btn.textContent = rendered === "dark" ? "☀" : "◐";
        btn.setAttribute(
          "aria-label",
          rendered === "dark" ? "Activer le thème clair" : "Activer le thème sombre"
        );
      }
    }

    applyTheme();
    media.addEventListener("change", () => {
      if (!storage.get("vision-theme")) applyTheme();
    });
    window.addEventListener("storage", (e) => {
      if (e.key === "vision-theme") applyTheme();
    });
    btn?.addEventListener("click", () => {
      const systemScheme = media.matches ? "dark" : "light";
      const target = getRenderedScheme() === "dark" ? "light" : "dark";
      if (target === systemScheme) storage.remove("vision-theme");
      else storage.set("vision-theme", target);
      applyTheme();
    });
  }

  /* Gliding Tab Pill */
  function positionNavGlider() {
    const nav = document.getElementById("nav");
    const glider = document.getElementById("nav-glider");
    if (!nav || !glider || window.innerWidth <= 900) return;

    const activeBtn = nav.querySelector('.nav-tab[aria-selected="true"]');
    if (!activeBtn) {
      glider.style.opacity = "0";
      return;
    }
    const navRect = nav.getBoundingClientRect();
    const btnRect = activeBtn.getBoundingClientRect();
    const x = btnRect.left - navRect.left;
    glider.style.width = `${btnRect.width}px`;
    glider.style.transform = `translate3d(${x}px, 0, 0)`;
    glider.style.opacity = "1";
  }

  /* Pointer Spotlight on Cards (delegated for zero memory overhead) */
  function initCardSpotlight() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    document.addEventListener(
      "pointermove",
      (e) => {
        const card = e.target.closest?.(".card");
        if (!card) return;
        const rect = card.getBoundingClientRect();
        card.style.setProperty("--mx", `${e.clientX - rect.left}px`);
        card.style.setProperty("--my", `${e.clientY - rect.top}px`);
      },
      { passive: true }
    );
  }

  /* Scroll Progress Rail */
  function initScrollRail() {
    const bar = document.getElementById("scroll-bar");
    if (!bar) return;
    let raf = false;
    const update = () => {
      raf = false;
      const doc = document.documentElement;
      const scrollable = Math.max(1, doc.scrollHeight - doc.clientHeight);
      bar.style.transform = `scaleX(${Math.min(1, Math.max(0, window.scrollY / scrollable))})`;
    };
    window.addEventListener(
      "scroll",
      () => {
        if (!raf) {
          raf = true;
          requestAnimationFrame(update);
        }
      },
      { passive: true }
    );
    update();
  }

  /* Mobile Nav Drawer */
  function initMobileNav() {
    const toggle = document.getElementById("menu-toggle");
    const nav = document.getElementById("nav");
    if (!toggle || !nav) return;

    toggle.addEventListener("click", () => {
      const open = nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", String(open));
    });
  }

  function closeMobileNav() {
    const toggle = document.getElementById("menu-toggle");
    const nav = document.getElementById("nav");
    if (nav?.classList.contains("open")) {
      nav.classList.remove("open");
      toggle?.setAttribute("aria-expanded", "false");
    }
  }

  /* Read & Bookmark State */
  function articleKey(article) {
    return `${state.edition?.date || "latest"}:${article.id}`;
  }

  function isRead(article) {
    return state.readSet.has(articleKey(article));
  }

  function isBookmarked(article) {
    return state.bookmarkSet.has(articleKey(article));
  }

  function toggleRead(article, forceValue) {
    const key = articleKey(article);
    const next = typeof forceValue === "boolean" ? forceValue : !state.readSet.has(key);
    if (next) state.readSet.add(key);
    else state.readSet.delete(key);
    saveStoredSets();
    updateProgress();
    renderStageContent();
    if (state.openArticleId === article.id) syncReaderButtons(article);
  }

  function toggleBookmark(article) {
    const key = articleKey(article);
    if (state.bookmarkSet.has(key)) {
      state.bookmarkSet.delete(key);
      showToast("Retiré des favoris.");
    } else {
      state.bookmarkSet.add(key);
      showToast("Ajouté aux favoris.");
    }
    saveStoredSets();
    updateBookmarkBadge();
    renderStageContent();
    if (state.openArticleId === article.id) syncReaderButtons(article);
  }

  async function copyArticleSummary(article) {
    const bullets = (article.tldr || []).map((t) => `- ${t}`).join("\n");
    const text = [
      `${article.title} (${article.source})`,
      "",
      bullets,
      "",
      article.analogy ? `Analogie : ${article.analogy}` : "",
      article.takeaway ? `À retenir : ${cleanTakeaway(article.takeaway)}` : "",
      `Source : ${article.source_url}`,
    ]
      .filter(Boolean)
      .join("\n");

    try {
      await navigator.clipboard.writeText(text);
      showToast("Résumé copié dans le presse-papiers.");
    } catch {
      showToast("Copie indisponible dans ce navigateur.");
    }
  }

  /* Curated "5 Essentiels" for À la une (1 top pick per category) */
  function getEssentials() {
    if (!state.edition) return [];
    const order = ["ia", "java", "tech-lead", "finance", "culture"];
    const picks = [];
    for (const cat of order) {
      const found = state.edition.articles.find((a) => a.category === cat);
      if (found) picks.push(found);
    }
    return picks;
  }

  /* Top 3 clickable Quick-Start items in Hero */
  function getQuickstartPicks() {
    if (!state.edition) return [];
    const picks = [];
    for (const cat of ["ia", "java", "tech-lead"]) {
      const found = state.edition.articles.find((a) => a.category === cat);
      if (found) picks.push(found);
    }
    return picks.slice(0, 3);
  }

  function updateProgress() {
    if (!state.edition) return;
    const total = state.edition.articles.length;
    const readCount = state.edition.articles.filter((a) => isRead(a)).length;
    const ratio = total ? readCount / total : 0;

    const label = document.getElementById("read-progress-label");
    if (label) label.textContent = `${readCount} / ${total} lus`;

    const ring = document.getElementById("progress-ring-fill");
    if (ring) {
      const offset = RING_CIRCUMFERENCE * (1 - ratio);
      ring.style.strokeDashoffset = String(offset);
    }
  }

  function updateBookmarkBadge() {
    if (!state.edition) return;
    const count = state.edition.articles.filter((a) => isBookmarked(a)).length;
    const el = document.getElementById("bookmark-count");
    if (el) el.textContent = String(count);
  }

  function updateCategoryCounts() {
    if (!state.edition) return;
    const articles = state.edition.articles;
    document.querySelectorAll("[data-count]").forEach((el) => {
      const cat = el.dataset.count;
      el.textContent = String(articles.filter((a) => a.category === cat).length);
    });
    const totalBtn = document.getElementById("total-count-btn");
    if (totalBtn) totalBtn.textContent = String(articles.length);
  }

  /* Micro Actions */
  function buildCardActions(article) {
    const wrap = document.createElement("div");
    wrap.className = "card-actions";

    const readBtn = document.createElement("button");
    readBtn.type = "button";
    readBtn.className = "micro-btn";
    const read = isRead(article);
    readBtn.setAttribute("aria-pressed", String(read));
    readBtn.setAttribute("aria-label", read ? "Marquer comme non lu" : "Marquer comme lu");
    readBtn.title = read ? "Lu" : "Marquer comme lu";
    readBtn.textContent = read ? "✓ Lu" : "✓";
    readBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleRead(article);
    });

    const bmBtn = document.createElement("button");
    bmBtn.type = "button";
    bmBtn.className = "micro-btn";
    const saved = isBookmarked(article);
    bmBtn.setAttribute("aria-pressed", String(saved));
    bmBtn.setAttribute("aria-label", saved ? "Retirer des favoris" : "Enregistrer en favori");
    bmBtn.title = saved ? "Favori enregistré" : "Ajouter aux favoris";
    bmBtn.textContent = saved ? "★" : "☆";
    bmBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleBookmark(article);
    });

    wrap.append(readBtn, bmBtn);
    return wrap;
  }

  /* Card Builders — Clean, Digestible, Scannable */
  function createSpotlightCard(article, queue) {
    const card = document.createElement("article");
    card.className = `card spotlight-card cascade${isRead(article) ? " is-read" : ""}`;
    card.style.setProperty("--i", "0");

    const mainCol = document.createElement("div");
    mainCol.style.display = "flex";
    mainCol.style.flexDirection = "column";
    mainCol.style.gap = "12px";

    const meta = document.createElement("div");
    meta.className = "card-meta";
    const left = document.createElement("div");
    left.className = "card-meta__left";

    const firstTag = document.createElement("span");
    firstTag.className = "tag accent";
    firstTag.textContent = `N°1 · ${CATEGORY_META[article.category]?.label || article.category}`;

    const src = document.createElement("span");
    src.textContent = `${article.source} · ${formatShortDate(article.published_at)}`;
    left.append(firstTag, src);

    const mins = document.createElement("span");
    mins.textContent = `${article.read_minutes || 2} min`;
    meta.append(left, mins);

    const h3 = document.createElement("h3");
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "card-trigger";
    trigger.textContent = article.title;
    trigger.addEventListener("click", () => openReader(article.id, trigger, queue));
    h3.append(trigger);

    const summary = document.createElement("p");
    summary.className = "card-summary";
    appendFormattedText(summary, article.summary);

    const foot = document.createElement("footer");
    foot.className = "card-footer";
    const cue = document.createElement("span");
    cue.className = "read-cue";
    cue.textContent = "Lire le décryptage →";
    foot.append(cue, buildCardActions(article));

    mainCol.append(meta, h3, summary, foot);

    const aside = document.createElement("div");
    aside.className = "spotlight-aside";
    if (article.analogy) {
      const an = document.createElement("div");
      an.className = "spotlight-analogy";
      const b = document.createElement("b");
      b.textContent = "En clair · L'analogie";
      an.append(b);
      appendFormattedText(an, article.analogy);
      aside.append(an);
    }

    card.append(mainCol, aside);
    return card;
  }

  function createCleanCard(article, index, queue, showCategoryBadge) {
    const card = document.createElement("article");
    card.className = `card cascade${isRead(article) ? " is-read" : ""}`;
    card.style.setProperty("--i", String(Math.min(index, 8)));

    const meta = document.createElement("div");
    meta.className = "card-meta";
    const left = document.createElement("div");
    left.className = "card-meta__left";

    if (showCategoryBadge) {
      const cTag = document.createElement("span");
      cTag.className = "tag accent";
      cTag.textContent = CATEGORY_META[article.category]?.label || article.category;
      left.append(cTag);
    }

    if (article.category === "culture") {
      const mTag = document.createElement("span");
      mTag.className = showCategoryBadge ? "tag" : "tag accent";
      mTag.textContent = article.media_type || "Sortie FR";
      left.append(mTag);

      if (
        !showCategoryBadge &&
        article.universe &&
        article.universe.toLowerCase() !== (article.media_type || "").toLowerCase()
      ) {
        const uTag = document.createElement("span");
        uTag.className = "tag";
        uTag.textContent = article.universe;
        left.append(uTag);
      }
    } else if (!showCategoryBadge) {
      const imp = document.createElement("span");
      imp.className = impactClass(article.impact);
      imp.textContent = article.impact;
      left.append(imp);
    }

    const src = document.createElement("span");
    src.textContent = article.source;
    left.append(src);

    if (article.category === "culture" && article.release_fr) {
      const rel = document.createElement("span");
      rel.className = "release-pill";
      rel.textContent = article.release_fr;
      meta.append(left, rel);
    } else {
      const mins = document.createElement("span");
      mins.textContent = `${article.read_minutes || 2} min`;
      meta.append(left, mins);
    }

    const h3 = document.createElement("h3");
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "card-trigger";
    trigger.textContent = article.title;
    trigger.addEventListener("click", () => openReader(article.id, trigger, queue));
    h3.append(trigger);

    const summary = document.createElement("p");
    summary.className = "card-summary";
    appendFormattedText(summary, article.summary);

    const foot = document.createElement("footer");
    foot.className = "card-footer";
    const cue = document.createElement("span");
    cue.className = "read-cue";
    cue.textContent = "Décrypter →";
    foot.append(cue, buildCardActions(article));

    card.append(meta, h3, summary, foot);
    return card;
  }

  function createJavaRow(article, index, queue) {
    const card = document.createElement("article");
    card.className = `card java-row cascade${isRead(article) ? " is-read" : ""}`;
    card.style.setProperty("--i", String(Math.min(index, 6)));

    const rail = document.createElement("div");
    rail.className = "java-row__rail";

    const idx = document.createElement("span");
    idx.className = "java-row__index";
    idx.textContent = `JAVA / 0${index + 1}`;

    const imp = document.createElement("span");
    imp.className = impactClass(article.impact);
    imp.textContent = article.impact;

    const src = document.createElement("small");
    src.className = "mono";
    src.textContent = `${article.source} · ${formatShortDate(article.published_at)}`;

    rail.append(idx, imp, src);

    const main = document.createElement("div");
    main.className = "java-row__main";

    const h3 = document.createElement("h3");
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "card-trigger";
    trigger.textContent = article.title;
    trigger.addEventListener("click", () => openReader(article.id, trigger, queue));
    h3.append(trigger);

    const summary = document.createElement("p");
    summary.className = "card-summary";
    appendFormattedText(summary, article.summary);

    const foot = document.createElement("footer");
    foot.className = "card-footer";
    const cue = document.createElement("span");
    cue.className = "read-cue";
    cue.textContent = `Lire (${article.read_minutes || 2} min) →`;
    foot.append(cue, buildCardActions(article));

    main.append(h3, summary, foot);
    card.append(rail, main);
    return card;
  }

  function createExploreStrip() {
    const wrap = document.createElement("div");
    wrap.className = "explore-strip";

    const head = document.createElement("div");
    head.className = "explore-strip__head";
    const h3 = document.createElement("h3");
    h3.textContent = "Aller plus loin par rubrique";
    const allBtn = document.createElement("button");
    allBtn.type = "button";
    allBtn.className = "btn small ghost";
    allBtn.textContent = `Voir les ${state.edition.articles.length} articles →`;
    allBtn.addEventListener("click", () => switchTab("all"));
    head.append(h3, allBtn);

    const grid = document.createElement("div");
    grid.className = "explore-tiles";

    ["ia", "java", "tech-lead", "finance", "culture"].forEach((cat, idx) => {
      const count = state.edition.articles.filter((a) => a.category === cat).length;
      const tile = document.createElement("button");
      tile.type = "button";
      tile.className = "explore-tile cascade";
      tile.style.setProperty("--i", String(idx));

      const label = document.createElement("span");
      label.className = "explore-tile__label";
      label.textContent = CATEGORY_META[cat].label;

      const meta = document.createElement("span");
      meta.className = "explore-tile__meta";
      meta.textContent = `${count} synthèses →`;

      tile.append(label, meta);
      tile.addEventListener("click", () => switchTab(cat));
      grid.append(tile);
    });

    wrap.append(head, grid);
    return wrap;
  }

  /* Render Active Stage View */
  function renderStageContent() {
    if (!state.edition) return;
    const hero = document.getElementById("hero-section");
    const stageEyebrow = document.getElementById("stage-eyebrow");
    const stageTitle = document.getElementById("stage-title");
    const stageSubtitle = document.getElementById("stage-subtitle");
    const stageTools = document.getElementById("stage-tools");
    const stageBody = document.getElementById("stage-body");
    const systemView = document.getElementById("system-view");
    const resetBtn = document.getElementById("reset-filters");

    const isFiltered = state.onlyUnread || state.onlyBookmarks;
    if (resetBtn) resetBtn.hidden = !isFiltered;

    // Show Hero only on "À la une"
    if (hero) hero.hidden = state.activeTab !== "une";

    stageBody.replaceChildren();

    if (state.activeTab === "system") {
      stageEyebrow.textContent = "TRANSPARENCE & ARCHIVES";
      stageTitle.textContent = "Pipeline agentique & éditions précédentes";
      stageSubtitle.textContent =
        "Architecture quotidienne 100 % statique sur GitHub Actions + Gemini et accès direct aux jours précédents.";
      stageTools.hidden = true;
      stageBody.hidden = true;
      systemView.hidden = false;
      return;
    }

    systemView.hidden = true;
    stageBody.hidden = false;
    stageTools.hidden = false;

    const filterList = (items) =>
      items.filter((a) => {
        if (state.onlyUnread && isRead(a)) return false;
        if (state.onlyBookmarks && !isBookmarked(a)) return false;
        return true;
      });

    let items = [];
    if (state.activeTab === "une") {
      stageEyebrow.textContent = "SÉLECTION DU MATIN";
      stageTitle.textContent = "5 essentiels pour tout comprendre";
      stageSubtitle.textContent =
        "Une synthèse clé par domaine. Cliquez sur une carte pour ouvrir le décryptage complet et son analogie.";
      items = filterList(getEssentials());
    } else if (state.activeTab === "all") {
      stageEyebrow.textContent = "ÉDITION COMPLÈTE";
      stageTitle.textContent = `Toutes les synthèses (${state.edition.articles.length})`;
      stageSubtitle.textContent = "L'ensemble des rubriques du jour réunies dans une vue épurée.";
      items = filterList(state.edition.articles);
    } else {
      const meta = CATEGORY_META[state.activeTab];
      stageEyebrow.textContent = meta.eyebrow;
      stageTitle.textContent = meta.full;
      stageSubtitle.textContent = meta.subtitle;
      items = filterList(state.edition.articles.filter((a) => a.category === state.activeTab));
    }

    if (!items.length) {
      const empty = document.createElement("div");
      empty.className = "empty-state cascade";
      const h3 = document.createElement("h3");
      h3.textContent = "Aucun article à afficher ici";
      const p = document.createElement("p");
      p.textContent = isFiltered
        ? "Tous les articles de cette vue sont déjà lus, ou aucun favori n'y est enregistré."
        : "Aucun contenu disponible dans cette rubrique pour cette édition.";
      empty.append(h3, p);
      if (isFiltered) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "btn primary";
        btn.textContent = "Réinitialiser les filtres";
        btn.addEventListener("click", resetFilters);
        empty.append(btn);
      }
      stageBody.append(empty);
      return;
    }

    if (state.activeTab === "une") {
      stageBody.append(createSpotlightCard(items[0], items));
      if (items.length > 1) {
        const grid = document.createElement("div");
        grid.className = "grid-two";
        items.slice(1).forEach((art, idx) => {
          grid.append(createCleanCard(art, idx + 1, items, true));
        });
        stageBody.append(grid);
      }
      stageBody.append(createExploreStrip());
      return;
    }

    if (state.activeTab === "java") {
      const list = document.createElement("div");
      list.className = "java-list";
      items.forEach((art, idx) => list.append(createJavaRow(art, idx, items)));
      stageBody.append(list);
      return;
    }

    const grid = document.createElement("div");
    grid.className =
      state.activeTab === "culture" || items.length === 2 ? "grid-two" : "grid-three";
    const showCat = state.activeTab === "all";
    items.forEach((art, idx) => grid.append(createCleanCard(art, idx, items, showCat)));
    stageBody.append(grid);
  }

  /* Switch Tab with Native View Transitions API */
  function switchTab(tabKey, { scrollToTop = true } = {}) {
    state.activeTab = tabKey;
    closeMobileNav();

    const update = () => {
      document.querySelectorAll(".nav-tab[data-tab]").forEach((btn) => {
        btn.setAttribute("aria-selected", String(btn.dataset.tab === tabKey));
      });
      positionNavGlider();
      renderStageContent();
    };

    if (
      document.startViewTransition &&
      !matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      const vt = document.startViewTransition(update);
      vt.finished.finally(() => {
        if (scrollToTop && tabKey !== "une") {
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      });
    } else {
      update();
      if (scrollToTop && tabKey !== "une") {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    }
  }

  function resetFilters() {
    state.onlyUnread = false;
    state.onlyBookmarks = false;
    document.getElementById("toggle-unread")?.setAttribute("aria-pressed", "false");
    document.getElementById("toggle-bookmarks")?.setAttribute("aria-pressed", "false");
    renderStageContent();
  }

  /* Populate Hero, Quickstart Deck & System Telemetry */
  function renderEdition(edition) {
    state.edition = edition;
    state.activeDate = edition.date;

    const num = String(edition.edition_number || 1).padStart(3, "0");
    document.getElementById("edition-eyebrow").textContent =
      `ÉDITION N°${num} · ${(edition.date_label || edition.date).toUpperCase()}`;
    document.getElementById("brief-date-code").textContent = edition.date;
    document.getElementById("hero-headline").textContent = edition.headline;
    document.getElementById("hero-lead").textContent = edition.lead;
    document.title = `Vision · Édition n°${num} (${edition.date_label || edition.date})`;

    const stats = edition.pipeline_stats || {};
    const sub = document.getElementById("hero-meta-sub");
    if (sub) {
      sub.textContent = `${formatNumber(stats.raw_items_scanned || 0)} sources filtrées · ~${edition.total_read_minutes || 6} min`;
    }

    // Clickable Top 3 Quickstart Deck
    const qsList = document.getElementById("quickstart-list");
    qsList.replaceChildren();
    const qsPicks = getQuickstartPicks();
    qsPicks.forEach((art, idx) => {
      const li = document.createElement("li");
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "quickstart-btn";

      const numEl = document.createElement("span");
      numEl.className = "quickstart-num";
      numEl.textContent = `0${idx + 1}`;

      const content = document.createElement("span");
      content.className = "quickstart-content";

      const cat = document.createElement("span");
      cat.className = "quickstart-cat";
      cat.textContent = `${CATEGORY_META[art.category]?.label || art.category} · ${art.read_minutes || 2} min`;

      const title = document.createElement("span");
      title.className = "quickstart-title";
      title.textContent = art.title;

      content.append(cat, title);

      const arrow = document.createElement("span");
      arrow.className = "quickstart-arrow";
      arrow.setAttribute("aria-hidden", "true");
      arrow.textContent = "→";

      btn.append(numEl, content, arrow);
      btn.addEventListener("click", () => openReader(art.id, btn, getEssentials()));
      li.append(btn);
      qsList.append(li);
    });

    // Pipeline Telemetry Table
    const tbody = document.getElementById("pipeline-table-body");
    tbody.replaceChildren();
    const addRow = (name, model, tokensText, costText, strong) => {
      const tr = document.createElement("tr");
      [name, model, tokensText, costText].forEach((val, i) => {
        const td = document.createElement("td");
        if (i >= 2) td.className = "num";
        if (strong) {
          const b = document.createElement("strong");
          b.textContent = val;
          td.append(b);
        } else if (i === 1) {
          const code = document.createElement("code");
          code.textContent = val;
          td.append(code);
        } else {
          td.textContent = val;
        }
        tr.append(td);
      });
      tbody.append(tr);
    };

    addRow(
      `0 · Collecte & Enrichissement (${stats.feeds_ok || 0}/${stats.feeds_total || 0} flux)`,
      "Python stdlib",
      "0",
      "0,0000 $",
      false
    );
    (stats.stages || []).forEach((s) => {
      addRow(
        s.stage,
        s.model,
        formatNumber(s.total_tokens),
        formatCostCents(s.estimated_cost_usd),
        false
      );
    });
    addRow(
      "Total édition",
      `${stats.raw_items_scanned || 0} → ${edition.articles.length} retenus`,
      formatNumber(stats.total_tokens || 0),
      formatCostCents(stats.estimated_cost_usd || 0),
      true
    );

    const caption = document.getElementById("pipeline-caption");
    if (caption) {
      caption.textContent = `Dernière exécution : ${stats.feeds_ok || 0}/${stats.feeds_total || 0} flux collectés (${formatNumber(stats.raw_items_scanned || 0)} items bruts → ${edition.articles.length} synthèses) pour ${formatNumber(stats.total_tokens || 0)} tokens (${formatCostCents(stats.estimated_cost_usd || 0)}).`;
    }

    updateCategoryCounts();
    updateBookmarkBadge();
    updateProgress();
    renderArchives();
    renderStageContent();
    requestAnimationFrame(positionNavGlider);
  }

  function renderArchives() {
    const selectWrap = document.getElementById("edition-switcher-wrap");
    const select = document.getElementById("edition-select");
    const list = document.getElementById("archive-list");

    if (!state.archiveIndex.length) {
      if (selectWrap) selectWrap.hidden = true;
      return;
    }

    if (selectWrap && select) {
      selectWrap.hidden = state.archiveIndex.length < 2;
      select.replaceChildren();
      state.archiveIndex.forEach((ed) => {
        const opt = document.createElement("option");
        opt.value = ed.date;
        opt.textContent = `N°${String(ed.edition_number).padStart(3, "0")} · ${ed.date}`;
        opt.selected = ed.date === state.activeDate;
        select.append(opt);
      });
    }

    if (list) {
      list.replaceChildren();
      state.archiveIndex.slice(0, 14).forEach((ed) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "archive-item";
        btn.setAttribute("aria-current", String(ed.date === state.activeDate));

        const left = document.createElement("span");
        const title = document.createElement("span");
        title.className = "archive-item__title";
        title.textContent = ed.headline;
        const meta = document.createElement("span");
        meta.className = "archive-item__meta";
        meta.textContent = `N°${String(ed.edition_number).padStart(3, "0")} · ${ed.date_label} · ${ed.article_count} articles`;
        left.append(title, meta);

        const tag = document.createElement("span");
        tag.className = ed.date === state.activeDate ? "tag accent" : "tag";
        tag.textContent = ed.date === state.activeDate ? "Affichée" : "Charger";
        btn.append(left, tag);

        btn.addEventListener("click", () => {
          if (ed.date !== state.activeDate) {
            loadEditionByFile(ed.file);
            switchTab("une");
          }
        });
        list.append(btn);
      });
    }
  }

  /* Article Reader Modal */
  const readerDialog = document.getElementById("reader-dialog");

  function syncReaderButtons(article) {
    const readBtn = document.getElementById("reader-mark-read");
    const bmBtn = document.getElementById("reader-bookmark");
    const read = isRead(article);
    const saved = isBookmarked(article);

    readBtn.setAttribute("aria-pressed", String(read));
    readBtn.textContent = read ? "✓ Lu" : "✓ Marquer lu";

    bmBtn.setAttribute("aria-pressed", String(saved));
    bmBtn.textContent = saved ? "★ Favori" : "☆ Favori";
  }

  function populateReader(article, direction) {
    state.openArticleId = article.id;

    const body = document.getElementById("reader-body");
    body.classList.remove("anim-next", "anim-prev");
    if (direction) {
      void body.offsetWidth;
      body.classList.add(direction > 0 ? "anim-next" : "anim-prev");
    }

    document.getElementById("reader-cat").textContent =
      CATEGORY_META[article.category]?.full || article.category;

    const queue = state.readerQueue.length ? state.readerQueue : state.edition.articles;
    const idx = queue.findIndex((a) => a.id === article.id);
    const stepEl = document.getElementById("reader-step-counter");
    const progBar = document.getElementById("reader-progress-bar");
    if (idx !== -1) {
      stepEl.textContent = `${idx + 1} / ${queue.length}`;
      progBar.style.width = `${Math.round(((idx + 1) / queue.length) * 100)}%`;
    }

    const rel = document.getElementById("reader-release");
    if (article.category === "culture" && article.release_fr) {
      rel.textContent = `${article.media_type || "Sortie"} · ${article.release_fr}`;
      rel.hidden = false;
    } else {
      rel.hidden = true;
    }

    document.getElementById("reader-source-link").href = article.source_url || "#";
    document.getElementById("reader-title").textContent = article.title;

    document.getElementById("reader-meta").textContent = [
      article.source,
      formatShortDate(article.published_at),
      `~${article.read_minutes || 2} min de lecture`,
      article.impact ? `Impact : ${article.impact}` : "",
    ]
      .filter(Boolean)
      .join(" · ");

    const tldr = document.getElementById("reader-tldr");
    tldr.replaceChildren();
    (article.tldr || []).forEach((pt) => {
      const li = document.createElement("li");
      appendFormattedText(li, pt);
      tldr.append(li);
    });

    const prose = document.getElementById("reader-explanation");
    prose.replaceChildren();
    String(article.explanation || "")
      .split(/\n{2,}/)
      .filter(Boolean)
      .forEach((para) => {
        const p = document.createElement("p");
        appendFormattedText(p, para.trim());
        prose.append(p);
      });

    const anBox = document.getElementById("reader-analogy-box");
    const anLabel = document.getElementById("reader-analogy-label");
    const anText = document.getElementById("reader-analogy");
    anText.replaceChildren();
    if (article.analogy) {
      anBox.hidden = false;
      anLabel.textContent =
        article.category === "culture" ? "Repère · Si vous aimez…" : "L'analogie";
      appendFormattedText(anText, article.analogy);
    } else {
      anBox.hidden = true;
    }

    const tkBox = document.getElementById("reader-takeaway-box");
    const tkLabel = document.getElementById("reader-takeaway-label");
    const tkText = document.getElementById("reader-takeaway");
    tkText.replaceChildren();
    const cleanTk = cleanTakeaway(article.takeaway);
    if (cleanTk) {
      tkBox.hidden = false;
      tkLabel.textContent =
        article.category === "culture" ? "Pourquoi le surveiller" : "À retenir";
      appendFormattedText(tkText, cleanTk);
    } else {
      tkBox.hidden = true;
    }

    syncReaderButtons(article);

    document.getElementById("reader-prev").disabled = idx <= 0;
    document.getElementById("reader-next").disabled = idx === -1 || idx >= queue.length - 1;
    readerDialog.scrollTop = 0;
  }

  function openReader(articleId, triggerEl, customQueue) {
    if (!state.edition) return;
    const article = state.edition.articles.find((a) => a.id === articleId);
    if (!article) return;

    state.lastFocused = triggerEl || document.activeElement;
    state.readerQueue = customQueue?.length ? customQueue : state.edition.articles;
    populateReader(article, 0);

    if (!readerDialog.open) readerDialog.showModal();
    if (!isRead(article)) toggleRead(article, true);
  }

  function stepReader(delta) {
    const queue = state.readerQueue.length ? state.readerQueue : state.edition?.articles || [];
    const idx = queue.findIndex((a) => a.id === state.openArticleId);
    const next = queue[idx + delta];
    if (next) {
      populateReader(next, delta);
      if (!isRead(next)) toggleRead(next, true);
    }
  }

  function initReader() {
    enhanceDialog(readerDialog);

    document
      .getElementById("reader-close")
      ?.addEventListener("click", () => closeTopLayer(readerDialog));
    document.getElementById("reader-prev")?.addEventListener("click", () => stepReader(-1));
    document.getElementById("reader-next")?.addEventListener("click", () => stepReader(1));

    document.getElementById("reader-mark-read")?.addEventListener("click", () => {
      const art = state.edition?.articles.find((a) => a.id === state.openArticleId);
      if (art) toggleRead(art);
    });

    document.getElementById("reader-bookmark")?.addEventListener("click", () => {
      const art = state.edition?.articles.find((a) => a.id === state.openArticleId);
      if (art) toggleBookmark(art);
    });

    document.getElementById("reader-copy")?.addEventListener("click", () => {
      const art = state.edition?.articles.find((a) => a.id === state.openArticleId);
      if (art) copyArticleSummary(art);
    });

    readerDialog.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") {
        e.preventDefault();
        stepReader(-1);
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        stepReader(1);
      }
    });

    readerDialog.addEventListener("close", () => {
      state.openArticleId = null;
      if (state.lastFocused && typeof state.lastFocused.focus === "function") {
        state.lastFocused.focus();
      }
    });
  }

  /* Search Command Dialog */
  function initSearch() {
    const dialog = document.getElementById("search-dialog");
    const input = document.getElementById("search-input");
    const results = document.getElementById("search-results");
    const openBtn = document.getElementById("open-search");
    const closeBtn = document.getElementById("search-close");
    let returnFocus = null;

    enhanceDialog(dialog);

    function renderResults(query) {
      results.replaceChildren();
      if (!state.edition) return;
      const q = query.trim().toLowerCase();
      const matches = state.edition.articles.filter((a) => {
        if (!q) return true;
        const hay = [
          a.title,
          a.summary,
          a.analogy,
          a.source,
          a.universe,
          a.media_type,
          a.release_fr,
          ...(a.tags || []),
          CATEGORY_META[a.category]?.full,
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(q);
      });

      if (!matches.length) {
        const li = document.createElement("li");
        li.className = "muted";
        li.style.padding = "12px";
        li.textContent = "Aucun résultat dans cette édition.";
        results.append(li);
        return;
      }

      matches.slice(0, 10).forEach((art) => {
        const li = document.createElement("li");
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "search-result-btn";

        const strong = document.createElement("strong");
        strong.textContent = art.title;
        const small = document.createElement("small");
        small.textContent = `${CATEGORY_META[art.category]?.label || art.category} · ${art.source}${art.release_fr ? ` · ${art.release_fr}` : ""}`;

        btn.append(strong, small);
        btn.addEventListener("click", () => {
          closeTopLayer(dialog);
          openReader(art.id, openBtn, state.edition.articles);
        });
        li.append(btn);
        results.append(li);
      });
    }

    function openSearch() {
      returnFocus = document.activeElement;
      input.value = "";
      renderResults("");
      dialog.showModal();
      input.focus();
    }

    openBtn?.addEventListener("click", openSearch);
    closeBtn?.addEventListener("click", () => closeTopLayer(dialog));
    input?.addEventListener("input", () => renderResults(input.value));
    input?.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        closeTopLayer(dialog);
      }
    });
    dialog?.addEventListener("close", () => {
      if (returnFocus && typeof returnFocus.focus === "function") returnFocus.focus();
    });

    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (dialog.open) closeTopLayer(dialog);
        else openSearch();
      } else if (
        e.key === "/" &&
        !dialog.open &&
        !readerDialog.open &&
        !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")
      ) {
        e.preventDefault();
        openSearch();
      }
    });
  }

  /* Bind Navigation & Actions */
  function initControls() {
    document.getElementById("nav")?.addEventListener("click", (e) => {
      const tab = e.target.closest(".nav-tab[data-tab]");
      if (tab) switchTab(tab.dataset.tab);
    });

    document.getElementById("brand-home")?.addEventListener("click", () => {
      switchTab("une");
      window.scrollTo({ top: 0, behavior: "smooth" });
    });

    document.getElementById("footer-system-btn")?.addEventListener("click", () => {
      switchTab("system");
    });

    document.getElementById("start-briefing-btn")?.addEventListener("click", (e) => {
      const essentials = getEssentials();
      const first = essentials.find((a) => !isRead(a)) || essentials[0];
      if (first) openReader(first.id, e.currentTarget, essentials);
    });

    document.getElementById("view-all-btn")?.addEventListener("click", () => {
      switchTab("all");
    });

    const unreadBtn = document.getElementById("toggle-unread");
    const bmBtn = document.getElementById("toggle-bookmarks");

    unreadBtn?.addEventListener("click", () => {
      state.onlyUnread = !state.onlyUnread;
      unreadBtn.setAttribute("aria-pressed", String(state.onlyUnread));
      renderStageContent();
    });

    bmBtn?.addEventListener("click", () => {
      state.onlyBookmarks = !state.onlyBookmarks;
      bmBtn.setAttribute("aria-pressed", String(state.onlyBookmarks));
      renderStageContent();
    });

    document.getElementById("reset-filters")?.addEventListener("click", resetFilters);

    document.getElementById("edition-select")?.addEventListener("change", (e) => {
      const found = state.archiveIndex.find((ed) => ed.date === e.target.value);
      if (found) loadEditionByFile(found.file);
    });

    window.addEventListener("resize", () => requestAnimationFrame(positionNavGlider), {
      passive: true,
    });
  }

  /* Data Loading */
  async function loadEditionByFile(filePath) {
    const errBox = document.getElementById("global-error");
    try {
      const resp = await fetch(`${filePath}?v=${Date.now()}`);
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const edition = await resp.json();
      if (errBox) errBox.hidden = true;
      renderEdition(edition);
    } catch (err) {
      if (errBox) {
        errBox.hidden = false;
        document.getElementById("global-error-msg").textContent =
          `Impossible de charger ${filePath} (${err.message}).`;
      }
    }
  }

  async function bootstrap() {
    loadStoredSets();
    initTheme();
    initMobileNav();
    initScrollRail();
    initCardSpotlight();
    initReader();
    initSearch();
    initControls();

    document.getElementById("retry-load")?.addEventListener("click", () => {
      loadEditionByFile("data/latest.json");
    });

    try {
      const [latestResp, indexResp] = await Promise.all([
        fetch(`data/latest.json?v=${Date.now()}`),
        fetch(`data/index.json?v=${Date.now()}`).catch(() => null),
      ]);
      if (!latestResp.ok) throw new Error(`HTTP ${latestResp.status}`);
      const latest = await latestResp.json();
      if (indexResp && indexResp.ok) {
        const idx = await indexResp.json();
        state.archiveIndex = Array.isArray(idx.editions) ? idx.editions : [];
      }
      renderEdition(latest);
    } catch (err) {
      const errBox = document.getElementById("global-error");
      if (errBox) {
        errBox.hidden = false;
        document.getElementById("global-error-msg").textContent =
          `Erreur lors du chargement des données statiques (${err.message}).`;
      }
    }
  }

  window.__vision = { state, openReader, loadEditionByFile, closeTopLayer, CATEGORY_META };
  bootstrap();
})();
