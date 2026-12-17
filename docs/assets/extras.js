/* Vision — compléments d'interface (chargés après app.js). Aucune donnée injectée via innerHTML. */
(() => {
  "use strict";
  const V = () => window.__vision;
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  };
  const getJSON = (url) => fetch(`${url}?v=${Date.now()}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(r.status))));

  /* ---------- Archives chargées à la demande ---------- */
  let archivesPromise = null;
  function loadArchives() {
    if (!archivesPromise) {
      archivesPromise = getJSON("data/index.json")
        .then((idx) => Promise.all((idx.editions || []).map((e) => getJSON(e.file).then((ed) => ({ meta: e, ed })).catch(() => null))))
        .then((all) => all.filter(Boolean));
    }
    return archivesPromise;
  }
  const hay = (a) => [a.title, a.summary, a.source, a.universe, ...(a.tags || [])].filter(Boolean).join(" ").toLowerCase();

  function waitFor(cond, timeout = 6000) {
    return new Promise((resolve) => {
      const t0 = performance.now();
      (function tick() {
        if (cond()) return resolve(true);
        if (performance.now() - t0 > timeout) return resolve(false);
        setTimeout(tick, 80);
      })();
    });
  }

  async function openArticle(date, id, trigger) {
    const v = V();
    if (!v) return;
    if (v.state.edition?.date !== date) {
      v.loadEditionByFile(`data/editions/${date}.json`);
      await waitFor(() => v.state.edition?.date === date);
    }
    if (v.state.edition?.articles.some((a) => a.id === id)) v.openReader(id, trigger, v.state.edition.articles);
  }

  /* ---------- Recherche : archives + tags ---------- */
  function initSearchExtras() {
    const input = $("search-input");
    const results = $("search-results");
    const dialog = $("search-dialog");
    if (!input || !results || !dialog) return;
    const tagBar = el("div", "search-tags");
    tagBar.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;margin:10px 0";
    input.after(tagBar);
    const section = el("div", "search-archives");
    results.after(section);
    let seq = 0;

    async function render() {
      const q = input.value.trim().toLowerCase();
      const my = ++seq;
      section.replaceChildren();
      if (q.length < 2) return;
      const archives = await loadArchives();
      if (my !== seq) return;
      const cur = V().state.edition?.date;
      const hits = [];
      archives.forEach(({ meta, ed }) => {
        if (ed.date === cur) return;
        ed.articles.forEach((a) => hay(a).includes(q) && hits.push({ date: ed.date, a, label: meta.date_label }));
      });
      if (!hits.length) return;
      section.append(el("p", "eyebrow", `DANS LES ARCHIVES (${hits.length})`));
      const ul = el("ul", "search-results");
      ul.style.cssText = "overflow:visible;max-height:none";
      hits.slice(0, 8).forEach(({ date, a }) => {
        const li = el("li");
        const b = el("button", "search-result-btn");
        b.type = "button";
        b.append(el("strong", "", a.title), el("small", "", `${date} · ${a.source}`));
        b.addEventListener("click", () => {
          V().closeTopLayer(dialog);
          openArticle(date, a.id, $("open-search"));
        });
        li.append(b);
        ul.append(li);
      });
      section.append(ul);
    }
    input.addEventListener("input", render);
    const fillTags = async () => {
      section.replaceChildren();
      tagBar.replaceChildren();
      try {
        const t = await getJSON("data/trends.json");
        t.top.slice(0, 8).forEach((x) => {
          const b = el("button", "btn small ghost", `#${x.tag}`);
          b.type = "button";
          b.addEventListener("click", () => {
            input.value = x.tag;
            input.dispatchEvent(new Event("input"));
            input.focus();
          });
          tagBar.append(b);
        });
      } catch {
        /* tendances absentes : barre vide */
      }
    };
    // Couvre l'ouverture par clic, Ctrl+K et « / »
    new MutationObserver(() => dialog.open && fillTags()).observe(dialog, { attributes: true, attributeFilter: ["open"] });
  }

  /* ---------- Lecteur : contexte, fiabilité, partage ---------- */
  function initReaderExtras() {
    const title = $("reader-title");
    const body = $("reader-body");
    const copyBtn = $("reader-copy");
    if (!title || !body) return;

    const box = el("div", "reader-block reader-context");
    box.style.cssText = "display:grid;gap:8px;margin-top:16px;font-size:14px";
    body.append(box);

    if (copyBtn) {
      const share = el("button", "btn small", "Partager");
      share.type = "button";
      copyBtn.after(share);
      share.addEventListener("click", async () => {
        const a = current();
        if (!a) return;
        const url = `${location.origin}${location.pathname}#a=${V().state.edition.date}:${a.id}`;
        try {
          await navigator.clipboard.writeText(url);
          share.textContent = "Lien copié ✓";
        } catch {
          share.textContent = "Copie impossible";
        }
        setTimeout(() => (share.textContent = "Partager"), 1800);
      });
    }

    const current = () => V().state.edition?.articles.find((a) => a.title === title.textContent);

    function refresh() {
      box.replaceChildren();
      const a = current();
      if (!a) return;
      if (a.source_kind) {
        const p = el("p", "");
        p.append(el("strong", "", "Nature de la source : "), document.createTextNode(`${a.source_kind} (${a.source})`));
        box.append(p);
      }
      if (a.unverified_numbers?.length) {
        const n = el("div", "notice");
        n.textContent = `Chiffres à recouper (absents de l'extrait source) : ${a.unverified_numbers.join(", ")}.`;
        box.append(n);
      }
      if (a.related?.length) {
        const p = el("p", "");
        p.append(el("strong", "", "Déjà vu dans une édition récente :"));
        box.append(p);
        const ul = el("ul");
        ul.style.cssText = "margin:0;padding-left:18px";
        a.related.forEach((r) => {
          const li = el("li");
          const b = el("button", "btn small ghost", `${r.date} · ${r.title}`);
          b.type = "button";
          b.style.cssText = "text-align:left;height:auto;white-space:normal";
          b.addEventListener("click", () => openArticle(r.date, r.id, b));
          li.append(b);
          ul.append(li);
        });
        box.append(ul);
      }
    }
    new MutationObserver(refresh).observe(title, { childList: true, characterData: true, subtree: true });
  }

  /* ---------- Audio, lecture rapide ---------- */
  function initQuickTools() {
    const actions = $("start-briefing-btn")?.parentElement;
    if ("speechSynthesis" in window && actions) {
      const b = el("button", "btn", "🔊 Écouter le brief");
      b.type = "button";
      let on = false;
      b.addEventListener("click", () => {
        if (on) {
          speechSynthesis.cancel();
          return;
        }
        const ed = V().state.edition;
        if (!ed) return;
        const u = new SpeechSynthesisUtterance([ed.headline, ...(ed.standup_brief || [])].join(". "));
        u.lang = "fr-FR";
        u.onstart = () => ((on = true), (b.textContent = "⏹ Arrêter"));
        u.onend = u.onerror = () => ((on = false), (b.textContent = "🔊 Écouter le brief"));
        speechSynthesis.speak(u);
      });
      actions.append(b);
    }
    const tools = $("stage-tools");
    if (tools) {
      const q = el("button", "btn small", "Lecture rapide");
      q.type = "button";
      q.setAttribute("aria-pressed", "false");
      q.addEventListener("click", () => {
        const on = document.body.classList.toggle("quick-read");
        q.setAttribute("aria-pressed", String(on));
        try { localStorage.setItem("vision.quick", on ? "1" : "0"); } catch { /* stockage indisponible */ }
      });
      tools.prepend(q);
      if (localStorage.getItem("vision.quick") === "1") q.click();
    }
    const style = document.createElement("style");
    style.textContent = `.quick-read .card-summary{display:none}.quick-read .card-footer{margin-top:4px}
      .insight-grid{display:grid;gap:20px;grid-template-columns:repeat(auto-fit,minmax(260px,1fr))}
      .trend-chip{display:inline-flex;gap:6px;align-items:center}`;
    document.head.append(style);
  }

  /* ---------- Tendances, semaine, santé des flux (vue Système) ---------- */
  async function initInsights() {
    const slot = $("insights-slot");
    if (!slot) return;
    const grid = el("div", "insight-grid");
    const [trends, health, archives] = await Promise.all([
      getJSON("data/trends.json").catch(() => null),
      getJSON("data/feeds_health.json").catch(() => null),
      loadArchives().catch(() => []),
    ]);

    if (archives.length) {
      const wk = el("div");
      wk.append(el("span", "eyebrow", "LA SEMAINE EN 5 POINTS"));
      const since = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
      const strong = archives
        .filter(({ ed }) => ed.date >= since)
        .flatMap(({ ed }) => ed.articles.map((a) => ({ a, date: ed.date })))
        .filter(({ a }) => a.impact === "Fort")
        .slice(0, 5);
      const ul = el("ul");
      ul.style.cssText = "padding-left:18px;margin:10px 0";
      strong.forEach(({ a, date }) => {
        const li = el("li");
        const b = el("button", "btn small ghost", a.title);
        b.type = "button";
        b.style.cssText = "text-align:left;height:auto;white-space:normal";
        b.addEventListener("click", () => openArticle(date, a.id, b));
        li.append(b);
        ul.append(li);
      });
      wk.append(strong.length ? ul : el("p", "muted", "Pas encore assez d'éditions."));
      grid.append(wk);
    }

    if (trends?.top?.length) {
      const t = el("div");
      t.append(el("span", "eyebrow", "TENDANCES · 30 JOURS"));
      const wrap = el("div");
      wrap.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;margin-top:10px";
      trends.top.forEach((x) => {
        const b = el("button", "btn small trend-chip", `#${x.tag} · ${x.days} j`);
        b.type = "button";
        b.addEventListener("click", () => {
          $("open-search")?.click();
          setTimeout(() => {
            const i = $("search-input");
            i.value = x.tag;
            i.dispatchEvent(new Event("input"));
          }, 60);
        });
        wrap.append(b);
      });
      t.append(wrap);
      grid.append(t);
    }

    if (health) {
      const h = el("div");
      h.append(el("span", "eyebrow", "SANTÉ DES SOURCES"));
      const total = Object.keys(health.feeds || {}).length;
      const bad = health.broken || [];
      h.append(el("p", "", `${total - bad.length}/${total} flux en bonne santé.`));
      if (bad.length) h.append(el("p", "muted", `En difficulté : ${bad.join(", ")}.`));
      grid.append(h);
    }

    if (grid.children.length) {
      grid.style.marginBottom = "28px";
      slot.append(grid);
    }
  }

  /* ---------- Lien profond & PWA ---------- */
  async function handleHash() {
    const m = /^#a=(\d{4}-\d{2}-\d{2}):([\w-]+)$/.exec(location.hash);
    if (!m) return;
    await waitFor(() => V()?.state.edition);
    openArticle(m[1], m[2], document.body);
  }

  function boot() {
    if (!V()) return setTimeout(boot, 50);
    initSearchExtras();
    initReaderExtras();
    initQuickTools();
    initInsights();
    handleHash();
    window.addEventListener("hashchange", handleHash);
    if ("serviceWorker" in navigator && location.protocol === "https:") {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }
  }
  boot();
})();
