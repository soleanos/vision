/* Vision — Interactive Static Editorial App (Zero dependencies, ADS 1.0) */
(() => {
  "use strict";

  const CATEGORY_META = {
    ia: { label: "IA", full: "Intelligence Artificielle" },
    java: { label: "Java", full: "Écosystème Java" },
    "tech-lead": { label: "Tech Lead", full: "Radar Tech Lead" },
    finance: { label: "Finance", full: "Monde Financier" },
    culture: { label: "Sorties FR", full: "Sorties France" },
  };

  const state = {
    edition: null,
    archiveIndex: [],
    activeDate: null,
    filterCat: "all",
    onlyUnread: false,
    onlyBookmarks: false,
    readSet: new Set(),
    bookmarkSet: new Set(),
    visibleArticles: [],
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

  /* Toast notifications */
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
    }, 2600);
  }

  /* Safe inline italic renderer (*title* -> <em>title</em>) without raw innerHTML */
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
    return new Intl.DateTimeFormat("fr-FR", {
      day: "numeric",
      month: "short",
    }).format(d);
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

  /* Theme toggle following Modern Web Guidance two-state override semantics */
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
      if (target === systemScheme) {
        storage.remove("vision-theme");
      } else {
        storage.set("vision-theme", target);
      }
      applyTheme();
    });
  }

  /* Mobile nav drawer */
  function initMobileNav() {
    const toggle = document.getElementById("menu-toggle");
    const nav = document.getElementById("nav");
    if (!toggle || !nav) return;

    toggle.addEventListener("click", () => {
      const open = nav.classList.toggle("open");
      toggle.setAttribute("aria-expanded", String(open));
    });

    nav.addEventListener("click", (e) => {
      if (e.target.closest("a")) {
        nav.classList.remove("open");
        toggle.setAttribute("aria-expanded", "false");
      }
    });
  }

  /* Scroll progress hairline */
  function initScrollRail() {
    const bar = document.getElementById("scroll-bar");
    if (!bar) return;
    let raf = false;
    const update = () => {
      raf = false;
      const doc = document.documentElement;
      const scrollable = Math.max(1, doc.scrollHeight - doc.clientHeight);
      const ratio = Math.min(1, Math.max(0, window.scrollY / scrollable));
      bar.style.transform = `scaleX(${ratio})`;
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

  /* Reveal Observer (ADS motion) */
  let revealObserver = null;
  function observeReveals() {
    const els = document.querySelectorAll(".reveal:not(.visible)");
    if (
      !("IntersectionObserver" in window) ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      els.forEach((el) => el.classList.add("visible"));
      return;
    }
    if (!revealObserver) {
      document.documentElement.classList.add("reveal-ready");
      revealObserver = new IntersectionObserver(
        (entries) => {
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              entry.target.classList.add("visible");
              revealObserver.unobserve(entry.target);
            }
          });
        },
        { threshold: 0.06 }
      );
    }
    els.forEach((el) => revealObserver.observe(el));
  }

  /* Light-dismiss fallback for browsers without native dialog closedby="any" */
  function attachDialogFallback(dialog) {
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
    dialog.addEventListener("click", (event) => {
      if (event.target !== dialog) return;
      const rect = dialog.getBoundingClientRect();
      const inside =
        rect.top <= event.clientY &&
        event.clientY <= rect.top + rect.height &&
        rect.left <= event.clientX &&
        event.clientX <= rect.left + rect.width;
      if (!inside) dialog.close();
    });
  }

  /* Article key used for localStorage persistence */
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
    renderArticles();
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
    renderArticles();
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

  /* Update Hero & Reading Progress */
  function updateProgress() {
    if (!state.edition) return;
    const total = state.edition.articles.length;
    const readCount = state.edition.articles.filter((a) => isRead(a)).length;
    const pct = total ? Math.round((readCount / total) * 100) : 0;

    const label = document.getElementById("read-progress-label");
    const fill = document.getElementById("read-progress-fill");
    const bar = document.getElementById("read-progressbar");
    if (label) label.textContent = `${readCount} / ${total} lus (${pct} %)`;
    if (fill) fill.style.width = `${pct}%`;
    if (bar) bar.setAttribute("aria-valuenow", String(pct));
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
      const n = cat === "all" ? articles.length : articles.filter((a) => a.category === cat).length;
      el.textContent = String(n);
    });
  }

  /* Build micro action buttons (read + bookmark) */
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

  function buildTagsList(tags) {
    const box = document.createElement("div");
    box.className = "card-tags";
    (tags || []).slice(0, 3).forEach((t) => {
      const span = document.createElement("span");
      span.className = "tag";
      span.textContent = t;
      box.append(span);
    });
    return box;
  }

  /* Card Factory — Distinct editorial layouts per section */
  function createIALeadCard(article) {
    const card = document.createElement("article");
    card.className = `card card--lead reveal${isRead(article) ? " is-read" : ""}`;

    const mainCol = document.createElement("div");
    mainCol.style.display = "flex";
    mainCol.style.flexDirection = "column";
    mainCol.style.gap = "12px";

    const meta = document.createElement("div");
    meta.className = "card-meta";
    const left = document.createElement("div");
    left.className = "card-meta__left";
    const badge = document.createElement("span");
    badge.className = impactClass(article.impact);
    badge.textContent = `À la une IA · ${article.impact}`;
    const src = document.createElement("span");
    src.textContent = `${article.source} · ${formatShortDate(article.published_at)}`;
    left.append(badge, src);

    const mins = document.createElement("span");
    mins.textContent = `${article.read_minutes || 2} min`;
    meta.append(left, mins);

    const h3 = document.createElement("h3");
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "card-trigger";
    trigger.textContent = article.title;
    trigger.addEventListener("click", () => openReader(article.id, trigger));
    h3.append(trigger);

    const summary = document.createElement("p");
    summary.className = "card-summary";
    appendFormattedText(summary, article.summary);

    const foot = document.createElement("footer");
    foot.className = "card-footer";
    foot.append(buildTagsList(article.tags), buildCardActions(article));

    mainCol.append(meta, h3, summary, foot);

    const aside = document.createElement("div");
    aside.className = "card--lead__aside";

    if (article.tldr?.length) {
      const ul = document.createElement("ul");
      ul.className = "tldr-mini";
      article.tldr.slice(0, 3).forEach((pt) => {
        const li = document.createElement("li");
        appendFormattedText(li, pt);
        ul.append(li);
      });
      aside.append(ul);
    }

    if (article.analogy) {
      const an = document.createElement("div");
      an.className = "card-analogy";
      const b = document.createElement("b");
      b.textContent = "L'analogie Tech Lead";
      an.append(b);
      appendFormattedText(an, article.analogy);
      aside.append(an);
    }

    card.append(mainCol, aside);
    return card;
  }

  function createStandardCard(article, variant) {
    const card = document.createElement("article");
    const extraClass = variant === "finance" ? " card--finance" : "";
    card.className = `card${extraClass} reveal${isRead(article) ? " is-read" : ""}`;

    const meta = document.createElement("div");
    meta.className = "card-meta";
    const left = document.createElement("div");
    left.className = "card-meta__left";

    const impact = document.createElement("span");
    impact.className = impactClass(article.impact);
    impact.textContent = article.impact;

    const src = document.createElement("span");
    src.textContent = `${article.source} · ${formatShortDate(article.published_at)}`;
    left.append(impact, src);

    const mins = document.createElement("span");
    mins.textContent = `${article.read_minutes || 2} min`;
    meta.append(left, mins);

    const h3 = document.createElement("h3");
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "card-trigger";
    trigger.textContent = article.title;
    trigger.addEventListener("click", () => openReader(article.id, trigger));
    h3.append(trigger);

    const summary = document.createElement("p");
    summary.className = "card-summary";
    appendFormattedText(summary, article.summary);

    card.append(meta, h3, summary);

    if (variant === "finance" && article.takeaway) {
      const strip = document.createElement("div");
      strip.className = "takeaway-strip";
      const b = document.createElement("b");
      b.textContent = "Impact concret";
      strip.append(b);
      appendFormattedText(strip, cleanTakeaway(article.takeaway));
      card.append(strip);
    } else if (article.analogy) {
      const an = document.createElement("div");
      an.className = "card-analogy";
      const b = document.createElement("b");
      b.textContent = "En clair · Analogie";
      an.append(b);
      appendFormattedText(an, article.analogy);
      card.append(an);
    }

    const foot = document.createElement("footer");
    foot.className = "card-footer";
    foot.append(buildTagsList(article.tags), buildCardActions(article));
    card.append(foot);

    return card;
  }

  function createJavaRow(article, index) {
    const card = document.createElement("article");
    card.className = `card java-row reveal${isRead(article) ? " is-read" : ""}`;

    const rail = document.createElement("div");
    rail.className = "java-row__rail";

    const idx = document.createElement("span");
    idx.className = "java-row__index";
    idx.textContent = `JVM / 0${index + 1}`;

    const impact = document.createElement("span");
    impact.className = impactClass(article.impact);
    impact.textContent = article.impact;

    const src = document.createElement("small");
    src.className = "mono";
    src.textContent = `${article.source} · ${formatShortDate(article.published_at)}`;

    rail.append(idx, impact, src, buildTagsList(article.tags));

    const main = document.createElement("div");
    main.className = "java-row__main";

    const h3 = document.createElement("h3");
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "card-trigger";
    trigger.textContent = article.title;
    trigger.addEventListener("click", () => openReader(article.id, trigger));
    h3.append(trigger);

    const summary = document.createElement("p");
    summary.className = "card-summary";
    appendFormattedText(summary, article.summary);

    main.append(h3, summary);

    if (article.analogy) {
      const an = document.createElement("div");
      an.className = "card-analogy";
      const b = document.createElement("b");
      b.textContent = "Analogie Tech Lead";
      an.append(b);
      appendFormattedText(an, article.analogy);
      main.append(an);
    }

    const foot = document.createElement("footer");
    foot.className = "card-footer";
    const readInfo = document.createElement("small");
    readInfo.className = "mono";
    readInfo.textContent = `Lecture ~${article.read_minutes || 2} min · Cliquer pour le décryptage complet`;
    foot.append(readInfo, buildCardActions(article));
    main.append(foot);

    card.append(rail, main);
    return card;
  }

  function createCultureCard(article) {
    const card = document.createElement("article");
    card.className = `card reveal${isRead(article) ? " is-read" : ""}`;

    const head = document.createElement("div");
    head.className = "culture-head";

    const left = document.createElement("div");
    left.className = "card-meta__left";
    const typeTag = document.createElement("span");
    typeTag.className = "tag accent";
    typeTag.textContent = article.media_type || "Sortie FR";
    left.append(typeTag);

    if (
      article.universe &&
      article.universe.toLowerCase() !== (article.media_type || "").toLowerCase()
    ) {
      const uTag = document.createElement("span");
      uTag.className = "tag";
      uTag.textContent = article.universe;
      left.append(uTag);
    }

    const rel = document.createElement("span");
    rel.className = "release-pill";
    rel.textContent = article.release_fr || "À confirmer · FR";

    head.append(left, rel);

    const h3 = document.createElement("h3");
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "card-trigger";
    trigger.textContent = article.title;
    trigger.addEventListener("click", () => openReader(article.id, trigger));
    h3.append(trigger);

    const summary = document.createElement("p");
    summary.className = "card-summary";
    appendFormattedText(summary, article.summary);

    card.append(head, h3, summary);

    if (article.analogy) {
      const an = document.createElement("div");
      an.className = "card-analogy";
      const b = document.createElement("b");
      b.textContent = "Repère · Pour qui ?";
      an.append(b);
      appendFormattedText(an, article.analogy);
      card.append(an);
    }

    const foot = document.createElement("footer");
    foot.className = "card-footer";
    const src = document.createElement("small");
    src.className = "mono";
    src.textContent = `${article.source} · ${formatShortDate(article.published_at)}`;
    foot.append(src, buildCardActions(article));
    card.append(foot);

    return card;
  }

  /* Filter & Render All Sections */
  function getFilteredArticles() {
    if (!state.edition) return [];
    return state.edition.articles.filter((a) => {
      if (state.filterCat !== "all" && a.category !== state.filterCat) return false;
      if (state.onlyUnread && isRead(a)) return false;
      if (state.onlyBookmarks && !isBookmarked(a)) return false;
      return true;
    });
  }

  function renderArticles() {
    if (!state.edition) return;
    const filtered = getFilteredArticles();
    state.visibleArticles = filtered;

    const lists = {
      ia: document.getElementById("list-ia"),
      java: document.getElementById("list-java"),
      "tech-lead": document.getElementById("list-tech-lead"),
      finance: document.getElementById("list-finance"),
      culture: document.getElementById("list-culture"),
    };

    Object.values(lists).forEach((el) => {
      if (el) el.replaceChildren();
    });

    const grouped = { ia: [], java: [], "tech-lead": [], finance: [], culture: [] };
    filtered.forEach((a) => {
      if (grouped[a.category]) grouped[a.category].push(a);
    });

    // Render IA (lead + companions)
    grouped.ia.forEach((art, idx) => {
      lists.ia.append(idx === 0 ? createIALeadCard(art) : createStandardCard(art, "ia"));
    });

    // Render Java (structured technical rows)
    grouped.java.forEach((art, idx) => {
      lists.java.append(createJavaRow(art, idx));
    });

    // Render Tech Lead
    grouped["tech-lead"].forEach((art) => {
      lists["tech-lead"].append(createStandardCard(art, "tech-lead"));
    });

    // Render Finance
    grouped.finance.forEach((art) => {
      lists.finance.append(createStandardCard(art, "finance"));
    });

    // Render Culture FR
    grouped.culture.forEach((art) => {
      lists.culture.append(createCultureCard(art));
    });

    // Toggle block visibility cleanly
    document.querySelectorAll("[data-cat-block]").forEach((block) => {
      const cat = block.dataset.catBlock;
      block.hidden = (grouped[cat]?.length || 0) === 0;
    });

    const techSec = document.getElementById("section-tech");
    if (techSec) {
      const techCount = grouped.ia.length + grouped.java.length + grouped["tech-lead"].length;
      techSec.hidden = techCount === 0;
    }

    const emptyBox = document.getElementById("filter-empty");
    if (emptyBox) emptyBox.hidden = filtered.length > 0;

    // Filter status & reset button (ADS requirement)
    const isFiltered = state.filterCat !== "all" || state.onlyUnread || state.onlyBookmarks;
    const statusEl = document.getElementById("filter-status");
    const resetBtn = document.getElementById("reset-filters");
    if (statusEl) {
      statusEl.textContent = isFiltered
        ? `${filtered.length} / ${state.edition.articles.length} affichés`
        : `${state.edition.articles.length} synthèses`;
    }
    if (resetBtn) resetBtn.hidden = !isFiltered;

    observeReveals();
  }

  /* Render Edition Masthead + Pipeline Telemetry */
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
    document.getElementById("kpi-count").textContent = String(edition.articles.length);
    document.getElementById("kpi-scanned").textContent = formatNumber(stats.raw_items_scanned || 0);
    document.getElementById("kpi-read").textContent = `~${edition.total_read_minutes || 6}`;
    document.getElementById("kpi-tokens").textContent = formatNumber(stats.total_tokens || 0);

    // Stand-up 3 points
    const standupList = document.getElementById("standup-list");
    standupList.replaceChildren();
    (edition.standup_brief || []).forEach((item, idx) => {
      const li = document.createElement("li");
      const badge = document.createElement("span");
      badge.className = "standup-num";
      badge.textContent = `0${idx + 1}`;
      const span = document.createElement("span");
      appendFormattedText(span, item);
      li.append(badge, span);
      standupList.append(li);
    });

    // Pipeline telemetry table
    const tbody = document.getElementById("pipeline-table-body");
    tbody.replaceChildren();
    const stages = stats.stages || [];

    // Deterministic Stage 0 row
    const addRow = (name, model, tokensText, costText, strong) => {
      const tr = document.createElement("tr");
      const cells = [name, model, tokensText, costText];
      cells.forEach((val, i) => {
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
    stages.forEach((s) => {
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
      caption.textContent = `Dernière exécution : ${stats.feeds_ok || 0}/${stats.feeds_total || 0} flux collectés (${formatNumber(stats.raw_items_scanned || 0)} items bruts compressés en ${edition.articles.length} synthèses) pour ${formatNumber(stats.total_tokens || 0)} tokens (${formatCostCents(stats.estimated_cost_usd || 0)}).`;
    }

    updateCategoryCounts();
    updateBookmarkBadge();
    updateProgress();
    renderArticles();
    renderArchives();
  }

  /* Archives list & edition selector */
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
      state.archiveIndex.slice(0, 7).forEach((ed) => {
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
        tag.textContent = ed.date === state.activeDate ? "Affichée" : "Ouvrir";
        btn.append(left, tag);

        btn.addEventListener("click", () => {
          if (ed.date !== state.activeDate) {
            loadEditionByFile(ed.file);
            window.scrollTo({ top: 0, behavior: "smooth" });
          }
        });
        list.append(btn);
      });
    }
  }

  /* Article Reader Dialog */
  const readerDialog = document.getElementById("reader-dialog");

  function syncReaderButtons(article) {
    const readBtn = document.getElementById("reader-mark-read");
    const bmBtn = document.getElementById("reader-bookmark");
    const read = isRead(article);
    const saved = isBookmarked(article);

    readBtn.setAttribute("aria-pressed", String(read));
    readBtn.textContent = read ? "✓ Lu" : "✓ Marquer lu";

    bmBtn.setAttribute("aria-pressed", String(saved));
    bmBtn.textContent = saved ? "★ Enregistré" : "☆ Favori";
  }

  function populateReader(article) {
    state.openArticleId = article.id;

    document.getElementById("reader-cat").textContent =
      CATEGORY_META[article.category]?.full || article.category;

    const imp = document.getElementById("reader-impact");
    imp.className = impactClass(article.impact);
    imp.textContent = `Impact : ${article.impact}`;

    const rel = document.getElementById("reader-release");
    if (article.category === "culture" && article.release_fr) {
      rel.textContent = `${article.media_type || "Sortie"} · ${article.release_fr}`;
      rel.hidden = false;
    } else {
      rel.hidden = true;
    }

    const srcLink = document.getElementById("reader-source-link");
    srcLink.href = article.source_url || "#";

    document.getElementById("reader-title").textContent = article.title;

    const meta = document.getElementById("reader-meta");
    meta.textContent = [
      article.source,
      formatShortDate(article.published_at),
      `~${article.read_minutes || 2} min de lecture`,
      article.universe ? `Univers : ${article.universe}` : "",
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
        article.category === "culture"
          ? "Repère · Si vous aimez…"
          : "L'analogie pour comprendre en un éclair";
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
        article.category === "culture"
          ? "Pourquoi le mettre sur votre radar"
          : "À retenir / Impact concret";
      appendFormattedText(tkText, cleanTk);
    } else {
      tkBox.hidden = true;
    }

    syncReaderButtons(article);

    // Previous / Next navigation within currently visible articles
    const list = state.visibleArticles.length
      ? state.visibleArticles
      : state.edition?.articles || [];
    const idx = list.findIndex((a) => a.id === article.id);
    const prevBtn = document.getElementById("reader-prev");
    const nextBtn = document.getElementById("reader-next");
    prevBtn.disabled = idx <= 0;
    nextBtn.disabled = idx === -1 || idx >= list.length - 1;

    readerDialog.scrollTop = 0;
  }

  function openReader(articleId, triggerEl) {
    if (!state.edition) return;
    const article = state.edition.articles.find((a) => a.id === articleId);
    if (!article) return;

    state.lastFocused = triggerEl || document.activeElement;
    populateReader(article);

    if (!readerDialog.open) {
      readerDialog.showModal();
    }
    // Automatically mark as read once opened
    if (!isRead(article)) {
      toggleRead(article, true);
    }
  }

  function stepReader(delta) {
    const list = state.visibleArticles.length
      ? state.visibleArticles
      : state.edition?.articles || [];
    const idx = list.findIndex((a) => a.id === state.openArticleId);
    const next = list[idx + delta];
    if (next) {
      populateReader(next);
      if (!isRead(next)) toggleRead(next, true);
    }
  }

  function initReader() {
    attachDialogFallback(readerDialog);

    document.getElementById("reader-close")?.addEventListener("click", () => readerDialog.close());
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

    attachDialogFallback(dialog);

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

      matches.slice(0, 12).forEach((art) => {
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
          dialog.close();
          openReader(art.id, openBtn);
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
    closeBtn?.addEventListener("click", () => dialog.close());
    input?.addEventListener("input", () => renderResults(input.value));
    input?.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        dialog.close();
      }
    });
    dialog?.addEventListener("close", () => {
      if (returnFocus && typeof returnFocus.focus === "function") returnFocus.focus();
    });

    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (dialog.open) dialog.close();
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

  /* Filters & Quick Actions */
  function initFilters() {
    const catGroup = document.getElementById("category-filters");
    const unreadBtn = document.getElementById("toggle-unread");
    const bmBtn = document.getElementById("toggle-bookmarks");
    const resetBtn = document.getElementById("reset-filters");
    const emptyResetBtn = document.getElementById("empty-reset-btn");

    function resetAll() {
      state.filterCat = "all";
      state.onlyUnread = false;
      state.onlyBookmarks = false;
      catGroup.querySelectorAll(".pill").forEach((p) => {
        p.setAttribute("aria-pressed", String(p.dataset.cat === "all"));
      });
      unreadBtn.setAttribute("aria-pressed", "false");
      bmBtn.setAttribute("aria-pressed", "false");
      renderArticles();
    }

    catGroup?.addEventListener("click", (e) => {
      const pill = e.target.closest(".pill[data-cat]");
      if (!pill) return;
      state.filterCat = pill.dataset.cat;
      catGroup.querySelectorAll(".pill").forEach((p) => {
        p.setAttribute("aria-pressed", String(p === pill));
      });
      renderArticles();
    });

    unreadBtn?.addEventListener("click", () => {
      state.onlyUnread = !state.onlyUnread;
      unreadBtn.setAttribute("aria-pressed", String(state.onlyUnread));
      renderArticles();
    });

    bmBtn?.addEventListener("click", () => {
      state.onlyBookmarks = !state.onlyBookmarks;
      bmBtn.setAttribute("aria-pressed", String(state.onlyBookmarks));
      renderArticles();
    });

    resetBtn?.addEventListener("click", resetAll);
    emptyResetBtn?.addEventListener("click", resetAll);

    document.getElementById("open-first-unread")?.addEventListener("click", (e) => {
      if (!state.edition) return;
      const target =
        state.edition.articles.find((a) => !isRead(a)) || state.edition.articles[0];
      if (target) openReader(target.id, e.currentTarget);
    });

    document.getElementById("edition-select")?.addEventListener("change", (e) => {
      const found = state.archiveIndex.find((ed) => ed.date === e.target.value);
      if (found) loadEditionByFile(found.file);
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
    initReader();
    initSearch();
    initFilters();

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
          `Erreur lors du chargement des données statiques (${err.message}). Si vous ouvrez index.html en file://, lancez un serveur local : python3 -m http.server -d docs 8080.`;
      }
    }
  }

  bootstrap();
})();
