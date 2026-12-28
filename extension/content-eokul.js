/*
 * Hızlı Oku ↔ e-Okul Sayfa İçi Köprü (content-eokul.js) — examAddOn v1.5.0
 * - Yalnızca gerçek e-Okul not girişi (#dgListem / #ddlSinifiSubesi) sayfalarında (canlı e-Okul veya yerel kaydedilmiş HTML) etkinleşir.
 * - Varsayılan olarak açık otomasyonlar (Ayarlar sekmesinden kapatılabilir):
 *   1) Otomatik tarihli & kayıpsız sınıf listesi çekme (`autoPullRoster: true`)
 *   2) Yüklü not paketini satır altında otomatik önizleme (`autoPreviewScores: true`; kutulara aktarım yalnızca tıklanınca yapılır!)
 * - 3 simgeli sekme (📝 Not Aktar · 👥 Liste Çek · ⚙️ Ayarlar) + başlıkta ? (Kullanım Rehberi & Sürüm).
 */
(function initEokulContentBridge() {
  "use strict";

  const Core = window.HizliOkuEokulCore;
  if (!Core) return;
  if (window.__HIZLI_OKU_EOKUL_CONTENT_LOADED__) return;

  const pageCheck = Core.detectEokulPage(document);
  if (!pageCheck.isEokulLike) return;
  window.__HIZLI_OKU_EOKUL_CONTENT_LOADED__ = true;

  const extApi =
    window.__HIZLI_OKU_EXT_API__ ||
    (typeof browser !== "undefined" && browser.storage
      ? browser
      : typeof chrome !== "undefined" && chrome.storage
        ? chrome
        : null);
  const RUNTIME_LABEL =
    (extApi && extApi.__runtimeLabel) || (extApi ? "MV3 Eklenti" : "Yerel Panel");

  function storageGet(keys) {
    return new Promise((resolve) => {
      if (!extApi || !extApi.storage || !extApi.storage.local) {
        resolve({});
        return;
      }
      try {
        const res = extApi.storage.local.get(keys, (items) => {
          resolve(items || {});
        });
        if (res && typeof res.then === "function") {
          res.then((items) => resolve(items || {})).catch(() => resolve({}));
        }
      } catch {
        resolve({});
      }
    });
  }

  function storageSet(obj) {
    return new Promise((resolve) => {
      if (!extApi || !extApi.storage || !extApi.storage.local) {
        resolve(false);
        return;
      }
      try {
        const res = extApi.storage.local.set(obj, () => resolve(true));
        if (res && typeof res.then === "function") {
          res.then(() => resolve(true)).catch(() => resolve(false));
        }
      } catch {
        resolve(false);
      }
    });
  }

  function triggerJsonDownload(fileName, obj) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], {
      type: "application/json;charset=utf-8",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 300);
  }

  function safeSlug(raw) {
    return (
      String(raw || "sinif")
        .normalize("NFC")
        .replace(/ğ/gi, "g")
        .replace(/ü/gi, "u")
        .replace(/ş/gi, "s")
        .replace(/ı/gi, "i")
        .replace(/İ/gi, "I")
        .replace(/ö/gi, "o")
        .replace(/ç/gi, "c")
        .replace(/[^A-Za-z0-9_-]+/g, "_")
        .replace(/^_+|_+$/g, "") || "sinif"
    );
  }

  let hasRunAutoPullOnThisPage = false;
  let selfRosterWriteInFlight = false;

  async function compareCurrentClassRoster(applyOnPage) {
    const stored = await storageGet([
      "hoPulledRostersByClass",
      "hoSiteRostersByClass",
    ]);
    const pulledMap = Object.assign({}, stored.hoPulledRostersByClass || {});
    const siteMap = Object.assign({}, stored.hoSiteRostersByClass || {});
    const comparison = Core.comparePageRosterWithStored(
      document,
      pulledMap,
      siteMap
    );
    if (!comparison.ok) return comparison;
    let pageMarkResult = null;
    if (applyOnPage) {
      pageMarkResult = Core.renderRosterDiffHighlightsOnPage(document, comparison);
    }
    return { ok: true, comparison, pageMarkResult };
  }

  async function pullAndStoreCurrentClassRoster(opts) {
    const options = Object.assign({ autoTriggered: false }, opts || {});
    const stored = await storageGet([
      "hoPulledRostersByClass",
      "hoSiteRostersByClass",
    ]);
    const pulledMap = Object.assign({}, stored.hoPulledRostersByClass || {});
    const siteMap = Object.assign({}, stored.hoSiteRostersByClass || {});
    const comparison = Core.comparePageRosterWithStored(
      document,
      pulledMap,
      siteMap
    );
    if (!comparison.ok) return comparison;

    const extracted = comparison.extracted;
    const diff = comparison.diff;
    const baseline = comparison.baseline;
    const classKey = comparison.classKey;

    const prevSaved = pulledMap[classKey] || null;
    const prevHistory = Array.isArray(prevSaved && prevSaved.pullHistory)
      ? prevSaved.pullHistory
      : [];
    const nextHistory = [
      {
        extractedAt: extracted.extractedAt,
        extractedDateTr: extracted.extractedDateTr,
        extractedTimeTr: extracted.extractedTimeTr,
        extractedDateTimeTr: extracted.extractedDateTimeTr,
        studentCount: extracted.studentCount,
        hasChanges: diff.hasChanges,
        newCount: diff.newCount,
        missingPreservedCount: diff.missingPreservedCount,
        autoPulled: Boolean(options.autoTriggered),
      },
      ...prevHistory,
    ].slice(0, 10);

    const record = Object.assign({}, extracted, {
      classKey,
      autoPulled: Boolean(options.autoTriggered),
      hasChanges: diff.hasChanges,
      comparedAgainstSource: baseline.source,
      comparedAgainstLabel: baseline.sourceLabel,
      comparedAgainstAt: baseline.referenceAt,
      comparedAgainstDateTimeTr: baseline.referenceDateTimeTr,
      diffSummary: {
        hadPrevious: diff.hadPrevious,
        hasChanges: diff.hasChanges,
        previousCount: diff.previousCount,
        incomingCount: diff.incomingCount,
        keptCount: diff.keptCount,
        newCount: diff.newCount,
        reactivatedCount: diff.reactivatedCount,
        nameUpdatedCount: diff.nameUpdatedCount,
        missingPreservedCount: diff.missingPreservedCount,
      },
      missingPreserved: diff.missingPreserved,
      newlyAdded: diff.newlyAdded,
      reactivated: diff.reactivated,
      nameUpdated: diff.nameUpdated,
      mergedNonDestructiveList: diff.mergedNonDestructiveList,
      pullHistory: nextHistory,
    });

    pulledMap[classKey] = record;
    selfRosterWriteInFlight = true;
    try {
      await storageSet({
        hoPulledRostersByClass: pulledMap,
        hoLastPulledRoster: record,
      });
    } finally {
      setTimeout(() => {
        selfRosterWriteInFlight = false;
      }, 250);
    }

    // Otomatik çekimde yalnızca değişiklik varsa (veya manuel çekimde her zaman) sayfa üstü / satır içi işaretleme yap
    let pageMarkResult = null;
    if (!options.autoTriggered || diff.hasChanges) {
      pageMarkResult = Core.renderRosterDiffHighlightsOnPage(
        document,
        comparison
      );
    }

    return {
      ok: true,
      autoTriggered: Boolean(options.autoTriggered),
      record,
      diff,
      baseline,
      comparison,
      pageMarkResult,
      totalStagedClasses: Object.keys(pulledMap).length,
    };
  }

  // Sayfa içi yüzen mini kontrol paneli (Shadow DOM ile e-Okul CSS'inden %100 izole!)
  const host = document.createElement("div");
  host.id = "hizli-oku-eokul-dock-host";
  host.style.cssText =
    "position:fixed;right:14px;bottom:14px;z-index:2147483640;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;";
  document.body.appendChild(host);

  const shadow = host.attachShadow({ mode: "open" });
  const uiState = {
    open: false,
    helpOpen: false,
    tab: "scores", // "scores" | "roster" | "settings"
    slotKey: "yazili_1",
    selectedPreviewSlots: ["yazili_1"],
    settings: Core.normalizeUserSettings(),
    scorePacket: null,
    scorePacketsBySlot: {},
    pulledMap: {},
    siteMap: {},
    liveRosterComparison: null,
    lastPreviewResult: null,
    lastFillResult: null,
    lastRosterResult: null,
    confirmClearCache: false,
    notice: "",
    noticeTone: "info",
  };

  function getEffectiveSelectedSlots() {
    const loadedKeys = Object.keys(uiState.scorePacketsBySlot || {});
    const chosen = uiState.selectedPreviewSlots.filter((k) =>
      loadedKeys.includes(k)
    );
    return chosen.length > 0 ? chosen : loadedKeys.slice(0, 1);
  }

  async function saveSettingsPatch(patch) {
    const prev = uiState.settings;
    uiState.settings = Core.normalizeUserSettings(
      Object.assign({}, prev, patch || {})
    );
    await storageSet({ hoUserSettings: uiState.settings });

    // Otomatik liste çekme yeni açıldıysa bu sayfa için hemen çek
    if (!prev.autoPullRoster && uiState.settings.autoPullRoster && !hasRunAutoPullOnThisPage) {
      await runAutoPullIfEnabled();
    }

    // Otomatik satır altı önizleme açıldıysa hemen göster; kapatıldıysa temizle
    if (prev.autoPreviewScores !== uiState.settings.autoPreviewScores) {
      if (uiState.settings.autoPreviewScores) {
        runAutoInlineScorePreview();
      } else {
        Core.clearInlinePreviewRows(document);
        uiState.lastPreviewResult = null;
      }
    } else if (
      document.getElementById("ho-inline-preview-banner") &&
      (prev.exclude6000Plus !== uiState.settings.exclude6000Plus ||
        prev.verifyName !== uiState.settings.verifyName ||
        prev.skipAlreadyFilled !== uiState.settings.skipAlreadyFilled ||
        prev.allowAbsentG !== uiState.settings.allowAbsentG)
    ) {
      runInlineScorePreview(false);
    }

    renderDock();
  }

  function runInlineScorePreview(isAuto) {
    const targetSlots = getEffectiveSelectedSlots();
    if (targetSlots.length === 0) return null;
    const info = Core.detectEokulPage(document);
    if (!info.hasTable) return null;

    const res = Core.renderInlinePreviewRows(
      document,
      uiState.scorePacketsBySlot,
      {
        selectedSlots: targetSlots,
        verifyName: uiState.settings.verifyName,
        skipAlreadyFilled: uiState.settings.skipAlreadyFilled,
        allowAbsentG: uiState.settings.allowAbsentG,
        exclude6000Plus: uiState.settings.exclude6000Plus,
        onExclude6000Change: (nextVal) => {
          void saveSettingsPatch({ exclude6000Plus: nextVal });
        },
      }
    );
    uiState.lastPreviewResult = res;
    if (!isAuto) {
      uiState.notice = res.ok ? "" : res.error;
      uiState.noticeTone = res.ok ? "ok" : "err";
    }
    return res;
  }

  function runAutoInlineScorePreview() {
    if (!uiState.settings.autoPreviewScores) return null;
    return runInlineScorePreview(true);
  }

  async function runAutoPullIfEnabled() {
    if (!uiState.settings.autoPullRoster || hasRunAutoPullOnThisPage) return null;
    const info = Core.detectEokulPage(document);
    if (!info.hasTable || info.studentRowCount === 0) return null;
    hasRunAutoPullOnThisPage = true;
    const res = await pullAndStoreCurrentClassRoster({ autoTriggered: true });
    if (res && res.ok) {
      uiState.pulledMap[res.record.classKey] = res.record;
      uiState.lastRosterResult = res;
      // Önceki kayıtla kıyaslama bilgisini koru ki yeni/çıkan öğrenci uyarısı görünür kalsın!
      uiState.liveRosterComparison = res.comparison;
    }
    return res;
  }

  if (extApi && extApi.runtime && extApi.runtime.onMessage) {
    extApi.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || typeof msg !== "object") return false;
      if (msg.type === "EOKUL_INSPECT_PAGE") {
        // Eğer bu sayfada otomatik çekim zaten çalıştıysa onun değişiklik karşılaştırmasını koru!
        if (uiState.liveRosterComparison && uiState.liveRosterComparison.ok) {
          sendResponse({
            ok: true,
            info: Core.detectEokulPage(document),
            contract: Core.getContractManifest(),
            settings: uiState.settings,
            rosterComparison: uiState.liveRosterComparison,
            lastRosterResult: uiState.lastRosterResult,
          });
          return false;
        }
        compareCurrentClassRoster(false)
          .then((cmpRes) => {
            sendResponse({
              ok: true,
              info: Core.detectEokulPage(document),
              contract: Core.getContractManifest(),
              settings: uiState.settings,
              rosterComparison: cmpRes && cmpRes.ok ? cmpRes.comparison : null,
              lastRosterResult: uiState.lastRosterResult,
            });
          })
          .catch(() => {
            sendResponse({
              ok: true,
              info: Core.detectEokulPage(document),
              contract: Core.getContractManifest(),
              settings: uiState.settings,
              rosterComparison: null,
              lastRosterResult: uiState.lastRosterResult,
            });
          });
        return true;
      }
      if (msg.type === "EOKUL_COMPARE_ROSTER") {
        compareCurrentClassRoster(msg.highlightOnPage !== false)
          .then((res) => {
            if (res && res.ok && res.comparison) {
              uiState.liveRosterComparison = res.comparison;
              renderDock();
            }
            sendResponse(res);
          })
          .catch((err) =>
            sendResponse({ ok: false, error: String(err && err.message ? err.message : err) })
          );
        return true;
      }
      if (msg.type === "EOKUL_CLEAR_ROSTER_MARKS") {
        const removed = Core.clearRosterDiffHighlights(document);
        sendResponse({ ok: true, removed });
        return false;
      }
      if (msg.type === "EOKUL_FILL_SCORES") {
        const res = Core.fillScoresIntoPage(document, msg.packet, msg.options);
        sendResponse(res);
        return false;
      }
      if (msg.type === "EOKUL_FILL_MULTI_SLOTS") {
        const res = Core.fillMultipleSlotsIntoPage(
          document,
          msg.packetsBySlot,
          msg.selectedSlots,
          msg.options
        );
        sendResponse(res);
        return false;
      }
      if (msg.type === "EOKUL_RENDER_INLINE_PREVIEW") {
        const res = Core.renderInlinePreviewRows(
          document,
          msg.packetsBySlot || msg.packet,
          msg.options
        );
        uiState.lastPreviewResult = res;
        renderDock();
        sendResponse(res);
        return false;
      }
      if (msg.type === "EOKUL_CLEAR_INLINE_PREVIEW") {
        const removed = Core.clearInlinePreviewRows(document);
        uiState.lastPreviewResult = null;
        renderDock();
        sendResponse({ ok: true, removed });
        return false;
      }
      if (msg.type === "EOKUL_ACTIVATE_SLOT") {
        const res = Core.activateSlotAndList(document, msg.slotKey);
        sendResponse(res);
        return false;
      }
      if (msg.type === "EOKUL_CLEAR_HIGHLIGHTS") {
        Core.clearPageHighlights(document);
        sendResponse({ ok: true });
        return false;
      }
      if (msg.type === "EOKUL_PULL_ROSTER") {
        pullAndStoreCurrentClassRoster({ autoTriggered: false })
          .then((res) => {
            if (res && res.ok) {
              uiState.pulledMap[res.record.classKey] = res.record;
              uiState.lastRosterResult = res;
              uiState.liveRosterComparison = res.comparison;
              renderDock();
            }
            sendResponse(res);
          })
          .catch((err) =>
            sendResponse({ ok: false, error: String(err && err.message ? err.message : err) })
          );
        return true;
      }
      if (msg.type === "EOKUL_APPLY_SETTINGS") {
        saveSettingsPatch(msg.settings || {})
          .then(() => sendResponse({ ok: true, settings: uiState.settings }))
          .catch((err) =>
            sendResponse({ ok: false, error: String(err && err.message ? err.message : err) })
          );
        return true;
      }
      return false;
    });
  }

  function syncPacketIntoSlotMap(rawPkt, preferredSlot) {
    const parsed = Core.parseScorePacketByVersion(rawPkt, {
      fallbackSlot: preferredSlot || uiState.slotKey || "yazili_1",
    });
    if (!parsed.ok) {
      return parsed;
    }
    const sk = Core.resolveSlotDef(
      preferredSlot || parsed.packet.targetSlot || uiState.slotKey || "yazili_1"
    ).key;
    const normalized = Object.assign({}, parsed.packet, { targetSlot: sk });
    uiState.scorePacketsBySlot[sk] = normalized;
    uiState.scorePacket = normalized;
    uiState.slotKey = sk;
    if (!uiState.selectedPreviewSlots.includes(sk)) {
      uiState.selectedPreviewSlots = [...uiState.selectedPreviewSlots, sk];
    }
    return parsed;
  }

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function refreshLiveRosterComparison(autoHighlightChanges) {
    const cmp = Core.comparePageRosterWithStored(
      document,
      uiState.pulledMap,
      uiState.siteMap
    );
    uiState.liveRosterComparison = cmp && cmp.ok ? cmp : null;
    if (
      autoHighlightChanges &&
      uiState.liveRosterComparison &&
      uiState.liveRosterComparison.diff &&
      uiState.liveRosterComparison.diff.hasChanges
    ) {
      Core.renderRosterDiffHighlightsOnPage(
        document,
        uiState.liveRosterComparison
      );
    }
  }

  async function hydrateFromStorage() {
    const data = await storageGet([
      "hoUserSettings",
      "hoScorePacket",
      "hoScorePacketsBySlot",
      "hoPulledRostersByClass",
      "hoSiteRostersByClass",
      "hoLastPulledRoster",
    ]);
    uiState.settings = Core.normalizeUserSettings(data.hoUserSettings);

    const rawMap = Object.assign(
      {},
      window.__HIZLI_OKU_INITIAL_SCORE_PACKETS__ || {},
      data.hoScorePacketsBySlot || {}
    );
    uiState.scorePacketsBySlot = {};
    for (const [k, pkt] of Object.entries(rawMap)) {
      syncPacketIntoSlotMap(pkt, k);
    }
    if (data.hoScorePacket) {
      syncPacketIntoSlotMap(data.hoScorePacket, data.hoScorePacket.targetSlot);
    } else {
      const loadedKeys = Object.keys(uiState.scorePacketsBySlot);
      if (loadedKeys.length > 0) {
        uiState.slotKey = loadedKeys[0];
        uiState.scorePacket = uiState.scorePacketsBySlot[loadedKeys[0]];
        uiState.selectedPreviewSlots = [...loadedKeys];
      }
    }
    uiState.pulledMap = data.hoPulledRostersByClass || {};
    uiState.siteMap = data.hoSiteRostersByClass || {};

    // 1) Varsayılan açık: Otomatik tarihli liste çekme (veya kapalıysa yalnızca karşılaştırma)
    if (uiState.settings.autoPullRoster) {
      await runAutoPullIfEnabled();
    } else {
      refreshLiveRosterComparison(true);
    }

    // 2) Varsayılan açık: Yüklü puan paketi varsa satır altında otomatik önizleme (aktarım yalnızca tıklanınca!)
    if (uiState.settings.autoPreviewScores && Object.keys(uiState.scorePacketsBySlot).length > 0) {
      runAutoInlineScorePreview();
    }

    renderDock();
  }

  function renderDock() {
    const info = Core.detectEokulPage(document);
    const activeSlot = info.slotStates[uiState.slotKey] || info.slotStates.yazili_1;
    const stagedList = Object.values(uiState.pulledMap || {});
    const totalStagedStudents = stagedList.reduce(
      (sum, item) => sum + (item.studentCount || 0),
      0
    );
    const s = uiState.settings;

    const styleCss = `
      * { box-sizing: border-box; }
      .fab {
        display: inline-flex; align-items: center; gap: 6px;
        padding: 9px 13px; border-radius: 999px;
        border: 2px solid #075985; background: #0369a1; color: #ffffff;
        font-size: 12.5px; font-weight: 800; cursor: pointer;
        box-shadow: 0 8px 22px rgba(15, 23, 42, 0.34);
      }
      .fab:hover { background: #075985; }
      .panel {
        width: min(386px, calc(100vw - 24px));
        max-height: min(85vh, 660px);
        display: flex; flex-direction: column;
        background: #ffffff; color: #0f172a;
        border: 2px solid #0369a1; border-radius: 12px;
        box-shadow: 0 14px 36px rgba(15, 23, 42, 0.36);
        overflow: hidden;
      }
      .head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        padding: 9px 11px; background: #0369a1; color: #ffffff;
      }
      .head-actions { display: flex; align-items: center; gap: 5px; flex-shrink: 0; }
      .head-title { font-size: 13px; font-weight: 800; line-height: 1.2; }
      .head-sub { font-size: 10.5px; color: #f0f9ff; }
      .icon-btn {
        border: 1px solid #bae6fd; background: #075985; color: #ffffff;
        border-radius: 6px; padding: 3px 8px; font-size: 11px; font-weight: 800; cursor: pointer;
      }
      .icon-btn:hover { background: #0c4a6e; }
      .icon-btn.help-btn {
        width: 26px; height: 24px; padding: 0; display: inline-flex;
        align-items: center; justify-content: center; border-radius: 999px;
        font-size: 13px; font-weight: 900;
      }
      .icon-btn.help-btn.active {
        background: #ffffff; color: #0369a1; border-color: #ffffff;
      }
      .tabs {
        display: flex; flex-wrap: wrap; gap: 4px;
        padding: 6px 8px; background: #f1f5f9; border-bottom: 1px solid #cbd5e1;
      }
      .tab {
        flex: 1 1 auto; display: inline-flex; align-items: center; justify-content: center; gap: 4px;
        padding: 6px 8px; border-radius: 7px;
        border: 1px solid #94a3b8; background: #ffffff; color: #0f172a;
        font-size: 11.5px; font-weight: 800; cursor: pointer; text-align: center;
      }
      .tab:hover { background: #e2e8f0; }
      .tab.active { background: #0369a1; border-color: #075985; color: #ffffff; }
      .body { padding: 10px; overflow-y: auto; display: flex; flex-direction: column; gap: 8px; font-size: 12px; }
      .meta-bar {
        display: flex; flex-wrap: wrap; gap: 4px;
        padding: 6px 8px; border-radius: 8px; background: #f8fafc; border: 1px solid #cbd5e1;
        font-size: 11px; font-weight: 700; color: #0f172a;
      }
      .badge {
        display: inline-block; padding: 2px 6px; border-radius: 5px;
        font-size: 10.5px; font-weight: 800;
      }
      .b-sky { background: #0369a1; color: #ffffff; }
      .b-ok { background: #047857; color: #ffffff; }
      .b-warn { background: #b45309; color: #ffffff; }
      .b-err { background: #be123c; color: #ffffff; }
      .b-soft { background: #e2e8f0; color: #0f172a; }
      .box {
        padding: 8px 9px; border-radius: 8px; border: 1px solid #cbd5e1;
        background: #f8fafc; color: #0f172a; line-height: 1.4;
      }
      .box.ok { background: #ecfdf5; border-color: #34d399; color: #064e3b; }
      .box.warn { background: #fffbeb; border-color: #f59e0b; color: #78350f; }
      .box.err { background: #fff1f2; border-color: #fb7185; color: #881337; }
      .setting-card {
        padding: 8px 9px; border-radius: 8px; border: 1px solid #cbd5e1;
        background: #ffffff; color: #0f172a;
      }
      .setting-desc {
        margin-top: 3px; padding-left: 20px; font-size: 10.5px; color: #334155; line-height: 1.38;
      }
      label.field { display: flex; flex-direction: column; gap: 3px; font-size: 11px; font-weight: 800; color: #1e293b; }
      select {
        width: 100%; padding: 6px 8px; border-radius: 7px;
        border: 1px solid #64748b; background: #ffffff; color: #0f172a;
        font-size: 12px; font-weight: 700;
      }
      .chk { display: flex; align-items: flex-start; gap: 6px; font-size: 11.5px; font-weight: 700; color: #0f172a; cursor: pointer; }
      .chk input { margin-top: 2px; }
      .row-btns { display: flex; flex-wrap: wrap; gap: 6px; }
      .btn {
        flex: 1 1 auto; padding: 7px 10px; border-radius: 7px;
        border: 1px solid #64748b; background: #ffffff; color: #0f172a;
        font-size: 11.5px; font-weight: 800; cursor: pointer; text-align: center;
      }
      .btn:hover { background: #f1f5f9; }
      .btn-primary { background: #047857; border-color: #065f46; color: #ffffff; }
      .btn-primary:hover { background: #065f46; }
      .btn-sky { background: #0369a1; border-color: #075985; color: #ffffff; }
      .btn-sky:hover { background: #075985; }
      .btn-amber { background: #b45309; border-color: #92400e; color: #ffffff; }
      .btn-amber:hover { background: #92400e; }
      .btn-danger { background: #be123c; border-color: #9f1239; color: #ffffff; }
      .btn-danger:hover { background: #9f1239; }
      .btn:disabled { opacity: 0.45; cursor: not-allowed; }
      code { background: #e2e8f0; color: #0f172a; padding: 1px 4px; border-radius: 4px; font-family: ui-monospace, monospace; font-size: 10.5px; }
      .mini-list { max-height: 130px; overflow-y: auto; border: 1px solid #cbd5e1; border-radius: 6px; background: #ffffff; }
      .mini-item { padding: 5px 7px; border-bottom: 1px solid #e2e8f0; font-size: 11px; line-height: 1.35; }
      .mini-item:last-child { border-bottom: 0; }
      .guide-list { margin: 5px 0 0; padding-left: 16px; }
      .guide-list li { margin-bottom: 4px; font-size: 11.5px; line-height: 1.4; }
      .hidden-input { display: none; }
    `;

    if (!uiState.open) {
      const liveCmp = uiState.liveRosterComparison;
      let fabChangeBadge = "";
      if (liveCmp && liveCmp.diff && liveCmp.diff.hadPrevious) {
        if (liveCmp.diff.hasChanges) {
          const parts = [];
          if (liveCmp.diff.newCount > 0) parts.push(`+${liveCmp.diff.newCount} Yeni`);
          if (liveCmp.diff.missingPreservedCount > 0)
            parts.push(`-${liveCmp.diff.missingPreservedCount} Çıkan`);
          if (liveCmp.diff.reactivatedCount > 0)
            parts.push(`↺${liveCmp.diff.reactivatedCount}`);
          fabChangeBadge = `<span class="badge b-warn">🔔 ${escapeHtml(parts.join(" · "))}</span>`;
        } else {
          fabChangeBadge = `<span class="badge b-ok">✓ Güncel</span>`;
        }
      } else if (uiState.lastRosterResult && uiState.lastRosterResult.ok && uiState.lastRosterResult.autoTriggered) {
        fabChangeBadge = `<span class="badge b-ok">📅 Çekildi</span>`;
      }
      shadow.innerHTML = `
        <style>${styleCss}</style>
        <button type="button" class="fab" id="ho-open-btn" title="examAddOn · Hızlı Oku ↔ e-Okul panelini aç">
          <span>⚡ examAddOn v${escapeHtml(Core.VERSION)}</span>
          <span class="badge b-soft">${escapeHtml(info.classMeta.shortClassName || "Liste")} (${info.studentRowCount})</span>
          ${fabChangeBadge}
        </button>
      `;
      const btn = shadow.getElementById("ho-open-btn");
      if (btn) btn.addEventListener("click", () => { uiState.open = true; renderDock(); });
      return;
    }

    const slotOptionsHtml = Core.SLOT_DEFINITIONS.map(
      (d) =>
        `<option value="${d.key}" ${uiState.slotKey === d.key ? "selected" : ""}>${escapeHtml(d.label)} ${info.slotStates[d.key] && info.slotStates[d.key].editableCount > 0 ? "(Açık ✓)" : "(Kapalı)"}</option>`
    ).join("");

    const loadedSlotKeys = Object.keys(uiState.scorePacketsBySlot || {});
    const effectiveSelectedSlots = getEffectiveSelectedSlots();

    const activePkt = uiState.scorePacketsBySlot[uiState.slotKey] || uiState.scorePacket;
    const activeCompat = activePkt && activePkt._contractCheck ? activePkt._contractCheck : null;

    const loadedChipsHtml =
      loadedSlotKeys.length > 0
        ? `<div class="box">
             <div style="font-size:11px;font-weight:800;margin-bottom:4px">Sayfada Gösterilecek / Aktarılacak Veri Türleri:</div>
             <div style="display:flex;flex-wrap:wrap;gap:5px">
               ${loadedSlotKeys
                 .map((k) => {
                   const def = Core.resolveSlotDef(k);
                   const pkt = uiState.scorePacketsBySlot[k];
                   const checked = effectiveSelectedSlots.includes(k);
                   return `<label style="display:inline-flex;align-items:center;gap:4px;padding:3px 6px;border-radius:6px;border:1px solid ${checked ? "#0369a1" : "#94a3b8"};background:${checked ? "#e0f2fe" : "#ffffff"};color:#0f172a;font-size:11px;font-weight:800;cursor:pointer">
                     <input type="checkbox" data-ho-slot-toggle="${k}" ${checked ? "checked" : ""} />
                     <span>${escapeHtml(def.label)} (${pkt.studentCount || (pkt.rows || []).length}) · v${escapeHtml(pkt.schemaVersion || "?")}</span>
                   </label>`;
                 })
                 .join("")}
             </div>
           </div>`
        : "";

    const activeClassSummary =
      activePkt && Core.summarizePacketClasses
        ? Core.summarizePacketClasses(activePkt, info.classMeta.canonicalKey)
        : null;
    const packetClassesShortText =
      activeClassSummary && activeClassSummary.classes.length > 0
        ? activeClassSummary.classes.slice(0, 6).join(", ") +
          (activeClassSummary.classes.length > 6
            ? ` (+${activeClassSummary.classes.length - 6})`
            : "")
        : "";
    const isClassMismatchedNow = Boolean(
      activeClassSummary && activeClassSummary.classMismatch
    );

    const scoresTabHtml = `
      ${
        loadedSlotKeys.length > 0
          ? `<div class="box ${isClassMismatchedNow ? "err" : activeCompat && activeCompat.hasWarning ? "warn" : "ok"}">
               <strong>Yüklü Puan Paketi (${loadedSlotKeys.length} sütun):</strong> ${escapeHtml(
                 activePkt && activePkt.examTitle ? activePkt.examTitle : "Sınav"
               )} · ${escapeHtml(
                 activePkt && activePkt.scopeLabel ? activePkt.scopeLabel : ""
               )}
               <div style="margin-top:3px;display:flex;flex-wrap:wrap;gap:4px">
                 <span class="badge ${activeCompat && activeCompat.hasWarning ? "b-warn" : "b-ok"}">JSON v${escapeHtml(activePkt && activePkt.schemaVersion ? activePkt.schemaVersion : "?")}</span>
                 ${activePkt && activePkt.producer && activePkt.producer.appVersion ? `<span class="badge b-soft">Hızlı Oku v${escapeHtml(activePkt.producer.appVersion)}</span>` : ""}
                 ${
                   activeClassSummary && activeClassSummary.hasClassLabels
                     ? isClassMismatchedNow
                       ? `<span class="badge b-err">⚠ Açık Sınıf (${escapeHtml(info.classMeta.shortClassName)}) Pakette Yok!</span>`
                       : `<span class="badge b-ok">✓ ${escapeHtml(info.classMeta.shortClassName)}: ${activeClassSummary.activeClassRowCount} öğr. hazır</span>`
                     : ""
                 }
               </div>
               ${
                 packetClassesShortText
                   ? `<div style="margin-top:4px;font-size:11px"><strong>Paketteki Sınıflar:</strong> ${escapeHtml(packetClassesShortText)}</div>`
                   : ""
               }
               ${
                 isClassMismatchedNow
                   ? `<div style="margin-top:4px;font-size:11px;font-weight:700">Açık e-Okul sayfası <strong>${escapeHtml(info.classMeta.shortClassName)}</strong>, ancak bu JSON yalnızca <strong>${escapeHtml(packetClassesShortText)}</strong> içeriyor. e-Okul'da uyumlu sınıfı seçin veya Hızlı Oku'dan <strong>${escapeHtml(info.classMeta.shortClassName)}</strong> / <strong>Tüm Sınavlar Birleşik JSON</strong> indirin.</div>`
                   : ""
               }
               ${activeCompat && activeCompat.warning ? `<div style="margin-top:4px;font-size:11px">${escapeHtml(activeCompat.warning)}</div>` : ""}
             </div>`
          : `<div class="box warn">
               Henüz puan paketi yüklenmedi. Hızlı Oku'dan <strong>"1. Eklentiye Aktar"</strong> butonuna basın veya aşağıdan versiyonlu JSON (<code>v${escapeHtml(Core.SCORE_PACKET_CONTRACT.minVersion)}–v${escapeHtml(Core.SCORE_PACKET_CONTRACT.maxKnownVersion)}</code>) yükleyin.
             </div>`
      }
      <label class="field">
        <span>Aktif / Yeni Yüklenecek Veri Türü</span>
        <select id="ho-slot-select">${slotOptionsHtml}</select>
      </label>
      ${loadedChipsHtml}
      ${
        activeSlot && activeSlot.editableCount === 0
          ? `<div class="box warn">
               <strong>"${escapeHtml(activeSlot.label)}" veri girişi şu an pasif!</strong>
               Yine de <strong>"Satır Altında Göster"</strong> ile tüm puanları her öğrencinin altında inceleyebilirsiniz. Veri girişini açmak için üstten onay kutusunu işaretleyip Listele'ye basın.
               <div class="row-btns" style="margin-top:6px">
                 <button type="button" class="btn btn-amber" id="ho-open-slot-btn">${escapeHtml(activeSlot.label)} Kutusunu İşaretle &amp; Listele</button>
               </div>
             </div>`
          : ""
      }
      <div class="meta-bar" style="justify-content:space-between;align-items:center">
        <div style="display:flex;flex-wrap:wrap;gap:4px">
          <span class="badge ${s.autoPreviewScores ? "b-ok" : "b-soft"}">👁 Oto Önizleme: ${s.autoPreviewScores ? "Açık" : "Kapalı"}</span>
          <span class="badge ${s.exclude6000Plus ? "b-sky" : "b-soft"}">6000+ Muaf: ${s.exclude6000Plus ? "Açık" : "Kapalı"}</span>
          <span class="badge ${s.skipAlreadyFilled ? "b-soft" : "b-warn"}">Dolu Koru: ${s.skipAlreadyFilled ? "Açık" : "Kapalı"}</span>
        </div>
        <button type="button" class="btn" id="ho-goto-settings-btn" style="flex:0 0 auto;padding:3px 7px;font-size:10.5px">⚙️ Ayarlar</button>
      </div>
      <div class="row-btns">
        <button type="button" class="btn btn-sky" id="ho-preview-rows-btn" ${effectiveSelectedSlots.length === 0 ? "disabled" : ""}>👁 Satır Altında Göster</button>
        <button type="button" class="btn btn-primary" id="ho-fill-btn" ${effectiveSelectedSlots.length === 0 ? "disabled" : ""}>${effectiveSelectedSlots.length > 1 ? `⬆ Tümünü Aktar (${effectiveSelectedSlots.length})` : "⬆ Kutulara Aktar"}</button>
      </div>
      <div class="row-btns">
        ${extApi ? `<button type="button" class="btn btn-sky" id="ho-pull-site-scores-btn">🔄 Hızlı Oku'dan Canlı Çek</button>` : ""}
        <button type="button" class="btn" id="ho-upload-json-btn">📂 JSON Yükle / Sütun Ekle</button>
        <button type="button" class="btn" id="ho-clear-marks-btn">✕ Önizleme &amp; Vurgu Temizle</button>
      </div>
      <input type="file" id="ho-score-file" accept=".json,application/json" class="hidden-input" />
      ${
        uiState.lastPreviewResult && uiState.lastPreviewResult.ok
          ? `<div class="box ok">
               <strong>Satır Altı Önizleme ${s.autoPreviewScores ? "(Otomatik Aktif)" : "Eklendi"} ✓</strong> (${escapeHtml(uiState.lastPreviewResult.selectedSlotLabels.join(", "))})<br/>
               Eşleşen: <strong>${uiState.lastPreviewResult.matchedStudents}</strong> · Girmedi (G): <strong>${uiState.lastPreviewResult.absentStudents}</strong>${uiState.lastPreviewResult.skipped6000PlusStudents > 0 ? ` · 6000+ Muaf: <strong>${uiState.lastPreviewResult.skipped6000PlusStudents}</strong>` : ""} · Uyuşmazlık: <strong>${uiState.lastPreviewResult.mismatchStudents}</strong>
               ${uiState.lastPreviewResult.isReadOnlyMode ? "<br/><em>Veri girişi pasif olduğu için salt-okunur önizleme gösterildi.</em>" : "<br/><em>Aktarım otomatik yapılmaz — her satırdaki puan kutusuna (ör. 75 ↑) tıklayarak tek tek veya yukarıdan toplu aktarabilirsiniz.</em>"}
             </div>`
          : ""
      }
      ${
        uiState.lastFillResult
          ? uiState.lastFillResult.ok
            ? `<div class="box ${(uiState.lastFillResult.totalMismatch || uiState.lastFillResult.mismatchCount || 0) > 0 ? "err" : "ok"}">
                 <strong>Aktarım Özeti:</strong><br/>
                 Doldurulan: <strong>${uiState.lastFillResult.totalFilled ?? uiState.lastFillResult.filledCount ?? 0}</strong> ·
                 G: <strong>${uiState.lastFillResult.totalAbsent ?? uiState.lastFillResult.absentCount ?? 0}</strong> ·
                 Dolu Korunan: <strong>${uiState.lastFillResult.totalSkippedFilled ?? uiState.lastFillResult.skippedFilledCount ?? 0}</strong>${(uiState.lastFillResult.totalSkipped6000Plus || uiState.lastFillResult.skipped6000PlusCount || 0) > 0 ? ` · 6000+ Muaf: <strong>${uiState.lastFillResult.totalSkipped6000Plus ?? uiState.lastFillResult.skipped6000PlusCount}</strong>` : ""} ·
                 Uyuşmazlık: <strong>${uiState.lastFillResult.totalMismatch ?? uiState.lastFillResult.mismatchCount ?? 0}</strong>
                 <div style="margin-top:4px;font-weight:800">Son kontrol sonrası e-Okul'daki <u>Kaydet</u> düğmesine manuel basın.</div>
               </div>`
            : `<div class="box err">${escapeHtml(uiState.lastFillResult.error || "İşlem tamamlanamadı.")}</div>`
          : ""
      }
    `;

    const lastR = uiState.lastRosterResult;
    const liveCmp = uiState.liveRosterComparison;
    const currentClassKey = liveCmp ? liveCmp.classKey : "";
    const savedClassRec = currentClassKey ? uiState.pulledMap[currentClassKey] || null : null;

    // Eklentinin EN ÜSTÜNDE her sekmeden görünen Liste Değişiklik & Çekim Tarihi Bilgilendirme Alanı
    let topRosterAlertHtml = "";
    if (!uiState.helpOpen && liveCmp && liveCmp.ok) {
      const d = liveCmp.diff;
      const b = liveCmp.baseline || {};
      const lastDateText =
        (savedClassRec && (savedClassRec.extractedDateTimeTr || savedClassRec.extractedDateTr)) ||
        b.referenceDateTimeTr ||
        "";
      const wasAutoPulled = Boolean(lastR && lastR.ok && lastR.autoTriggered);

      if (d.hadPrevious && d.hasChanges) {
        const newNamesPreview = (d.newlyAdded || [])
          .slice(0, 3)
          .map((x) => `${x.schoolNumber} ${x.fullName}`)
          .join(", ");
        const missNamesPreview = (d.missingPreserved || [])
          .slice(0, 3)
          .map((x) => `${x.schoolNumber} ${x.fullName}`)
          .join(", ");
        topRosterAlertHtml = `
          <div class="box warn" id="ho-top-roster-alert">
            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px">
              <strong>🔔 ${wasAutoPulled ? "Otomatik Çekimde Değişiklik Tespit Edildi!" : "Sınıf Listesinde Değişiklik Var!"}</strong>
              ${lastDateText ? `<span class="badge b-soft">📅 ${escapeHtml(lastDateText)}</span>` : ""}
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px">
              ${d.newCount > 0 ? `<span class="badge b-ok">+${d.newCount} Yeni Öğrenci</span>` : ""}
              ${d.missingPreservedCount > 0 ? `<span class="badge b-warn">-${d.missingPreservedCount} Listeden Çıkan (Silinmedi)</span>` : ""}
              ${d.reactivatedCount > 0 ? `<span class="badge b-sky">↺ ${d.reactivatedCount} Tekrar Aktif</span>` : ""}
              ${d.nameUpdatedCount > 0 ? `<span class="badge b-soft">✎ ${d.nameUpdatedCount} Ad Değişti</span>` : ""}
            </div>
            ${newNamesPreview ? `<div style="margin-top:4px;font-size:11px"><strong>Yeni:</strong> ${escapeHtml(newNamesPreview)}${d.newCount > 3 ? ` (+${d.newCount - 3})` : ""}</div>` : ""}
            ${missNamesPreview ? `<div style="margin-top:2px;font-size:11px"><strong>Çıkan:</strong> ${escapeHtml(missNamesPreview)}${d.missingPreservedCount > 3 ? ` (+${d.missingPreservedCount - 3})` : ""}</div>` : ""}
            <div class="row-btns" style="margin-top:6px">
              <button type="button" class="btn btn-sky" id="ho-top-mark-diff-btn" style="padding:4px 8px;font-size:11px">👁 Sayfada İşaretle</button>
              <button type="button" class="btn btn-primary" id="ho-top-sync-pull-btn" style="padding:4px 8px;font-size:11px">⬇ Yeniden Çek</button>
            </div>
          </div>
        `;
      } else if (d.hadPrevious && !d.hasChanges) {
        topRosterAlertHtml = `
          <div class="box ok" id="ho-top-roster-alert">
            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px">
              <strong>✓ ${wasAutoPulled ? "Otomatik Çekildi — Değişiklik Yok" : "Sınıf Listesi Güncel — Değişiklik Yok"}</strong>
              ${lastDateText ? `<span class="badge b-ok">📅 ${escapeHtml(lastDateText)}</span>` : ""}
            </div>
            <div style="font-size:11px;margin-top:2px">${escapeHtml(liveCmp.extracted.className)} (${d.incomingCount} aktif öğr.) · Kıyaslanan: ${escapeHtml(b.sourceLabel || "Kayıtlı Liste")}</div>
          </div>
        `;
      } else if (wasAutoPulled && savedClassRec) {
        topRosterAlertHtml = `
          <div class="box ok" id="ho-top-roster-alert">
            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px">
              <strong>🤖 İlk Liste Otomatik Çekildi</strong>
              <span class="badge b-ok">📅 ${escapeHtml(savedClassRec.extractedDateTimeTr || savedClassRec.extractedDateTr)}</span>
            </div>
            <div style="font-size:11px;margin-top:2px">${escapeHtml(savedClassRec.className)} (${savedClassRec.studentCount} aktif öğr.) tarih damgasıyla hafızaya alındı.</div>
          </div>
        `;
      } else {
        topRosterAlertHtml = `
          <div class="box" id="ho-top-roster-alert">
            <strong>📅 Bu sınıf henüz tarihli çekilmedi:</strong> ${escapeHtml(liveCmp.extracted.className)} (${info.studentRowCount} öğr.). <em>👥 Liste Çek</em> sekmesinden çekim alabilir veya <em>⚙️ Ayarlar</em>'dan otomatik çekimi açabilirsiniz.
          </div>
        `;
      }
    }

    const activeDiffForRosterTab =
      (lastR && lastR.ok && lastR.diff) || (liveCmp && liveCmp.ok && liveCmp.diff) || null;
    const activeDateForRosterTab =
      (lastR && lastR.ok && lastR.record && lastR.record.extractedDateTimeTr) ||
      (savedClassRec && (savedClassRec.extractedDateTimeTr || savedClassRec.extractedDateTr)) ||
      "";

    const rosterTabHtml = `
      <div class="meta-bar" style="justify-content:space-between;align-items:center">
        <span class="badge ${s.autoPullRoster ? "b-ok" : "b-soft"}">🤖 Otomatik Liste Çekimi: ${s.autoPullRoster ? "Açık" : "Kapalı"}</span>
        <button type="button" class="btn" id="ho-roster-goto-settings-btn" style="flex:0 0 auto;padding:3px 7px;font-size:10.5px">⚙️ Ayarlar</button>
      </div>
      <div class="box">
        <strong>Tarihli &amp; Kayıpsız Liste Takibi:</strong> Her çekimde tarih-saat kaydedilir; önceki kayıtlı listeyle karşılaştırılarak <strong>yeni gelen</strong> ve <strong>listeden çıkan</strong> öğrenciler hem burada hem e-Okul sayfasında gösterilir (eksik öğrenciler ASLA silinmez).
      </div>
      <div class="row-btns">
        <button type="button" class="btn btn-sky" id="ho-pull-roster-btn">⬇ Listeyi Çek &amp; Tarihle Kaydet (${info.studentRowCount} Öğr.)</button>
      </div>
      <div class="row-btns">
        <button type="button" class="btn" id="ho-compare-roster-btn">🔍 Kayıtlı Liste İle Karşılaştır (Sayfada Göster)</button>
        <button type="button" class="btn" id="ho-clear-roster-marks-btn">✕ İşaretleri Kaldır</button>
      </div>
      ${
        lastR && lastR.ok
          ? `<div class="box ${lastR.diff.hasChanges ? "warn" : "ok"}">
               <strong>${escapeHtml(lastR.record.className)} ${lastR.autoTriggered ? "Otomatik Çekildi" : "Çekildi"} ✓</strong> · <span class="badge b-sky">📅 ${escapeHtml(lastR.record.extractedDateTimeTr || lastR.record.extractedDateTr)}</span><br/>
               ${
                 lastR.diff.hadPrevious
                   ? lastR.diff.hasChanges
                     ? `Değişiklik var · Korunan: <strong>${lastR.diff.keptCount}</strong> · Yeni: <strong>+${lastR.diff.newCount}</strong> · Çıkan (Silinmedi): <strong>-${lastR.diff.missingPreservedCount}</strong>`
                     : `Değişiklik yok · Tüm <strong>${lastR.record.studentCount}</strong> öğrenci güncel.`
                   : `İlk tarihli çekim tamamlandı (${lastR.record.studentCount} aktif öğrenci).`
               }
             </div>`
          : activeDateForRosterTab
            ? `<div class="box"><strong>Son Kayıtlı Çekim Tarihi:</strong> <span class="badge b-soft">📅 ${escapeHtml(activeDateForRosterTab)}</span></div>`
            : ""
      }
      ${
        activeDiffForRosterTab &&
        activeDiffForRosterTab.hadPrevious &&
        (activeDiffForRosterTab.newCount > 0 || activeDiffForRosterTab.missingPreservedCount > 0)
          ? `<div class="mini-list">
               ${(activeDiffForRosterTab.newlyAdded || [])
                 .map(
                   (n) =>
                     `<div class="mini-item"><span class="badge b-ok">+ Yeni Öğrenci</span> <strong>${escapeHtml(n.schoolNumber)} · ${escapeHtml(n.fullName)}</strong><br/><span>${escapeHtml(n.statusNote)}</span></div>`
                 )
                 .join("")}
               ${(activeDiffForRosterTab.missingPreserved || [])
                 .map(
                   (m) =>
                     `<div class="mini-item"><span class="badge b-warn">⚠ Listeden Çıkan</span> <strong>${escapeHtml(m.schoolNumber)} · ${escapeHtml(m.fullName)}</strong><br/><span>${escapeHtml(m.statusNote)}</span></div>`
                 )
                 .join("")}
             </div>`
          : ""
      }
      ${
        stagedList.length > 0
          ? `<div class="box">
               <strong>Hafızadaki Sınıflar (${stagedList.length} sınıf · ${totalStagedStudents} öğrenci):</strong>
               <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:5px">
                 ${stagedList
                   .map(
                     (item) =>
                       `<span class="badge b-soft">${escapeHtml(item.className)} (${item.studentCount}${item.diffSummary && item.diffSummary.missingPreservedCount ? ` · +${item.diffSummary.missingPreservedCount} korunan` : ""}) · 📅 ${escapeHtml(item.extractedDateTimeTr || item.extractedDateTr || "—")}</span>`
                   )
                   .join("")}
               </div>
               <div class="row-btns" style="margin-top:8px">
                 <button type="button" class="btn btn-primary" id="ho-push-roster-btn">Hızlı Oku'ya Direkt Aktar</button>
                 <button type="button" class="btn" id="ho-dl-roster-btn">Liste JSON İndir (v${escapeHtml(Core.ROSTER_BUNDLE_CONTRACT.currentVersion)})</button>
               </div>
               ${
                 uiState.confirmClearCache
                   ? `<div class="box warn" style="margin-top:8px">
                        <div>Eklentideki geçici sınıf listesi önbelleği temizlenecek (Hızlı Oku ve e-Okul verileri etkilenmez). Onaylıyor musunuz?</div>
                        <div class="row-btns" style="margin-top:6px">
                          <button type="button" class="btn btn-danger" id="ho-confirm-clear-cache-btn">Evet, Önbelleği Temizle</button>
                          <button type="button" class="btn" id="ho-cancel-clear-cache-btn">Vazgeç</button>
                        </div>
                      </div>`
                   : `<div class="row-btns" style="margin-top:6px">
                        <button type="button" class="btn" id="ho-ask-clear-cache-btn">Geçici Önbelleği Temizle</button>
                      </div>`
               }
             </div>`
          : ""
      }
    `;

    const settingsTabHtml = `
      <div class="box">
        <strong>⚙️ Otomasyon Tercihleri</strong>
        <div style="font-size:11px;color:#334155;margin-top:2px">Ayarlar kalıcı olarak saklanır ve tüm e-Okul sekmelerine anında uygulanır.</div>
      </div>
      <div class="setting-card">
        <label class="chk"><input type="checkbox" id="ho-set-auto-pull" ${s.autoPullRoster ? "checked" : ""} /> <span>🤖 Otomatik sınıf listesi çek (Varsayılan: Açık)</span></label>
        <div class="setting-desc">e-Okul not girişi açıldığında mevcut sınıfın öğrenci listesini tarih-saat damgasıyla otomatik çeker, hafızaya kaydeder ve önceki listeyle karşılaştırır.</div>
      </div>
      <div class="setting-card">
        <label class="chk"><input type="checkbox" id="ho-set-auto-preview" ${s.autoPreviewScores ? "checked" : ""} /> <span>👁 Notları satır altında otomatik göster (Varsayılan: Açık)</span></label>
        <div class="setting-desc">Yüklü puan paketi varsa e-Okul tablosunda her öğrencinin altında puanını otomatik önizler. <strong>Kutulara yazma/aktarma otomatik yapılmaz</strong> — yalnızca siz tıkladığınızda aktarılır.</div>
      </div>
      <div class="box">
        <strong>🛡️ Aktarım Güvenlik Kuralları</strong>
      </div>
      <div class="setting-card">
        <label class="chk"><input type="checkbox" id="ho-set-verify-name" ${s.verifyName ? "checked" : ""} /> <span>Ad Soyad uyuşmazlığında satırı atla</span></label>
        <div class="setting-desc">Okul numarası tutsa bile isim uyuşmuyorsa o öğrencinin kutusuna not yazılmaz.</div>
      </div>
      <div class="setting-card">
        <label class="chk"><input type="checkbox" id="ho-set-skip-filled" ${s.skipAlreadyFilled ? "checked" : ""} /> <span>Dolu not kutularının üzerine yazma (Mevcut notu koru)</span></label>
        <div class="setting-desc">e-Okul kutusunda önceden girilmiş bir not varsa toplu aktarımda değiştirilmez.</div>
      </div>
      <div class="setting-card">
        <label class="chk"><input type="checkbox" id="ho-set-exclude-6000" ${s.exclude6000Plus ? "checked" : ""} /> <span>6000 ve üzeri öğrencilerde not ve performans girişi yapma</span></label>
        <div class="setting-desc">Okul numarası <strong>6000 ve üzeri</strong> olan öğrencilere sınav, proje ve ders etkinliklerine katılım (performans) notu / G aktarılmaz. Giriş yapmak isterseniz işareti kaldırabilirsiniz.</div>
      </div>
      <div class="setting-card">
        <label class="chk"><input type="checkbox" id="ho-set-allow-g" ${s.allowAbsentG ? "checked" : ""} /> <span>Sınava girmeyen öğrencilere "G" yaz</span></label>
        <div class="setting-desc">Kapatılırsa sınava girmeyen öğrencilerin kutuları boş bırakılır.</div>
      </div>
      <div class="row-btns">
        <button type="button" class="btn" id="ho-reset-settings-btn">↺ Varsayılan Ayarlara Dön</button>
      </div>
    `;

    const contract = Core.getContractManifest();
    const helpOverlayHtml = `
      <div style="display:flex;align-items:center;justify-content:space-between;gap:6px">
        <strong style="font-size:12.5px">❓ Kullanım Rehberi &amp; Sürüm Bilgisi</strong>
        <button type="button" class="btn" id="ho-close-help-btn" style="flex:0 0 auto;padding:4px 9px;font-size:11px">← Panele Dön</button>
      </div>
      <div class="box ok">
        <strong>📘 Hızlı Kullanım Rehberi:</strong>
        <ol class="guide-list">
          <li><strong>📝 Not Aktar:</strong> Hızlı Oku'dan <em>"1. Eklentiye Aktar"</em> deyin veya JSON yükleyin. <em>Otomatik Önizleme</em> açıksa her öğrencinin satır altında puanı kendiliğinden görünür. Veri girişi açıksa puan kutusuna (ör. <code>75 ↑</code>) tıklayarak tek tek ya da üstten toplu aktarın. Son olarak e-Okul'un kendi <strong>Kaydet</strong> düğmesine manuel basın.</li>
          <li><strong>👥 Liste Çek:</strong> <em>Otomatik Liste Çekimi</em> açıksa her sınıf açıldığında liste tarih-saat damgasıyla hafızaya alınır ve önceki kayıtla farklar (<strong>+Yeni</strong> / <strong>-Listeden Çıkan</strong>) üstte ve sayfada işaretlenir. Silme asla yapılmaz; <em>Hızlı Oku'ya Direkt Aktar</em> veya <em>Liste JSON İndir</em> ile aktarın.</li>
          <li><strong>⚙️ Ayarlar:</strong> Otomatik liste çekme, otomatik satır altı önizleme, 6000+ öğrenci koruması, dolu kutu koruma ve isim doğrulamayı dilediğiniz zaman açıp kapatabilirsiniz.</li>
        </ol>
      </div>
      <div class="box">
        <strong>📦 Sürüm &amp; JSON Veri Sözleşmesi:</strong>
        <div style="margin-top:4px;line-height:1.55">
          <div>• <strong>Eklenti:</strong> <code>${escapeHtml(contract.extensionName)} v${escapeHtml(contract.extensionVersion)}</code> (${escapeHtml(RUNTIME_LABEL)})</div>
          <div>• <strong>Puan JSON:</strong> <code>${escapeHtml(contract.scorePacket.format)}</code> (<code>v${escapeHtml(contract.scorePacket.minVersion)}–v${escapeHtml(contract.scorePacket.maxKnownVersion)}</code>)</div>
          <div>• <strong>Liste JSON:</strong> <code>${escapeHtml(contract.rosterBundle.format)}</code> (<code>v${escapeHtml(contract.rosterBundle.version)}</code>)</div>
          <div>• <strong>Köprü Protokolü:</strong> <code>${escapeHtml(contract.bridgeChannel)}</code> (<code>v${escapeHtml(contract.bridgeProtocolVersion)}</code>)</div>
          <div>• <strong>Depo:</strong> <code>${escapeHtml(contract.repositoryUrl)}</code></div>
        </div>
      </div>
      <div class="box">
        <strong>🔒 Güvenlik İlkeleri:</strong> %100 yerel çalışır (dış sunucuya veri göndermez), e-Okul <u>Kaydet</u> düğmesine asla otomatik basmaz, öğrenci silmez ve uyumsuz JSON ana sürümünü sessizce yüklemez.
      </div>
    `;

    shadow.innerHTML = `
      <style>${styleCss}</style>
      <section class="panel" aria-label="Hızlı Oku e-Okul Köprüsü">
        <div class="head">
          <div>
            <div class="head-title">⚡ Hızlı Oku ↔ e-Okul (examAddOn v${escapeHtml(Core.VERSION)})</div>
            <div class="head-sub">${escapeHtml(info.classMeta.shortClassName || info.classMeta.rawLabel || "Not Girişi")} · ${info.studentRowCount} öğr. · ${escapeHtml(RUNTIME_LABEL)}</div>
          </div>
          <div class="head-actions">
            <button type="button" class="icon-btn help-btn ${uiState.helpOpen ? "active" : ""}" id="ho-help-toggle-btn" title="Kullanım Rehberi, Sürüm & JSON Sözleşmesi" aria-label="Kullanım Rehberi ve Sürüm Bilgisi">?</button>
            <button type="button" class="icon-btn" id="ho-close-btn" title="Simge durumuna küçült">Küçült ▾</button>
          </div>
        </div>
        ${
          uiState.helpOpen
            ? ""
            : `<div class="tabs" role="tablist">
                 <button type="button" class="tab ${uiState.tab === "scores" ? "active" : ""}" data-tab="scores"><span>📝</span><span>Not Aktar</span></button>
                 <button type="button" class="tab ${uiState.tab === "roster" ? "active" : ""}" data-tab="roster"><span>👥</span><span>Liste Çek</span></button>
                 <button type="button" class="tab ${uiState.tab === "settings" ? "active" : ""}" data-tab="settings"><span>⚙️</span><span>Ayarlar</span></button>
               </div>`
        }
        <div class="body">
          ${
            uiState.helpOpen
              ? helpOverlayHtml
              : `${topRosterAlertHtml}
                 <div class="meta-bar">
                   <span class="badge b-sky">${escapeHtml(info.classMeta.shortClassName || "Şube")}</span>
                   ${info.lessonName ? `<span class="badge b-soft">${escapeHtml(info.lessonName.slice(0, 26))}</span>` : ""}
                   <span class="badge b-ok">${escapeHtml(RUNTIME_LABEL)}</span>
                 </div>
                 ${uiState.notice ? `<div class="box ${uiState.noticeTone === "err" ? "err" : uiState.noticeTone === "warn" ? "warn" : "ok"}">${escapeHtml(uiState.notice)}</div>` : ""}
                 ${uiState.tab === "scores" ? scoresTabHtml : uiState.tab === "roster" ? rosterTabHtml : settingsTabHtml}`
          }
        </div>
      </section>
    `;

    const bind = (id, ev, fn) => {
      const el = shadow.getElementById(id);
      if (el) el.addEventListener(ev, fn);
    };

    bind("ho-close-btn", "click", () => { uiState.open = false; renderDock(); });
    bind("ho-help-toggle-btn", "click", () => {
      uiState.helpOpen = !uiState.helpOpen;
      renderDock();
    });
    bind("ho-close-help-btn", "click", () => {
      uiState.helpOpen = false;
      renderDock();
    });
    shadow.querySelectorAll("[data-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        uiState.tab = btn.getAttribute("data-tab") || "scores";
        uiState.helpOpen = false;
        uiState.notice = "";
        renderDock();
      });
    });
    bind("ho-goto-settings-btn", "click", () => {
      uiState.tab = "settings";
      uiState.notice = "";
      renderDock();
    });
    bind("ho-roster-goto-settings-btn", "click", () => {
      uiState.tab = "settings";
      uiState.notice = "";
      renderDock();
    });

    // Ayarlar sekmesi bağlantıları
    bind("ho-set-auto-pull", "change", (e) => {
      void saveSettingsPatch({ autoPullRoster: e.target.checked });
    });
    bind("ho-set-auto-preview", "change", (e) => {
      void saveSettingsPatch({ autoPreviewScores: e.target.checked });
    });
    bind("ho-set-verify-name", "change", (e) => {
      void saveSettingsPatch({ verifyName: e.target.checked });
    });
    bind("ho-set-skip-filled", "change", (e) => {
      void saveSettingsPatch({ skipAlreadyFilled: e.target.checked });
    });
    bind("ho-set-exclude-6000", "change", (e) => {
      void saveSettingsPatch({ exclude6000Plus: e.target.checked });
    });
    bind("ho-set-allow-g", "change", (e) => {
      void saveSettingsPatch({ allowAbsentG: e.target.checked });
    });
    bind("ho-reset-settings-btn", "click", () => {
      uiState.notice = "Varsayılan otomasyon ve güvenlik ayarları geri yüklendi.";
      uiState.noticeTone = "ok";
      void saveSettingsPatch(Core.DEFAULT_USER_SETTINGS);
    });

    bind("ho-slot-select", "change", (e) => {
      uiState.slotKey = e.target.value;
      if (uiState.scorePacketsBySlot[uiState.slotKey]) {
        uiState.scorePacket = uiState.scorePacketsBySlot[uiState.slotKey];
      }
      renderDock();
    });
    shadow.querySelectorAll("[data-ho-slot-toggle]").forEach((chk) => {
      chk.addEventListener("change", () => {
        const k = chk.getAttribute("data-ho-slot-toggle");
        if (!k) return;
        const set = new Set(uiState.selectedPreviewSlots);
        if (chk.checked) set.add(k);
        else set.delete(k);
        uiState.selectedPreviewSlots = Array.from(set);
        if (uiState.settings.autoPreviewScores && document.getElementById("ho-inline-preview-banner")) {
          runAutoInlineScorePreview();
        }
        renderDock();
      });
    });
    bind("ho-open-slot-btn", "click", () => {
      const res = Core.activateSlotAndList(document, uiState.slotKey);
      uiState.notice = res.ok ? res.message : res.error;
      uiState.noticeTone = res.ok ? "ok" : "err";
      renderDock();
    });
    bind("ho-preview-rows-btn", "click", () => {
      runInlineScorePreview(false);
      renderDock();
    });
    bind("ho-fill-btn", "click", () => {
      const targetSlots = getEffectiveSelectedSlots();
      if (targetSlots.length === 0) return;
      uiState.lastFillResult = Core.fillMultipleSlotsIntoPage(
        document,
        uiState.scorePacketsBySlot,
        targetSlots,
        {
          verifyName: uiState.settings.verifyName,
          skipAlreadyFilled: uiState.settings.skipAlreadyFilled,
          allowAbsentG: uiState.settings.allowAbsentG,
          exclude6000Plus: uiState.settings.exclude6000Plus,
        }
      );
      uiState.notice = "";
      renderDock();
    });
    bind("ho-clear-marks-btn", "click", () => {
      Core.clearPageHighlights(document);
      Core.clearInlinePreviewRows(document);
      uiState.lastFillResult = null;
      uiState.lastPreviewResult = null;
      uiState.notice = "Satır altı önizlemeler ve vurgular temizlendi.";
      uiState.noticeTone = "ok";
      renderDock();
    });
    bind("ho-pull-site-scores-btn", "click", async () => {
      await storageSet({
        hoSitePullRequest: {
          requestedAt: Date.now(),
          slotKey: uiState.slotKey,
        },
      });
      uiState.notice =
        "Açık Hızlı Oku sekmesinden canlı puan paketi istendi… (Hızlı Oku'da '4. e-Okul Aktarım' sekmesi açıksa birkaç an içinde otomatik güncellenir.)";
      uiState.noticeTone = "ok";
      renderDock();
    });
    bind("ho-upload-json-btn", "click", () => {
      const fi = shadow.getElementById("ho-score-file");
      if (fi) fi.click();
    });
    bind("ho-score-file", "change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const parsedRaw = JSON.parse(String(reader.result || "{}"));
          const targetKey = parsedRaw.targetSlot
            ? Core.resolveSlotDef(parsedRaw.targetSlot).key
            : uiState.slotKey;
          const result = syncPacketIntoSlotMap(parsedRaw, targetKey);
          if (!result.ok) {
            uiState.notice = result.error;
            uiState.noticeTone = "err";
            renderDock();
            return;
          }
          await storageSet({
            hoScorePacket: uiState.scorePacket,
            hoScorePacketsBySlot: uiState.scorePacketsBySlot,
          });
          if (uiState.settings.autoPreviewScores) {
            runAutoInlineScorePreview();
          }
          const verTag = `JSON v${result.packet.schemaVersion}`;
          uiState.notice = result.compatibility.hasWarning
            ? `${Core.resolveSlotDef(targetKey).label} yüklendi (${result.packet.studentCount} öğr. · ${verTag}). ${result.compatibility.warning}`
            : `${Core.resolveSlotDef(targetKey).label} puan paketi yüklendi (${result.packet.studentCount} öğr. · ${verTag} ✓).`;
          uiState.noticeTone = result.compatibility.hasWarning ? "warn" : "ok";
        } catch (err) {
          uiState.notice = `JSON okunamadı: ${err.message || err}`;
          uiState.noticeTone = "err";
        }
        renderDock();
      };
      reader.readAsText(file, "utf-8");
    });
    bind("ho-top-mark-diff-btn", "click", async () => {
      if (uiState.liveRosterComparison && uiState.liveRosterComparison.ok) {
        Core.renderRosterDiffHighlightsOnPage(document, uiState.liveRosterComparison);
        uiState.notice = "Yeni ve listeden çıkan öğrenciler e-Okul sayfasında işaretlendi.";
        uiState.noticeTone = "ok";
      } else {
        const res = await compareCurrentClassRoster(true);
        if (res && res.ok) {
          uiState.liveRosterComparison = res.comparison;
          uiState.notice = "Yeni ve listeden çıkan öğrenciler e-Okul sayfasında işaretlendi.";
          uiState.noticeTone = "ok";
        }
      }
      renderDock();
    });
    bind("ho-top-sync-pull-btn", "click", async () => {
      const res = await pullAndStoreCurrentClassRoster({ autoTriggered: false });
      uiState.lastRosterResult = res;
      if (res.ok) {
        uiState.pulledMap[res.record.classKey] = res.record;
        uiState.liveRosterComparison = res.comparison;
        uiState.tab = "roster";
        uiState.notice = `${res.record.className} güncel listesi ${res.record.extractedDateTimeTr} tarihiyle kaydedildi.`;
        uiState.noticeTone = res.diff.hasChanges ? "warn" : "ok";
      } else {
        uiState.notice = res.error || "Liste çekilemedi.";
        uiState.noticeTone = "err";
      }
      renderDock();
    });
    bind("ho-compare-roster-btn", "click", async () => {
      const res = await compareCurrentClassRoster(true);
      if (res && res.ok) {
        uiState.liveRosterComparison = res.comparison;
        const d = res.comparison.diff;
        if (!d.hadPrevious) {
          uiState.notice =
            "Bu sınıf için daha önce kayıtlı liste bulunamadı. Önce 'Listeyi Çek & Tarihle Kaydet' ile ilk kaydı oluşturun.";
          uiState.noticeTone = "warn";
        } else if (d.hasChanges) {
          uiState.notice = `Değişiklik tespit edildi (+${d.newCount} yeni, -${d.missingPreservedCount} listeden çıkan) ve e-Okul sayfasında işaretlendi.`;
          uiState.noticeTone = "warn";
        } else {
          uiState.notice = `Kayıtlı liste ile e-Okul sayfası birebir aynı (${d.incomingCount} öğrenci — değişiklik yok).`;
          uiState.noticeTone = "ok";
        }
      } else {
        uiState.notice = (res && res.error) || "Karşılaştırma yapılamadı.";
        uiState.noticeTone = "err";
      }
      renderDock();
    });
    bind("ho-clear-roster-marks-btn", "click", () => {
      Core.clearRosterDiffHighlights(document);
      uiState.notice = "e-Okul sayfasındaki liste değişiklik işaretleri temizlendi.";
      uiState.noticeTone = "ok";
      renderDock();
    });
    bind("ho-pull-roster-btn", "click", async () => {
      const res = await pullAndStoreCurrentClassRoster({ autoTriggered: false });
      uiState.lastRosterResult = res;
      if (res.ok) {
        uiState.pulledMap[res.record.classKey] = res.record;
        uiState.liveRosterComparison = res.comparison;
        uiState.notice = res.diff.hadPrevious
          ? res.diff.hasChanges
            ? `${res.record.className} çekildi (${res.record.extractedDateTimeTr}) — +${res.diff.newCount} yeni, -${res.diff.missingPreservedCount} listeden çıkan öğrenci e-Okul sayfasında işaretlendi.`
            : `${res.record.className} çekildi (${res.record.extractedDateTimeTr}) — değişiklik yok.`
          : `${res.record.className} ilk kez çekildi ve ${res.record.extractedDateTimeTr} tarihiyle kaydedildi.`;
        uiState.noticeTone = res.diff.hasChanges ? "warn" : "ok";
      } else {
        uiState.notice = res.error || "Liste çekilemedi.";
        uiState.noticeTone = "err";
      }
      renderDock();
    });
    bind("ho-push-roster-btn", "click", async () => {
      const payload = Core.createRosterBundlePayload(
        Object.values(uiState.pulledMap || {}),
        "push"
      );
      await storageSet({ hoPendingRosterPush: payload });
      uiState.notice = `${payload.classes.length} sınıf listesi açık Hızlı Oku sekmesine iletildi (Liste JSON v${payload.schemaVersion})! Hızlı Oku → 4. e-Okul Aktarım sekmesinden onaylayabilirsiniz.`;
      uiState.noticeTone = "ok";
      renderDock();
    });
    bind("ho-dl-roster-btn", "click", () => {
      const classes = Object.values(uiState.pulledMap || {});
      const payload = Core.createRosterBundlePayload(classes, "export");
      const slug =
        classes.length === 1
          ? safeSlug(classes[0].className)
          : `${classes.length}_Sinif`;
      triggerJsonDownload(
        `eokul_ogrenci_listesi_${slug}_v${payload.schemaVersion}.json`,
        payload
      );
      uiState.notice = `Öğrenci listesi JSON v${payload.schemaVersion} olarak indirildi (${classes.length} sınıf).`;
      uiState.noticeTone = "ok";
      renderDock();
    });
    bind("ho-ask-clear-cache-btn", "click", () => {
      uiState.confirmClearCache = true;
      renderDock();
    });
    bind("ho-cancel-clear-cache-btn", "click", () => {
      uiState.confirmClearCache = false;
      renderDock();
    });
    bind("ho-confirm-clear-cache-btn", "click", async () => {
      uiState.pulledMap = {};
      uiState.lastRosterResult = null;
      uiState.confirmClearCache = false;
      await storageSet({
        hoPulledRostersByClass: {},
        hoLastPulledRoster: null,
        hoPendingRosterPush: null,
      });
      Core.clearRosterDiffHighlights(document);
      refreshLiveRosterComparison(false);
      uiState.notice = "Geçici sınıf listesi önbelleği temizlendi.";
      uiState.noticeTone = "ok";
      renderDock();
    });
  }

  if (extApi && extApi.storage && extApi.storage.onChanged) {
    extApi.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes.hoUserSettings && changes.hoUserSettings.newValue) {
        const prev = uiState.settings;
        uiState.settings = Core.normalizeUserSettings(changes.hoUserSettings.newValue);
        if (!prev.autoPreviewScores && uiState.settings.autoPreviewScores) {
          runAutoInlineScorePreview();
        } else if (prev.autoPreviewScores && !uiState.settings.autoPreviewScores) {
          Core.clearInlinePreviewRows(document);
          uiState.lastPreviewResult = null;
        }
        if (!prev.autoPullRoster && uiState.settings.autoPullRoster && !hasRunAutoPullOnThisPage) {
          void runAutoPullIfEnabled().then(() => renderDock());
          return;
        }
        renderDock();
      }
      if (changes.hoScorePacketsBySlot && changes.hoScorePacketsBySlot.newValue) {
        uiState.scorePacketsBySlot = {};
        for (const [k, pkt] of Object.entries(changes.hoScorePacketsBySlot.newValue)) {
          syncPacketIntoSlotMap(pkt, k);
        }
        if (uiState.settings.autoPreviewScores) {
          runAutoInlineScorePreview();
        }
        renderDock();
      }
      if (changes.hoScorePacket) {
        if (changes.hoScorePacket.newValue) {
          syncPacketIntoSlotMap(
            changes.hoScorePacket.newValue,
            changes.hoScorePacket.newValue.targetSlot
          );
          if (uiState.settings.autoPreviewScores) {
            runAutoInlineScorePreview();
          }
        } else {
          uiState.scorePacket = null;
        }
        renderDock();
      }
      if (changes.hoPulledRostersByClass) {
        uiState.pulledMap = changes.hoPulledRostersByClass.newValue || {};
        if (!selfRosterWriteInFlight) {
          refreshLiveRosterComparison(false);
        }
        renderDock();
      }
      if (changes.hoSiteRostersByClass) {
        uiState.siteMap = changes.hoSiteRostersByClass.newValue || {};
        refreshLiveRosterComparison(false);
        renderDock();
      }
    });
  }

  void hydrateFromStorage();
})();
