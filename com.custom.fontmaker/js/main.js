/* global CSInterface, SystemPath, opentype */
/**
 * FontMaker OTF v3.0 - Panneau Adobe Illustrator CEP
 * Correctifs majeurs v3.0 :
 * - Suppression du crash de recursion cssEsc qui bloquait updateGlobalButtons()
 * - Champ "Nom" 100% deverrouille et modifiable en direct a tout moment (avec synchro OpenType ID 1/4/6/16/21)
 * - Police vierge pre-initialisee des l'ouverture pour demarrer immediatement avec "Capturer selection AI"
 * - Compatibilite totale ES6 / FileReader avec toutes les versions CEP d'Illustrator (CC 2019 a 2026+)
 */
(function () {
  "use strict";

  const cs = new CSInterface();
  const isCEP = cs.isInsideCEP();
  const nodeFs = (typeof window.require === "function") ? safeRequire("fs") : null;
  const nodePath = (typeof window.require === "function") ? safeRequire("path") : null;

  function safeRequire(mod) {
    try {
      return window.require(mod);
    } catch (e) {
      return null;
    }
  }

  // Catalogue complet des caracteres standards pour visualiser tous les glyphes possibles
  const STANDARD_SETS = [
    { cat: "upper", chars: "ABCDEFGHIJKLMNOPQRSTUVWXYZ" },
    { cat: "lower", chars: "abcdefghijklmnopqrstuvwxyz" },
    { cat: "digits", chars: "0123456789" },
    { cat: "accents", chars: "ÀÁÂÃÄÅÆÇÈÉÊËÌÍÎÏÐÑÒÓÔÕÖØŒŠÙÚÛÜÝŸŽàáâãäåæçèéêëìíîïðñòóôõöøœšùúûüýÿžß" },
    { cat: "symbols", chars: " .,;:!¡?¿'\"‘’“”«»‹›-–—_()/\\[]{}@&*#%‰+±=≠<>≤≥~^|¦§¶©®™°•·…$€£¥¢ƒ" }
  ];

  const STANDARD_CAT_BY_UNICODE = new Map();
  STANDARD_SETS.forEach((group) => {
    Array.from(group.chars).forEach((ch) => {
      STANDARD_CAT_BY_UNICODE.set(ch.codePointAt(0), group.cat);
    });
  });

  // Classification typographique pour l'auto-calibrage de taille a l'import
  const SET_LOWER_FLAT = new Set(Array.from("acemnorsuvwxzæœ"));
  const SET_LOWER_ASC = new Set(Array.from("bdfhikltßð"));
  const SET_LOWER_DESC = new Set(Array.from("gpqy"));
  const SET_LOWER_ACCENT = new Set(Array.from("àáâãäåèéêëìíîïñòóôõöøùúûüýÿšž"));
  const SET_UPPER_ACCENT = new Set(Array.from("ÀÁÂÃÄÅÈÉÊËÌÍÎÏÑÒÓÔÕÖÙÚÛÜÝŸŠŽ"));

  // Etat global
  let loadedFont = null;
  let isBlankBaseFont = true;
  let hostJsxReady = false;
  let currentPreviewUrl = null;
  let previewDebounceTimer = null;

  let fontMetrics = {
    upm: 1000,
    ascender: 800,
    descender: -200,
    capHeight: 700,
    xHeight: 500,
    viewTop: 960,
    viewBottom: -280
  };

  // Snapshots originaux pour restauration 1-clic
  const originalSnapshots = new Map();
  // Enregistrements non-destructifs par glyphe
  const editRecords = new Map();
  // Indexation directe en memoire des vignettes DOM (evite tout probleme de selecteur CSS)
  const renderedCellsByKey = new Map();

  // Etat de la grille de glyphes
  let fullCatalog = [];
  let filteredCatalog = [];
  let renderedCount = 0;
  const PAGE_SIZE = 160;
  let activeCategory = "all";
  let selectedKey = "U:65"; // 'A' par defaut
  const selectedKeys = new Set(["U:65"]);

  // Interaction souris sur le canvas comparateur
  let canvasInteraction = null;
  let lastHandleRect = null;
  let lastCanvasTransform = null;

  // References DOM
  const envBadge = document.getElementById("envBadge");
  const createGuidesBtn = document.getElementById("createGuidesBtn");
  const exportOtfBtn = document.getElementById("exportOtfBtn");
  const fontDropzone = document.getElementById("fontDropzone");
  const fontFileInput = document.getElementById("fontFileInput");
  const blankFontBtn = document.getElementById("blankFontBtn");
  const familyNameInput = document.getElementById("familyNameInput");
  const fontMeta = document.getElementById("fontMeta");
  const statusMsg = document.getElementById("statusMsg");

  const autoWindingChk = document.getElementById("autoWindingChk");
  const charInput = document.getElementById("charInput");
  const importSizeMode = document.getElementById("importSizeMode");
  const fixedImportRow = document.getElementById("fixedImportRow");
  const defaultScalePct = document.getElementById("defaultScalePct");
  const defaultBaseline = document.getElementById("defaultBaseline");
  const captureAiBtn = document.getElementById("captureAiBtn");
  const svgDropzone = document.getElementById("svgDropzone");
  const svgFileInput = document.getElementById("svgFileInput");

  const selectedGlyphBadge = document.getElementById("selectedGlyphBadge");
  const restoreGlyphBtn = document.getElementById("restoreGlyphBtn");
  const inspectorCanvas = document.getElementById("inspectorCanvas");
  const refLeftInput = document.getElementById("refLeftInput");
  const refRightInput = document.getElementById("refRightInput");
  const inspectorMetricsLabel = document.getElementById("inspectorMetricsLabel");

  const matchCapBtn = document.getElementById("matchCapBtn");
  const matchXBtn = document.getElementById("matchXBtn");
  const matchOrigBtn = document.getElementById("matchOrigBtn");
  const snapBaselineBtn = document.getElementById("snapBaselineBtn");
  const flipGlyphYBtn = document.getElementById("flipGlyphYBtn");

  const glyphScaleRange = document.getElementById("glyphScaleRange");
  const glyphScaleNum = document.getElementById("glyphScaleNum");
  const glyphHeightEmNum = document.getElementById("glyphHeightEmNum");
  const glyphYMinNum = document.getElementById("glyphYMinNum");
  const glyphLsbNum = document.getElementById("glyphLsbNum");
  const glyphRsbNum = document.getElementById("glyphRsbNum");
  const glyphLsbRange = document.getElementById("glyphLsbRange");
  const glyphRsbRange = document.getElementById("glyphRsbRange");
  const scaleNudgeBtns = Array.from(document.querySelectorAll("[data-scale-nudge]"));

  const batchScaleDownBtn = document.getElementById("batchScaleDownBtn");
  const batchScaleUpBtn = document.getElementById("batchScaleUpBtn");
  const batchApplySpacingBtn = document.getElementById("batchApplySpacingBtn");

  const previewSizeRange = document.getElementById("previewSizeRange");
  const previewBox = document.getElementById("previewBox");

  const glyphTotalCount = document.getElementById("glyphTotalCount");
  const hideEmptySlotsChk = document.getElementById("hideEmptySlotsChk");
  const toggleMaxGridBtn = document.getElementById("toggleMaxGridBtn");
  const categoryPills = document.getElementById("categoryPills");
  const pillModified = document.getElementById("pillModified");
  const glyphSearchInput = document.getElementById("glyphSearchInput");
  const gridZoomRange = document.getElementById("gridZoomRange");
  const glyphGridScroll = document.getElementById("glyphGridScroll");
  const glyphGrid = document.getElementById("glyphGrid");
  const loadMoreGlyphsBtn = document.getElementById("loadMoreGlyphsBtn");

  let activeDragCell = null;

  function allowCepDrag(e) {
    e.preventDefault();
    if (e.dataTransfer) {
      const ea = String(e.dataTransfer.effectAllowed || "").toLowerCase();
      if (ea === "all" || ea.indexOf("copy") >= 0) {
        try { e.dataTransfer.dropEffect = "copy"; } catch (err) { /* ignore */ }
      }
    }
  }

  function clearActiveDragCell() {
    if (activeDragCell) {
      activeDragCell.classList.remove("drag-target");
      activeDragCell = null;
    }
    glyphGridScroll.classList.remove("grid-dragging");
  }

  window.addEventListener("dragenter", allowCepDrag);
  window.addEventListener("dragover", allowCepDrag);
  window.addEventListener("drop", (e) => {
    e.preventDefault();
    clearActiveDragCell();
  });
  window.addEventListener("dragleave", (e) => {
    if (e.clientX <= 0 || e.clientY <= 0 || e.clientX >= window.innerWidth || e.clientY >= window.innerHeight) {
      clearActiveDragCell();
    }
  });
  window.addEventListener("resize", () => drawInspectorCanvas());

  const statusBarWrap = document.getElementById("statusBarWrap");
  let errorHideTimer = null;

  function setStatus(msg, type) {
    if (errorHideTimer) {
      clearTimeout(errorHideTimer);
      errorHideTimer = null;
    }
    if (type !== "error" || !msg) {
      if (statusBarWrap) statusBarWrap.classList.remove("has-error");
      if (statusMsg) statusMsg.textContent = "";
      return;
    }
    if (statusMsg) {
      statusMsg.textContent = msg;
      statusMsg.className = "error";
    }
    if (statusBarWrap) statusBarWrap.classList.add("has-error");
    errorHideTimer = setTimeout(() => {
      if (statusBarWrap) statusBarWrap.classList.remove("has-error");
    }, 4500);
  }

  // Helpers de lecture fichiers universels (compatibles toutes versions Chromium / CEP)
  function readFileAsArrayBuffer(file) {
    if (typeof file.arrayBuffer === "function") {
      return file.arrayBuffer();
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(new Error("Impossible de lire le fichier binaire."));
      reader.readAsArrayBuffer(file);
    });
  }

  function readFileAsText(file) {
    if (typeof file.text === "function") {
      return file.text();
    }
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("Impossible de lire le fichier texte."));
      reader.readAsText(file, "utf-8");
    });
  }

  // =========================================================================
  // 1. INITIALISATION OPENTYPE.JS (AVEC CACHE HORS-LIGNE) & PONT ILLUSTRATOR
  // =========================================================================

  function loadScriptTag(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = () => resolve(src);
      s.onerror = () => reject(new Error("Echec chargement " + src));
      document.head.appendChild(s);
    });
  }

  async function ensureOpentypeLoaded() {
    if (typeof window.opentype !== "undefined") return;

    if (nodeFs && nodePath && isCEP) {
      const extRoot = cs.getSystemPath(SystemPath.EXTENSION);
      const localCopy = nodePath.join(extRoot, "js", "opentype.min.js");
      if (nodeFs.existsSync(localCopy)) {
        try {
          const stat = nodeFs.statSync(localCopy);
          if (stat && stat.size > 50000) {
            await loadScriptTag("./js/opentype.min.js");
            if (typeof window.opentype !== "undefined") return;
          } else {
            nodeFs.unlinkSync(localCopy);
          }
        } catch (e) { /* fallback CDN */ }
      }
    }

    const cdns = [
      "https://cdn.jsdelivr.net/npm/opentype.js@1.3.4/dist/opentype.min.js",
      "https://unpkg.com/opentype.js@1.3.4/dist/opentype.min.js"
    ];

    for (let c = 0; c < cdns.length; c++) {
      const url = cdns[c];
      try {
        await loadScriptTag(url);
        if (typeof window.opentype !== "undefined") {
          cacheOpentypeLocally(url);
          return;
        }
      } catch (e) { /* suivant */ }
    }

    throw new Error("Impossible de charger opentype.js (connexion requise au 1er lancement).");
  }

  async function cacheOpentypeLocally(cdnUrl) {
    if (!nodeFs || !nodePath || !isCEP) return;
    try {
      const extRoot = cs.getSystemPath(SystemPath.EXTENSION);
      const localCopy = nodePath.join(extRoot, "js", "opentype.min.js");
      if (nodeFs.existsSync(localCopy)) return;
      const resp = await fetch(cdnUrl);
      if (resp.ok) {
        const code = await resp.text();
        if (code && code.length > 50000) {
          nodeFs.writeFileSync(localCopy, code, "utf8");
        }
      }
    } catch (e) { /* silencieux */ }
  }

  function ensureHostJsxLoaded() {
    return new Promise((resolve) => {
      if (!isCEP) {
        resolve(false);
        return;
      }
      cs.evalScript("typeof FontMakerHost !== 'undefined' ? FontMakerHost.ping() : 'MISSING'", (res) => {
        if (res && res.indexOf('"ok":true') >= 0) {
          hostJsxReady = true;
          resolve(true);
          return;
        }
        const extRoot = cs.getSystemPath(SystemPath.EXTENSION).replace(/\\/g, "/");
        const jsxPath = extRoot + "/jsx/host.jsx";
        cs.evalScript('$.evalFile("' + jsxPath + '"); FontMakerHost.ping();', (res2) => {
          hostJsxReady = Boolean(res2 && res2.indexOf('"ok":true') >= 0);
          resolve(hostJsxReady);
        });
      });
    });
  }

  async function init() {
    // Le champ de nom reste TOUJOURS deverrouille
    familyNameInput.disabled = false;
    glyphGrid.style.setProperty("--cell-size", gridZoomRange.value + "px");

    try {
      await ensureOpentypeLoaded();
      const hostOk = await ensureHostJsxLoaded();
      if (envBadge) {
        if (isCEP && hostOk) {
          envBadge.textContent = "Illustrator connecté";
          envBadge.classList.add("ok");
        } else if (isCEP) {
          envBadge.textContent = "CEP actif";
        } else {
          envBadge.textContent = "Mode Web";
        }
      }

      initBlankFont(familyNameInput.value.trim() || "Une typo Fontastik !", true);
    } catch (err) {
      if (envBadge) envBadge.textContent = "Erreur";
      setStatus(err.message, "error");
    }
    updateGlobalButtons();
  }

  function updateGlobalButtons() {
    const hasFont = Boolean(loadedFont);
    familyNameInput.disabled = false;
    if (captureAiBtn) captureAiBtn.disabled = !isCEP;
    if (createGuidesBtn) createGuidesBtn.disabled = !(hasFont && isCEP);
    exportOtfBtn.disabled = !hasFont;

    const modCount = countModifiedRecords();
    pillModified.textContent = "Modifiés (" + modCount + ")";
    if (batchScaleDownBtn) batchScaleDownBtn.disabled = modCount === 0;
    if (batchScaleUpBtn) batchScaleUpBtn.disabled = modCount === 0;
    if (batchApplySpacingBtn) batchApplySpacingBtn.disabled = modCount === 0;
  }

  function countModifiedRecords() {
    let n = 0;
    editRecords.forEach((r) => {
      if (r.isModified) n++;
    });
    return n;
  }

  function updateFontMetaSummary() {
    if (!fontMeta) return;
  }

  // Edition en direct du nom de la typographie
  familyNameInput.addEventListener("input", () => {
    if (!loadedFont) return;
    applyCustomFamilyName(loadedFont, familyNameInput.value);
    updateFontMetaSummary();
    scheduleLivePreview();
  });

  // =========================================================================
  // 2. CHARGEMENT POLICE (.OTF / .TTF / VIERGE) & MESURE DES METRIQUES REELLES
  // =========================================================================

  if (importSizeMode && fixedImportRow) {
    importSizeMode.addEventListener("change", () => {
      fixedImportRow.style.display = (importSizeMode.value === "fixed") ? "grid" : "none";
    });
  }

  setupDropzone(fontDropzone, fontFileInput, (files) => {
    if (files && files[0]) loadBaseFontFile(files[0]);
  });

  setupDropzone(svgDropzone, svgFileInput, (files) => {
    if (files && files.length > 0) handleSvgFiles(Array.from(files));
  });

  function setupDropzone(zoneEl, inputEl, onFiles) {
    if (!zoneEl || !inputEl) return;
    zoneEl.addEventListener("click", () => inputEl.click());
    inputEl.addEventListener("change", (e) => {
      if (e.target.files && e.target.files.length) onFiles(e.target.files);
      inputEl.value = "";
    });
    zoneEl.addEventListener("dragenter", (e) => {
      allowCepDrag(e);
      zoneEl.classList.add("dragover");
    });
    zoneEl.addEventListener("dragover", (e) => {
      allowCepDrag(e);
      zoneEl.classList.add("dragover");
    });
    zoneEl.addEventListener("dragleave", () => zoneEl.classList.remove("dragover"));
    zoneEl.addEventListener("drop", (e) => {
      e.preventDefault();
      zoneEl.classList.remove("dragover");
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
        onFiles(e.dataTransfer.files);
      }
    });
  }

  function extractOriginalFamilyName(font, fallbackFilename) {
    if (font && font.names) {
      const pref = font.names.preferredFamily;
      if (pref && pref.en) return pref.en;
      if (pref && Object.keys(pref).length) return pref[Object.keys(pref)[0]];
      const fam = font.names.fontFamily;
      if (fam && fam.en) return fam.en;
      if (fam && Object.keys(fam).length) return fam[Object.keys(fam)[0]];
    }
    return String(fallbackFilename || "MaTypo").replace(/\.(otf|ttf)$/i, "");
  }

  async function loadBaseFontFile(file) {
    try {
      await ensureOpentypeLoaded();
      const buffer = await readFileAsArrayBuffer(file);
      const font = opentype.parse(buffer);

      for (let i = 0; i < font.glyphs.length; i++) {
        const g = font.glyphs.get(i);
        void g.path;
        if (!g.name) {
          if (i === 0) g.name = ".notdef";
          else if (g.unicode) g.name = "uni" + g.unicode.toString(16).toUpperCase().padStart(4, "0");
          else g.name = "glyph" + i;
        }
        if (!g.unicodes) {
          g.unicodes = (g.unicode !== undefined && g.unicode !== null) ? [g.unicode] : [];
        }
      }

      loadedFont = font;
      isBlankBaseFont = false;
      originalSnapshots.clear();
      editRecords.clear();
      measureFontReferenceMetrics(font);

      const origFamily = extractOriginalFamilyName(font, file.name);
      familyNameInput.disabled = false;
      familyNameInput.value = origFamily + " Custom";
      applyCustomFamilyName(loadedFont, familyNameInput.value);

      rebuildGlyphCatalog();
      selectGlyphByKey(selectedKey && findCatalogItem(selectedKey) ? selectedKey : "U:65");
      updateFontMetaSummary();
      updateGlobalButtons();
      refreshLivePreviewImmediate();
      setStatus(`Police "${origFamily}" chargée. Vous pouvez modifier son nom en haut ou remplacer ses lettres.`, "success");
    } catch (err) {
      setStatus("Erreur lecture police : " + err.message, "error");
    }
  }

  function initBlankFont(desiredName, isAutoStartup) {
    if (typeof window.opentype === "undefined") return false;

    const cleanName = (desiredName || "Une typo Fontastik !").trim() || "Une typo Fontastik !";
    const notdef = new opentype.Glyph({
      name: ".notdef",
      advanceWidth: 600,
      path: new opentype.Path()
    });
    const space = new opentype.Glyph({
      name: "space",
      unicode: 32,
      unicodes: [32],
      advanceWidth: 260,
      path: new opentype.Path()
    });

    loadedFont = new opentype.Font({
      familyName: cleanName,
      styleName: "Regular",
      unitsPerEm: 1000,
      ascender: 800,
      descender: -200,
      glyphs: [notdef, space]
    });

    isBlankBaseFont = true;
    originalSnapshots.clear();
    editRecords.clear();
    measureFontReferenceMetrics(loadedFont);

    familyNameInput.disabled = false;
    familyNameInput.value = cleanName;
    applyCustomFamilyName(loadedFont, cleanName);

    rebuildGlyphCatalog();
    selectGlyphByKey("U:65");
    updateFontMetaSummary();
    updateGlobalButtons();
    refreshLivePreviewImmediate();

    if (isAutoStartup) {
      setStatus("Prêt : glissez directement un tracé Illustrator sur une case de la grille (ou cliquez sur Capturer le glyph).", "success");
    } else {
      setStatus(`Nouvelle police vierge "${cleanName}" initialisée.`, "success");
    }
    return true;
  }

  blankFontBtn.addEventListener("click", () => {
    // Si on etait sur une police .otf/.ttf importee, revenir au nom par defaut "Une typo Fontastik !",
    // sinon conserver le nom personnalise deja tape par l'utilisateur !
    const nextName = isBlankBaseFont
      ? (familyNameInput.value.trim() || "Une typo Fontastik !")
      : "Une typo Fontastik !";
    initBlankFont(nextName, false);
  });

  function buildUnicodeIndexMap(font) {
    const map = new Map();
    if (!font) return map;
    for (let i = 1; i < font.glyphs.length; i++) {
      const g = font.glyphs.get(i);
      if (g.unicode !== undefined && g.unicode !== null && !map.has(g.unicode)) {
        map.set(g.unicode, i);
      }
      if (Array.isArray(g.unicodes)) {
        g.unicodes.forEach((u) => {
          if (u !== undefined && u !== null && !map.has(u)) {
            map.set(u, i);
          }
        });
      }
    }
    return map;
  }

  function measureGlyphHeightByChars(font, uMap, candidateChars) {
    for (let k = 0; k < candidateChars.length; k++) {
      const ch = candidateChars[k];
      const idx = uMap.get(ch.codePointAt(0));
      if (idx !== undefined) {
        const g = font.glyphs.get(idx);
        if (g && g.path && g.path.commands && g.path.commands.length > 0) {
          const b = g.path.getBoundingBox();
          const h = b.y2 - b.y1;
          if (h > 20) return Math.round(b.y2);
        }
      }
    }
    return null;
  }

  function measureFontReferenceMetrics(font) {
    const upm = font.unitsPerEm || 1000;
    const uMap = buildUnicodeIndexMap(font);

    const measuredCap = measureGlyphHeightByChars(font, uMap, ["H", "I", "E", "T", "N", "M", "A"]);
    const measuredX = measureGlyphHeightByChars(font, uMap, ["x", "z", "v", "w", "n", "e", "o"]);

    const os2Table = (font && font.tables && font.tables.os2) ? font.tables.os2 : null;
    const os2Cap = os2Table ? os2Table.sCapHeight : 0;
    const os2X = os2Table ? os2Table.sxHeight : 0;

    const capHeight = measuredCap || (os2Cap > 20 ? os2Cap : Math.round(upm * 0.70));
    const xHeight = measuredX || (os2X > 20 ? os2X : Math.round(capHeight * 0.72));
    const ascender = Math.max(font.ascender || Math.round(upm * 0.80), capHeight);
    const descender = Math.min(font.descender || -Math.round(upm * 0.20), -Math.round(upm * 0.15));

    fontMetrics = {
      upm,
      ascender,
      descender,
      capHeight,
      xHeight,
      viewTop: Math.max(Math.round(ascender * 1.15), Math.round(capHeight * 1.32), Math.round(upm * 0.96)),
      viewBottom: Math.min(Math.round(descender * 1.25), -Math.round(upm * 0.30))
    };

    matchCapBtn.textContent = "Majuscule (H)";
    matchXBtn.textContent = "Minuscule (x)";
  }

  // Creer les lignes reperes dans Adobe Illustrator
  if (createGuidesBtn) createGuidesBtn.addEventListener("click", async () => {
    if (!loadedFont || !isCEP) return;
    if (!hostJsxReady) await ensureHostJsxLoaded();
    const { upm, ascender, capHeight, xHeight, descender } = fontMetrics;
    cs.evalScript(`FontMakerHost.createTypoGuides(${upm}, ${ascender}, ${capHeight}, ${xHeight}, ${descender})`, (raw) => {
      try {
        const res = JSON.parse(raw);
        if (res.ok) setStatus("Calque 'Reperes_FontMaker' créé sur votre plan de travail Illustrator !", "success");
        else setStatus(res.error || "Impossible de créer les repères.", "error");
      } catch (e) {
        setStatus("Erreur repères Illustrator.", "error");
      }
    });
  });

  // =========================================================================
  // 3. CATALOGUE & GRILLE VECTORIELLE DE TOUS LES GLYPHES POSSIBLES
  // =========================================================================

  function categorizeUnicode(u) {
    if (STANDARD_CAT_BY_UNICODE.has(u)) return STANDARD_CAT_BY_UNICODE.get(u);
    if (u >= 0x0041 && u <= 0x005A) return "upper";
    if (u >= 0x0061 && u <= 0x007A) return "lower";
    if (u >= 0x0030 && u <= 0x0039) return "digits";
    if (u >= 0x00C0 && u <= 0x024F) return "accents";
    if ((u >= 0x2000 && u <= 0x206F) || (u >= 0x20A0 && u <= 0x20CF) || (u >= 0x2100 && u <= 0x2BFF)) return "symbols";
    return "other";
  }

  function rebuildGlyphCatalog() {
    fullCatalog = [];
    if (!loadedFont) {
      applyCatalogFilters();
      return;
    }

    const uMap = buildUnicodeIndexMap(loadedFont);
    const seenGlyphIndices = new Set([0]);
    const seenUnicodes = new Set();

    // 1. Tous les emplacements standards (meme s'ils sont vides dans la police)
    STANDARD_SETS.forEach((group) => {
      Array.from(group.chars).forEach((ch) => {
        const u = ch.codePointAt(0);
        if (seenUnicodes.has(u)) return;
        seenUnicodes.add(u);

        const gIdx = uMap.has(u) ? uMap.get(u) : -1;
        if (gIdx >= 1) seenGlyphIndices.add(gIdx);

        const g = gIdx >= 1 ? loadedFont.glyphs.get(gIdx) : null;
        const key = "U:" + u;
        const hasContours = Boolean(g && g.path && g.path.commands && g.path.commands.length > 0);
        const rec = editRecords.get(key);
        const isMod = Boolean(rec && rec.isModified);
        const isEmptySlot = (gIdx === -1) || (u !== 32 && !hasContours && !isMod);

        fullCatalog.push({
          key,
          unicode: u,
          hex: "U+" + u.toString(16).toUpperCase().padStart(4, "0"),
          char: u === 32 ? "␣" : ch,
          rawChar: ch,
          glyphIndex: gIdx,
          name: (g && g.name) ? g.name : ("uni" + u.toString(16).toUpperCase().padStart(4, "0")),
          category: group.cat,
          hasContours,
          isEmptySlot,
          isModified: isMod
        });
      });
    });

    // 2. Tous les autres glyphes presents dans le fichier .OTF/.TTF
    for (let i = 1; i < loadedFont.glyphs.length; i++) {
      if (seenGlyphIndices.has(i)) continue;
      const g = loadedFont.glyphs.get(i);
      const u = (g.unicode !== undefined && g.unicode !== null)
        ? g.unicode
        : (Array.isArray(g.unicodes) && g.unicodes.length ? g.unicodes[0] : null);

      if (u !== null && seenUnicodes.has(u)) continue;
      if (u !== null) seenUnicodes.add(u);

      const hasContours = Boolean(g && g.path && g.path.commands && g.path.commands.length > 0);
      const key = u !== null ? ("U:" + u) : ("G:" + i);
      const rec = editRecords.get(key);
      const isMod = Boolean(rec && rec.isModified);

      if (u === null && !hasContours && g.advanceWidth === 0 && !isMod) continue;

      const ch = u !== null ? String.fromCodePoint(u) : "";
      fullCatalog.push({
        key,
        unicode: u,
        hex: u !== null ? ("U+" + u.toString(16).toUpperCase().padStart(4, "0")) : ("#" + i),
        char: ch ? (u === 32 ? "␣" : ch) : (g.name || ("#" + i)),
        rawChar: ch,
        glyphIndex: i,
        name: g.name || ("glyph" + i),
        category: u !== null ? categorizeUnicode(u) : "other",
        hasContours,
        isEmptySlot: !hasContours && u !== 32 && !isMod,
        isModified: isMod
      });
    }

    applyCatalogFilters();
  }

  function findCatalogItem(key) {
    for (let i = 0; i < fullCatalog.length; i++) {
      if (fullCatalog[i].key === key) return fullCatalog[i];
    }
    return null;
  }

  function applyCatalogFilters() {
    const q = glyphSearchInput.value.trim().toLowerCase();
    const hideEmpty = Boolean(hideEmptySlotsChk && hideEmptySlotsChk.checked);

    filteredCatalog = fullCatalog.filter((item) => {
      if (hideEmpty && item.isEmptySlot && !item.isModified) return false;
      if (activeCategory === "modified" && !item.isModified) return false;
      if (activeCategory !== "all" && activeCategory !== "modified" && item.category !== activeCategory) return false;

      if (q) {
        const matchChar = item.rawChar && item.rawChar.toLowerCase().indexOf(q) >= 0;
        const matchName = item.name && item.name.toLowerCase().indexOf(q) >= 0;
        const matchHex = item.hex && item.hex.toLowerCase().indexOf(q) >= 0;
        if (!matchChar && !matchName && !matchHex) return false;
      }
      return true;
    });

    glyphTotalCount.textContent = String(filteredCatalog.length);
    glyphGrid.innerHTML = "";
    renderedCellsByKey.clear();
    renderedCount = 0;
    renderNextCatalogBatch();
  }

  function renderNextCatalogBatch() {
    const slice = filteredCatalog.slice(renderedCount, renderedCount + PAGE_SIZE);
    const frag = document.createDocumentFragment();

    slice.forEach((item) => {
      const cellEl = createGlyphCellElement(item);
      renderedCellsByKey.set(item.key, cellEl);
      frag.appendChild(cellEl);
    });

    glyphGrid.appendChild(frag);
    renderedCount += slice.length;
    loadMoreGlyphsBtn.style.display = (renderedCount < filteredCatalog.length) ? "block" : "none";
    if (renderedCount < filteredCatalog.length) {
      loadMoreGlyphsBtn.textContent = `Afficher plus (${renderedCount} / ${filteredCatalog.length})`;
    }
  }

  loadMoreGlyphsBtn.addEventListener("click", () => renderNextCatalogBatch());

  glyphGridScroll.addEventListener("scroll", () => {
    if (renderedCount >= filteredCatalog.length) return;
    const nearBottom = glyphGridScroll.scrollTop + glyphGridScroll.clientHeight >= glyphGridScroll.scrollHeight - 90;
    if (nearBottom) renderNextCatalogBatch();
  });

  function buildCellSvgMarkup(item) {
    if (!loadedFont || item.glyphIndex < 1) {
      return `<span class="ghost-char">${escapeHtml(item.char)}</span>`;
    }
    const g = loadedFont.glyphs.get(item.glyphIndex);
    const hasPath = Boolean(g && g.path && g.path.commands && g.path.commands.length > 0);
    if (!hasPath && item.unicode !== 32) {
      return `<span class="ghost-char">${escapeHtml(item.char)}</span>`;
    }

    const { upm, capHeight, xHeight, viewTop, viewBottom } = fontMetrics;
    const vbH = viewTop - viewBottom;
    const adv = Math.max(g.advanceWidth || Math.round(upm * 0.5), Math.round(upm * 0.25));
    const vbW = Math.max(Math.round(upm * 1.15), Math.round(adv + upm * 0.24));
    const ox = Math.round((vbW - adv) * 0.5);

    const yBase = viewTop;
    const yCap = viewTop - capHeight;
    const yX = viewTop - xHeight;
    const d = hasPath ? g.path.toPathData(1) : "";
    const fillCol = item.isModified ? "#70c1a9" : "#f3f4f6";

    return (
      `<svg viewBox="0 0 ${vbW} ${vbH}" preserveAspectRatio="xMidYMid meet">` +
      `<line x1="0" y1="${yCap}" x2="${vbW}" y2="${yCap}" stroke="#70c1a9" stroke-opacity="0.30" stroke-width="1" vector-effect="non-scaling-stroke"/>` +
      `<line x1="0" y1="${yX}" x2="${vbW}" y2="${yX}" stroke="#ffffff" stroke-opacity="0.16" stroke-width="1" vector-effect="non-scaling-stroke"/>` +
      `<line x1="0" y1="${yBase}" x2="${vbW}" y2="${yBase}" stroke="#ea4c69" stroke-opacity="0.55" stroke-width="1" vector-effect="non-scaling-stroke"/>` +
      `<line x1="${ox}" y1="${yCap}" x2="${ox}" y2="${yBase + 40}" stroke="#ffffff" stroke-opacity="0.16" stroke-width="1" vector-effect="non-scaling-stroke"/>` +
      `<line x1="${ox + adv}" y1="${yCap}" x2="${ox + adv}" y2="${yBase + 40}" stroke="#ffffff" stroke-opacity="0.16" stroke-width="1" vector-effect="non-scaling-stroke"/>` +
      (d ? `<g transform="translate(${ox}, ${viewTop}) scale(1, -1)"><path d="${d}" fill="${fillCol}" fill-rule="nonzero"/></g>` : "") +
      `</svg>`
    );
  }

  function createGlyphCellElement(item) {
    const cell = document.createElement("div");
    const isSel = selectedKeys.has(item.key);
    const isMulti = selectedKeys.size > 1;
    cell.className = "glyph-cell" +
      (isSel ? " selected" : "") +
      (isSel && isMulti ? " multi-selected" : "") +
      (isSel && item.key === selectedKey ? " primary-selected" : "") +
      (item.isModified ? " modified" : "") +
      (item.isEmptySlot ? " empty-slot" : "");
    cell.dataset.key = item.key;
    cell.title = `${item.char} (${item.hex}) — Glisser un tracé ici • Maj+clic = sélection multiple`;

    const badgeRight = item.isModified
      ? `<span class="cell-dot" title="Glyphe ajouté ou modifié"></span>`
      : (item.isEmptySlot ? `<span class="cell-plus" title="Emplacement disponible">+</span>` : "");

    let heightInfo = item.hex;
    if (loadedFont && item.glyphIndex >= 1 && item.hasContours) {
      const g = loadedFont.glyphs.get(item.glyphIndex);
      const b = g.path.getBoundingBox();
      heightInfo = `${Math.round(b.y2 - b.y1)}u`;
    }

    cell.innerHTML =
      `<div class="cell-top"><span class="cell-char">${escapeHtml(item.char)}</span>${badgeRight}</div>` +
      `<div class="cell-svg-wrap">${buildCellSvgMarkup(item)}</div>` +
      `<div class="cell-bottom"><span>${escapeHtml(item.hex)}</span><span>${escapeHtml(heightInfo)}</span></div>`;

    cell.addEventListener("click", (e) => {
      const multi = Boolean(e && (e.shiftKey || e.metaKey || e.ctrlKey));
      if (multi && e) e.preventDefault();
      selectGlyphByKey(item.key, multi);
    });

    return cell;
  }

  function refreshSingleGridCell(key) {
    const item = findCatalogItem(key);
    if (!item) return;

    if (loadedFont && item.unicode !== null) {
      const uMap = buildUnicodeIndexMap(loadedFont);
      item.glyphIndex = uMap.has(item.unicode) ? uMap.get(item.unicode) : -1;
    }
    const g = (loadedFont && item.glyphIndex >= 1) ? loadedFont.glyphs.get(item.glyphIndex) : null;
    item.hasContours = Boolean(g && g.path && g.path.commands && g.path.commands.length > 0);
    const rec = editRecords.get(key);
    item.isModified = Boolean(rec && rec.isModified);
    item.isEmptySlot = (item.glyphIndex === -1) || (item.unicode !== 32 && !item.hasContours && !item.isModified);

    const existingEl = renderedCellsByKey.get(key);
    if (existingEl && existingEl.parentNode) {
      const replacement = createGlyphCellElement(item);
      existingEl.parentNode.replaceChild(replacement, existingEl);
      renderedCellsByKey.set(key, replacement);
    }
  }

  function cssEsc(val) {
    const s = String(val);
    if (typeof window.CSS !== "undefined" && typeof window.CSS.escape === "function") {
      return window.CSS.escape(s);
    }
    return s.replace(/([^a-zA-Z0-9_-])/g, "\\$1");
  }

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  // Filtres, recherche, zoom et plein ecran de la grille
  categoryPills.querySelectorAll(".pill-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      categoryPills.querySelectorAll(".pill-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      activeCategory = btn.dataset.cat;
      applyCatalogFilters();
    });
  });

  glyphSearchInput.addEventListener("input", () => applyCatalogFilters());
  if (hideEmptySlotsChk) hideEmptySlotsChk.addEventListener("change", () => applyCatalogFilters());

  gridZoomRange.addEventListener("input", () => {
    glyphGrid.style.setProperty("--cell-size", gridZoomRange.value + "px");
  });

  toggleMaxGridBtn.addEventListener("click", () => {
    const maxed = document.body.classList.toggle("grid-maximized");
    toggleMaxGridBtn.textContent = maxed ? "Réduire grille" : "Grille complète";
    if (!maxed) drawInspectorCanvas();
  });

  previewSizeRange.addEventListener("input", () => {
    previewBox.style.fontSize = previewSizeRange.value + "px";
  });

  // =========================================================================
  // 4. ENREGISTREMENTS NON-DESTRUCTIFS & EDITION DE TAILLE PAR GLYPHE
  // =========================================================================

  function cloneCommands(cmds) {
    return (cmds || []).map((c) => Object.assign({}, c));
  }

  function ensureOriginalSnapshot(key, unicode, glyphIndex) {
    if (originalSnapshots.has(key)) return originalSnapshots.get(key);
    if (loadedFont && glyphIndex >= 1) {
      const g = loadedFont.glyphs.get(glyphIndex);
      const rawCmds = (g && g.path && g.path.commands) ? g.path.commands : [];
      const cmds = cloneCommands(rawCmds);
      const hasContours = cmds.length > 0;
      const bbox = hasContours ? g.path.getBoundingBox() : { x1: 0, y1: 0, x2: 0, y2: 0 };
      const snap = {
        existed: true,
        glyphIndex,
        commands: cmds,
        hasContours,
        advanceWidth: g.advanceWidth || 0,
        name: g.name,
        unicode: g.unicode,
        unicodes: Array.isArray(g.unicodes) ? g.unicodes.slice() : (unicode !== null ? [unicode] : []),
        bbox
      };
      originalSnapshots.set(key, snap);
      return snap;
    }
    const emptySnap = { existed: false, glyphIndex: -1, hasContours: false };
    originalSnapshots.set(key, emptySnap);
    return emptySnap;
  }

  function ensureEditRecordForExisting(item) {
    if (editRecords.has(item.key)) return editRecords.get(item.key);
    if (!loadedFont || item.glyphIndex < 1) return null;

    ensureOriginalSnapshot(item.key, item.unicode, item.glyphIndex);
    const g = loadedFont.glyphs.get(item.glyphIndex);
    const cmds = (g && g.path && g.path.commands) ? g.path.commands : [];

    if (cmds.length === 0) {
      const recEmpty = {
        key: item.key,
        unicode: item.unicode,
        char: item.rawChar,
        glyphIndex: item.glyphIndex,
        normCmds: [],
        baseWidth: 0,
        baseHeight: 0,
        scalePct: 100,
        yMin: 0,
        lsb: g.advanceWidth || 250,
        rsb: 0,
        isCustomImported: false,
        isModified: false
      };
      editRecords.set(item.key, recEmpty);
      return recEmpty;
    }

    const b = g.path.getBoundingBox();
    const baseW = Math.max(0, b.x2 - b.x1);
    const baseH = Math.max(1e-3, b.y2 - b.y1);
    const normCmds = normalizeCommandsOrigin(cmds, b.x1, b.y1);

    const rec = {
      key: item.key,
      unicode: item.unicode,
      char: item.rawChar,
      glyphIndex: item.glyphIndex,
      normCmds,
      baseWidth: baseW,
      baseHeight: baseH,
      scalePct: 100,
      yMin: Math.round(b.y1),
      lsb: Math.round(b.x1),
      rsb: Math.round((g.advanceWidth || Math.round(b.x2 + 40)) - b.x2),
      isCustomImported: false,
      isModified: false
    };
    editRecords.set(item.key, rec);
    return rec;
  }

  function normalizeCommandsOrigin(cmds, minX, minY) {
    return cmds.map((c) => {
      const out = { type: c.type };
      if (c.x !== undefined) out.x = c.x - minX;
      if (c.y !== undefined) out.y = c.y - minY;
      if (c.x1 !== undefined) out.x1 = c.x1 - minX;
      if (c.y1 !== undefined) out.y1 = c.y1 - minY;
      if (c.x2 !== undefined) out.x2 = c.x2 - minX;
      if (c.y2 !== undefined) out.y2 = c.y2 - minY;
      return out;
    });
  }

  function applyRecordToGlyph(rec) {
    if (!loadedFont || !rec || rec.glyphIndex < 1) return;
    const store = loadedFont.glyphs && loadedFont.glyphs.glyphs;
    const prev = (store && store[rec.glyphIndex] !== undefined)
      ? (typeof store[rec.glyphIndex] === "function" ? loadedFont.glyphs.get(rec.glyphIndex) : store[rec.glyphIndex])
      : null;
    const s = Math.max(0.02, rec.scalePct / 100);
    const newPath = new opentype.Path();
    newPath.unitsPerEm = loadedFont.unitsPerEm || 1000;
    let advanceWidth = 250;

    if (rec.normCmds.length === 0) {
      advanceWidth = Math.max(0, Math.round(rec.lsb + rec.rsb));
    } else {
      rec.normCmds.forEach((c) => {
        const cmd = { type: c.type };
        if (c.x !== undefined) cmd.x = Math.round((rec.lsb + c.x * s) * 10) / 10;
        if (c.y !== undefined) cmd.y = Math.round((rec.yMin + c.y * s) * 10) / 10;
        if (c.x1 !== undefined) cmd.x1 = Math.round((rec.lsb + c.x1 * s) * 10) / 10;
        if (c.y1 !== undefined) cmd.y1 = Math.round((rec.yMin + c.y1 * s) * 10) / 10;
        if (c.x2 !== undefined) cmd.x2 = Math.round((rec.lsb + c.x2 * s) * 10) / 10;
        if (c.y2 !== undefined) cmd.y2 = Math.round((rec.yMin + c.y2 * s) * 10) / 10;
        newPath.commands.push(cmd);
      });
      advanceWidth = Math.max(10, Math.round(rec.lsb + rec.baseWidth * s + rec.rsb));
    }

    const glyphName = (prev && prev.name) ? prev.name : (rec.unicode !== null
      ? ("uni" + rec.unicode.toString(16).toUpperCase().padStart(4, "0"))
      : ("glyph" + rec.glyphIndex));

    const updatedGlyph = new opentype.Glyph({
      name: glyphName,
      unicode: rec.unicode !== null ? rec.unicode : undefined,
      unicodes: rec.unicode !== null ? [rec.unicode] : [],
      index: rec.glyphIndex,
      path: newPath,
      advanceWidth: advanceWidth
    });

    loadedFont.glyphs.glyphs[rec.glyphIndex] = updatedGlyph;
    if (rec.glyphIndex >= loadedFont.glyphs.length) {
      loadedFont.glyphs.length = rec.glyphIndex + 1;
    }
    loadedFont.numGlyphs = loadedFont.glyphs.length;
  }

  function updateSelectionClasses() {
    const isMulti = selectedKeys.size > 1;
    renderedCellsByKey.forEach((el, k) => {
      const sel = selectedKeys.has(k);
      el.classList.toggle("selected", sel);
      el.classList.toggle("multi-selected", sel && isMulti);
      el.classList.toggle("primary-selected", sel && k === selectedKey);
    });
  }

  function selectGlyphByKey(key, isMultiToggle) {
    if (isMultiToggle) {
      if (selectedKeys.has(key)) {
        if (selectedKeys.size > 1) {
          selectedKeys.delete(key);
          if (selectedKey === key) {
            const rem = Array.from(selectedKeys);
            selectedKey = rem[rem.length - 1];
          }
        }
      } else {
        selectedKeys.add(key);
        selectedKey = key;
      }
    } else {
      selectedKeys.clear();
      selectedKeys.add(key);
      selectedKey = key;
    }

    updateSelectionClasses();

    const item = findCatalogItem(selectedKey);
    if (charInput && item && item.rawChar && item.unicode !== 32) {
      if (Array.from(charInput.value.trim()).length <= 1) {
        charInput.value = item.rawChar;
      }
    }

    syncInspectorControls();
    drawInspectorCanvas();
  }

  function getSelectedRecordsList(requireContours) {
    if (!loadedFont) return [];
    const out = [];
    selectedKeys.forEach((k) => {
      const it = findCatalogItem(k);
      if (!it || it.glyphIndex < 1) return;
      const r = ensureEditRecordForExisting(it);
      if (!r) return;
      if (requireContours && r.normCmds.length === 0) return;
      if (!requireContours && r.normCmds.length === 0 && it.unicode !== 32) return;
      out.push(r);
    });
    return out;
  }

  function getSelectedRecord() {
    const item = findCatalogItem(selectedKey);
    if (item && loadedFont && item.glyphIndex >= 1) {
      const r = ensureEditRecordForExisting(item);
      if (r && (r.normCmds.length > 0 || item.unicode === 32)) return r;
    }
    const list = getSelectedRecordsList(true);
    if (list.length) return list[list.length - 1];
    const anyList = getSelectedRecordsList(false);
    return anyList.length ? anyList[anyList.length - 1] : null;
  }

  function syncInspectorControls() {
    const item = findCatalogItem(selectedKey);
    if (!item || !loadedFont) {
      if (selectedGlyphBadge) selectedGlyphBadge.textContent = "—";
      setInspectorInputsEnabled(false, false);
      inspectorMetricsLabel.textContent = "Sélectionnez un glyphe dans la grille";
      return;
    }

    if (selectedGlyphBadge) selectedGlyphBadge.textContent = `${item.char} (${item.hex})`;

    const anyRecs = getSelectedRecordsList(false);
    const contourRecs = getSelectedRecordsList(true);
    const rec = getSelectedRecord();

    if (!rec || anyRecs.length === 0) {
      setInspectorInputsEnabled(false, false);
      inspectorMetricsLabel.textContent = selectedKeys.size > 1
        ? `${selectedKeys.size} cases vides sélectionnées — glissez un tracé sur une case`
        : `Case "${item.rawChar || item.char}" vide — glissez un tracé Illustrator dessus`;
      return;
    }

    const hasContours = contourRecs.length > 0;
    const snap = originalSnapshots.get(rec.key);
    const hasOrigWithContours = Boolean(snap && snap.existed && snap.hasContours);

    setInspectorInputsEnabled(true, hasContours);
    restoreGlyphBtn.disabled = !anyRecs.some((r) => r.isModified);
    if (matchOrigBtn) matchOrigBtn.disabled = !(hasContours && hasOrigWithContours);

    const curHeight = rec.normCmds.length ? Math.round(rec.baseHeight * (rec.scalePct / 100)) : 0;
    const minSide = -Math.round((fontMetrics.upm || 1000) * 0.15);
    const maxSide = Math.round((fontMetrics.upm || 1000) * 0.35);

    if (glyphLsbRange) {
      glyphLsbRange.min = String(minSide);
      glyphLsbRange.max = String(maxSide);
      if (document.activeElement !== glyphLsbRange) {
        glyphLsbRange.value = String(Math.min(maxSide, Math.max(minSide, Math.round(rec.lsb))));
      }
    }
    if (glyphRsbRange) {
      glyphRsbRange.min = String(minSide);
      glyphRsbRange.max = String(maxSide);
      if (document.activeElement !== glyphRsbRange) {
        glyphRsbRange.value = String(Math.min(maxSide, Math.max(minSide, Math.round(rec.rsb))));
      }
    }

    if (document.activeElement !== glyphScaleRange) {
      glyphScaleRange.value = String(Math.min(300, Math.max(15, rec.scalePct)));
    }
    if (document.activeElement !== glyphScaleNum) {
      glyphScaleNum.value = String(Math.round(rec.scalePct * 10) / 10);
    }
    if (glyphHeightEmNum && document.activeElement !== glyphHeightEmNum) {
      glyphHeightEmNum.value = String(curHeight);
    }
    if (document.activeElement !== glyphYMinNum) {
      glyphYMinNum.value = String(Math.round(rec.yMin));
    }
    if (document.activeElement !== glyphLsbNum) {
      glyphLsbNum.value = String(Math.round(rec.lsb));
    }
    if (document.activeElement !== glyphRsbNum) {
      glyphRsbNum.value = String(Math.round(rec.rsb));
    }

    if (selectedKeys.size > 1) {
      const chars = [];
      selectedKeys.forEach((k) => {
        const it = findCatalogItem(k);
        if (it) chars.push(it.char);
      });
      const sample = chars.slice(0, 7).join(" ") + (chars.length > 7 ? "…" : "");
      inspectorMetricsLabel.textContent = `${selectedKeys.size} lettres sélectionnées (${sample}) • Taille : ${Math.round(rec.scalePct)}%`;
    } else {
      inspectorMetricsLabel.textContent = hasContours
        ? `Taille : ${Math.round(rec.scalePct)}% • Hauteur : ${curHeight} • Position Y : ${Math.round(rec.yMin)}`
        : `Espace sans contour • Chasse : ${Math.round(rec.lsb + rec.rsb)}u`;
    }
  }

  function setInspectorInputsEnabled(anyEnabled, contoursEnabled) {
    glyphScaleRange.disabled = !contoursEnabled;
    glyphScaleNum.disabled = !contoursEnabled;
    if (glyphHeightEmNum) glyphHeightEmNum.disabled = !contoursEnabled;
    glyphYMinNum.disabled = !contoursEnabled;
    glyphLsbNum.disabled = !anyEnabled;
    glyphRsbNum.disabled = !anyEnabled;
    if (glyphLsbRange) glyphLsbRange.disabled = !anyEnabled;
    if (glyphRsbRange) glyphRsbRange.disabled = !anyEnabled;

    matchCapBtn.disabled = !contoursEnabled;
    matchXBtn.disabled = !contoursEnabled;
    snapBaselineBtn.disabled = !contoursEnabled;
    if (flipGlyphYBtn) flipGlyphYBtn.disabled = !contoursEnabled;
    scaleNudgeBtns.forEach((b) => { b.disabled = !contoursEnabled; });
    if (!anyEnabled) {
      restoreGlyphBtn.disabled = true;
      if (matchOrigBtn) matchOrigBtn.disabled = true;
    }
  }

  function commitRecordsMutation(recs, immediatePreview) {
    if (!recs || !recs.length) return;
    recs.forEach((r) => {
      r.isModified = true;
      applyRecordToGlyph(r);
      refreshSingleGridCell(r.key);
    });
    syncInspectorControls();
    drawInspectorCanvas();
    updateFontMetaSummary();
    updateGlobalButtons();
    if (immediatePreview) refreshLivePreviewImmediate();
    else scheduleLivePreview();
  }

  function commitRecordMutation(rec, immediatePreview) {
    if (!rec) return;
    commitRecordsMutation([rec], immediatePreview);
  }

  // Controles de taille & marges (individuels ou multi-selection Maj+clic)
  glyphScaleRange.addEventListener("input", () => {
    const recs = getSelectedRecordsList(true);
    if (!recs.length) return;
    const val = parseFloat(glyphScaleRange.value) || 100;
    recs.forEach((r) => { r.scalePct = val; });
    commitRecordsMutation(recs, false);
  });
  glyphScaleRange.addEventListener("change", () => refreshLivePreviewImmediate());

  glyphScaleNum.addEventListener("input", () => {
    const recs = getSelectedRecordsList(true);
    if (!recs.length) return;
    const val = parseFloat(glyphScaleNum.value);
    if (!isFinite(val) || val < 2) return;
    const clamped = Math.min(600, val);
    recs.forEach((r) => { r.scalePct = clamped; });
    commitRecordsMutation(recs, false);
  });

  scaleNudgeBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const recs = getSelectedRecordsList(true);
      if (!recs.length) return;
      const delta = parseFloat(btn.dataset.scaleNudge) || 0;
      recs.forEach((r) => {
        r.scalePct = Math.max(5, Math.round((r.scalePct + delta) * 10) / 10);
      });
      commitRecordsMutation(recs, true);
    });
  });

  if (glyphHeightEmNum) {
    glyphHeightEmNum.addEventListener("input", () => {
      const recs = getSelectedRecordsList(true);
      if (!recs.length) return;
      const targetH = parseFloat(glyphHeightEmNum.value);
      if (!isFinite(targetH) || targetH < 5) return;
      recs.forEach((r) => {
        if (r.baseHeight > 1e-3) r.scalePct = (targetH / r.baseHeight) * 100;
      });
      commitRecordsMutation(recs, false);
    });
  }

  glyphYMinNum.addEventListener("input", () => {
    const recs = getSelectedRecordsList(true);
    if (!recs.length) return;
    const y = parseFloat(glyphYMinNum.value);
    if (!isFinite(y)) return;
    recs.forEach((r) => { r.yMin = y; });
    commitRecordsMutation(recs, false);
  });

  glyphLsbNum.addEventListener("input", () => {
    const recs = getSelectedRecordsList(false);
    if (!recs.length) return;
    const v = parseFloat(glyphLsbNum.value);
    if (!isFinite(v)) return;
    recs.forEach((r) => { r.lsb = v; });
    commitRecordsMutation(recs, false);
  });
  glyphLsbNum.addEventListener("change", () => {
    syncInspectorControls();
    refreshLivePreviewImmediate();
  });

  if (glyphLsbRange) {
    glyphLsbRange.addEventListener("input", () => {
      const recs = getSelectedRecordsList(false);
      if (!recs.length) return;
      const v = parseFloat(glyphLsbRange.value);
      if (!isFinite(v)) return;
      recs.forEach((r) => { r.lsb = v; });
      commitRecordsMutation(recs, false);
    });
    glyphLsbRange.addEventListener("change", () => refreshLivePreviewImmediate());
  }

  glyphRsbNum.addEventListener("input", () => {
    const recs = getSelectedRecordsList(false);
    if (!recs.length) return;
    const v = parseFloat(glyphRsbNum.value);
    if (!isFinite(v)) return;
    recs.forEach((r) => { r.rsb = v; });
    commitRecordsMutation(recs, false);
  });
  glyphRsbNum.addEventListener("change", () => {
    syncInspectorControls();
    refreshLivePreviewImmediate();
  });

  if (glyphRsbRange) {
    glyphRsbRange.addEventListener("input", () => {
      const recs = getSelectedRecordsList(false);
      if (!recs.length) return;
      const v = parseFloat(glyphRsbRange.value);
      if (!isFinite(v)) return;
      recs.forEach((r) => { r.rsb = v; });
      commitRecordsMutation(recs, false);
    });
    glyphRsbRange.addEventListener("change", () => refreshLivePreviewImmediate());
  }

  // Boutons d'alignement rapide 1-clic
  matchCapBtn.addEventListener("click", () => {
    const recs = getSelectedRecordsList(true);
    if (!recs.length) return;
    recs.forEach((r) => {
      if (r.baseHeight > 1e-3) r.scalePct = (fontMetrics.capHeight / r.baseHeight) * 100;
    });
    commitRecordsMutation(recs, true);
  });

  matchXBtn.addEventListener("click", () => {
    const recs = getSelectedRecordsList(true);
    if (!recs.length) return;
    recs.forEach((r) => {
      if (r.baseHeight > 1e-3) r.scalePct = (fontMetrics.xHeight / r.baseHeight) * 100;
    });
    commitRecordsMutation(recs, true);
  });

  if (matchOrigBtn) {
    matchOrigBtn.addEventListener("click", () => {
      const recs = getSelectedRecordsList(true);
      if (!recs.length) return;
      recs.forEach((r) => {
        const snap = originalSnapshots.get(r.key);
        if (snap && snap.existed && snap.hasContours && r.baseHeight > 1e-3) {
          const origH = Math.max(10, snap.bbox.y2 - snap.bbox.y1);
          r.scalePct = (origH / r.baseHeight) * 100;
          r.yMin = Math.round(snap.bbox.y1);
        }
      });
      commitRecordsMutation(recs, true);
    });
  }

  snapBaselineBtn.addEventListener("click", () => {
    const recs = getSelectedRecordsList(true);
    if (!recs.length) return;
    recs.forEach((r) => { r.yMin = 0; });
    commitRecordsMutation(recs, true);
  });

  if (flipGlyphYBtn) {
    flipGlyphYBtn.addEventListener("click", () => {
      const recs = getSelectedRecordsList(true);
      if (!recs.length) return;
      recs.forEach((rec) => {
        const h = rec.baseHeight;
        const flippedPath = new opentype.Path();
        rec.normCmds.forEach((c) => {
          const cmd = { type: c.type };
          if (c.x !== undefined) cmd.x = c.x;
          if (c.y !== undefined) cmd.y = h - c.y;
          if (c.x1 !== undefined) cmd.x1 = c.x1;
          if (c.y1 !== undefined) cmd.y1 = h - c.y1;
          if (c.x2 !== undefined) cmd.x2 = c.x2;
          if (c.y2 !== undefined) cmd.y2 = h - c.y2;
          flippedPath.commands.push(cmd);
        });
        const fixed = (!autoWindingChk || autoWindingChk.checked) ? normalizePathWinding(flippedPath) : flippedPath;
        const b = fixed.getBoundingBox();
        rec.normCmds = normalizeCommandsOrigin(fixed.commands, b.x1, b.y1);
        rec.baseWidth = Math.max(0, b.x2 - b.x1);
        rec.baseHeight = Math.max(1e-3, b.y2 - b.y1);
      });
      commitRecordsMutation(recs, true);
    });
  }

  // Restaurer le(s) glyphe(s) selectionne(s)
  restoreGlyphBtn.addEventListener("click", () => {
    if (!loadedFont) return;
    let needRefMeasure = false;
    selectedKeys.forEach((k) => {
      const item = findCatalogItem(k);
      const snap = originalSnapshots.get(k);
      if (!item || !snap) return;

      if (snap.existed && snap.glyphIndex >= 1) {
        const restoredPath = new opentype.Path();
        restoredPath.commands = cloneCommands(snap.commands);
        loadedFont.glyphs.glyphs[snap.glyphIndex] = new opentype.Glyph({
          name: snap.name,
          unicode: snap.unicode,
          unicodes: snap.unicodes.slice(),
          index: snap.glyphIndex,
          path: restoredPath,
          advanceWidth: snap.advanceWidth
        });
      } else if (item.glyphIndex >= 1) {
        loadedFont.glyphs.glyphs[item.glyphIndex] = new opentype.Glyph({
          name: "empty_" + item.glyphIndex,
          unicodes: [],
          index: item.glyphIndex,
          path: new opentype.Path(),
          advanceWidth: 0
        });
        item.glyphIndex = -1;
      }

      editRecords.delete(k);
      if (item.unicode === 72 || item.unicode === 120) needRefMeasure = true;
      refreshSingleGridCell(k);
    });

    if (needRefMeasure) measureFontReferenceMetrics(loadedFont);
    if (activeCategory === "modified") applyCatalogFilters();
    updateSelectionClasses();
    syncInspectorControls();
    drawInspectorCanvas();
    updateFontMetaSummary();
    updateGlobalButtons();
    refreshLivePreviewImmediate();
  });

  if (batchScaleDownBtn) batchScaleDownBtn.addEventListener("click", () => batchAdjustModified(0.95));
  if (batchScaleUpBtn) batchScaleUpBtn.addEventListener("click", () => batchAdjustModified(1.05));

  function batchAdjustModified(factor) {
    let count = 0;
    editRecords.forEach((rec) => {
      if (rec.isModified && rec.normCmds.length > 0) {
        rec.scalePct = Math.max(5, Math.round(rec.scalePct * factor * 10) / 10);
        applyRecordToGlyph(rec);
        refreshSingleGridCell(rec.key);
        count++;
      }
    });
    if (count > 0) {
      syncInspectorControls();
      drawInspectorCanvas();
      refreshLivePreviewImmediate();
    }
  }

  if (batchApplySpacingBtn) {
    batchApplySpacingBtn.addEventListener("click", () => {
      const cur = getSelectedRecord();
      const lsb = cur ? cur.lsb : (parseFloat(glyphLsbNum.value) || 48);
      const rsb = cur ? cur.rsb : (parseFloat(glyphRsbNum.value) || 48);
      let count = 0;
      editRecords.forEach((rec) => {
        if (rec.isModified && rec.normCmds.length > 0) {
          rec.lsb = lsb;
          rec.rsb = rsb;
          applyRecordToGlyph(rec);
          refreshSingleGridCell(rec.key);
          count++;
        }
      });
      if (count > 0) {
        syncInspectorControls();
        drawInspectorCanvas();
        refreshLivePreviewImmediate();
      }
    });
  }

  // =========================================================================
  // 5. CANVAS COMPARATEUR VISUEL (SIMPLE OU MULTI-LETTRES) + SOURIS DIRECTE
  // =========================================================================

  if (refLeftInput) refLeftInput.addEventListener("input", () => drawInspectorCanvas());
  if (refRightInput) refRightInput.addEventListener("input", () => drawInspectorCanvas());

  function findGlyphByChar(ch) {
    if (!loadedFont || !ch) return null;
    const arr = Array.from(ch);
    if (!arr.length) return null;
    const u = arr[0].codePointAt(0);
    if (!u) return null;
    const uMap = buildUnicodeIndexMap(loadedFont);
    const idx = uMap.get(u);
    return idx !== undefined ? loadedFont.glyphs.get(idx) : null;
  }

  function drawGlyphOnCanvas(ctx, glyph, ox, baselineY, k, fillStyle) {
    if (!glyph || !glyph.path || !glyph.path.commands || !glyph.path.commands.length) return;
    ctx.save();
    ctx.fillStyle = fillStyle;
    ctx.beginPath();
    glyph.path.commands.forEach((c) => {
      if (c.type === "M") ctx.moveTo(ox + c.x * k, baselineY - c.y * k);
      else if (c.type === "L") ctx.lineTo(ox + c.x * k, baselineY - c.y * k);
      else if (c.type === "C") {
        ctx.bezierCurveTo(
          ox + c.x1 * k, baselineY - c.y1 * k,
          ox + c.x2 * k, baselineY - c.y2 * k,
          ox + c.x * k, baselineY - c.y * k
        );
      } else if (c.type === "Q") {
        ctx.quadraticCurveTo(
          ox + c.x1 * k, baselineY - c.y1 * k,
          ox + c.x * k, baselineY - c.y * k
        );
      } else if (c.type === "Z") ctx.closePath();
    });
    ctx.fill("nonzero");
    ctx.restore();
  }

  function drawInspectorCanvas() {
    const dpr = window.devicePixelRatio || 1;
    const cssW = inspectorCanvas.clientWidth || 400;
    const cssH = inspectorCanvas.clientHeight || 192;

    if (inspectorCanvas.width !== Math.round(cssW * dpr) || inspectorCanvas.height !== Math.round(cssH * dpr)) {
      inspectorCanvas.width = Math.round(cssW * dpr);
      inspectorCanvas.height = Math.round(cssH * dpr);
    }

    const ctx = inspectorCanvas.getContext("2d");
    ctx.save();
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.fillStyle = "#101217";
    ctx.fillRect(0, 0, cssW, cssH);

    lastHandleRect = null;

    if (!loadedFont) {
      ctx.restore();
      return;
    }

    const { upm, ascender, descender, capHeight, xHeight, viewTop, viewBottom } = fontMetrics;
    const padTop = 18;
    const padBottom = 22;
    const usableH = Math.max(60, cssH - padTop - padBottom);
    const spanEm = Math.max(400, viewTop - viewBottom);
    const k = canvasInteraction ? canvasInteraction.lockedK : (usableH / spanEm);
    const baselineY = canvasInteraction ? canvasInteraction.lockedBaselineY : (padTop + viewTop * k);

    const guides = [
      { yEm: ascender, color: "rgba(148,154,170,0.16)", dash: [3, 3], label: "" },
      { yEm: capHeight, color: "rgba(112,193,169,0.62)", dash: [4, 3], label: "Maj. H" },
      { yEm: xHeight, color: "rgba(255,255,255,0.34)", dash: [4, 3], label: "Min. x" },
      { yEm: 0, color: "rgba(234,76,105,0.85)", dash: [], label: "Ligne 0" },
      { yEm: descender, color: "rgba(148,154,170,0.16)", dash: [3, 3], label: "" }
    ];

    ctx.font = "9.5px sans-serif";
    ctx.textAlign = "left";
    guides.forEach((g) => {
      const py = Math.round(baselineY - g.yEm * k) + 0.5;
      ctx.save();
      ctx.strokeStyle = g.color;
      ctx.lineWidth = 1;
      ctx.setLineDash(g.dash);
      ctx.beginPath();
      ctx.moveTo(0, py);
      ctx.lineTo(cssW, py);
      ctx.stroke();
      ctx.fillStyle = g.color;
      ctx.fillText(g.label, 5, py - 2);
      ctx.restore();
    });

    if (selectedKeys.size > 1) {
      const allSelItems = [];
      selectedKeys.forEach((kKey) => {
        const it = findCatalogItem(kKey);
        if (it) allSelItems.push(it);
      });
      const gapMulti = 10;
      const maxW = Math.max(120, cssW - 24);
      const visibleItems = [];
      let usedW = 0;

      for (let idx = allSelItems.length - 1; idx >= 0; idx--) {
        const it = allSelItems[idx];
        const g = (it.glyphIndex >= 1) ? loadedFont.glyphs.get(it.glyphIndex) : null;
        const adv = g ? (g.advanceWidth || Math.round(upm * 0.5)) : Math.round(upm * 0.5);
        const wPx = adv * k;
        const extra = visibleItems.length > 0 ? gapMulti : 0;
        if (visibleItems.length > 0 && (usedW + extra + wPx > maxW)) break;
        visibleItems.unshift({ item: it, glyph: g, adv: adv, wPx: wPx });
        usedW += extra + wPx;
      }

      let curOx = (cssW - usedW) * 0.5;
      lastCanvasTransform = { k, baselineY, centerOx: curOx };

      visibleItems.forEach((entry) => {
        const isPrimary = (entry.item.key === selectedKey);
        ctx.save();
        ctx.strokeStyle = isPrimary ? "rgba(112, 193, 169, 0.50)" : "rgba(255, 255, 255, 0.16)";
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(curOx, padTop - 4);
        ctx.lineTo(curOx, cssH - padBottom + 4);
        ctx.moveTo(curOx + entry.wPx, padTop - 4);
        ctx.lineTo(curOx + entry.wPx, cssH - padBottom + 4);
        ctx.stroke();
        ctx.restore();

        if (entry.glyph && entry.glyph.path && entry.glyph.path.commands.length > 0) {
          drawGlyphOnCanvas(ctx, entry.glyph, curOx, baselineY, k, isPrimary ? "#ffffff" : "rgba(243, 245, 248, 0.72)");
          const b = entry.glyph.path.getBoundingBox();
          const bx1 = curOx + b.x1 * k;
          const bx2 = curOx + b.x2 * k;
          const byTop = baselineY - b.y2 * k;
          const byBot = baselineY - b.y1 * k;
          ctx.save();
          ctx.strokeStyle = isPrimary ? "rgba(112, 193, 169, 0.85)" : "rgba(112, 193, 169, 0.32)";
          ctx.lineWidth = 1;
          ctx.strokeRect(bx1, byTop, Math.max(1, bx2 - bx1), Math.max(1, byBot - byTop));
          if (isPrimary || !lastHandleRect) {
            const hs = 9;
            ctx.fillStyle = "#70c1a9";
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.rect(bx2 - hs / 2, byTop - hs / 2, hs, hs);
            ctx.fill();
            ctx.stroke();
            lastHandleRect = { cx: bx2, cy: byTop, radius: 13 };
          }
          ctx.restore();
        } else {
          ctx.fillStyle = "rgba(255,255,255,0.14)";
          ctx.font = `bold ${Math.round(capHeight * 0.75 * k)}px sans-serif`;
          ctx.textAlign = "center";
          ctx.fillText(entry.item.rawChar || entry.item.char, curOx + entry.wPx * 0.5, baselineY);
        }
        curOx += entry.wPx + gapMulti;
      });

      ctx.restore();
      return;
    }

    const item = findCatalogItem(selectedKey);
    const centerGlyph = (item && item.glyphIndex >= 1) ? loadedFont.glyphs.get(item.glyphIndex) : null;
    const leftGlyph = findGlyphByChar((refLeftInput && refLeftInput.value) || "H");
    const rightGlyph = findGlyphByChar((refRightInput && refRightInput.value) || "x");

    const centerAdv = centerGlyph ? (centerGlyph.advanceWidth || Math.round(upm * 0.55)) : Math.round(upm * 0.55);
    const leftAdv = leftGlyph ? (leftGlyph.advanceWidth || Math.round(upm * 0.6)) : 0;
    const rightAdv = rightGlyph ? (rightGlyph.advanceWidth || Math.round(upm * 0.5)) : 0;

    const gapPx = 22;
    const centerWidthPx = centerAdv * k;
    const centerOx = (cssW - centerWidthPx) * 0.5;
    const leftOx = centerOx - gapPx - leftAdv * k;
    const rightOx = centerOx + centerWidthPx + gapPx;

    lastCanvasTransform = { k, baselineY, centerOx };

    if (leftGlyph) drawGlyphOnCanvas(ctx, leftGlyph, leftOx, baselineY, k, "rgba(140, 155, 175, 0.34)");
    if (rightGlyph) drawGlyphOnCanvas(ctx, rightGlyph, rightOx, baselineY, k, "rgba(140, 155, 175, 0.34)");

    ctx.save();
    ctx.strokeStyle = "rgba(112, 193, 169, 0.35)";
    ctx.setLineDash([2, 2]);
    ctx.beginPath();
    ctx.moveTo(centerOx, padTop - 4);
    ctx.lineTo(centerOx, cssH - padBottom + 4);
    ctx.moveTo(centerOx + centerWidthPx, padTop - 4);
    ctx.lineTo(centerOx + centerWidthPx, cssH - padBottom + 4);
    ctx.stroke();
    ctx.restore();

    if (centerGlyph && centerGlyph.path && centerGlyph.path.commands.length > 0) {
      drawGlyphOnCanvas(ctx, centerGlyph, centerOx, baselineY, k, "#ffffff");

      const b = centerGlyph.path.getBoundingBox();
      const bx1 = centerOx + b.x1 * k;
      const bx2 = centerOx + b.x2 * k;
      const byTop = baselineY - b.y2 * k;
      const byBot = baselineY - b.y1 * k;

      ctx.save();
      ctx.strokeStyle = "rgba(112, 193, 169, 0.80)";
      ctx.lineWidth = 1;
      ctx.strokeRect(bx1, byTop, Math.max(1, bx2 - bx1), Math.max(1, byBot - byTop));

      const hs = 9;
      ctx.fillStyle = "#70c1a9";
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.rect(bx2 - hs / 2, byTop - hs / 2, hs, hs);
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      lastHandleRect = { cx: bx2, cy: byTop, radius: 13 };
    } else if (item) {
      ctx.fillStyle = "rgba(255,255,255,0.14)";
      ctx.font = `bold ${Math.round(capHeight * k)}px sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(item.rawChar || item.char, cssW / 2, baselineY);
    }

    ctx.restore();
  }

  inspectorCanvas.addEventListener("mousemove", (e) => {
    const rect = inspectorCanvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;

    if (!canvasInteraction) {
      if (lastHandleRect && Math.hypot(mx - lastHandleRect.cx, my - lastHandleRect.cy) <= lastHandleRect.radius) {
        inspectorCanvas.style.cursor = "nwse-resize";
      } else {
        inspectorCanvas.style.cursor = "ns-resize";
      }
      return;
    }

    const recs = getSelectedRecordsList(true);
    if (!recs.length || !canvasInteraction.anchorRec) return;

    if (canvasInteraction.mode === "resize") {
      const newTopEm = (canvasInteraction.lockedBaselineY - my) / canvasInteraction.lockedK;
      const newHeightEm = Math.max(20, newTopEm - canvasInteraction.startYMin);
      const newPrimaryScale = (newHeightEm / canvasInteraction.anchorRec.baseHeight) * 100;
      const ratio = newPrimaryScale / Math.max(1, canvasInteraction.startScalePct);
      recs.forEach((r) => {
        const st = canvasInteraction.startMap.get(r.key);
        const baseScale = st ? st.scalePct : r.scalePct;
        r.scalePct = Math.min(600, Math.max(5, baseScale * ratio));
      });
      commitRecordsMutation(recs, false);
    } else if (canvasInteraction.mode === "moveY") {
      const dyEm = (canvasInteraction.startY - my) / canvasInteraction.lockedK;
      recs.forEach((r) => {
        const st = canvasInteraction.startMap.get(r.key);
        const baseY = st ? st.yMin : r.yMin;
        r.yMin = Math.round(baseY + dyEm);
      });
      commitRecordsMutation(recs, false);
    }
  });

  inspectorCanvas.addEventListener("mousedown", (e) => {
    if (!loadedFont || !lastCanvasTransform) return;
    const recs = getSelectedRecordsList(true);
    const anchorRec = getSelectedRecord();
    if (!recs.length || !anchorRec || !anchorRec.normCmds.length) return;

    const rect = inspectorCanvas.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    const my = e.clientY - rect.top;
    const onHandle = lastHandleRect && Math.hypot(mx - lastHandleRect.cx, my - lastHandleRect.cy) <= lastHandleRect.radius;

    const startMap = new Map();
    recs.forEach((r) => {
      startMap.set(r.key, { scalePct: r.scalePct, yMin: r.yMin });
    });

    canvasInteraction = {
      mode: onHandle ? "resize" : "moveY",
      anchorRec: anchorRec,
      startMap: startMap,
      startX: mx,
      startY: my,
      startYMin: anchorRec.yMin,
      startScalePct: anchorRec.scalePct,
      lockedK: lastCanvasTransform.k,
      lockedBaselineY: lastCanvasTransform.baselineY
    };
  });

  window.addEventListener("mouseup", () => {
    if (canvasInteraction) {
      canvasInteraction = null;
      drawInspectorCanvas();
      refreshLivePreviewImmediate();
    }
  });

  inspectorCanvas.addEventListener("wheel", (e) => {
    const recs = getSelectedRecordsList(true);
    if (!recs.length) return;
    e.preventDefault();
    const step = e.deltaY < 0 ? 1.5 : -1.5;
    recs.forEach((r) => {
      r.scalePct = Math.min(600, Math.max(5, Math.round((r.scalePct + step) * 10) / 10));
    });
    commitRecordsMutation(recs, false);
    scheduleLivePreview();
  }, { passive: false });

  // =========================================================================
  // 6. AUTO-CALIBRAGE INTELLIGENT & CAPTURE ILLUSTRATOR / IMPORT SVG
  // =========================================================================

  function computeSmartTargetPlacement(ch, existingSnap) {
    const mode = importSizeMode ? importSizeMode.value : "auto";
    const { upm, ascender, descender, capHeight, xHeight } = fontMetrics;

    if (mode === "fixed") {
      const pct = (parseFloat(defaultScalePct ? defaultScalePct.value : 70) || 70) / 100;
      const baseOff = parseFloat(defaultBaseline ? defaultBaseline.value : 0) || 0;
      return { targetHeight: Math.round(upm * pct), yMin: Math.round(baseOff) };
    }

    if (mode === "matchOrig" && existingSnap && existingSnap.existed && existingSnap.hasContours) {
      const origH = Math.max(20, existingSnap.bbox.y2 - existingSnap.bbox.y1);
      return { targetHeight: Math.round(origH), yMin: Math.round(existingSnap.bbox.y1) };
    }

    if ((ch >= "A" && ch <= "Z") || (ch >= "0" && ch <= "9") || ch === "Æ" || ch === "Œ" || ch === "Ø" || ch === "Ð") {
      return { targetHeight: capHeight, yMin: 0 };
    }
    if (SET_UPPER_ACCENT.has(ch)) {
      return { targetHeight: Math.round(capHeight * 1.22), yMin: 0 };
    }
    if (ch === "Ç") {
      const desc = Math.round(capHeight * 0.22);
      return { targetHeight: Math.round(capHeight + desc), yMin: -desc };
    }
    if (SET_LOWER_FLAT.has(ch)) {
      return { targetHeight: xHeight, yMin: 0 };
    }
    if (SET_LOWER_ASC.has(ch)) {
      return { targetHeight: Math.max(capHeight, Math.round(ascender * 0.95)), yMin: 0 };
    }
    if (SET_LOWER_ACCENT.has(ch)) {
      return { targetHeight: Math.round(xHeight * 1.36), yMin: 0 };
    }
    if (SET_LOWER_DESC.has(ch)) {
      const d = Math.round(Math.abs(descender) * 0.85);
      return { targetHeight: xHeight + d, yMin: -d };
    }
    if (ch === "ç") {
      const d = Math.round(Math.abs(descender) * 0.72);
      return { targetHeight: xHeight + d, yMin: -d };
    }
    if (ch === "j") {
      const d = Math.round(Math.abs(descender) * 0.85);
      return { targetHeight: Math.round(xHeight * 1.30) + d, yMin: -d };
    }

    if (existingSnap && existingSnap.existed && existingSnap.hasContours) {
      const origH = Math.max(20, existingSnap.bbox.y2 - existingSnap.bbox.y1);
      return { targetHeight: Math.round(origH), yMin: Math.round(existingSnap.bbox.y1) };
    }

    return { targetHeight: capHeight, yMin: 0 };
  }

  function registerImportedGlyph(char, rawUntransformedPath, forcedPlacement) {
    const unicode = char.codePointAt(0);
    const key = "U:" + unicode;

    let path = (!autoWindingChk || autoWindingChk.checked) ? normalizePathWinding(rawUntransformedPath) : rawUntransformedPath;
    const rawB = path.getBoundingBox();
    const rawW = Math.max(1e-3, rawB.x2 - rawB.x1);
    const rawH = Math.max(1e-3, rawB.y2 - rawB.y1);

    const uMap = buildUnicodeIndexMap(loadedFont);
    let targetIndex = uMap.has(unicode) ? uMap.get(unicode) : -1;

    const snap = ensureOriginalSnapshot(key, unicode, targetIndex);

    if (targetIndex === -1) {
      targetIndex = loadedFont.glyphs.length;
    }

    const placement = forcedPlacement || computeSmartTargetPlacement(char, snap);
    const preScale = placement.targetHeight / rawH;

    const scaledCmds = path.commands.map((c) => {
      const out = { type: c.type };
      if (c.x !== undefined) out.x = (c.x - rawB.x1) * preScale;
      if (c.y !== undefined) out.y = (c.y - rawB.y1) * preScale;
      if (c.x1 !== undefined) out.x1 = (c.x1 - rawB.x1) * preScale;
      if (c.y1 !== undefined) out.y1 = (c.y1 - rawB.y1) * preScale;
      if (c.x2 !== undefined) out.x2 = (c.x2 - rawB.x1) * preScale;
      if (c.y2 !== undefined) out.y2 = (c.y2 - rawB.y1) * preScale;
      return out;
    });

    const defaultSide = Math.round(fontMetrics.upm * 0.048);
    let lsb = defaultSide;
    let rsb = defaultSide;
    if (snap && snap.existed && snap.hasContours) {
      lsb = Math.max(5, Math.round(snap.bbox.x1));
      rsb = Math.max(5, Math.round(snap.advanceWidth - snap.bbox.x2));
    }

    const rec = {
      key,
      unicode,
      char,
      glyphIndex: targetIndex,
      normCmds: scaledCmds,
      baseWidth: rawW * preScale,
      baseHeight: rawH * preScale,
      scalePct: 100,
      yMin: placement.yMin,
      lsb,
      rsb,
      isCustomImported: true,
      isModified: true
    };

    editRecords.set(key, rec);
    applyRecordToGlyph(rec);

    if (unicode === 72 || unicode === 120) {
      measureFontReferenceMetrics(loadedFont);
    }

    if (!findCatalogItem(key)) {
      rebuildGlyphCatalog();
    } else {
      refreshSingleGridCell(key);
      if (activeCategory === "modified") applyCatalogFilters();
    }

    return key;
  }

  function registerImportedGlyphIntoItem(item, rawUntransformedPath) {
    if (item.unicode !== null && item.unicode !== undefined) {
      const targetChar = String.fromCodePoint(item.unicode);
      if (charInput && item.unicode !== 32) {
        charInput.value = targetChar;
      }
      return registerImportedGlyph(targetChar, rawUntransformedPath, null);
    }

    // Cas d'un glyphe non-Unicode (ex: ligature ou ornement "G:<index>" dans une police importee)
    const key = item.key;
    const targetIndex = item.glyphIndex;
    if (!loadedFont || targetIndex < 1) {
      throw new Error("Emplacement de glyphe invalide.");
    }

    const path = (!autoWindingChk || autoWindingChk.checked) ? normalizePathWinding(rawUntransformedPath) : rawUntransformedPath;
    const rawB = path.getBoundingBox();
    const rawW = Math.max(1e-3, rawB.x2 - rawB.x1);
    const rawH = Math.max(1e-3, rawB.y2 - rawB.y1);

    const snap = ensureOriginalSnapshot(key, null, targetIndex);
    const placement = computeSmartTargetPlacement("", snap);
    const preScale = placement.targetHeight / rawH;

    const scaledCmds = path.commands.map((c) => {
      const out = { type: c.type };
      if (c.x !== undefined) out.x = (c.x - rawB.x1) * preScale;
      if (c.y !== undefined) out.y = (c.y - rawB.y1) * preScale;
      if (c.x1 !== undefined) out.x1 = (c.x1 - rawB.x1) * preScale;
      if (c.y1 !== undefined) out.y1 = (c.y1 - rawB.y1) * preScale;
      if (c.x2 !== undefined) out.x2 = (c.x2 - rawB.x1) * preScale;
      if (c.y2 !== undefined) out.y2 = (c.y2 - rawB.y1) * preScale;
      return out;
    });

    const defaultSide = Math.round(fontMetrics.upm * 0.048);
    let lsb = defaultSide;
    let rsb = defaultSide;
    if (snap && snap.existed && snap.hasContours) {
      lsb = Math.max(5, Math.round(snap.bbox.x1));
      rsb = Math.max(5, Math.round(snap.advanceWidth - snap.bbox.x2));
    }

    const rec = {
      key: key,
      unicode: null,
      char: item.char,
      glyphIndex: targetIndex,
      normCmds: scaledCmds,
      baseWidth: rawW * preScale,
      baseHeight: rawH * preScale,
      scalePct: 100,
      yMin: placement.yMin,
      lsb: lsb,
      rsb: rsb,
      isCustomImported: true,
      isModified: true
    };

    editRecords.set(key, rec);
    applyRecordToGlyph(rec);
    refreshSingleGridCell(key);
    if (activeCategory === "modified") applyCatalogFilters();
    return key;
  }

  function flashDroppedCell(key) {
    const el = renderedCellsByKey.get(key);
    if (!el) return;
    el.classList.remove("just-dropped");
    void el.offsetWidth;
    el.classList.add("just-dropped");
    setTimeout(() => {
      el.classList.remove("just-dropped");
    }, 650);
  }

  function resolveDropTargetCell(e) {
    if (e.target && typeof e.target.closest === "function") {
      const direct = e.target.closest(".glyph-cell");
      if (direct) return direct;
    }
    // Tolerance pour l'espace de 7px entre deux cases de la grille
    const x = e.clientX;
    const y = e.clientY;
    const cells = glyphGrid.children;
    let bestCell = null;
    let bestDist = 11;
    for (let i = 0; i < cells.length; i++) {
      const c = cells[i];
      if (!c.classList || !c.classList.contains("glyph-cell")) continue;
      const r = c.getBoundingClientRect();
      const dx = x < r.left ? (r.left - x) : (x > r.right ? (x - r.right) : 0);
      const dy = y < r.top ? (r.top - y) : (y > r.bottom ? (y - r.bottom) : 0);
      const dist = Math.hypot(dx, dy);
      if (dist < bestDist) {
        bestDist = dist;
        bestCell = c;
      }
    }
    return bestCell;
  }

  function setActiveDragCell(cell) {
    glyphGridScroll.classList.add("grid-dragging");
    if (activeDragCell === cell) return;
    if (activeDragCell) {
      activeDragCell.classList.remove("drag-target");
    }
    activeDragCell = cell || null;
    if (activeDragCell) {
      activeDragCell.classList.add("drag-target");
    }
  }

  function autoScrollGridOnDrag(clientY) {
    const rect = glyphGridScroll.getBoundingClientRect();
    const edgeZone = 36;
    if (clientY >= rect.top && clientY < rect.top + edgeZone) {
      glyphGridScroll.scrollTop -= 12;
    } else if (clientY <= rect.bottom && clientY > rect.bottom - edgeZone) {
      glyphGridScroll.scrollTop += 12;
    }
  }

  function evalSelectionPathsAfterDrop(attemptsLeft, delayMs, callback) {
    setTimeout(() => {
      cs.evalScript("FontMakerHost.getSelectionPaths()", (rawRes) => {
        if ((!rawRes || rawRes === "EvalScript error." || rawRes === "undefined") && attemptsLeft > 1) {
          evalSelectionPathsAfterDrop(attemptsLeft - 1, 120, callback);
          return;
        }
        callback(rawRes);
      });
    }, delayMs);
  }

  glyphGridScroll.addEventListener("dragenter", (e) => {
    allowCepDrag(e);
    setActiveDragCell(resolveDropTargetCell(e));
  });

  glyphGridScroll.addEventListener("dragover", (e) => {
    allowCepDrag(e);
    autoScrollGridOnDrag(e.clientY);
    setActiveDragCell(resolveDropTargetCell(e));
  });

  glyphGridScroll.addEventListener("dragleave", (e) => {
    const rect = glyphGridScroll.getBoundingClientRect();
    if (e.clientX <= rect.left || e.clientX >= rect.right || e.clientY <= rect.top || e.clientY >= rect.bottom) {
      clearActiveDragCell();
    }
  });

  glyphGridScroll.addEventListener("drop", async (e) => {
    e.preventDefault();
    e.stopPropagation();

    const targetCell = resolveDropTargetCell(e) || activeDragCell;
    const targetKey = (targetCell && targetCell.dataset) ? targetCell.dataset.key : null;
    clearActiveDragCell();

    if (!targetKey) return;
    const item = findCatalogItem(targetKey);
    if (!item) return;

    // Lecture synchrone du DataTransfer avant tout appel asynchrone
    const rawFiles = (e.dataTransfer && e.dataTransfer.files) ? Array.from(e.dataTransfer.files) : [];
    const svgFiles = rawFiles.filter((f) => f && ((f.name && /\.svg$/i.test(f.name)) || f.type === "image/svg+xml"));

    let inlineSvgData = "";
    if (e.dataTransfer && typeof e.dataTransfer.getData === "function") {
      try {
        inlineSvgData = e.dataTransfer.getData("image/svg+xml") || "";
        if (!inlineSvgData) {
          const txt = e.dataTransfer.getData("text/plain") || e.dataTransfer.getData("text/html") || "";
          const m = txt.match(/<svg[\s\S]*?<\/svg>/i);
          if (m) inlineSvgData = m[0];
        }
      } catch (err) { /* ignore */ }
    }

    selectGlyphByKey(item.key);

    try {
      await ensureReadyFontBeforeCapture();

      // Cas 1 : Fichier .SVG glisse depuis le Finder / Explorateur directement sur la case
      if (svgFiles.length > 0) {
        const rawSvg = await readFileAsText(svgFiles[0]);
        const rawPath = svgToRawFlippedPath(rawSvg);
        const updatedKey = registerImportedGlyphIntoItem(item, rawPath);
        selectGlyphByKey(updatedKey);
        flashDroppedCell(updatedKey);
        updateFontMetaSummary();
        updateGlobalButtons();
        refreshLivePreviewImmediate();
        setStatus(`SVG incorporé directement dans "${item.char}" (${item.hex}) !`, "success");
        return;
      }

      // Cas 2 : Trace vectoriel glisse directement depuis le plan de travail Adobe Illustrator
      if (isCEP) {
        if (!hostJsxReady) {
          await ensureHostJsxLoaded();
        }
        setStatus(`Incorporation du tracé dans "${item.char}"...`);
        evalSelectionPathsAfterDrop(3, 45, (rawRes) => {
          try {
            const parsed = (rawRes && rawRes !== "EvalScript error.") ? JSON.parse(rawRes) : null;
            if (parsed && parsed.ok && parsed.items && parsed.items.length > 0) {
              const allPaths = [];
              parsed.items.forEach((it) => it.paths.forEach((p) => allPaths.push(p)));
              const rawOtfPath = illustratorPathsToRawPath(allPaths);
              const updatedKey = registerImportedGlyphIntoItem(item, rawOtfPath);
              selectGlyphByKey(updatedKey);
              flashDroppedCell(updatedKey);
              updateFontMetaSummary();
              updateGlobalButtons();
              refreshLivePreviewImmediate();
              setStatus(`Tracé incorporé dans "${item.char}" (${item.hex}) !`, "success");
            } else if (inlineSvgData) {
              const rawPath = svgToRawFlippedPath(inlineSvgData);
              const updatedKey = registerImportedGlyphIntoItem(item, rawPath);
              selectGlyphByKey(updatedKey);
              flashDroppedCell(updatedKey);
              updateFontMetaSummary();
              updateGlobalButtons();
              refreshLivePreviewImmediate();
              setStatus(`Tracé incorporé dans "${item.char}" (${item.hex}) !`, "success");
            } else {
              throw new Error((parsed && parsed.error) || "Erreur de communication avec Illustrator lors du dépôt.");
            }
          } catch (dropErr) {
            setStatus(dropErr.message, "error");
          }
        });
        return;
      }

      // Cas 3 : Mode navigateur Web (texte SVG glisse)
      if (inlineSvgData) {
        const rawPath = svgToRawFlippedPath(inlineSvgData);
        const updatedKey = registerImportedGlyphIntoItem(item, rawPath);
        selectGlyphByKey(updatedKey);
        flashDroppedCell(updatedKey);
        updateFontMetaSummary();
        updateGlobalButtons();
        refreshLivePreviewImmediate();
        setStatus(`Tracé incorporé dans "${item.char}" (${item.hex}) !`, "success");
        return;
      }

      setStatus("Glissez un tracé depuis Illustrator (ou un fichier .SVG) sur cette case.", "error");
    } catch (err) {
      setStatus("Erreur dépôt : " + err.message, "error");
    }
  });

  // Assure qu'une police de travail existe avant toute capture AI ou import SVG
  async function ensureReadyFontBeforeCapture() {
    await ensureOpentypeLoaded();
    if (!loadedFont) {
      initBlankFont(familyNameInput.value.trim() || "Une typo Fontastik !", true);
    }
  }

  // CAPTURE DIRECTE DEPUIS ILLUSTRATOR
  if (captureAiBtn) captureAiBtn.addEventListener("click", async () => {
    if (!isCEP) {
      setStatus("Cette fonction s'utilise directement dans le panneau Adobe Illustrator.", "error");
      return;
    }

    const chars = Array.from((charInput ? charInput.value : "").trim());
    if (chars.length === 0) {
      setStatus("Saisissez au moins un caractère cible (ex: A).", "error");
      return;
    }

    try {
      await ensureReadyFontBeforeCapture();
      if (!hostJsxReady) {
        await ensureHostJsxLoaded();
      }
    } catch (e) {
      setStatus("Erreur initialisation moteur : " + e.message, "error");
      return;
    }

    setStatus("Capture de la sélection Illustrator...");
    cs.evalScript("FontMakerHost.getSelectionPaths()", (rawRes) => {
      try {
        if (!rawRes || rawRes === "EvalScript error.") {
          throw new Error("Erreur de communication ExtendScript avec Illustrator.");
        }
        const data = JSON.parse(rawRes);
        if (!data.ok) throw new Error(data.error || "Sélection invalide.");

        const items = data.items;
        let lastKey = null;

        if (chars.length === 1) {
          const allPaths = [];
          items.forEach((it) => it.paths.forEach((p) => allPaths.push(p)));
          const rawOtfPath = illustratorPathsToRawPath(allPaths);
          lastKey = registerImportedGlyph(chars[0], rawOtfPath, null);
          setStatus(`"${chars[0]}" capturé ! Ajustez sa taille avec le curseur ou la poignée bleue.`, "success");
        } else {
          if (items.length !== chars.length) {
            throw new Error(
              `${chars.length} caractères saisis ("${chars.join("")}") mais ${items.length} objets sélectionnés. ` +
              `Groupez (Cmd/Ctrl+G) les accents à leur lettre ou saisissez un seul caractère.`
            );
          }
          items.sort((a, b) => a.bounds[0] - b.bounds[0]);

          const firstRawB = computeIllustratorRawBounds(items[0].paths);
          const firstRawH = Math.max(1e-3, firstRawB.maxY - firstRawB.minY);
          const firstPlacement = computeSmartTargetPlacement(chars[0], null);
          const batchScale = firstPlacement.targetHeight / firstRawH;
          const refBottom = firstRawB.minY - (firstPlacement.yMin / batchScale);

          chars.forEach((ch, idx) => {
            const b = computeIllustratorRawBounds(items[idx].paths);
            const itemH = Math.max(1e-3, b.maxY - b.minY) * batchScale;
            const itemYMin = Math.round((b.minY - refBottom) * batchScale);
            const rawOtfPath = illustratorPathsToRawPath(items[idx].paths);
            lastKey = registerImportedGlyph(ch, rawOtfPath, { targetHeight: itemH, yMin: itemYMin });
          });

          setStatus(`${chars.length} glyphes (${chars.join("")}) capturés en lot !`, "success");
        }

        if (lastKey) selectGlyphByKey(lastKey);
        updateFontMetaSummary();
        updateGlobalButtons();
        refreshLivePreviewImmediate();
      } catch (err) {
        setStatus(err.message, "error");
      }
    });
  });

  function computeIllustratorRawBounds(aiPaths) {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    aiPaths.forEach((p) => {
      p.pts.forEach((pt) => {
        if (pt[0] < minX) minX = pt[0];
        if (pt[0] > maxX) maxX = pt[0];
        if (pt[1] < minY) minY = pt[1];
        if (pt[1] > maxY) maxY = pt[1];
      });
    });
    return { minX, minY, maxX, maxY };
  }

  function illustratorPathsToRawPath(aiPaths) {
    const otfPath = new opentype.Path();
    const EPS = 1e-3;
    aiPaths.forEach((sub) => {
      const pts = sub.pts;
      const n = pts.length;
      if (n < 2) return;
      otfPath.moveTo(pts[0][0], pts[0][1]);
      const segCount = sub.closed ? n : n - 1;
      for (let i = 0; i < segCount; i++) {
        const curr = pts[i];
        const next = pts[(i + 1) % n];
        const ax0 = curr[0], ay0 = curr[1], rx0 = curr[4], ry0 = curr[5];
        const ax1 = next[0], ay1 = next[1], lx1 = next[2], ly1 = next[3];
        const isStraight =
          Math.abs(rx0 - ax0) < EPS && Math.abs(ry0 - ay0) < EPS &&
          Math.abs(lx1 - ax1) < EPS && Math.abs(ly1 - ay1) < EPS;
        if (isStraight) otfPath.lineTo(ax1, ay1);
        else otfPath.curveTo(rx0, ry0, lx1, ly1, ax1, ay1);
      }
      if (sub.closed) otfPath.close();
    });
    return otfPath;
  }

  // IMPORT DEPUIS FICHIER(S) SVG
  async function handleSvgFiles(files) {
    let injected = [];
    let lastKey = null;

    try {
      await ensureReadyFontBeforeCapture();

      for (let f = 0; f < files.length; f++) {
        const file = files[f];
        const rawSvg = await readFileAsText(file);
        let targetChar = "";
        const selItem = findCatalogItem(selectedKey);
        const selChar = (selItem && selItem.rawChar && selItem.unicode !== 32) ? selItem.rawChar : "";
        if (files.length === 1) {
          const typed = charInput ? Array.from(charInput.value.trim()) : [];
          targetChar = inferCharFromFilename(file.name) || typed[0] || selChar;
        } else {
          targetChar = inferCharFromFilename(file.name);
        }

        if (!targetChar) {
          throw new Error(`Caractère introuvable pour "${file.name}". Saisissez une cible ou nommez le fichier A.svg / U+00E9.svg.`);
        }

        const rawPath = svgToRawFlippedPath(rawSvg);
        lastKey = registerImportedGlyph(targetChar, rawPath, null);
        injected.push(targetChar);
      }

      if (lastKey) selectGlyphByKey(lastKey);
      updateFontMetaSummary();
      updateGlobalButtons();
      refreshLivePreviewImmediate();
      setStatus(`SVG importé(s) (${injected.join(", ")}) — ajustez la taille dans la section 2 si besoin.`, "success");
    } catch (err) {
      setStatus("Erreur SVG : " + err.message, "error");
    }
  }

  function inferCharFromFilename(filename) {
    const base = filename.replace(/\.svg$/i, "").trim();
    const uniMatch = base.match(/^(?:U\+|uni)([0-9A-Fa-f]{4,6})$/i);
    if (uniMatch) return String.fromCodePoint(parseInt(uniMatch[1], 16));
    const chars = Array.from(base);
    return chars.length === 1 ? chars[0] : "";
  }

  function svgToRawFlippedPath(rawSvg) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawSvg, "image/svg+xml");
    const svgEl = doc.querySelector("svg");
    if (!svgEl) throw new Error("Balise <svg> introuvable.");

    const dList = extractAllSvgPathStrings(doc);
    if (dList.length === 0) throw new Error("Aucune forme vectorielle trouvée dans le SVG.");

    const otfPath = new opentype.Path();
    dList.forEach((d) => appendSvgPathData(otfPath, d, (x) => x, (y) => -y));
    return otfPath;
  }

  function extractAllSvgPathStrings(doc) {
    const out = [];
    const els = doc.querySelectorAll("path, rect, circle, ellipse, polygon, polyline, line");
    els.forEach((el) => {
      const tag = el.tagName.toLowerCase();
      if (tag === "path") {
        const d = el.getAttribute("d");
        if (d) out.push(d);
      } else if (tag === "rect") {
        const x = parseFloat(el.getAttribute("x")) || 0;
        const y = parseFloat(el.getAttribute("y")) || 0;
        const w = parseFloat(el.getAttribute("width")) || 0;
        const h = parseFloat(el.getAttribute("height")) || 0;
        if (w > 0 && h > 0) out.push(`M${x} ${y} H${x + w} V${y + h} H${x} Z`);
      } else if (tag === "circle" || tag === "ellipse") {
        const cx = parseFloat(el.getAttribute("cx")) || 0;
        const cy = parseFloat(el.getAttribute("cy")) || 0;
        const rx = tag === "circle" ? (parseFloat(el.getAttribute("r")) || 0) : (parseFloat(el.getAttribute("rx")) || 0);
        const ry = tag === "circle" ? rx : (parseFloat(el.getAttribute("ry")) || 0);
        if (rx > 0 && ry > 0) {
          const k = 0.5522847498;
          const ox = rx * k, oy = ry * k;
          out.push(
            `M${cx - rx} ${cy} C${cx - rx} ${cy - oy} ${cx - ox} ${cy - ry} ${cx} ${cy - ry} ` +
            `C${cx + ox} ${cy - ry} ${cx + rx} ${cy - oy} ${cx + rx} ${cy} ` +
            `C${cx + rx} ${cy + oy} ${cx + ox} ${cy + ry} ${cx} ${cy + ry} ` +
            `C${cx - ox} ${cy + ry} ${cx - rx} ${cy + oy} ${cx - rx} ${cy} Z`
          );
        }
      } else if (tag === "polygon" || tag === "polyline") {
        const pts = (el.getAttribute("points") || "").trim().split(/[\s,]+/).map(Number);
        if (pts.length >= 4) {
          let d = `M${pts[0]} ${pts[1]}`;
          for (let i = 2; i + 1 < pts.length; i += 2) d += ` L${pts[i]} ${pts[i + 1]}`;
          if (tag === "polygon") d += " Z";
          out.push(d);
        }
      } else if (tag === "line") {
        const x1 = parseFloat(el.getAttribute("x1")) || 0, y1 = parseFloat(el.getAttribute("y1")) || 0;
        const x2 = parseFloat(el.getAttribute("x2")) || 0, y2 = parseFloat(el.getAttribute("y2")) || 0;
        out.push(`M${x1} ${y1} L${x2} ${y2}`);
      }
    });
    return out;
  }

  function appendSvgPathData(otfPath, d, tx, ty) {
    const tokens = d.match(/([MmLlHhVvCcSsQqTtAaZz])|([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)/g);
    if (!tokens) return;

    let i = 0, cmd = "", lastCmd = "";
    let curX = 0, curY = 0, startX = 0, startY = 0, lastCtrlX = 0, lastCtrlY = 0;

    const nextNum = () => parseFloat(tokens[i++]);
    const isCmd = (t) => /^[MmLlHhVvCcSsQqTtAaZz]$/.test(t);

    while (i < tokens.length) {
      if (isCmd(tokens[i])) cmd = tokens[i++];
      else if (cmd === "M") cmd = "L";
      else if (cmd === "m") cmd = "l";

      switch (cmd) {
        case "M":
        case "m": {
          const x = nextNum() + (cmd === "m" ? curX : 0);
          const y = nextNum() + (cmd === "m" ? curY : 0);
          otfPath.moveTo(tx(x), ty(y));
          curX = startX = x; curY = startY = y;
          break;
        }
        case "L":
        case "l": {
          const x = nextNum() + (cmd === "l" ? curX : 0);
          const y = nextNum() + (cmd === "l" ? curY : 0);
          otfPath.lineTo(tx(x), ty(y));
          curX = x; curY = y;
          break;
        }
        case "H":
        case "h": {
          const x = nextNum() + (cmd === "h" ? curX : 0);
          otfPath.lineTo(tx(x), ty(curY));
          curX = x;
          break;
        }
        case "V":
        case "v": {
          const y = nextNum() + (cmd === "v" ? curY : 0);
          otfPath.lineTo(tx(curX), ty(y));
          curY = y;
          break;
        }
        case "C":
        case "c": {
          const dx = cmd === "c" ? curX : 0, dy = cmd === "c" ? curY : 0;
          const x1 = nextNum() + dx, y1 = nextNum() + dy;
          const x2 = nextNum() + dx, y2 = nextNum() + dy;
          const x = nextNum() + dx, y = nextNum() + dy;
          otfPath.curveTo(tx(x1), ty(y1), tx(x2), ty(y2), tx(x), ty(y));
          lastCtrlX = x2; lastCtrlY = y2; curX = x; curY = y;
          break;
        }
        case "S":
        case "s": {
          const dx = cmd === "s" ? curX : 0, dy = cmd === "s" ? curY : 0;
          const x1 = /[CcSs]/.test(lastCmd) ? 2 * curX - lastCtrlX : curX;
          const y1 = /[CcSs]/.test(lastCmd) ? 2 * curY - lastCtrlY : curY;
          const x2 = nextNum() + dx, y2 = nextNum() + dy;
          const x = nextNum() + dx, y = nextNum() + dy;
          otfPath.curveTo(tx(x1), ty(y1), tx(x2), ty(y2), tx(x), ty(y));
          lastCtrlX = x2; lastCtrlY = y2; curX = x; curY = y;
          break;
        }
        case "Q":
        case "q": {
          const dx = cmd === "q" ? curX : 0, dy = cmd === "q" ? curY : 0;
          const x1 = nextNum() + dx, y1 = nextNum() + dy;
          const x = nextNum() + dx, y = nextNum() + dy;
          otfPath.quadraticCurveTo(tx(x1), ty(y1), tx(x), ty(y));
          lastCtrlX = x1; lastCtrlY = y1; curX = x; curY = y;
          break;
        }
        case "T":
        case "t": {
          const dx = cmd === "t" ? curX : 0, dy = cmd === "t" ? curY : 0;
          const x1 = /[QqTt]/.test(lastCmd) ? 2 * curX - lastCtrlX : curX;
          const y1 = /[QqTt]/.test(lastCmd) ? 2 * curY - lastCtrlY : curY;
          const x = nextNum() + dx, y = nextNum() + dy;
          otfPath.quadraticCurveTo(tx(x1), ty(y1), tx(x), ty(y));
          lastCtrlX = x1; lastCtrlY = y1; curX = x; curY = y;
          break;
        }
        case "A":
        case "a": {
          const dx = cmd === "a" ? curX : 0, dy = cmd === "a" ? curY : 0;
          nextNum(); nextNum(); nextNum(); nextNum(); nextNum();
          const x = nextNum() + dx, y = nextNum() + dy;
          otfPath.lineTo(tx(x), ty(y));
          curX = x; curY = y;
          break;
        }
        case "Z":
        case "z": {
          otfPath.close();
          curX = startX; curY = startY;
          break;
        }
      }
      lastCmd = cmd;
    }
  }

  // =========================================================================
  // 7. NORMALISATION DU SENS DES CONTOURS (TROUS INTERIEURS O, A, B, e, 8)
  // =========================================================================

  function normalizePathWinding(otfPath) {
    const contours = splitContours(otfPath.commands);
    if (!contours.length) return otfPath;

    const analyzed = contours.map((cmds) => {
      const poly = sampleContourPolygon(cmds, 12);
      const area = signedPolygonArea(poly);
      return { cmds, poly, area, absArea: Math.abs(area) };
    });

    const fixedPath = new opentype.Path();
    analyzed.forEach((c, idx) => {
      if (!c.poly.length) {
        c.cmds.forEach((cmd) => fixedPath.commands.push(cmd));
        return;
      }
      const testPt = c.poly[0];
      let depth = 0;
      analyzed.forEach((other, j) => {
        if (idx === j || other.absArea <= c.absArea) return;
        if (pointInPolygon(testPt, other.poly)) depth++;
      });

      const shouldBePositive = (depth % 2 === 0);
      const isPositive = c.area >= 0;
      const outCmds = (shouldBePositive !== isPositive) ? reverseContourCommands(c.cmds) : c.cmds;
      outCmds.forEach((cmd) => fixedPath.commands.push(cmd));
    });

    return fixedPath;
  }

  function splitContours(commands) {
    const contours = [];
    let current = [];
    commands.forEach((cmd) => {
      if (cmd.type === "M") {
        if (current.length) contours.push(current);
        current = [cmd];
      } else {
        current.push(cmd);
      }
    });
    if (current.length) contours.push(current);
    return contours;
  }

  function sampleContourPolygon(cmds, steps) {
    const pts = [];
    let cx = 0, cy = 0;
    cmds.forEach((cmd) => {
      if (cmd.type === "M" || cmd.type === "L") {
        cx = cmd.x; cy = cmd.y;
        pts.push([cx, cy]);
      } else if (cmd.type === "C") {
        for (let s = 1; s <= steps; s++) {
          const t = s / steps, mt = 1 - t;
          pts.push([
            mt * mt * mt * cx + 3 * mt * mt * t * cmd.x1 + 3 * mt * t * t * cmd.x2 + t * t * t * cmd.x,
            mt * mt * mt * cy + 3 * mt * mt * t * cmd.y1 + 3 * mt * t * t * cmd.y2 + t * t * t * cmd.y
          ]);
        }
        cx = cmd.x; cy = cmd.y;
      } else if (cmd.type === "Q") {
        for (let s = 1; s <= steps; s++) {
          const t = s / steps, mt = 1 - t;
          pts.push([
            mt * mt * cx + 2 * mt * t * cmd.x1 + t * t * cmd.x,
            mt * mt * cy + 2 * mt * t * cmd.y1 + t * t * cmd.y
          ]);
        }
        cx = cmd.x; cy = cmd.y;
      }
    });
    return pts;
  }

  function signedPolygonArea(pts) {
    let area = 0;
    for (let i = 0; i < pts.length; i++) {
      const p1 = pts[i];
      const p2 = pts[(i + 1) % pts.length];
      area += (p1[0] * p2[1] - p2[0] * p1[1]);
    }
    return area * 0.5;
  }

  function pointInPolygon(pt, vs) {
    const x = pt[0], y = pt[1];
    let inside = false;
    for (let i = 0, j = vs.length - 1; i < vs.length; j = i++) {
      const xi = vs[i][0], yi = vs[i][1], xj = vs[j][0], yj = vs[j][1];
      const intersect = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-9) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function reverseContourCommands(cmds) {
    if (!cmds.length || cmds[0].type !== "M") return cmds;
    const startX = cmds[0].x, startY = cmds[0].y;
    let isClosed = false;
    const segs = [];
    let px = startX, py = startY;

    for (let i = 1; i < cmds.length; i++) {
      const c = cmds[i];
      if (c.type === "Z") {
        isClosed = true;
        if (Math.hypot(px - startX, py - startY) > 1e-3) {
          segs.push({ type: "L", fromX: px, fromY: py, x: startX, y: startY });
          px = startX; py = startY;
        }
      } else if (c.type === "L") {
        segs.push({ type: "L", fromX: px, fromY: py, x: c.x, y: c.y });
        px = c.x; py = c.y;
      } else if (c.type === "C") {
        segs.push({ type: "C", fromX: px, fromY: py, x1: c.x1, y1: c.y1, x2: c.x2, y2: c.y2, x: c.x, y: c.y });
        px = c.x; py = c.y;
      } else if (c.type === "Q") {
        segs.push({ type: "Q", fromX: px, fromY: py, x1: c.x1, y1: c.y1, x: c.x, y: c.y });
        px = c.x; py = c.y;
      }
    }

    if (!segs.length) return cmds;
    const rev = [{ type: "M", x: px, y: py }];
    for (let i = segs.length - 1; i >= 0; i--) {
      const s = segs[i];
      if (s.type === "L") rev.push({ type: "L", x: s.fromX, y: s.fromY });
      else if (s.type === "C") rev.push({ type: "C", x1: s.x2, y1: s.y2, x2: s.x1, y2: s.y1, x: s.fromX, y: s.fromY });
      else if (s.type === "Q") rev.push({ type: "Q", x1: s.x1, y1: s.y1, x: s.fromX, y: s.fromY });
    }
    if (isClosed) rev.push({ type: "Z" });
    return rev;
  }

  // =========================================================================
  // 8. GENERATION LIGHT / BOLD / ITALIC, APERCU LIVE & EXPORT EN SOUS-DOSSIER
  // =========================================================================

  const EXPORT_STYLES = [
    { key: "regular", subName: "Regular", ribbiSub: "Regular", id1Suffix: "",       weight: 400, fsSel: 0x40, macStyle: 0, italicAngle: 0 },
    { key: "light",   subName: "Light",   ribbiSub: "Regular", id1Suffix: " Light", weight: 300, fsSel: 0x40, macStyle: 0, italicAngle: 0 },
    { key: "bold",    subName: "Bold",    ribbiSub: "Bold",    id1Suffix: "",       weight: 700, fsSel: 0x20, macStyle: 1, italicAngle: 0 },
    { key: "italic",  subName: "Italic",  ribbiSub: "Italic",  id1Suffix: "",       weight: 400, fsSel: 0x01, macStyle: 2, italicAngle: -11 }
  ];

  function sanitizeFamilyDisplayName(rawFamilyName) {
    const cleanRaw = String(rawFamilyName || "")
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201C\u201D]/g, '"')
      .replace(/[\u2013\u2014]/g, "-")
      .replace(/[^\x20-\xFF]/g, "")
      .trim();
    return cleanRaw || "Une typo Fontastik !";
  }

  function applyCustomFamilyName(font, rawFamilyName, bumpVersion, styleSpec) {
    const family = sanitizeFamilyDisplayName(rawFamilyName);
    const spec = styleSpec || EXPORT_STYLES[0];
    const asciiBase = (typeof family.normalize === "function")
      ? family.normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      : family;
    const psFamily = asciiBase.replace(/[^A-Za-z0-9]/g, "") || "UneTypoFontastik";
    const psSub = spec.subName.replace(/[^A-Za-z0-9]/g, "") || "Regular";
    const id1Family = family + (spec.id1Suffix || "");
    const full = `${family} ${spec.subName}`;
    const psName = `${psFamily}-${psSub}`;
    const stamp = String(Math.floor((Date.now() / 1000) % 90000) + 10000);

    font.names = font.names || {};
    font.names.fontFamily = { en: id1Family };
    font.names.fontSubfamily = { en: spec.ribbiSub };
    font.names.fullName = { en: full };
    font.names.postScriptName = { en: psName };
    font.names.uniqueID = { en: `${psName}-${Date.now()}` };
    font.names.preferredFamily = { en: family };
    font.names.preferredSubfamily = { en: spec.subName };
    if (font.names.compatibleFullName) font.names.compatibleFullName = { en: full };
    if (font.names.wwsFamilyName) delete font.names.wwsFamilyName;
    if (font.names.wwsSubfamilyName) delete font.names.wwsSubfamilyName;
    if (bumpVersion || !font.names.version) {
      font.names.version = { en: "Version 3." + stamp };
    }
    if (font.tables && font.tables.name) {
      font.tables.name = font.names;
    }

    return `${psName}.otf`;
  }

  function polyPerimeter(pts) {
    let p = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      p += Math.hypot(b[0] - a[0], b[1] - a[1]);
    }
    return p;
  }

  function unitVec2D(dx, dy) {
    const len = Math.hypot(dx, dy);
    if (len < 1e-7) return [1, 0];
    return [dx / len, dy / len];
  }

  function segStartTangent(s) {
    if (s.type === "L") return unitVec2D(s.x - s.fx, s.y - s.fy);
    const cands = [[s.x1, s.y1], [s.x2, s.y2], [s.x, s.y]];
    for (let i = 0; i < cands.length; i++) {
      const dx = cands[i][0] - s.fx;
      const dy = cands[i][1] - s.fy;
      if (Math.hypot(dx, dy) > 1e-4) return unitVec2D(dx, dy);
    }
    return [1, 0];
  }

  function segEndTangent(s) {
    if (s.type === "L") return unitVec2D(s.x - s.fx, s.y - s.fy);
    const cands = [[s.x2, s.y2], [s.x1, s.y1], [s.fx, s.fy]];
    for (let i = 0; i < cands.length; i++) {
      const dx = s.x - cands[i][0];
      const dy = s.y - cands[i][1];
      if (Math.hypot(dx, dy) > 1e-4) return unitVec2D(dx, dy);
    }
    return [1, 0];
  }

  function cubicMidPoint(s) {
    return [
      0.125 * (s.fx + 3 * s.x1 + 3 * s.x2 + s.x),
      0.125 * (s.fy + 3 * s.y1 + 3 * s.y2 + s.y)
    ];
  }

  function cubicMidTangent(s) {
    let dx = 0.75 * ((s.x - s.fx) + (s.x2 - s.x1));
    let dy = 0.75 * ((s.y - s.fy) + (s.y2 - s.y1));
    if (Math.hypot(dx, dy) < 1e-4) {
      dx = s.x - s.fx;
      dy = s.y - s.fy;
    }
    return unitVec2D(dx, dy);
  }

  function splitCubicHalf(s) {
    const x0 = s.fx, y0 = s.fy, x1 = s.x1, y1 = s.y1, x2 = s.x2, y2 = s.y2, x3 = s.x, y3 = s.y;
    const x01 = 0.5 * (x0 + x1), y01 = 0.5 * (y0 + y1);
    const x12 = 0.5 * (x1 + x2), y12 = 0.5 * (y1 + y2);
    const x23 = 0.5 * (x2 + x3), y23 = 0.5 * (y2 + y3);
    const x012 = 0.5 * (x01 + x12), y012 = 0.5 * (y01 + y12);
    const x123 = 0.5 * (x12 + x23), y123 = 0.5 * (y12 + y23);
    const xm = 0.5 * (x012 + x123), ym = 0.5 * (y012 + y123);
    return [
      { type: "C", fx: x0, fy: y0, x1: x01, y1: y01, x2: x012, y2: y012, x: xm, y: ym },
      { type: "C", fx: xm, fy: ym, x1: x123, y1: y123, x2: x23, y2: y23, x: x3, y: y3 }
    ];
  }

  function cubicNeedsSplit(s) {
    const t0 = segStartTangent(s);
    const t1 = segEndTangent(s);
    const tm = cubicMidTangent(s);
    return (t0[0] * t1[0] + t0[1] * t1[1] < 0.55) ||
           (t0[0] * tm[0] + t0[1] * tm[1] < 0.75) ||
           (tm[0] * t1[0] + tm[1] * t1[1] < 0.75);
  }

  function contourToCleanSegments(cmds) {
    if (!cmds || !cmds.length || cmds[0].type !== "M") return [];
    const sx = cmds[0].x, sy = cmds[0].y;
    let px = sx, py = sy;
    const raw = [];

    for (let i = 1; i < cmds.length; i++) {
      const c = cmds[i];
      if (c.type === "Z") {
        if (Math.hypot(sx - px, sy - py) > 0.05) {
          raw.push({ type: "L", fx: px, fy: py, x: sx, y: sy });
          px = sx; py = sy;
        }
      } else if (c.type === "L") {
        if (Math.hypot(c.x - px, c.y - py) > 0.05) {
          raw.push({ type: "L", fx: px, fy: py, x: c.x, y: c.y });
          px = c.x; py = c.y;
        }
      } else if (c.type === "Q") {
        const cub = {
          type: "C",
          fx: px,
          fy: py,
          x1: px + (2 / 3) * (c.x1 - px),
          y1: py + (2 / 3) * (c.y1 - py),
          x2: c.x + (2 / 3) * (c.x1 - c.x),
          y2: c.y + (2 / 3) * (c.y1 - c.y),
          x: c.x,
          y: c.y
        };
        if (Math.hypot(cub.x - px, cub.y - py) > 0.05 || Math.hypot(cub.x1 - px, cub.y1 - py) > 0.05) {
          raw.push(cub);
          px = cub.x; py = cub.y;
        }
      } else if (c.type === "C") {
        if (Math.hypot(c.x - px, c.y - py) > 0.05 || Math.hypot(c.x1 - px, c.y1 - py) > 0.05 || Math.hypot(c.x - c.x2, c.y - c.y2) > 0.05) {
          raw.push({ type: "C", fx: px, fy: py, x1: c.x1, y1: c.y1, x2: c.x2, y2: c.y2, x: c.x, y: c.y });
          px = c.x; py = c.y;
        }
      }
    }
    if (Math.hypot(sx - px, sy - py) > 0.05) {
      raw.push({ type: "L", fx: px, fy: py, x: sx, y: sy });
    }

    const merged = [];
    for (let i = 0; i < raw.length; i++) {
      const s = raw[i];
      if (merged.length && merged[merged.length - 1].type === "L" && s.type === "L") {
        const tp = segEndTangent(merged[merged.length - 1]);
        const tc = segStartTangent(s);
        if (tp[0] * tc[0] + tp[1] * tc[1] > 0.9998) {
          merged[merged.length - 1].x = s.x;
          merged[merged.length - 1].y = s.y;
          continue;
        }
      }
      merged.push(s);
    }
    if (merged.length >= 2 && merged[0].type === "L" && merged[merged.length - 1].type === "L") {
      const tp = segEndTangent(merged[merged.length - 1]);
      const tc = segStartTangent(merged[0]);
      if (tp[0] * tc[0] + tp[1] * tc[1] > 0.9998) {
        merged[0].fx = merged[merged.length - 1].fx;
        merged[0].fy = merged[merged.length - 1].fy;
        merged.pop();
      }
    }

    const refined = [];
    for (let i = 0; i < merged.length; i++) {
      const s = merged[i];
      if (s.type === "C" && cubicNeedsSplit(s)) {
        const halves = splitCubicHalf(s);
        for (let h = 0; h < 2; h++) {
          if (cubicNeedsSplit(halves[h])) {
            const quarters = splitCubicHalf(halves[h]);
            refined.push(quarters[0], quarters[1]);
          } else {
            refined.push(halves[h]);
          }
        }
      } else {
        refined.push(s);
      }
    }
    return refined;
  }

  function offsetSingleSegment(s, delta) {
    const t0 = segStartTangent(s);
    const t1 = segEndTangent(s);
    const n0 = [t0[1], -t0[0]];
    const n1 = [t1[1], -t1[0]];
    const q0x = s.fx + delta * n0[0];
    const q0y = s.fy + delta * n0[1];
    const q3x = s.x + delta * n1[0];
    const q3y = s.y + delta * n1[1];

    if (s.type === "L") {
      return {
        type: "L", fx: q0x, fy: q0y, x: q3x, y: q3y,
        origVx: s.fx, origVy: s.fy, t0: t0, t1: t1,
        len: Math.hypot(s.x - s.fx, s.y - s.fy)
      };
    }

    const mp = cubicMidPoint(s);
    const tm = cubicMidTangent(s);
    const nm = [tm[1], -tm[0]];
    const mx = mp[0] + delta * nm[0];
    const my = mp[1] + delta * nm[1];

    const h1 = Math.hypot(s.x1 - s.fx, s.y1 - s.fy);
    const h2 = Math.hypot(s.x - s.x2, s.y - s.y2);
    const vx = 0.375 * (h1 * t0[0] - h2 * t1[0]);
    const vy = 0.375 * (h1 * t0[1] - h2 * t1[1]);
    const vv = vx * vx + vy * vy;
    const origChord = Math.hypot(s.x - s.fx, s.y - s.fy);
    const newChord = Math.hypot(q3x - q0x, q3y - q0y);
    let k = origChord > 1e-3 ? (newChord / origChord) : 1;

    if (vv > 1e-3) {
      const rx = mx - 0.5 * (q0x + q3x);
      const ry = my - 0.5 * (q0y + q3y);
      k = (rx * vx + ry * vy) / vv;
    }
    k = Math.max(0.08, Math.min(2.4, k));

    return {
      type: "C",
      fx: q0x,
      fy: q0y,
      x1: q0x + k * h1 * t0[0],
      y1: q0y + k * h1 * t0[1],
      x2: q3x - k * h2 * t1[0],
      y2: q3y - k * h2 * t1[1],
      x: q3x,
      y: q3y,
      origVx: s.fx,
      origVy: s.fy,
      t0: t0,
      t1: t1,
      len: Math.max(origChord, 0.5 * (h1 + h2))
    };
  }

  function offsetContourSafe(cmds, delta) {
    const miterLimit = 2.05;
    const segs = contourToCleanSegments(cmds);
    if (segs.length < 2 || Math.abs(delta) < 0.05) return cmds;

    const origArea = signedPolygonArea(sampleContourPolygon(cmds, 10));
    if (Math.abs(origArea) < 1) return cmds;

    const osegs = segs.map((s) => offsetSingleSegment(s, delta));
    const n = osegs.length;
    const joins = new Array(n).fill(null);

    for (let i = 0; i < n; i++) {
      const ps = osegs[(i - 1 + n) % n];
      const cs = osegs[i];
      const ax = ps.x, ay = ps.y, bx = cs.fx, by = cs.fy;

      if (Math.hypot(bx - ax, by - ay) < 0.15) {
        const mx = 0.5 * (ax + bx), my = 0.5 * (ay + by);
        ps.x = cs.fx = mx;
        ps.y = cs.fy = my;
        continue;
      }

      const tin = ps.t1, tout = cs.t0;
      const det = tin[0] * tout[1] - tin[1] * tout[0];
      if (Math.abs(det) > 1e-4) {
        const dx = bx - ax, dy = by - ay;
        const u = (dx * tout[1] - dy * tout[0]) / det;
        const v = (dx * tin[1] - dy * tin[0]) / det;
        const ix = ax + u * tin[0], iy = ay + u * tin[1];

        if (u >= -0.05 && v <= 0.05) {
          if (Math.hypot(ix - cs.origVx, iy - cs.origVy) <= miterLimit * Math.abs(delta)) {
            if (ps.type === "L" && cs.type === "L") {
              ps.x = cs.fx = ix;
              ps.y = cs.fy = iy;
            } else {
              joins[i] = [ix, iy];
            }
          }
        } else if (ps.type === "L" && cs.type === "L" && Math.abs(u) < 0.46 * ps.len && Math.abs(v) < 0.46 * cs.len) {
          ps.x = cs.fx = ix;
          ps.y = cs.fy = iy;
        }
      }
    }

    const out = [{ type: "M", x: osegs[0].fx, y: osegs[0].fy }];
    for (let i = 0; i < n; i++) {
      const s = osegs[i];
      if (i > 0) {
        if (joins[i]) out.push({ type: "L", x: joins[i][0], y: joins[i][1] });
        const last = out[out.length - 1];
        if (Math.hypot(s.fx - last.x, s.fy - last.y) > 0.1) {
          out.push({ type: "L", x: s.fx, y: s.fy });
        }
      }
      if (s.type === "L") {
        out.push({ type: "L", x: s.x, y: s.y });
      } else {
        out.push({ type: "C", x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, x: s.x, y: s.y });
      }
    }
    if (joins[0]) out.push({ type: "L", x: joins[0][0], y: joins[0][1] });
    out.push({ type: "Z" });

    const newArea = signedPolygonArea(sampleContourPolygon(out, 10));
    if (origArea * newArea <= 0 || Math.abs(newArea) < 4) {
      return (origArea < 0 && delta > 0) ? [] : cmds;
    }
    return out;
  }

  function buildVariantGlyphGeometry(origPath, origAdv, styleKey, upm) {
    if (!origPath || !origPath.commands || !origPath.commands.length || styleKey === "regular") {
      return { path: origPath, advanceWidth: origAdv };
    }

    const normPath = normalizePathWinding(origPath);
    const origB = normPath.getBoundingBox();
    const origW = origB.x2 - origB.x1;
    const origH = origB.y2 - origB.y1;
    if (origW < 1 || origH < 1) {
      return { path: origPath, advanceWidth: origAdv };
    }

    if (styleKey === "italic") {
      const tanA = Math.tan((11 * Math.PI) / 180);
      const yPiv = 0.5 * (fontMetrics.xHeight || Math.round(upm * 0.5));
      const itPath = new opentype.Path();
      itPath.unitsPerEm = upm;
      normPath.commands.forEach((c) => {
        const nc = { type: c.type };
        if (c.x !== undefined) {
          nc.x = Math.round((c.x + (c.y - yPiv) * tanA) * 10) / 10;
          nc.y = Math.round(c.y * 10) / 10;
        }
        if (c.x1 !== undefined) {
          nc.x1 = Math.round((c.x1 + (c.y1 - yPiv) * tanA) * 10) / 10;
          nc.y1 = Math.round(c.y1 * 10) / 10;
        }
        if (c.x2 !== undefined) {
          nc.x2 = Math.round((c.x2 + (c.y2 - yPiv) * tanA) * 10) / 10;
          nc.y2 = Math.round(c.y2 * 10) / 10;
        }
        itPath.commands.push(nc);
      });
      return { path: itPath, advanceWidth: origAdv };
    }

    const contours = splitContours(normPath.commands);
    let totArea = 0;
    let totPerim = 0;
    contours.forEach((c) => {
      const poly = sampleContourPolygon(c, 10);
      totArea += signedPolygonArea(poly);
      totPerim += polyPerimeter(poly);
    });

    let wEst = (totPerim > 1 && totArea > 1) ? ((2 * totArea) / totPerim) : (upm * 0.07);
    wEst = Math.max(upm * 0.02, Math.min(upm * 0.28, wEst));

    const delta = (styleKey === "light")
      ? -Math.min(0.15 * wEst, upm * 0.020)
      : Math.min(Math.max(0.19 * wEst, upm * 0.013), upm * 0.034);

    const rawOut = new opentype.Path();
    rawOut.unitsPerEm = upm;
    contours.forEach((c) => {
      const oc = offsetContourSafe(c, delta);
      for (let i = 0; i < oc.length; i++) rawOut.commands.push(oc[i]);
    });

    if (!rawOut.commands.length) {
      return { path: origPath, advanceWidth: origAdv };
    }

    const fixedOut = normalizePathWinding(rawOut);
    const nb = fixedOut.getBoundingBox();
    const newW = nb.x2 - nb.x1;
    const newH = nb.y2 - nb.y1;
    if (newW < 2 || newH < 2) {
      return { path: origPath, advanceWidth: origAdv };
    }

    const sy = origH / newH;
    const sidePad = Math.round(delta * 0.25);
    const targetLsb = Math.max(5, origB.x1 + sidePad);
    const targetRsb = Math.max(5, ((origAdv || Math.round(origB.x2 + 45)) - origB.x2) + sidePad);

    const finalPath = new opentype.Path();
    finalPath.unitsPerEm = upm;
    fixedOut.commands.forEach((c) => {
      const nc = { type: c.type };
      if (c.x !== undefined) {
        nc.x = Math.round(((c.x - nb.x1) + targetLsb) * 10) / 10;
        nc.y = Math.round((origB.y1 + (c.y - nb.y1) * sy) * 10) / 10;
      }
      if (c.x1 !== undefined) {
        nc.x1 = Math.round(((c.x1 - nb.x1) + targetLsb) * 10) / 10;
        nc.y1 = Math.round((origB.y1 + (c.y1 - nb.y1) * sy) * 10) / 10;
      }
      if (c.x2 !== undefined) {
        nc.x2 = Math.round(((c.x2 - nb.x1) + targetLsb) * 10) / 10;
        nc.y2 = Math.round((origB.y1 + (c.y2 - nb.y1) * sy) * 10) / 10;
      }
      finalPath.commands.push(nc);
    });

    const newAdv = Math.max(20, Math.round(targetLsb + newW + targetRsb));
    return { path: finalPath, advanceWidth: newAdv };
  }

  function createWireframeBoxPath(upm, height, width, stroke, lsb) {
    const p = new opentype.Path();
    p.unitsPerEm = upm;
    const x1 = Math.round(lsb);
    const x2 = Math.round(lsb + width);
    const y1 = 0;
    const y2 = Math.round(height);
    const t = Math.max(8, Math.round(stroke));

    p.moveTo(x1, y1);
    p.lineTo(x2, y1);
    p.lineTo(x2, y2);
    p.lineTo(x1, y2);
    p.close();

    if (x2 - x1 > t * 2.5 && y2 - y1 > t * 2.5) {
      p.moveTo(x1 + t, y1 + t);
      p.lineTo(x1 + t, y2 - t);
      p.lineTo(x2 - t, y2 - t);
      p.lineTo(x2 - t, y1 + t);
      p.close();
    }
    return p;
  }

  function patchOtfBinaryStyleTables(arrayBuffer, spec) {
    const view = new DataView(arrayBuffer);
    const byteLen = arrayBuffer.byteLength;
    if (byteLen < 64) return arrayBuffer;

    const numTables = view.getUint16(4, false);
    const dir = {};
    for (let i = 0; i < numTables; i++) {
      const recOff = 12 + i * 16;
      if (recOff + 16 > byteLen) break;
      const tag = String.fromCharCode(
        view.getUint8(recOff),
        view.getUint8(recOff + 1),
        view.getUint8(recOff + 2),
        view.getUint8(recOff + 3)
      );
      dir[tag] = {
        recOff: recOff,
        offset: view.getUint32(recOff + 8, false),
        length: view.getUint32(recOff + 12, false)
      };
    }

    // 1. Table head : reset temporaire du checkSumAdjustment + macStyle (2 = Italic, 1 = Bold)
    if (dir["head"] && dir["head"].offset + 54 <= byteLen) {
      view.setUint32(dir["head"].offset + 8, 0, false);
      view.setUint16(dir["head"].offset + 44, spec.macStyle || 0, false);
    }

    // 2. Table OS/2 : usWeightClass + fsSelection (0x0001 = ITALIC sans bit REGULAR) + PANOSE posture/graisse
    if (dir["OS/2"] && dir["OS/2"].offset + 64 <= byteLen) {
      const os2Off = dir["OS/2"].offset;
      const w = spec.weight || 400;
      view.setUint16(os2Off + 4, w, false);
      view.setUint16(os2Off + 62, spec.fsSel, false);
      const p0 = view.getUint8(os2Off + 32);
      if (p0 === 0 || p0 === 2) {
        view.setUint8(os2Off + 32, 2);
        view.setUint8(os2Off + 34, w < 400 ? 4 : (w >= 700 ? 8 : 5));
        view.setUint8(os2Off + 39, spec.italicAngle ? 9 : 2);
      }
    }

    // 3. Table post : italicAngle au format Fixed 16.16 (-11 degres -> -11 * 65536)
    if (dir["post"] && dir["post"].offset + 16 <= byteLen) {
      const fixedAngle = Math.round((spec.italicAngle || 0) * 65536);
      view.setInt32(dir["post"].offset + 4, fixedAngle, false);
    }

    // 4. Table hhea : inclinaison du curseur texte (caretSlopeRise / caretSlopeRun)
    if (dir["hhea"] && dir["hhea"].offset + 24 <= byteLen) {
      if (spec.italicAngle) {
        const rise = 1000;
        const run = Math.round(1000 * Math.tan((Math.abs(spec.italicAngle) * Math.PI) / 180));
        view.setInt16(dir["hhea"].offset + 18, rise, false);
        view.setInt16(dir["hhea"].offset + 20, run, false);
      } else {
        view.setInt16(dir["hhea"].offset + 18, 1, false);
        view.setInt16(dir["hhea"].offset + 20, 0, false);
      }
    }

    // 5. Recalcul des checksums SFNT de chaque table et du checkSumAdjustment global
    function calcRegionChecksum(start, len) {
      let sum = 0;
      const end = start + len;
      let pos = start;
      while (pos + 4 <= end) {
        sum = (sum + view.getUint32(pos, false)) >>> 0;
        pos += 4;
      }
      if (pos < end) {
        let tail = 0;
        for (let b = 0; b < 4; b++) {
          tail = (tail << 8) | (pos + b < end ? view.getUint8(pos + b) : 0);
        }
        sum = (sum + (tail >>> 0)) >>> 0;
      }
      return sum >>> 0;
    }

    Object.keys(dir).forEach((tag) => {
      const info = dir[tag];
      if (info.offset + info.length <= byteLen) {
        view.setUint32(info.recOff + 4, calcRegionChecksum(info.offset, info.length), false);
      }
    });

    if (dir["head"] && dir["head"].offset + 12 <= byteLen) {
      const fullSum = calcRegionChecksum(0, byteLen);
      const adjustment = (0xB1B0AFBA - fullSum) >>> 0;
      view.setUint32(dir["head"].offset + 8, adjustment, false);
    }

    return arrayBuffer;
  }

  function compileExportOtfBuffer(font, styleSpec) {
    const spec = styleSpec || EXPORT_STYLES[0];
    const fileName = applyCustomFamilyName(font, familyNameInput.value, true, spec);
    const store = font.glyphs && font.glyphs.glyphs;
    if (!store) return { fileName: fileName, buffer: font.toArrayBuffer() };

    const origLen = font.glyphs.length;
    const origNumGlyphs = font.numGlyphs;
    const upm = font.unitsPerEm || 1000;
    const g0 = typeof store[0] === "function" ? font.glyphs.get(0) : store[0];

    const savedBase = [];
    for (let i = 0; i < origLen; i++) {
      const rawG = store[i];
      if (!rawG) continue;
      const g = typeof rawG === "function" ? font.glyphs.get(i) : rawG;
      if (g) savedBase.push({ glyph: g, path: g.path, advanceWidth: g.advanceWidth });
    }

    font.tables = font.tables || {};
    const hadOs2 = Boolean(font.tables.os2);
    const hadHead = Boolean(font.tables.head);
    const hadPost = Boolean(font.tables.post);
    if (!hadOs2) font.tables.os2 = {};
    if (!hadHead) font.tables.head = {};
    if (!hadPost) font.tables.post = {};

    const os2 = font.tables.os2;
    const head = font.tables.head;
    const post = font.tables.post;

    const prevOs2 = {
      first: os2.usFirstCharIndex,
      last: os2.usLastCharIndex,
      fsType: os2.fsType,
      weight: os2.usWeightClass,
      fsSel: os2.fsSelection
    };
    const prevMacStyle = head.macStyle;
    const prevItalicAngle = post.italicAngle;
    const prevFontProps = {
      usWeightClass: font.usWeightClass,
      fsSelection: font.fsSelection,
      macStyle: font.macStyle,
      italicAngle: font.italicAngle
    };

    let nextIdx = origLen;

    try {
      // 0. Appliquer la variante (Light / Bold / Italic) sur les glyphes dessines
      if (spec.key !== "regular") {
        for (let i = 1; i < origLen; i++) {
          const g = store[i];
          if (!g || !g.path || !g.path.commands || !g.path.commands.length) continue;
          const v = buildVariantGlyphGeometry(g.path, g.advanceWidth, spec.key, upm);
          g.path = v.path;
          g.advanceWidth = v.advanceWidth;
        }
      }

      if (g0 && (!g0.path || !g0.path.commands || g0.path.commands.length === 0)) {
        const baseNotdef = createWireframeBoxPath(
          upm,
          fontMetrics.capHeight || Math.round(upm * 0.7),
          Math.round(upm * 0.44),
          Math.round(upm * 0.048),
          Math.round(upm * 0.08)
        );
        g0.path = buildVariantGlyphGeometry(baseNotdef, g0.advanceWidth || 600, spec.key, upm).path;
      }

      const mappedUnicodes = new Set();
      const usedNames = new Set([".notdef"]);
      const drawnByUnicode = new Map();

      for (let i = 1; i < origLen; i++) {
        const g = store[i];
        if (!g) continue;
        if (g.name) usedNames.add(g.name);
        const hasCmds = Boolean(g.path && g.path.commands && g.path.commands.length > 0);
        const uList = [];
        if (g.unicode !== undefined && g.unicode !== null) uList.push(g.unicode);
        if (Array.isArray(g.unicodes)) {
          g.unicodes.forEach((u) => {
            if (u !== undefined && u !== null && uList.indexOf(u) === -1) uList.push(u);
          });
        }
        uList.forEach((u) => {
          mappedUnicodes.add(u);
          if ((hasCmds || u === 32) && !drawnByUnicode.has(u)) {
            drawnByUnicode.set(u, {
              commands: hasCmds ? g.path.commands : [],
              advanceWidth: g.advanceWidth || Math.round(upm * 0.5)
            });
          }
        });
      }

      function addTempFallback(u, cmds, adv) {
        if (!u || u <= 0 || u > 0xFFFF || mappedUnicodes.has(u)) return null;
        mappedUnicodes.add(u);
        const baseName = "uni" + u.toString(16).toUpperCase().padStart(4, "0");
        let finalName = baseName;
        let n = 1;
        while (usedNames.has(finalName)) finalName = baseName + "_" + (n++);
        usedNames.add(finalName);

        const p = new opentype.Path();
        p.unitsPerEm = upm;
        p.commands = cloneCommands(cmds);
        const cleanAdv = Math.max(10, Math.round(adv));

        store[nextIdx] = new opentype.Glyph({
          name: finalName,
          unicode: u,
          unicodes: [u],
          index: nextIdx,
          path: p,
          advanceWidth: cleanAdv
        });
        nextIdx++;
        return { commands: cmds, advanceWidth: cleanAdv };
      }

      const targetChars = [];
      const seenTargetU = new Set();
      function pushCharIfNew(ch) {
        const u = ch.codePointAt(0);
        if (u > 0 && u <= 0xFFFF && !seenTargetU.has(u)) {
          seenTargetU.add(u);
          targetChars.push(ch);
        }
      }
      STANDARD_SETS.forEach((grp) => {
        Array.from(grp.chars).forEach(pushCharIfNew);
      });
      for (let cp = 0x0021; cp <= 0x007E; cp++) pushCharIfNew(String.fromCodePoint(cp));
      for (let cp = 0x00A1; cp <= 0x00FF; cp++) {
        if (cp !== 0x00AD) pushCharIfNew(String.fromCodePoint(cp));
      }

      const spaceAdv = drawnByUnicode.has(32) ? drawnByUnicode.get(32).advanceWidth : Math.round(upm * 0.26);
      addTempFallback(0x0020, [], spaceAdv);
      addTempFallback(0x00A0, [], spaceAdv);
      addTempFallback(0x2009, [], Math.round(spaceAdv * 0.65));
      addTempFallback(0x202F, [], Math.round(spaceAdv * 0.65));

      targetChars.forEach((ch) => {
        const u = ch.codePointAt(0);
        if (mappedUnicodes.has(u)) return;
        const upArr = Array.from(ch.toUpperCase());
        const loArr = Array.from(ch.toLowerCase());
        const upU = upArr.length === 1 ? upArr[0].codePointAt(0) : u;
        const loU = loArr.length === 1 ? loArr[0].codePointAt(0) : u;
        const src = (upU !== u && drawnByUnicode.get(upU)) || (loU !== u && drawnByUnicode.get(loU));
        if (src) {
          const added = addTempFallback(u, src.commands, src.advanceWidth);
          if (added) drawnByUnicode.set(u, added);
        }
      });

      targetChars.forEach((ch) => {
        const u = ch.codePointAt(0);
        if (mappedUnicodes.has(u) || typeof ch.normalize !== "function") return;
        const base = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
        const baseArr = Array.from(base);
        if (baseArr.length === 1) {
          const src = drawnByUnicode.get(baseArr[0].codePointAt(0));
          if (src) addTempFallback(u, src.commands, src.advanceWidth);
        }
      });

      [
        [0x0027, 0x2019, 0x2018, 0x00B4, 0x0060],
        [0x0022, 0x201C, 0x201D, 0x00AB, 0x00BB, 0x2039, 0x203A],
        [0x002D, 0x2013, 0x2014, 0x2212, 0x00AD]
      ].forEach((group) => {
        let found = null;
        for (let i = 0; i < group.length; i++) {
          if (drawnByUnicode.has(group[i])) {
            found = drawnByUnicode.get(group[i]);
            break;
          }
        }
        if (found) {
          group.forEach((u) => addTempFallback(u, found.commands, found.advanceWidth));
        }
      });

      const baseBox = createWireframeBoxPath(
        upm,
        fontMetrics.xHeight || Math.round(upm * 0.5),
        Math.round(upm * 0.32),
        Math.round(upm * 0.036),
        Math.round(upm * 0.065)
      );
      const styledBox = buildVariantGlyphGeometry(baseBox, Math.round(upm * 0.45), spec.key, upm);
      targetChars.forEach((ch) => {
        addTempFallback(ch.codePointAt(0), styledBox.path.commands, styledBox.advanceWidth);
      });

      font.glyphs.length = nextIdx;
      font.numGlyphs = nextIdx;

      delete os2.usFirstCharIndex;
      delete os2.usLastCharIndex;
      os2.fsType = 0;
      os2.usWeightClass = spec.weight;
      os2.fsSelection = spec.fsSel;
      head.macStyle = spec.macStyle;
      post.italicAngle = spec.italicAngle;

      font.usWeightClass = spec.weight;
      font.fsSelection = spec.fsSel;
      font.macStyle = spec.macStyle;
      font.italicAngle = spec.italicAngle;

      const patchedBuffer = patchOtfBinaryStyleTables(font.toArrayBuffer(), spec);
      return { fileName: fileName, buffer: patchedBuffer };
    } finally {
      for (let k = origLen; k < nextIdx; k++) {
        delete store[k];
      }
      for (let i = 0; i < savedBase.length; i++) {
        savedBase[i].glyph.path = savedBase[i].path;
        savedBase[i].glyph.advanceWidth = savedBase[i].advanceWidth;
      }
      font.glyphs.length = origLen;
      font.numGlyphs = origNumGlyphs;

      if (!hadOs2) {
        delete font.tables.os2;
      } else {
        if (prevOs2.first !== undefined) os2.usFirstCharIndex = prevOs2.first; else delete os2.usFirstCharIndex;
        if (prevOs2.last !== undefined) os2.usLastCharIndex = prevOs2.last; else delete os2.usLastCharIndex;
        if (prevOs2.fsType !== undefined) os2.fsType = prevOs2.fsType; else delete os2.fsType;
        if (prevOs2.weight !== undefined) os2.usWeightClass = prevOs2.weight; else delete os2.usWeightClass;
        if (prevOs2.fsSel !== undefined) os2.fsSelection = prevOs2.fsSel; else delete os2.fsSelection;
      }
      if (!hadHead) {
        delete font.tables.head;
      } else if (prevMacStyle !== undefined) {
        head.macStyle = prevMacStyle;
      } else {
        delete head.macStyle;
      }
      if (!hadPost) {
        delete font.tables.post;
      } else if (prevItalicAngle !== undefined) {
        post.italicAngle = prevItalicAngle;
      } else {
        delete post.italicAngle;
      }

      font.usWeightClass = prevFontProps.usWeightClass;
      font.fsSelection = prevFontProps.fsSelection;
      font.macStyle = prevFontProps.macStyle;
      font.italicAngle = prevFontProps.italicAngle;

      applyCustomFamilyName(font, familyNameInput.value, false, EXPORT_STYLES[0]);
    }
  }

  function scheduleLivePreview() {
    if (previewDebounceTimer) clearTimeout(previewDebounceTimer);
    previewDebounceTimer = setTimeout(() => {
      refreshLivePreviewImmediate();
    }, 130);
  }

  function refreshLivePreviewImmediate() {
    if (previewDebounceTimer) {
      clearTimeout(previewDebounceTimer);
      previewDebounceTimer = null;
    }
    if (!loadedFont) return;
    try {
      if (currentPreviewUrl) URL.revokeObjectURL(currentPreviewUrl);
      applyCustomFamilyName(loadedFont, familyNameInput.value, false, EXPORT_STYLES[0]);
      const buffer = loadedFont.toArrayBuffer();
      const blob = new Blob([buffer], { type: "font/opentype" });
      currentPreviewUrl = URL.createObjectURL(blob);

      let styleEl = document.getElementById("live-otf-style");
      if (!styleEl) {
        styleEl = document.createElement("style");
        styleEl.id = "live-otf-style";
        document.head.appendChild(styleEl);
      }
      styleEl.textContent = `
        @font-face { font-family: 'FontMakerLivePreview'; src: url('${currentPreviewUrl}'); }
        #previewBox { font-family: 'FontMakerLivePreview', sans-serif; }
      `;
    } catch (err) {
      setStatus("Avertissement aperçu : " + err.message, "error");
    }
  }

  function flashExportButtonSuccess() {
    const labelSpan = exportOtfBtn ? exportOtfBtn.querySelector("span") : null;
    if (!labelSpan) return;
    const prev = labelSpan.textContent;
    labelSpan.textContent = "Exporté ✓";
    setTimeout(() => {
      labelSpan.textContent = prev;
    }, 2200);
  }

  const exportModalOverlay = document.getElementById("exportModalOverlay");
  const closeExportModalBtn = document.getElementById("closeExportModalBtn");
  const exportStepAsk = document.getElementById("exportStepAsk");
  const exportStepChecklist = document.getElementById("exportStepChecklist");
  const exportBaseOnlyBtn = document.getElementById("exportBaseOnlyBtn");
  const chooseExtraStylesBtn = document.getElementById("chooseExtraStylesBtn");
  const backToBaseExportBtn = document.getElementById("backToBaseExportBtn");
  const confirmVariantsExportBtn = document.getElementById("confirmVariantsExportBtn");
  const confirmVariantsLabel = document.getElementById("confirmVariantsLabel");
  const chkExportLight = document.getElementById("chkExportLight");
  const chkExportBold = document.getElementById("chkExportBold");
  const chkExportItalic = document.getElementById("chkExportItalic");

  function openExportModal() {
    if (!loadedFont) return;
    if (!exportModalOverlay) {
      executeFontExport([]);
      return;
    }
    if (exportStepAsk) exportStepAsk.style.display = "";
    if (exportStepChecklist) exportStepChecklist.style.display = "none";
    updateVariantsConfirmButtonLabel();
    exportModalOverlay.classList.add("open");
    exportModalOverlay.setAttribute("aria-hidden", "false");
  }

  function closeExportModal() {
    if (!exportModalOverlay) return;
    exportModalOverlay.classList.remove("open");
    exportModalOverlay.setAttribute("aria-hidden", "true");
  }

  function getCheckedVariantKeys() {
    const keys = [];
    if (chkExportLight && chkExportLight.checked) keys.push("light");
    if (chkExportBold && chkExportBold.checked) keys.push("bold");
    if (chkExportItalic && chkExportItalic.checked) keys.push("italic");
    return keys;
  }

  function updateVariantsConfirmButtonLabel() {
    if (!confirmVariantsLabel) return;
    const extraCount = getCheckedVariantKeys().length;
    if (extraCount === 0) {
      confirmVariantsLabel.textContent = "Exporter la base seule";
    } else {
      const total = 1 + extraCount;
      confirmVariantsLabel.textContent = `Exporter (${total} fichiers)`;
    }
  }

  async function executeFontExport(extraStyleKeys) {
    if (!loadedFont) return;
    try {
      const wantedExtras = Array.isArray(extraStyleKeys) ? extraStyleKeys : [];

      // Cas 1 : "Non" (ou aucune variante cochee) -> export direct du seul fichier .OTF de base
      if (wantedExtras.length === 0) {
        const singleCompiled = compileExportOtfBuffer(loadedFont, EXPORT_STYLES[0]);
        if (isCEP) {
          if (!hostJsxReady) await ensureHostJsxLoaded();
          const safeFileArg = singleCompiled.fileName.replace(/["\\]/g, "");
          cs.evalScript(`FontMakerHost.chooseSaveOtfPath("${safeFileArg}")`, (rawRes) => {
            try {
              const res = JSON.parse(rawRes);
              if (!res.ok) {
                if (!res.cancelled) setStatus(res.error || "Erreur boîte de sauvegarde.", "error");
                return;
              }
              writeOtfInCep(res.path, singleCompiled.buffer);
              flashExportButtonSuccess();
            } catch (e) {
              downloadInBrowser(singleCompiled.buffer, singleCompiled.fileName);
            }
          });
        } else {
          downloadInBrowser(singleCompiled.buffer, singleCompiled.fileName);
          flashExportButtonSuccess();
        }
        return;
      }

      // Cas 2 : "Oui" avec 1 a 3 variantes cochees -> sous-dossier nomme a la font avec Base + variantes cochees
      const specsToBuild = EXPORT_STYLES.filter((sp) => sp.key === "regular" || wantedExtras.indexOf(sp.key) >= 0);
      const folderDisplayName = sanitizeFamilyDisplayName(familyNameInput.value);
      const compiledFiles = specsToBuild.map((spec) => compileExportOtfBuffer(loadedFont, spec));

      if (isCEP) {
        if (!hostJsxReady) await ensureHostJsxLoaded();
        const safeFolderArg = folderDisplayName.replace(/["\\]/g, "");
        cs.evalScript(`FontMakerHost.chooseExportFamilyFolder("${safeFolderArg}")`, (rawRes) => {
          try {
            const res = JSON.parse(rawRes);
            if (!res.ok) {
              if (!res.cancelled) setStatus(res.error || "Erreur création du sous-dossier.", "error");
              return;
            }
            const targetFolder = (res.parentPath && res.folderName)
              ? joinCepPath(res.parentPath, res.folderName)
              : res.folderPath;
            ensureCepDirectory(targetFolder);
            compiledFiles.forEach((item) => {
              const destFile = joinCepPath(targetFolder, item.fileName);
              writeOtfInCep(destFile, item.buffer);
            });
            flashExportButtonSuccess();
          } catch (e) {
            compiledFiles.forEach((item) => downloadInBrowser(item.buffer, item.fileName));
          }
        });
      } else {
        compiledFiles.forEach((item) => downloadInBrowser(item.buffer, item.fileName));
        flashExportButtonSuccess();
      }
    } catch (err) {
      setStatus("Erreur compilation .OTF : " + err.message, "error");
    }
  }

  exportOtfBtn.addEventListener("click", () => {
    openExportModal();
  });

  if (closeExportModalBtn) {
    closeExportModalBtn.addEventListener("click", () => closeExportModal());
  }

  if (exportModalOverlay) {
    exportModalOverlay.addEventListener("click", (e) => {
      if (e.target === exportModalOverlay) closeExportModal();
    });
  }

  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && exportModalOverlay && exportModalOverlay.classList.contains("open")) {
      closeExportModal();
    }
  });

  if (exportBaseOnlyBtn) {
    exportBaseOnlyBtn.addEventListener("click", () => {
      closeExportModal();
      executeFontExport([]);
    });
  }

  if (backToBaseExportBtn) {
    backToBaseExportBtn.addEventListener("click", () => {
      closeExportModal();
      executeFontExport([]);
    });
  }

  if (chooseExtraStylesBtn) {
    chooseExtraStylesBtn.addEventListener("click", () => {
      if (exportStepAsk) exportStepAsk.style.display = "none";
      if (exportStepChecklist) exportStepChecklist.style.display = "flex";
      updateVariantsConfirmButtonLabel();
    });
  }

  [chkExportLight, chkExportBold, chkExportItalic].forEach((chk) => {
    if (chk) chk.addEventListener("change", updateVariantsConfirmButtonLabel);
  });

  if (confirmVariantsExportBtn) {
    confirmVariantsExportBtn.addEventListener("click", () => {
      const chosen = getCheckedVariantKeys();
      closeExportModal();
      executeFontExport(chosen);
    });
  }

  function ensureCepDirectory(dirPath) {
    if (nodeFs) {
      if (!nodeFs.existsSync(dirPath)) {
        nodeFs.mkdirSync(dirPath, { recursive: true });
      }
      return;
    }
    if (window.cep && window.cep.fs) {
      window.cep.fs.makedir(dirPath);
    }
  }

  function joinCepPath(dirPath, fileName) {
    if (nodePath) return nodePath.join(dirPath, fileName);
    const sep = dirPath.indexOf("\\") >= 0 ? "\\" : "/";
    return dirPath.replace(/[\\/]+$/, "") + sep + fileName;
  }

  function writeOtfInCep(destPath, arrayBuffer) {
    if (nodeFs && typeof Buffer !== "undefined") {
      nodeFs.writeFileSync(destPath, Buffer.from(arrayBuffer));
      return;
    }
    if (window.cep && window.cep.fs) {
      const bytes = new Uint8Array(arrayBuffer);
      let binary = "";
      for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i]);
      const b64 = window.btoa(binary);
      const result = window.cep.fs.writeFile(destPath, b64, window.cep.encoding.Base64);
      if (result.err !== 0) throw new Error("Erreur écriture CEP fs (code " + result.err + ")");
      return;
    }
    throw new Error("Aucun module d'écriture fichier disponible.");
  }

  function downloadInBrowser(arrayBuffer, filename) {
    const blob = new Blob([arrayBuffer], { type: "font/opentype" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  init();
}());
