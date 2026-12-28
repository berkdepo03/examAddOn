/*
 * Hızlı Oku ↔ e-Okul Popup Denetleyicisi (popup.js) — examAddOn v1.5.0
 * - Chrome, Edge ve Firefox (browser.* / chrome.*) uyumlu Promise sarmalayıcı kullanır.
 * - 3 simgeli sekme (📝 Not Aktar · 👥 Liste Çek · ⚙️ Ayarlar) + başlıkta "?" Yardım/Sürüm görünümü.
 * - Ayarlar `hoUserSettings` ile kalıcı olarak saklanır ve açık e-Okul sekmelerine anında iletilir.
 */
(function initPopup() {
  "use strict";

  const extApi =
    typeof browser !== "undefined" && browser.tabs
      ? browser
      : typeof chrome !== "undefined" && chrome.tabs
        ? chrome
        : null;
  const Core = window.HizliOkuEokulCore;

  const state = {
    activeTab: null,
    currentPane: "scores", // "scores" | "roster" | "settings"
    helpOpen: false,
    settings: Core ? Core.normalizeUserSettings() : {
      autoPullRoster: true,
      autoPreviewScores: true,
      verifyName: true,
      skipAlreadyFilled: true,
      exclude6000Plus: true,
      allowAbsentG: true,
    },
    eokulInfo: null,
    rosterComparison: null,
    lastRosterResult: null,
    scorePacket: null,
    scorePacketsBySlot: {},
    selectedSlots: ["yazili_1"],
    pulledMap: {},
    lastDiff: null,
  };

  function registerScorePacketForSlot(rawPkt, preferredSlot) {
    if (!Core) {
      return { ok: false, error: "Çekirdek modül (shared-eokul-core.js) yüklenemedi." };
    }
    const parsed = Core.parseScorePacketByVersion(rawPkt, {
      fallbackSlot: preferredSlot || $("sel-slot").value || "yazili_1",
    });
    if (!parsed.ok) {
      return parsed;
    }
    const sk = Core.resolveSlotDef(
      preferredSlot || parsed.packet.targetSlot || $("sel-slot").value || "yazili_1"
    ).key;
    const normalized = Object.assign({}, parsed.packet, { targetSlot: sk });
    state.scorePacketsBySlot[sk] = normalized;
    state.scorePacket = normalized;
    $("sel-slot").value = sk;
    if (!state.selectedSlots.includes(sk)) {
      state.selectedSlots = [...state.selectedSlots, sk];
    }
    return parsed;
  }

  function callApi(fn, ctx, ...args) {
    return new Promise((resolve, reject) => {
      try {
        let settled = false;
        const cb = (res) => {
          if (settled) return;
          settled = true;
          const err = extApi && extApi.runtime && extApi.runtime.lastError;
          if (err) reject(new Error(err.message || String(err)));
          else resolve(res);
        };
        const maybePromise = fn.apply(ctx, [...args, cb]);
        if (maybePromise && typeof maybePromise.then === "function") {
          maybePromise.then(
            (res) => {
              if (!settled) {
                settled = true;
                resolve(res);
              }
            },
            (err) => {
              if (!settled) {
                settled = true;
                reject(err);
              }
            }
          );
        }
      } catch (err) {
        reject(err);
      }
    });
  }

  async function storageGet(keys) {
    if (!extApi || !extApi.storage) return {};
    try {
      return (await callApi(extApi.storage.local.get, extApi.storage.local, keys)) || {};
    } catch {
      return {};
    }
  }

  async function storageSet(obj) {
    if (!extApi || !extApi.storage) return;
    try {
      await callApi(extApi.storage.local.set, extApi.storage.local, obj);
    } catch {}
  }

  async function queryTabs(query) {
    if (!extApi || !extApi.tabs) return [];
    try {
      return (await callApi(extApi.tabs.query, extApi.tabs, query)) || [];
    } catch {
      return [];
    }
  }

  async function sendTabMessage(tabId, msg) {
    if (!extApi || !extApi.tabs) return null;
    try {
      return await callApi(extApi.tabs.sendMessage, extApi.tabs, tabId, msg);
    } catch {
      return null;
    }
  }

  function $(id) {
    return document.getElementById(id);
  }

  function showGlobalMsg(text, tone) {
    const el = $("global-msg");
    if (!text) {
      el.className = "box hidden";
      el.textContent = "";
      return;
    }
    el.className = `box ${tone || "ok"}`;
    el.textContent = text;
  }

  function safeSlug(raw) {
    return (
      String(raw || "sinif")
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

  function downloadJson(fileName, dataObj) {
    const blob = new Blob([JSON.stringify(dataObj, null, 2)], {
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

  function escapeHtml(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function switchPane(paneId) {
    state.currentPane = paneId;
    state.helpOpen = false;
    showGlobalMsg("", "ok");
    renderVisibility();
  }

  function renderVisibility() {
    const nav = $("main-tabs-nav");
    const helpBtn = $("btn-toggle-help");
    if (nav) nav.classList.toggle("hidden", state.helpOpen);
    if (helpBtn) helpBtn.classList.toggle("active", state.helpOpen);

    ["scores", "roster", "settings"].forEach((p) => {
      const el = $(`pane-${p}`);
      if (el) el.classList.toggle("hidden", state.helpOpen || state.currentPane !== p);
    });
    const helpEl = $("pane-help");
    if (helpEl) helpEl.classList.toggle("hidden", !state.helpOpen);

    document.querySelectorAll(".tab").forEach((btn) => {
      btn.classList.toggle("active", btn.getAttribute("data-tab") === state.currentPane);
    });

    const topBanner = $("roster-top-banner");
    if (topBanner && state.helpOpen) {
      topBanner.classList.add("hidden");
    } else {
      renderTopRosterBanner();
    }
  }

  function syncSettingsInputs() {
    const s = state.settings;
    if ($("set-auto-pull-roster")) $("set-auto-pull-roster").checked = s.autoPullRoster;
    if ($("set-auto-preview-scores")) $("set-auto-preview-scores").checked = s.autoPreviewScores;
    if ($("set-verify-name")) $("set-verify-name").checked = s.verifyName;
    if ($("set-skip-filled")) $("set-skip-filled").checked = s.skipAlreadyFilled;
    if ($("set-exclude-6000")) $("set-exclude-6000").checked = s.exclude6000Plus;
    if ($("set-allow-g")) $("set-allow-g").checked = s.allowAbsentG;

    const scoresChips = $("scores-settings-chips");
    if (scoresChips) {
      scoresChips.innerHTML = `
        <span class="chip" style="background:${s.autoPreviewScores ? "#047857" : "#e2e8f0"};color:${s.autoPreviewScores ? "#ffffff" : "#0f172a"}">👁 Oto Önizleme: ${s.autoPreviewScores ? "Açık" : "Kapalı"}</span>
        <span class="chip" style="background:${s.exclude6000Plus ? "#0369a1" : "#e2e8f0"};color:${s.exclude6000Plus ? "#ffffff" : "#0f172a"}">6000+ Muaf: ${s.exclude6000Plus ? "Açık" : "Kapalı"}</span>
        <span class="chip">Dolu Koru: ${s.skipAlreadyFilled ? "Açık" : "Kapalı"}</span>
      `;
    }
    const rosterPill = $("roster-auto-pill");
    if (rosterPill) {
      rosterPill.textContent = `🤖 Otomatik Liste Çekimi: ${s.autoPullRoster ? "Açık" : "Kapalı"}`;
      rosterPill.style.background = s.autoPullRoster ? "#047857" : "#e2e8f0";
      rosterPill.style.color = s.autoPullRoster ? "#ffffff" : "#0f172a";
    }
  }

  async function updateSettings(patch) {
    state.settings = Core
      ? Core.normalizeUserSettings(Object.assign({}, state.settings, patch || {}))
      : Object.assign({}, state.settings, patch || {});
    await storageSet({ hoUserSettings: state.settings });
    if (state.activeTab && state.activeTab.id) {
      await sendTabMessage(state.activeTab.id, {
        type: "EOKUL_APPLY_SETTINGS",
        settings: state.settings,
      });
    }
    syncSettingsInputs();
  }

  function renderContractInfo() {
    if (!Core) return;
    const contract = Core.getContractManifest();
    $("hdr-sub").textContent = `examAddOn v${contract.extensionVersion} · Puan JSON v${contract.scorePacket.supportedMajor}.x · %100 Yerel`;
    const box = $("contract-info-box");
    if (box) {
      box.innerHTML = `
        <strong>📦 Sürüm &amp; JSON Veri Sözleşmesi:</strong>
        <ul>
          <li><strong>Eklenti Sürümü:</strong> <code>examAddOn v${escapeHtml(contract.extensionVersion)}</code></li>
          <li><strong>Desteklenen Puan Paketi JSON:</strong> <code>${escapeHtml(contract.scorePacket.format)}</code> (<code>v${escapeHtml(contract.scorePacket.minVersion)} – v${escapeHtml(contract.scorePacket.maxKnownVersion)}</code>, Ana Sürüm <code>v${contract.scorePacket.supportedMajor}</code>)</li>
          <li><strong>Üretilen Liste Paketi JSON:</strong> <code>${escapeHtml(contract.rosterBundle.format)}</code> (<code>v${escapeHtml(contract.rosterBundle.version)}</code>)</li>
          <li><strong>Canlı Köprü Protokolü:</strong> <code>${escapeHtml(contract.bridgeChannel)}</code> (<code>v${escapeHtml(contract.bridgeProtocolVersion)}</code>)</li>
          <li><strong>Bağımsız GitHub Deposu:</strong> <code>${escapeHtml(contract.repositoryUrl)}</code></li>
        </ul>
      `;
    }
  }

  function renderTopRosterBanner() {
    const el = $("roster-top-banner");
    if (!el) return;
    if (state.helpOpen) {
      el.className = "box hidden";
      return;
    }
    const cmp = state.rosterComparison;
    if (!cmp || !cmp.ok || !cmp.diff) {
      el.className = "box hidden";
      el.innerHTML = "";
      return;
    }
    const d = cmp.diff;
    const b = cmp.baseline || {};
    const savedRec = cmp.classKey ? state.pulledMap[cmp.classKey] || null : null;
    const lastDate =
      (savedRec && (savedRec.extractedDateTimeTr || savedRec.extractedDateTr)) ||
      b.referenceDateTimeTr ||
      "";
    const wasAuto = Boolean(state.lastRosterResult && state.lastRosterResult.ok && state.lastRosterResult.autoTriggered);

    if (d.hadPrevious && d.hasChanges) {
      const newPrev = (d.newlyAdded || [])
        .slice(0, 3)
        .map((x) => `${x.schoolNumber} ${x.fullName}`)
        .join(", ");
      const missPrev = (d.missingPreserved || [])
        .slice(0, 3)
        .map((x) => `${x.schoolNumber} ${x.fullName}`)
        .join(", ");
      el.className = "box warn";
      el.innerHTML = `
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px">
          <strong>🔔 ${wasAuto ? "Otomatik Çekimde Değişiklik Tespit Edildi!" : "Sınıf Listesinde Değişiklik Var!"}</strong>
          ${lastDate ? `<span class="chip">📅 ${escapeHtml(lastDate)}</span>` : ""}
        </div>
        <div class="chips" style="margin-top:4px">
          ${d.newCount > 0 ? `<span class="chip" style="background:#047857;color:#ffffff">+${d.newCount} Yeni Öğrenci</span>` : ""}
          ${d.missingPreservedCount > 0 ? `<span class="chip" style="background:#b45309;color:#ffffff">-${d.missingPreservedCount} Listeden Çıkan</span>` : ""}
          ${d.reactivatedCount > 0 ? `<span class="chip" style="background:#0369a1;color:#ffffff">↺ ${d.reactivatedCount} Tekrar Aktif</span>` : ""}
        </div>
        ${newPrev ? `<div style="margin-top:4px;font-size:11px"><strong>Yeni:</strong> ${escapeHtml(newPrev)}${d.newCount > 3 ? ` (+${d.newCount - 3})` : ""}</div>` : ""}
        ${missPrev ? `<div style="margin-top:2px;font-size:11px"><strong>Çıkan:</strong> ${escapeHtml(missPrev)}${d.missingPreservedCount > 3 ? ` (+${d.missingPreservedCount - 3})` : ""}</div>` : ""}
      `;
    } else if (d.hadPrevious) {
      el.className = "box ok";
      el.innerHTML = `<strong>✓ ${wasAuto ? "Otomatik Çekildi — Değişiklik Yok" : "Sınıf Listesi Güncel — Değişiklik Yok"}</strong>${lastDate ? ` <span class="chip">📅 ${escapeHtml(lastDate)}</span>` : ""}<div style="font-size:11px;margin-top:2px">${escapeHtml(cmp.extracted.className)} (${d.incomingCount} aktif öğr.)</div>`;
    } else if (wasAuto && savedRec) {
      el.className = "box ok";
      el.innerHTML = `<strong>🤖 İlk Liste Otomatik Çekildi</strong> <span class="chip">📅 ${escapeHtml(lastDate)}</span><div style="font-size:11px;margin-top:2px">${escapeHtml(savedRec.className)} (${savedRec.studentCount} aktif öğr.) tarih damgasıyla kaydedildi.</div>`;
    } else {
      el.className = "box";
      el.innerHTML = `<strong>📅 Henüz Kayıtlı Liste Yok:</strong> ${escapeHtml(cmp.extracted.className)} (${cmp.extracted.studentCount} öğr.). İlk tarihli çekimi alarak değişiklikleri takip edebilirsiniz.`;
    }
  }

  function renderUI() {
    renderContractInfo();
    syncSettingsInputs();
    renderVisibility();

    const badge = $("tab-badge");
    const info = state.eokulInfo;
    if (info && info.isEokulLike) {
      badge.textContent = `${info.classMeta.shortClassName || "e-Okul"} (${info.studentRowCount})`;
    } else {
      badge.textContent = "e-Okul Bekleniyor";
    }

    const loadedKeys = Object.keys(state.scorePacketsBySlot || {});
    const effectiveSlots = state.selectedSlots.filter((k) => loadedKeys.includes(k));
    const chosenSlots =
      effectiveSlots.length > 0 ? effectiveSlots : loadedKeys.slice(0, 1);

    const pktBox = $("score-packet-box");
    if (loadedKeys.length > 0) {
      const activePkt = state.scorePacketsBySlot[$("sel-slot").value] || state.scorePacket;
      const compat = activePkt && activePkt._contractCheck ? activePkt._contractCheck : null;
      const clsSummary =
        activePkt && Core && Core.summarizePacketClasses && info && info.classMeta
          ? Core.summarizePacketClasses(activePkt, info.classMeta.canonicalKey)
          : null;
      const clsMismatch = Boolean(clsSummary && clsSummary.classMismatch);
      const clsListShort =
        clsSummary && clsSummary.classes.length > 0
          ? clsSummary.classes.slice(0, 6).join(", ") +
            (clsSummary.classes.length > 6 ? ` (+${clsSummary.classes.length - 6})` : "")
          : "";
      pktBox.className = clsMismatch
        ? "box err"
        : compat && compat.hasWarning
          ? "box warn"
          : "box ok";
      pktBox.innerHTML = `<strong>Paket Hazır ✓ (${loadedKeys.length} sütun)</strong> · ${escapeHtml(
        activePkt && activePkt.examTitle ? activePkt.examTitle : "Sınav"
      )} · ${escapeHtml(activePkt && activePkt.scopeLabel ? activePkt.scopeLabel : "")} (${
        (activePkt && activePkt.studentCount) || (activePkt && activePkt.rows ? activePkt.rows.length : 0)
      } öğr.) <span class="chip">JSON v${escapeHtml(activePkt && activePkt.schemaVersion ? activePkt.schemaVersion : "?")}</span>${
        clsSummary && clsSummary.hasClassLabels
          ? clsMismatch
            ? `<div style="margin-top:4px;font-size:11px;font-weight:800">⚠ Açık e-Okul sınıfı (${escapeHtml(info.classMeta.shortClassName)}) bu JSON'da YOK! Paketteki sınıflar: ${escapeHtml(clsListShort)}</div>`
            : `<div style="margin-top:4px;font-size:11px;font-weight:800">✓ Açık sınıf (${escapeHtml(info.classMeta.shortClassName)}): ${clsSummary.activeClassRowCount} öğr. eşleşmeye hazır · Sınıflar: ${escapeHtml(clsListShort)}</div>`
          : ""
      }${
        compat && compat.warning
          ? `<div style="margin-top:4px;font-size:11px">${escapeHtml(compat.warning)}</div>`
          : ""
      }`;
    } else {
      pktBox.className = "box warn";
      pktBox.textContent =
        "Henüz puan paketi yok. 'Hızlı Oku'dan Canlı Çek' butonuna basın veya versiyonlu JSON dosyası yükleyin.";
    }

    const loadedBox = $("loaded-slots-box");
    const loadedChips = $("loaded-slots-chips");
    if (loadedKeys.length > 0) {
      loadedBox.classList.remove("hidden");
      loadedChips.innerHTML = loadedKeys
        .map((k) => {
          const def = Core ? Core.resolveSlotDef(k) : { label: k };
          const p = state.scorePacketsBySlot[k];
          const checked = chosenSlots.includes(k);
          return `<label class="chip" style="cursor:pointer;border:1px solid ${checked ? "#0369a1" : "#94a3b8"};background:${checked ? "#e0f2fe" : "#ffffff"}"><input type="checkbox" data-popup-slot="${k}" ${checked ? "checked" : ""} /> ${escapeHtml(def.label)} (${p.studentCount || (p.rows || []).length}) · v${escapeHtml(p.schemaVersion || "?")}</label>`;
        })
        .join("");
      loadedChips.querySelectorAll("[data-popup-slot]").forEach((chk) => {
        chk.addEventListener("change", () => {
          const k = chk.getAttribute("data-popup-slot");
          if (!k) return;
          const set = new Set(state.selectedSlots);
          if (chk.checked) set.add(k);
          else set.delete(k);
          state.selectedSlots = Array.from(set);
          renderUI();
        });
      });
    } else {
      loadedBox.classList.add("hidden");
      loadedChips.innerHTML = "";
    }

    const selSlot = $("sel-slot");
    const slotKey = selSlot.value || "yazili_1";
    const slotClosedBox = $("slot-closed-box");
    const slotClosedText = $("slot-closed-text");
    if (info && info.hasTable && info.slotStates && info.slotStates[slotKey]) {
      const st = info.slotStates[slotKey];
      if (st.editableCount === 0) {
        slotClosedBox.classList.remove("hidden");
        slotClosedText.textContent = `"${st.label}" veri girişi şu an pasif (salt-okunur). Yine de "Satır Altında Göster" ile tüm puanları sayfada inceleyebilirsiniz; veri girişini açmak için kutuyu işaretleyip Listele'ye basın.`;
      } else {
        slotClosedBox.classList.add("hidden");
      }
    } else {
      slotClosedBox.classList.add("hidden");
    }

    $("btn-preview-inline").disabled = !(chosenSlots.length > 0 && info && info.hasTable);
    $("btn-fill-eokul").disabled = !(chosenSlots.length > 0 && info && info.hasTable);
    $("btn-fill-eokul").textContent =
      chosenSlots.length > 1
        ? `⬆ Tümünü Aktar (${chosenSlots.length} Sütun)`
        : "⬆ e-Okul'a Aktar";
    $("btn-pull-eokul-roster").disabled = !(info && info.hasTable);
    if ($("btn-compare-eokul-roster")) {
      $("btn-compare-eokul-roster").disabled = !(info && info.hasTable);
    }

    const stagedList = Object.values(state.pulledMap || {});
    const stagedCard = $("staged-rosters-card");
    if (stagedList.length > 0) {
      stagedCard.classList.remove("hidden");
      const totalStu = stagedList.reduce((s, x) => s + (x.studentCount || 0), 0);
      $(
        "staged-rosters-title"
      ).textContent = `Hafızadaki e-Okul Sınıfları (${stagedList.length} sınıf · ${totalStu} aktif öğr.)`;
      const chipsEl = $("staged-rosters-chips");
      chipsEl.innerHTML = stagedList
        .map(
          (item) =>
            `<span class="chip">${escapeHtml(item.className)} (${item.studentCount}${
              item.diffSummary && item.diffSummary.missingPreservedCount > 0
                ? ` · +${item.diffSummary.missingPreservedCount} korunan`
                : ""
            }) · 📅 ${escapeHtml(item.extractedDateTimeTr || item.extractedDateTr || "—")}</span>`
        )
        .join("");
    } else {
      stagedCard.classList.add("hidden");
    }
  }

  async function findHizliOkuTab() {
    const allTabs = await queryTabs({});
    for (const t of allTabs) {
      const u = String(t.url || "");
      if (
        /^http:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+)/i.test(u)
      ) {
        const pong = await sendTabMessage(t.id, { type: "SITE_PING" });
        if (pong && pong.ok) return t;
      }
    }
    return null;
  }

  async function refreshState() {
    const tabs = await queryTabs({ active: true, currentWindow: true });
    state.activeTab = tabs[0] || null;
    const stored = await storageGet([
      "hoUserSettings",
      "hoScorePacket",
      "hoScorePacketsBySlot",
      "hoPulledRostersByClass",
    ]);
    if (Core) {
      state.settings = Core.normalizeUserSettings(stored.hoUserSettings);
    }
    state.scorePacketsBySlot = {};
    for (const [k, pkt] of Object.entries(stored.hoScorePacketsBySlot || {})) {
      registerScorePacketForSlot(pkt, k);
    }
    if (stored.hoScorePacket) {
      registerScorePacketForSlot(stored.hoScorePacket, stored.hoScorePacket.targetSlot);
    } else {
      const ks = Object.keys(state.scorePacketsBySlot);
      if (ks.length > 0) {
        state.scorePacket = state.scorePacketsBySlot[ks[0]];
        state.selectedSlots = [...ks];
        $("sel-slot").value = ks[0];
      }
    }
    state.pulledMap = stored.hoPulledRostersByClass || {};

    if (state.activeTab && state.activeTab.id) {
      const res = await sendTabMessage(state.activeTab.id, {
        type: "EOKUL_INSPECT_PAGE",
      });
      state.eokulInfo = res && res.ok ? res.info : null;
      state.rosterComparison = res && res.ok ? res.rosterComparison || null : null;
      state.lastRosterResult = res && res.ok ? res.lastRosterResult || null : null;
      if (res && res.ok && res.settings && Core) {
        state.settings = Core.normalizeUserSettings(res.settings);
      }
    }
    renderUI();
  }

  // Sekme & ? Yardım geçişleri
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      switchPane(btn.getAttribute("data-tab") || "scores");
    });
  });
  $("btn-toggle-help").addEventListener("click", () => {
    state.helpOpen = !state.helpOpen;
    renderVisibility();
  });
  $("btn-close-help").addEventListener("click", () => {
    state.helpOpen = false;
    renderVisibility();
  });
  $("btn-scores-open-settings").addEventListener("click", () => switchPane("settings"));
  $("btn-roster-open-settings").addEventListener("click", () => switchPane("settings"));

  // Ayarlar sekmesi
  $("set-auto-pull-roster").addEventListener("change", (e) => {
    void updateSettings({ autoPullRoster: e.target.checked });
  });
  $("set-auto-preview-scores").addEventListener("change", (e) => {
    void updateSettings({ autoPreviewScores: e.target.checked });
  });
  $("set-verify-name").addEventListener("change", (e) => {
    void updateSettings({ verifyName: e.target.checked });
  });
  $("set-skip-filled").addEventListener("change", (e) => {
    void updateSettings({ skipAlreadyFilled: e.target.checked });
  });
  $("set-exclude-6000").addEventListener("change", (e) => {
    void updateSettings({ exclude6000Plus: e.target.checked });
  });
  $("set-allow-g").addEventListener("change", (e) => {
    void updateSettings({ allowAbsentG: e.target.checked });
  });
  $("btn-reset-settings").addEventListener("click", async () => {
    if (!Core) return;
    await updateSettings(Core.DEFAULT_USER_SETTINGS);
    showGlobalMsg("Varsayılan otomasyon ve güvenlik ayarları geri yüklendi.", "ok");
  });

  $("sel-slot").addEventListener("change", () => renderUI());

  $("btn-pull-from-site").addEventListener("click", async () => {
    showGlobalMsg("Açık Hızlı Oku sekmesi aranıyor…", "ok");
    const siteTab = await findHizliOkuTab();
    if (!siteTab) {
      showGlobalMsg(
        "Açık Hızlı Oku sekmesi bulunamadı. Hızlı Oku'yu açık tutun veya JSON Yükle seçeneğini kullanın.",
        "warn"
      );
      return;
    }
    const res = await sendTabMessage(siteTab.id, { type: "SITE_PULL_LIVE_SCORES" });
    if (res && res.ok && res.packet) {
      const reg = registerScorePacketForSlot(
        res.packet,
        res.packet.targetSlot || $("sel-slot").value
      );
      if (!reg.ok) {
        showGlobalMsg(reg.error, "err");
        renderUI();
        return;
      }
      await storageSet({
        hoScorePacket: state.scorePacket,
        hoScorePacketsBySlot: state.scorePacketsBySlot,
      });
      showGlobalMsg(
        reg.compatibility.hasWarning
          ? `Puan paketi alındı (${reg.packet.studentCount} öğr. · JSON v${reg.packet.schemaVersion}). ${reg.compatibility.warning}`
          : `Hızlı Oku'dan puan paketi alındı (${reg.packet.studentCount} öğr. · JSON v${reg.packet.schemaVersion} ✓).`,
        reg.compatibility.hasWarning ? "warn" : "ok"
      );
    } else {
      showGlobalMsg(
        (res && res.error) ||
          "Hızlı Oku'da 'Sonuç Analizi ve İndirme → 4. e-Okul Aktarım' sekmesi açık olmalı.",
        res && res.compatibilityStatus ? "err" : "warn"
      );
    }
    renderUI();
  });

  $("btn-upload-score-json").addEventListener("click", () => $("input-score-json").click());
  $("input-score-json").addEventListener("change", (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const parsedRaw = JSON.parse(String(reader.result || "{}"));
        const reg = registerScorePacketForSlot(
          parsedRaw,
          parsedRaw.targetSlot || $("sel-slot").value
        );
        if (!reg.ok) {
          showGlobalMsg(reg.error, "err");
          renderUI();
          return;
        }
        await storageSet({
          hoScorePacket: state.scorePacket,
          hoScorePacketsBySlot: state.scorePacketsBySlot,
        });
        showGlobalMsg(
          reg.compatibility.hasWarning
            ? `JSON paketi yüklendi (${reg.packet.studentCount} öğr. · JSON v${reg.packet.schemaVersion}). ${reg.compatibility.warning}`
            : `JSON paketi yüklendi (${reg.packet.studentCount} öğr. · JSON v${reg.packet.schemaVersion} ✓).`,
          reg.compatibility.hasWarning ? "warn" : "ok"
        );
      } catch (err) {
        showGlobalMsg(`JSON okunamadı: ${err.message || err}`, "err");
      }
      renderUI();
    };
    reader.readAsText(file, "utf-8");
  });

  $("btn-activate-slot").addEventListener("click", async () => {
    if (!state.activeTab) return;
    const res = await sendTabMessage(state.activeTab.id, {
      type: "EOKUL_ACTIVATE_SLOT",
      slotKey: $("sel-slot").value,
    });
    if (res && res.ok) {
      showGlobalMsg(res.message, "ok");
      setTimeout(refreshState, 900);
    } else {
      showGlobalMsg((res && res.error) || "Sütun kutusu açılamadı.", "err");
    }
  });

  $("btn-preview-inline").addEventListener("click", async () => {
    if (!state.activeTab) return;
    const loadedKeys = Object.keys(state.scorePacketsBySlot || {});
    const chosen = state.selectedSlots.filter((k) => loadedKeys.includes(k));
    const targetSlots = chosen.length > 0 ? chosen : loadedKeys.slice(0, 1);
    if (targetSlots.length === 0) return;
    const res = await sendTabMessage(state.activeTab.id, {
      type: "EOKUL_RENDER_INLINE_PREVIEW",
      packetsBySlot: state.scorePacketsBySlot,
      options: {
        selectedSlots: targetSlots,
        verifyName: state.settings.verifyName,
        skipAlreadyFilled: state.settings.skipAlreadyFilled,
        allowAbsentG: state.settings.allowAbsentG,
        exclude6000Plus: state.settings.exclude6000Plus,
      },
    });
    const outBox = $("fill-result-box");
    outBox.classList.remove("hidden");
    if (!res || !res.ok) {
      outBox.className = "box err";
      outBox.textContent = (res && res.error) || "Satır altı önizleme oluşturulamadı.";
      return;
    }
    outBox.className = "box ok";
    outBox.innerHTML = `<strong>Satır Altı Önizleme Gösterildi ✓ (${escapeHtml((res.selectedSlotLabels || []).join(", "))}):</strong> Eşleşen: <strong>${res.matchedStudents}</strong> · G: <strong>${res.absentStudents}</strong>${res.skipped6000PlusStudents > 0 ? ` · 6000+ Muaf: <strong>${res.skipped6000PlusStudents}</strong>` : ""} · Uyuşmazlık: <strong>${res.mismatchStudents}</strong><br/>${
      res.isReadOnlyMode
        ? "<em>e-Okul veri girişi pasif olduğu için yalnızca önizleme satırları eklendi.</em>"
        : "<em>Her satırdaki puan kutusuna (ör. 75 ↑) tıklayarak tek tek veya buradan toplu aktarabilirsiniz.</em>"
    }`;
  });

  $("btn-fill-eokul").addEventListener("click", async () => {
    if (!state.activeTab) return;
    const loadedKeys = Object.keys(state.scorePacketsBySlot || {});
    const chosen = state.selectedSlots.filter((k) => loadedKeys.includes(k));
    const targetSlots = chosen.length > 0 ? chosen : loadedKeys.slice(0, 1);
    if (targetSlots.length === 0) return;
    const res = await sendTabMessage(state.activeTab.id, {
      type: "EOKUL_FILL_MULTI_SLOTS",
      packetsBySlot: state.scorePacketsBySlot,
      selectedSlots: targetSlots,
      options: {
        verifyName: state.settings.verifyName,
        skipAlreadyFilled: state.settings.skipAlreadyFilled,
        allowAbsentG: state.settings.allowAbsentG,
        exclude6000Plus: state.settings.exclude6000Plus,
      },
    });
    const outBox = $("fill-result-box");
    outBox.classList.remove("hidden");
    if (!res || !res.ok) {
      outBox.className = "box err";
      outBox.textContent = (res && res.error) || "e-Okul sekmesine erişilemedi.";
      if (res && res.needsCheckboxActivation) renderUI();
      return;
    }
    outBox.className = `box ${res.totalMismatch > 0 ? "err" : "ok"}`;
    outBox.innerHTML = `<strong>Aktarım Tamamlandı:</strong> Doldurulan: <strong>${res.totalFilled}</strong> · G: <strong>${res.totalAbsent}</strong> · Dolu Korunan: <strong>${res.totalSkippedFilled}</strong>${res.totalSkipped6000Plus > 0 ? ` · 6000+ Muaf: <strong>${res.totalSkipped6000Plus}</strong>` : ""} · Uyuşmazlık: <strong>${res.totalMismatch}</strong><br/><strong>Kontrol edip e-Okul'daki Kaydet düğmesine manuel basın.</strong>`;
  });

  $("btn-clear-marks").addEventListener("click", async () => {
    if (!state.activeTab) return;
    await sendTabMessage(state.activeTab.id, { type: "EOKUL_CLEAR_HIGHLIGHTS" });
    await sendTabMessage(state.activeTab.id, { type: "EOKUL_CLEAR_INLINE_PREVIEW" });
    $("fill-result-box").classList.add("hidden");
    showGlobalMsg("Sayfadaki satır altı önizlemeler ve vurgular temizlendi.", "ok");
  });

  function renderRosterDiffDetails(diff, className, dateTimeTr, isPreviewOnly) {
    const diffBox = $("roster-diff-box");
    diffBox.classList.remove("hidden");
    diffBox.className = `box ${diff.hasChanges ? "warn" : "ok"}`;
    diffBox.innerHTML = `<strong>${escapeHtml(className)} ${isPreviewOnly ? "Karşılaştırma Özeti" : "Listesi Alındı ✓"}</strong> <span class="chip">📅 ${escapeHtml(dateTimeTr || "")}</span><br/>${
      diff.hadPrevious
        ? diff.hasChanges
          ? `Değişiklik var · Korunan: <strong>${diff.keptCount}</strong> · Yeni: <strong>+${diff.newCount}</strong> · Çıkan (Silinmedi): <strong>-${diff.missingPreservedCount}</strong>`
          : `Değişiklik yok · Tüm <strong>${diff.incomingCount}</strong> öğrenci kayıtlı listeyle aynı.`
        : "İlk sınıf kaydı tarih damgasıyla hafızaya alındı."
    }`;

    const missList = $("roster-missing-list");
    if (diff.hadPrevious && (diff.newCount > 0 || diff.missingPreservedCount > 0)) {
      missList.classList.remove("hidden");
      missList.innerHTML = [
        ...(diff.newlyAdded || []).map(
          (n) =>
            `<div class="mini-item"><span class="chip" style="background:#047857;color:#ffffff;margin-right:4px">+ Yeni Öğrenci</span><strong>${escapeHtml(n.schoolNumber)} · ${escapeHtml(n.fullName)}</strong><br/>${escapeHtml(n.statusNote)}</div>`
        ),
        ...(diff.missingPreserved || []).map(
          (m) =>
            `<div class="mini-item"><span class="tag-warn">Listeden Çıkan</span><strong>${escapeHtml(m.schoolNumber)} · ${escapeHtml(m.fullName)}</strong><br/>${escapeHtml(m.statusNote)}</div>`
        ),
      ].join("");
    } else {
      missList.classList.add("hidden");
      missList.innerHTML = "";
    }
  }

  $("btn-compare-eokul-roster").addEventListener("click", async () => {
    if (!state.activeTab) return;
    const res = await sendTabMessage(state.activeTab.id, {
      type: "EOKUL_COMPARE_ROSTER",
      highlightOnPage: true,
    });
    if (!res || !res.ok || !res.comparison) {
      showGlobalMsg((res && res.error) || "Karşılaştırma yapılamadı.", "err");
      return;
    }
    state.rosterComparison = res.comparison;
    renderRosterDiffDetails(
      res.comparison.diff,
      res.comparison.extracted.className,
      res.comparison.extracted.extractedDateTimeTr,
      true
    );
    showGlobalMsg(
      res.comparison.diff.hadPrevious
        ? res.comparison.diff.hasChanges
          ? `Değişiklik bulundu (+${res.comparison.diff.newCount} yeni, -${res.comparison.diff.missingPreservedCount} çıkan) ve e-Okul sayfasında işaretlendi.`
          : "Kayıtlı liste ile e-Okul listesi arasında değişiklik yok."
        : "Bu sınıf için kayıtlı liste yok; önce tarihli çekim yapın.",
      res.comparison.diff.hasChanges ? "warn" : "ok"
    );
    renderUI();
  });

  $("btn-clear-roster-marks").addEventListener("click", async () => {
    if (!state.activeTab) return;
    await sendTabMessage(state.activeTab.id, { type: "EOKUL_CLEAR_ROSTER_MARKS" });
    showGlobalMsg("e-Okul sayfasındaki liste değişiklik işaretleri temizlendi.", "ok");
  });

  $("btn-pull-eokul-roster").addEventListener("click", async () => {
    if (!state.activeTab) return;
    const res = await sendTabMessage(state.activeTab.id, {
      type: "EOKUL_PULL_ROSTER",
    });
    if (!res || !res.ok) {
      showGlobalMsg((res && res.error) || "Öğrenci listesi çekilemedi.", "err");
      return;
    }
    state.pulledMap[res.record.classKey] = res.record;
    state.lastDiff = res.diff;
    state.lastRosterResult = res;
    if (res.comparison) state.rosterComparison = res.comparison;
    renderRosterDiffDetails(
      res.diff,
      res.record.className,
      res.record.extractedDateTimeTr || res.record.extractedDateTr,
      false
    );
    showGlobalMsg(
      `${res.record.className} listesi ${res.record.extractedDateTimeTr} tarihiyle kaydedildi.`,
      res.diff.hasChanges ? "warn" : "ok"
    );
    renderUI();
  });

  $("btn-push-roster-site").addEventListener("click", async () => {
    const classes = Object.values(state.pulledMap || {});
    if (classes.length === 0 || !Core) return;
    const bundle = Core.createRosterBundlePayload(classes, "push");
    await storageSet({ hoPendingRosterPush: bundle });
    const siteTab = await findHizliOkuTab();
    if (siteTab) {
      await sendTabMessage(siteTab.id, {
        type: "SITE_DELIVER_ROSTER_BUNDLE",
        bundle,
      });
      showGlobalMsg(
        `${classes.length} sınıf listesi açık Hızlı Oku sekmesine aktarıldı (Liste JSON v${bundle.schemaVersion})! Hızlı Oku'da kayıpsız önizlemeyi onaylayın.`,
        "ok"
      );
    } else {
      showGlobalMsg(
        `${classes.length} sınıf listesi sıraya alındı (Liste JSON v${bundle.schemaVersion}). Hızlı Oku'yu açtığınızda otomatik aktarılacak.`,
        "warn"
      );
    }
  });

  $("btn-download-roster-json").addEventListener("click", () => {
    const classes = Object.values(state.pulledMap || {});
    if (classes.length === 0 || !Core) return;
    const bundle = Core.createRosterBundlePayload(classes, "export");
    const slug =
      classes.length === 1
        ? safeSlug(classes[0].className)
        : `${classes.length}_Sinif`;
    downloadJson(
      `eokul_ogrenci_listesi_${slug}_v${bundle.schemaVersion}.json`,
      bundle
    );
    showGlobalMsg(
      `Liste JSON v${bundle.schemaVersion} olarak indirildi (${classes.length} sınıf).`,
      "ok"
    );
  });

  $("btn-ask-clear-roster").addEventListener("click", () => {
    $("clear-cache-confirm").classList.remove("hidden");
  });
  $("btn-cancel-clear-roster").addEventListener("click", () => {
    $("clear-cache-confirm").classList.add("hidden");
  });
  $("btn-confirm-clear-roster").addEventListener("click", async () => {
    state.pulledMap = {};
    state.lastRosterResult = null;
    await storageSet({
      hoPulledRostersByClass: {},
      hoLastPulledRoster: null,
      hoPendingRosterPush: null,
    });
    $("clear-cache-confirm").classList.add("hidden");
    $("roster-diff-box").classList.add("hidden");
    $("roster-missing-list").classList.add("hidden");
    showGlobalMsg("Eklenti geçici sınıf listesi önbelleği temizlendi.", "ok");
    renderUI();
  });

  void refreshState();
})();
