/*
 * Hızlı Oku Sayfa Köprüsü (content-hizlioku.js) — examAddOn v1.3.0
 * - Hızlı Oku web uygulaması ile e-Okul eklentisi arasında çift yönlü, versiyon denetimli yerel köprü kurar.
 * - Hem Chrome/Edge/Firefox Manifest V3 hem de Violentmonkey / Tampermonkey (.user.js) ile tam uyumludur.
 */
(function initHizliOkuSiteBridge() {
  "use strict";

  const Core = window.HizliOkuEokulCore;
  if (!Core) return;
  if (window.__HIZLI_OKU_SITE_BRIDGE_LOADED__) return;
  window.__HIZLI_OKU_SITE_BRIDGE_LOADED__ = true;

  const CHANNEL = Core.BRIDGE_CHANNEL;
  const EXT_VERSION = Core.VERSION;
  const pageWin =
    typeof unsafeWindow !== "undefined" && unsafeWindow ? unsafeWindow : window;
  const extApi =
    window.__HIZLI_OKU_EXT_API__ ||
    (typeof browser !== "undefined" && browser.storage
      ? browser
      : typeof chrome !== "undefined" && chrome.storage
        ? chrome
        : null);
  const RUNTIME_MODE =
    (extApi && extApi.__runtimeMode) || "mv3-extension";

  function storageGet(keys) {
    return new Promise((resolve) => {
      if (!extApi || !extApi.storage || !extApi.storage.local) {
        resolve({});
        return;
      }
      try {
        const res = extApi.storage.local.get(keys, (items) => resolve(items || {}));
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

  function postToPage(type, payload) {
    pageWin.postMessage(
      {
        channel: CHANNEL,
        direction: "from-extension",
        type,
        version: EXT_VERSION,
        runtimeMode: RUNTIME_MODE,
        bridgeProtocolVersion: Core.BRIDGE_PROTOCOL_VERSION,
        payload: payload || null,
      },
      "*"
    );
  }

  async function announceReady() {
    const stored = await storageGet([
      "hoScorePacket",
      "hoPulledRostersByClass",
      "hoPendingRosterPush",
    ]);
    const pulledCount = Object.keys(stored.hoPulledRostersByClass || {}).length;
    const contract = Core.getContractManifest();
    postToPage("EXTENSION_READY", {
      extensionName: Core.EXTENSION_NAME,
      version: EXT_VERSION,
      runtimeMode: RUNTIME_MODE,
      repositoryUrl: Core.REPOSITORY_URL,
      bridgeProtocolVersion: Core.BRIDGE_PROTOCOL_VERSION,
      supportedScorePacketSchema: contract.scorePacket,
      rosterBundleSchema: contract.rosterBundle,
      hasScorePacket: Boolean(stored.hoScorePacket),
      stagedRosterClassCount: pulledCount,
      hasPendingRosterPush: Boolean(stored.hoPendingRosterPush),
    });
    if (stored.hoPendingRosterPush) {
      postToPage("ROSTER_BUNDLE_PUSHED", stored.hoPendingRosterPush);
    }
  }

  let pendingSitePullResolve = null;

  async function acceptIncomingScorePacket(rawPacket, siteRosters) {
    const parserFn =
      Core.parseScoreBundleOrPacketByVersion || Core.parseScorePacketByVersion;
    const parsed = parserFn(rawPacket);
    if (!parsed.ok) {
      return {
        ok: false,
        compatibilityStatus: parsed.compatibilityStatus,
        error: parsed.error,
      };
    }

    const existing = await storageGet(["hoScorePacketsBySlot"]);
    const map = Object.assign({}, existing.hoScorePacketsBySlot || {});
    const incomingSlotKeys =
      parsed.packetsBySlot && Array.isArray(parsed.slotKeys) && parsed.slotKeys.length > 0
        ? parsed.slotKeys
        : [Core.resolveSlotDef((parsed.packet && parsed.packet.targetSlot) || "yazili_1").key];
    const incomingMap = parsed.packetsBySlot || { [incomingSlotKeys[0]]: parsed.packet };
    const mergedSlotKeys = [];
    let totalIncomingRows = 0;

    for (const rawSk of incomingSlotKeys) {
      const slotKey = Core.resolveSlotDef(rawSk).key;
      const slotPkt = incomingMap[rawSk] || incomingMap[slotKey];
      if (!slotPkt) continue;
      const normalized = Object.assign({}, slotPkt, { targetSlot: slotKey });
      const mergedPacket = Core.mergeScorePacketsByClass
        ? Core.mergeScorePacketsByClass(map[slotKey], normalized)
        : normalized;
      map[slotKey] = mergedPacket;
      if (!mergedSlotKeys.includes(slotKey)) mergedSlotKeys.push(slotKey);
      totalIncomingRows += (slotPkt.rows || []).length;
    }

    const primarySlot = mergedSlotKeys[0] || "yazili_1";
    const primaryPacket = map[primarySlot] || parsed.packet;
    const toSave = { hoScorePacket: primaryPacket, hoScorePacketsBySlot: map };
    if (siteRosters) toSave.hoSiteRostersByClass = siteRosters;
    await storageSet(toSave);

    return {
      ok: true,
      packet: primaryPacket,
      rawBundle: rawPacket,
      compatibility: parsed.compatibility,
      loadedSlotKeys: mergedSlotKeys,
      loadedSlotCount: Object.keys(map).length,
      totalIncomingRows,
      isMultiSlotBundle: mergedSlotKeys.length > 1,
    };
  }

  pageWin.addEventListener("message", async (event) => {
    if (event.source !== pageWin && event.source !== window) return;
    const msg = event.data;
    if (!msg || msg.channel !== CHANNEL || msg.direction !== "from-site") return;

    if (msg.type === "PING_EXTENSION") {
      await announceReady();
      return;
    }

    if (msg.type === "PUSH_SCORES_TO_EXTENSION") {
      const rawPacket =
        msg.payload && msg.payload.scorePacket ? msg.payload.scorePacket : msg.payload;
      const siteRosters =
        msg.payload && msg.payload.existingRostersByClass
          ? msg.payload.existingRostersByClass
          : null;
      const res = await acceptIncomingScorePacket(rawPacket, siteRosters);
      if (!res.ok) {
        postToPage("PUSH_SCORES_ACK", {
          ok: false,
          compatibilityStatus: res.compatibilityStatus,
          error: res.error,
        });
        return;
      }
      postToPage("PUSH_SCORES_ACK", {
        ok: true,
        studentCount: res.totalIncomingRows || res.packet.studentCount,
        scopeLabel: res.packet.scopeLabel || "",
        schemaVersion: res.packet.schemaVersion,
        compatibility: res.compatibility,
        loadedSlotKeys: res.loadedSlotKeys || [],
        loadedSlotCount: res.loadedSlotCount,
      });
      return;
    }

    if (msg.type === "SITE_SCORES_RESPONSE") {
      const rawPacket =
        msg.payload && msg.payload.scorePacket ? msg.payload.scorePacket : msg.payload;
      const siteRosters =
        msg.payload && msg.payload.existingRostersByClass
          ? msg.payload.existingRostersByClass
          : null;
      const res = await acceptIncomingScorePacket(rawPacket, siteRosters);
      if (typeof pendingSitePullResolve === "function") {
        const fn = pendingSitePullResolve;
        pendingSitePullResolve = null;
        fn(Object.assign({}, res, { packet: rawPacket || res.packet }));
      }
      return;
    }

    if (msg.type === "REQUEST_PULLED_ROSTERS") {
      const stored = await storageGet(["hoPulledRostersByClass"]);
      const classes = Object.values(stored.hoPulledRostersByClass || {});
      postToPage(
        "ROSTER_BUNDLE_PUSHED",
        Core.createRosterBundlePayload(classes, "push")
      );
      return;
    }

    if (msg.type === "ACK_PENDING_ROSTER_PUSH") {
      await storageSet({ hoPendingRosterPush: null });
    }
  });

  if (extApi && extApi.runtime && extApi.runtime.onMessage) {
    extApi.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg || typeof msg !== "object") return false;
      if (msg.type === "SITE_PING") {
        sendResponse({
          ok: true,
          title: document.title,
          url: window.location.href,
          extensionVersion: EXT_VERSION,
        });
        return false;
      }
      if (msg.type === "SITE_PULL_LIVE_SCORES") {
        const timer = setTimeout(() => {
          if (pendingSitePullResolve) {
            pendingSitePullResolve = null;
            sendResponse({
              ok: false,
              error:
                "Hızlı Oku sekmesi yanıt vermedi. Lütfen Hızlı Oku'da 'Sonuç Analizi ve İndirme → 4. e-Okul Aktarım' sekmesini açık tutun.",
            });
          }
        }, 3000);
        pendingSitePullResolve = (res) => {
          clearTimeout(timer);
          sendResponse(res);
        };
        postToPage("REQUEST_SITE_LIVE_SCORES", {
          extensionVersion: EXT_VERSION,
          supportedScorePacketSchema: Core.getContractManifest().scorePacket,
        });
        return true;
      }
      if (msg.type === "SITE_DELIVER_ROSTER_BUNDLE") {
        postToPage("ROSTER_BUNDLE_PUSHED", msg.bundle);
        sendResponse({ ok: true });
        return false;
      }
      return false;
    });
  }

  if (extApi && extApi.storage && extApi.storage.onChanged) {
    extApi.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (changes.hoPendingRosterPush && changes.hoPendingRosterPush.newValue) {
        postToPage("ROSTER_BUNDLE_PUSHED", changes.hoPendingRosterPush.newValue);
      }
      if (changes.hoSitePullRequest && changes.hoSitePullRequest.newValue) {
        postToPage("REQUEST_SITE_LIVE_SCORES", {
          extensionVersion: EXT_VERSION,
          runtimeMode: RUNTIME_MODE,
          supportedScorePacketSchema: Core.getContractManifest().scorePacket,
        });
      }
    });
  }

  void announceReady();
})();
