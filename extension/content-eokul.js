/*
 * Hızlı Oku ↔ e-Okul Sayfa İçi Köprü (content-eokul.js) — examAddOn v1.7.0
 * - Gerçek e-Okul not girişi (#dgListem / #ddlSinifiSubesi) ve OYSS soru bazlı not girişi sayfalarında etkinleşir.
 * - Sınıflar arası puan paketlerini birleştirir; satır altında yalnızca önizleme yapar (asla otomatik yazmaz),
 *   mevcut e-Okul notlarıyla kıyaslayarak aynı notlarda "✓ Aynı", farklı notlarda "⚠ Farklı" uyarısı gösterir.
 * - 5 simgeli saran sekme (📝 Not Aktar · 📋 OYSS Not Aktar · 👥 Liste Çek · 📊 Durum · ⚙️ Ayarlar) + başlıkta ? Yardım/Sürüm.
 */
(function initEokulContentBridge() {
  "use strict";

  const Core = window.HizliOkuEokulCore;
  if (!Core) return;
  if (window.__HIZLI_OKU_EOKUL_CONTENT_LOADED__) return;

  const pageCheck = Core.detectEokulPage(document);
  const oyssCheck = Core.detectOyssPageSkeleton
    ? Core.detectOyssPageSkeleton(document)
    : { isOyssPage: false };
  if (!pageCheck.isEokulLike && !oyssCheck.isOyssPage) return;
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
  let crawlStepTimerId = null;
  let crawlStepInFlight = false;
  const PAGE_INSTANCE_ID = `pg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const CRAWL_TIMING = Core.AUTO_CRAWL_TIMING || {
    pageSettleWaitMs: 1200,
    afterClassSelectWaitMs: 1400,
    afterLessonSelectWaitMs: 1000,
    afterListClickInitialWaitMs: 1400,
    preExtractVerifyWaitMs: 1500,
    afterExtractNextClassMs: 1100,
    readyPollIntervalMs: 650,
    retryListAfterMs: 10000,
    maxWaitForPageReadyMs: 20000,
  };

  function scheduleCrawlResumeWhenWindowReady(delayMs) {
    clearCrawlStepTimer();
    const waitMs = Math.max(250, Number(delayMs) || CRAWL_TIMING.pageSettleWaitMs);
    const arm = () => {
      clearCrawlStepTimer();
      crawlStepTimerId = setTimeout(() => {
        void runAutoCrawlStep();
      }, waitMs);
    };
    if (document.readyState === "complete") {
      arm();
    } else {
      window.addEventListener("load", arm, { once: true });
      // Güvenlik yedek zamanlayıcısı (load olayı gecikirse)
      crawlStepTimerId = setTimeout(() => {
        void runAutoCrawlStep();
      }, waitMs + 2500);
    }
  }

  async function syncCurrentClassGradeProgress(extraTransferredSlots) {
    const stored = await storageGet(["hoClassProgressByClass", "hoPulledRostersByClass"]);
    const progressMap = Object.assign({}, stored.hoClassProgressByClass || {});
    const pulledMap = Object.assign({}, stored.hoPulledRostersByClass || {});

    const prevKey = (() => {
      const inf = Core.detectEokulPage(document);
      return (inf && inf.classMeta && inf.classMeta.canonicalKey) || "";
    })();
    const prevProg = prevKey ? progressMap[prevKey] || null : null;
    const prevTransferred =
      prevProg && prevProg.slotProgress && prevProg.slotProgress.bySlot
        ? Object.keys(prevProg.slotProgress.bySlot).filter(
            (k) => prevProg.slotProgress.bySlot[k] && prevProg.slotProgress.bySlot[k].transferredInSession
          )
        : [];
    const mergedTransferred = Array.from(
      new Set([
        ...prevTransferred,
        ...(Array.isArray(extraTransferredSlots) ? extraTransferredSlots : []),
      ])
    );

    const prog = Core.inspectClassGradeProgressFromPage(document, {
      exclude6000Plus: uiState.settings.exclude6000Plus,
      transferredSlots: mergedTransferred,
    });
    if (!prog || !prog.ok) return prog;

    progressMap[prog.classKey] = prog;
    uiState.progressMap = progressMap;
    const patch = { hoClassProgressByClass: progressMap };
    if (pulledMap[prog.classKey]) {
      pulledMap[prog.classKey] = Object.assign({}, pulledMap[prog.classKey], {
        slotProgress: prog.slotProgress,
      });
      uiState.pulledMap = pulledMap;
      patch.hoPulledRostersByClass = pulledMap;
    }
    selfRosterWriteInFlight = true;
    try {
      await storageSet(patch);
    } finally {
      setTimeout(() => {
        selfRosterWriteInFlight = false;
      }, 250);
    }
    return prog;
  }

  function clearCrawlStepTimer() {
    if (crawlStepTimerId) {
      clearTimeout(crawlStepTimerId);
      crawlStepTimerId = null;
    }
  }

  async function saveCrawlState(nextState) {
    uiState.crawlState = nextState;
    await storageSet({ hoAutoCrawlState: nextState });
  }

  function dispatchSelectChange(selectEl, nextValue) {
    if (!selectEl) return false;
    selectEl.value = String(nextValue);
    const EventCtor =
      (document.defaultView && document.defaultView.Event) || Event;
    selectEl.dispatchEvent(new EventCtor("change", { bubbles: true }));
    return true;
  }

  async function startMultiClassAutoCrawl(preferredLessonOverride) {
    const info = Core.detectEokulPage(document);
    const classes =
      info.realClasses && info.realClasses.length > 0
        ? info.realClasses
        : Core.getRealClassOptions(document);
    if (!classes || classes.length === 0) {
      return {
        ok: false,
        error: "Sayfada taranacak sınıf/şube listesi (#ddlSinifiSubesi) bulunamadı.",
      };
    }

    const prefLesson = String(
      preferredLessonOverride !== undefined
        ? preferredLessonOverride
        : uiState.preferredCrawlLesson || info.lessonName || (info.availableLessons[0] && info.availableLessons[0].label) || ""
    ).trim();

    const crawl = Core.createAutoCrawlState({
      classes,
      preferredLessonName: prefLesson,
      startClassValue: info.selectedClassValue,
      startClassKey: info.classMeta.canonicalKey,
    });
    crawl.lastStepAt = Date.now();
    crawl.phaseStartedAt = Date.now();
    crawl.phaseDetail = `Kontrollü tarama başlıyor (${classes[0].shortClassName})…`;
    uiState.preferredCrawlLesson = prefLesson;
    uiState.open = true;
    uiState.tab = "progress";
    uiState.notice = `Otomatik sınıf taraması başlatıldı (${classes.length} sınıf · Ana Branş: ${prefLesson || "İlk Ders"}). Her adımda sayfa yüklenmesi ve veri gelişi kontrollü beklenir; hiçbir not değiştirilmez veya Kaydet'e basılmaz.`;
    uiState.noticeTone = "ok";
    await saveCrawlState(crawl);
    renderDock();
    scheduleCrawlResumeWhenWindowReady(650);
    return { ok: true, crawlState: crawl };
  }

  async function stopMultiClassAutoCrawl(reasonText) {
    clearCrawlStepTimer();
    if (!uiState.crawlState) return { ok: true };
    const stopped = Object.assign({}, uiState.crawlState, {
      active: false,
      stoppedByUser: true,
      phase: "stopped",
      phaseDetail: "Kullanıcı tarafından durduruldu.",
      finishedAt: new Date().toISOString(),
      finishedDateTimeTr: Core.formatDateTimeTr(new Date()),
      lastStepAt: Date.now(),
    });
    await saveCrawlState(stopped);
    uiState.notice =
      reasonText ||
      `Otomatik sınıf taraması durduruldu (${stopped.completedCount}/${stopped.queue.length} sınıf çekildi).`;
    uiState.noticeTone = "warn";
    renderDock();
    return { ok: true, crawlState: stopped };
  }

  function scheduleNextCrawlTick(delayMs) {
    clearCrawlStepTimer();
    crawlStepTimerId = setTimeout(() => {
      void runAutoCrawlStep();
    }, Math.max(200, Number(delayMs) || CRAWL_TIMING.readyPollIntervalMs));
  }

  async function runAutoCrawlStep() {
    if (crawlStepInFlight) return;
    const crawl = uiState.crawlState;
    if (!crawl || !crawl.active) return;
    if (Core.isAutoCrawlStateStale(crawl)) {
      await stopMultiClassAutoCrawl(
        "Önceki yarım kalmış otomatik tarama zaman aşımına uğradığı için güvenli biçimde durduruldu."
      );
      return;
    }

    const idx = Number(crawl.currentIndex) || 0;
    const target = Array.isArray(crawl.queue) ? crawl.queue[idx] : null;
    if (!target) {
      const doneState = Object.assign({}, crawl, {
        active: false,
        phase: "finished",
        phaseDetail: "Tüm sınıflar tamamlandı ✓",
        finishedAt: new Date().toISOString(),
        finishedDateTimeTr: Core.formatDateTimeTr(new Date()),
      });
      await saveCrawlState(doneState);
      renderDock();
      return;
    }

    crawlStepInFlight = true;
    try {
      const nowMs = Date.now();
      const phaseElapsedMs = nowMs - (Number(crawl.phaseStartedAt) || nowMs);

      // GENEL SAYFA YÜKLEME KORUMASI: Sayfa veya ASP.NET UpdatePanel hâlâ meşgulse asla acele etme!
      if (Core.isPageBusyLoading(document)) {
        if (phaseElapsedMs < CRAWL_TIMING.maxWaitForPageReadyMs) {
          const sec = Math.max(1, Math.round(phaseElapsedMs / 1000));
          const waitingState = Object.assign({}, crawl, {
            lastStepAt: nowMs,
            phaseDetail: `⏳ Sayfa yüklenmesi bekleniyor… (${sec} sn)`,
          });
          await saveCrawlState(waitingState);
          renderDock();
          scheduleNextCrawlTick(CRAWL_TIMING.readyPollIntervalMs);
          return;
        }
      }

      const classSel = document.getElementById("ddlSinifiSubesi");
      const lessonSel = document.getElementById("ddlDersler");
      const listBtn = document.getElementById("btnListele");
      const info = Core.detectEokulPage(document);

      if (!classSel) {
        if (phaseElapsedMs < CRAWL_TIMING.maxWaitForPageReadyMs) {
          const sec = Math.max(1, Math.round(phaseElapsedMs / 1000));
          const waitingState = Object.assign({}, crawl, {
            lastStepAt: nowMs,
            phaseDetail: `⏳ e-Okul sınıf menüsü yükleniyor… (${sec} sn)`,
          });
          await saveCrawlState(waitingState);
          renderDock();
          scheduleNextCrawlTick(CRAWL_TIMING.readyPollIntervalMs);
          return;
        }
        await stopMultiClassAutoCrawl(
          "Sınıf seçim menüsü (#ddlSinifiSubesi) yüklenemediği için tarama güvenli biçimde durduruldu."
        );
        return;
      }

      const curKey = info.classMeta.canonicalKey;
      const onTargetClass =
        (target.value && String(classSel.value) === String(target.value)) ||
        (curKey && target.canonicalKey && curKey === target.canonicalKey);

      // ADIM 1: Hedef sınıfı seç
      if (crawl.phase === "select_class") {
        if (onTargetClass) {
          const next = Object.assign({}, crawl, {
            phase: "select_lesson_and_list",
            phaseStartedAt: nowMs,
            phaseDetail: `${target.shortClassName} seçili · Ana branş kontrol ediliyor…`,
            stepAttempts: 0,
            lastStepAt: nowMs,
          });
          await saveCrawlState(next);
          renderDock();
          scheduleNextCrawlTick(550);
          return;
        }

        const optExists = Array.from(classSel.options || []).some(
          (o) => String(o.value) === String(target.value)
        );
        if (!optExists) {
          const next = Core.markAutoCrawlItemResult(crawl, idx, {
            status: "skipped",
            note: "Sınıf menüde bulunamadı.",
          });
          await saveCrawlState(next);
          renderDock();
          if (next.active) scheduleNextCrawlTick(CRAWL_TIMING.afterExtractNextClassMs);
          return;
        }

        const preSig = Core.computeTableRosterSignature(document);
        const next = Object.assign({}, crawl, {
          phase: "select_lesson_and_list",
          phaseStartedAt: nowMs,
          phaseDetail: `${target.shortClassName} seçiliyor, ders listesi bekleniyor…`,
          preActionSignature: preSig,
          preActionClassKey: curKey,
          actionPageInstanceId: PAGE_INSTANCE_ID,
          stepAttempts: 0,
          lastStepAt: nowMs,
        });
        await saveCrawlState(next);
        renderDock();
        dispatchSelectChange(classSel, target.value);
        // ASP.NET PostBack sayfayı yenilemezse kontrollü bekleme sonrası kontrol et
        scheduleNextCrawlTick(CRAWL_TIMING.afterClassSelectWaitMs);
        return;
      }

      // ADIM 2: Sınıf geçişinin sayfaya yansımasını bekle & Ana branşı seç
      if (crawl.phase === "select_lesson_and_list") {
        if (!onTargetClass) {
          if (phaseElapsedMs < CRAWL_TIMING.maxWaitForPageReadyMs) {
            const sec = Math.max(1, Math.round(phaseElapsedMs / 1000));
            const waiting = Object.assign({}, crawl, {
              lastStepAt: nowMs,
              phaseDetail: `⏳ ${target.shortClassName} sınıfının yüklenmesi bekleniyor… (${sec} sn)`,
            });
            await saveCrawlState(waiting);
            renderDock();
            scheduleNextCrawlTick(CRAWL_TIMING.readyPollIntervalMs);
            return;
          }
          const attempts = (Number(crawl.stepAttempts) || 0) + 1;
          if (attempts < 2) {
            const retry = Object.assign({}, crawl, {
              phase: "select_class",
              phaseStartedAt: nowMs,
              phaseDetail: `${target.shortClassName} yeniden seçiliyor…`,
              stepAttempts: attempts,
              lastStepAt: nowMs,
            });
            await saveCrawlState(retry);
            renderDock();
            scheduleNextCrawlTick(CRAWL_TIMING.afterExtractNextClassMs);
            return;
          }
          const next = Core.markAutoCrawlItemResult(crawl, idx, {
            status: "error",
            note: "Sınıf geçişi zaman aşımına uğradı.",
          });
          await saveCrawlState(next);
          renderDock();
          if (next.active) scheduleNextCrawlTick(CRAWL_TIMING.afterExtractNextClassMs);
          return;
        }

        const lessons = Core.getRealLessonOptions(document);
        if (lessonSel && lessons.length === 0) {
          if (phaseElapsedMs < 6000) {
            const waiting = Object.assign({}, crawl, {
              lastStepAt: nowMs,
              phaseDetail: `⏳ ${target.shortClassName} ders listesi bekleniyor…`,
            });
            await saveCrawlState(waiting);
            renderDock();
            scheduleNextCrawlTick(CRAWL_TIMING.readyPollIntervalMs);
            return;
          }
          const next = Core.markAutoCrawlItemResult(crawl, idx, {
            status: "skipped",
            note: "Bu sınıfta listelenecek ders bulunamadı.",
          });
          await saveCrawlState(next);
          renderDock();
          if (next.active) scheduleNextCrawlTick(CRAWL_TIMING.afterExtractNextClassMs);
          return;
        }

        const chosenLesson = Core.pickMainLessonOption(lessons, crawl.preferredLessonName);
        if (lessonSel && chosenLesson && String(lessonSel.value) !== String(chosenLesson.value)) {
          const next = Object.assign({}, crawl, {
            phase: "click_list",
            phaseStartedAt: nowMs,
            phaseDetail: `Ana branş seçildi (${chosenLesson.label.slice(0, 22)}) · Listele hazırlanıyor…`,
            stepAttempts: 0,
            lastStepAt: nowMs,
          });
          await saveCrawlState(next);
          renderDock();
          dispatchSelectChange(lessonSel, chosenLesson.value);
          scheduleNextCrawlTick(CRAWL_TIMING.afterLessonSelectWaitMs);
          return;
        }

        const next = Object.assign({}, crawl, {
          phase: "click_list",
          phaseStartedAt: nowMs,
          phaseDetail: `${target.shortClassName} için Listele hazırlanıyor…`,
          stepAttempts: 0,
          lastStepAt: nowMs,
        });
        await saveCrawlState(next);
        renderDock();
        scheduleNextCrawlTick(700);
        return;
      }

      // ADIM 3: Listele düğmesine bas (ASP.NET PostBack ile #dgListem güncellenir)
      if (crawl.phase === "click_list") {
        if (!onTargetClass) {
          const retry = Object.assign({}, crawl, {
            phase: "select_class",
            phaseStartedAt: nowMs,
            phaseDetail: `${target.shortClassName} yeniden seçiliyor…`,
            lastStepAt: nowMs,
          });
          await saveCrawlState(retry);
          renderDock();
          scheduleNextCrawlTick(800);
          return;
        }

        const preSig = crawl.preActionSignature || Core.computeTableRosterSignature(document);
        const preCls = crawl.preActionClassKey || curKey;
        const next = Object.assign({}, crawl, {
          phase: "verify_before_extract",
          phaseStartedAt: nowMs,
          phaseDetail: `${target.shortClassName} listeleniyor · Tablonun yüklenmesi bekleniyor…`,
          preActionSignature: preSig,
          preActionClassKey: preCls,
          actionPageInstanceId: PAGE_INSTANCE_ID,
          stepAttempts: Number(crawl.stepAttempts) || 0,
          lastStepAt: nowMs,
        });
        await saveCrawlState(next);
        renderDock();
        if (listBtn) {
          listBtn.click();
          scheduleNextCrawlTick(CRAWL_TIMING.afterListClickInitialWaitMs);
        } else {
          scheduleNextCrawlTick(CRAWL_TIMING.preExtractVerifyWaitMs);
        }
        return;
      }

      // ADIM 4: Verinin eksiksiz geldiğini doğrula ve çekmeden önce 1.5 sn kontrollü bekle
      if (crawl.phase === "verify_before_extract") {
        const pageReloaded = Boolean(
          crawl.actionPageInstanceId && crawl.actionPageInstanceId !== PAGE_INSTANCE_ID
        );
        const readiness = Core.evaluateCrawlExtractionReadiness(document, crawl, target, {
          pageReloadedSinceAction: pageReloaded,
        });

        if (!readiness.ready) {
          if (phaseElapsedMs < CRAWL_TIMING.maxWaitForPageReadyMs) {
            // 10 sn geçtiyse ve tablo hâlâ boşsa Listele düğmesini 1 kez daha güvenle tetikle
            if (
              phaseElapsedMs >= CRAWL_TIMING.retryListAfterMs &&
              readiness.reason === "table_empty" &&
              (Number(crawl.stepAttempts) || 0) < 1 &&
              listBtn
            ) {
              const retryList = Object.assign({}, crawl, {
                phase: "click_list",
                phaseStartedAt: nowMs,
                phaseDetail: `⏳ Tablo gecikti · ${target.shortClassName} yeniden listeleniyor…`,
                stepAttempts: (Number(crawl.stepAttempts) || 0) + 1,
                lastStepAt: nowMs,
              });
              await saveCrawlState(retryList);
              renderDock();
              scheduleNextCrawlTick(800);
              return;
            }

            const sec = Math.max(1, Math.round(phaseElapsedMs / 1000));
            const waiting = Object.assign({}, crawl, {
              lastStepAt: nowMs,
              phaseDetail: `⏳ ${readiness.waitingMessage} (${sec} sn)`,
            });
            await saveCrawlState(waiting);
            renderDock();
            scheduleNextCrawlTick(CRAWL_TIMING.readyPollIntervalMs);
            return;
          }

          const timedOutNext = Core.markAutoCrawlItemResult(crawl, idx, {
            status: "skipped",
            note: `Sayfa/tablo yükleme zaman aşımı: ${readiness.waitingMessage}`,
          });
          await saveCrawlState(timedOutNext);
          renderDock();
          if (timedOutNext.active) {
            scheduleNextCrawlTick(CRAWL_TIMING.afterExtractNextClassMs);
          }
          return;
        }

        // Veri geldiği doğrulandı -> çekmeden önce 1.5 sn sakin doğrulama beklemesi yap!
        const readyToExtract = Object.assign({}, crawl, {
          phase: "extract_current",
          phaseStartedAt: nowMs,
          phaseDetail: `🔍 ${target.shortClassName} doğrulandı (${readiness.studentRowCount} öğr.) · 1.5 sn kontrol sonrası çekiliyor…`,
          lastStepAt: nowMs,
        });
        await saveCrawlState(readyToExtract);
        renderDock();
        scheduleNextCrawlTick(CRAWL_TIMING.preExtractVerifyWaitMs);
        return;
      }

      // ADIM 5: Son kez doğrula, veriyi eksiksiz çek ve 1.1 sn sonra sonraki sınıfa geç
      if (crawl.phase === "extract_current") {
        const pageReloaded = Boolean(
          crawl.actionPageInstanceId && crawl.actionPageInstanceId !== PAGE_INSTANCE_ID
        );
        const finalCheck = Core.evaluateCrawlExtractionReadiness(document, crawl, target, {
          pageReloadedSinceAction: pageReloaded,
        });
        if (!finalCheck.ready) {
          const backToVerify = Object.assign({}, crawl, {
            phase: "verify_before_extract",
            phaseDetail: `⏳ ${finalCheck.waitingMessage}`,
            lastStepAt: nowMs,
          });
          await saveCrawlState(backToVerify);
          renderDock();
          scheduleNextCrawlTick(CRAWL_TIMING.readyPollIntervalMs);
          return;
        }

        const res = await pullAndStoreCurrentClassRoster({
          autoTriggered: true,
          fromCrawl: true,
        });
        let next;
        if (res && res.ok) {
          uiState.pulledMap[res.record.classKey] = res.record;
          uiState.lastRosterResult = res;
          uiState.liveRosterComparison = res.comparison;
          next = Core.markAutoCrawlItemResult(crawl, idx, {
            status: "done",
            studentCount: res.record.studentCount,
            hasChanges: Boolean(res.diff && res.diff.hasChanges),
            newCount: (res.diff && res.diff.newCount) || 0,
            missingPreservedCount: (res.diff && res.diff.missingPreservedCount) || 0,
            extractedDateTimeTr: res.record.extractedDateTimeTr,
            lessonName: res.record.lessonName,
            note:
              res.diff && res.diff.hasChanges
                ? `+${res.diff.newCount} yeni, -${res.diff.missingPreservedCount} çıkan`
                : "Güncellendi",
          });
          if (next.active) {
            next.phaseDetail = `✓ ${res.record.className} çekildi (${res.record.studentCount} öğr.) · 1 sn sonra sonraki sınıfa geçiliyor…`;
          }
        } else {
          next = Core.markAutoCrawlItemResult(crawl, idx, {
            status: "skipped",
            note: (res && res.error) || "Öğrenci tablosu (#dgListem) boş.",
          });
        }

        await saveCrawlState(next);
        if (!next.active) {
          uiState.open = true;
          uiState.tab = "progress";
          uiState.notice = `✓ Otomatik tarama tamamlandı: ${next.completedCount}/${next.queue.length} sınıf listesi ve not durumları kontrollü biçimde güncellendi${next.changedCount > 0 ? ` (${next.changedCount} sınıfta öğrenci değişikliği var)` : ""}.`;
          uiState.noticeTone = next.changedCount > 0 ? "warn" : "ok";
        }
        renderDock();
        if (next.active) {
          scheduleNextCrawlTick(CRAWL_TIMING.afterExtractNextClassMs);
        }
      }
    } finally {
      crawlStepInFlight = false;
    }
  }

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
    const prevApprovedMerges = Array.isArray(prevSaved && prevSaved.approvedMerges)
      ? prevSaved.approvedMerges
      : [];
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
      fromCrawl: Boolean(options.fromCrawl),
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
        mergedCount: prevApprovedMerges.length,
        potentialMergeCount: diff.potentialMergeCount || 0,
      },
      missingPreserved: diff.missingPreserved,
      newlyAdded: diff.newlyAdded,
      reactivated: diff.reactivated,
      nameUpdated: diff.nameUpdated,
      potentialMergeCandidates: diff.potentialMergeCandidates || [],
      approvedMerges: prevApprovedMerges,
      mergedNonDestructiveList: diff.mergedNonDestructiveList,
      pullHistory: nextHistory,
    });

    const slotProgress = Core.summarizeSlotProgressFromStudents(extracted.students, {
      exclude6000Plus: uiState.settings.exclude6000Plus,
    });
    record.slotProgress = slotProgress;

    const progressMap = Object.assign(
      {},
      (await storageGet(["hoClassProgressByClass"])).hoClassProgressByClass || {}
    );
    progressMap[classKey] = {
      ok: true,
      classKey,
      className: extracted.className,
      eokulClassLabel: extracted.eokulClassLabel,
      lessonName: extracted.lessonName,
      studentCount: extracted.studentCount,
      updatedAt: extracted.extractedAt,
      updatedDateTimeTr: extracted.extractedDateTimeTr,
      slotProgress,
    };
    uiState.progressMap = progressMap;

    pulledMap[classKey] = record;
    selfRosterWriteInFlight = true;
    try {
      await storageSet({
        hoPulledRostersByClass: pulledMap,
        hoLastPulledRoster: record,
        hoClassProgressByClass: progressMap,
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
    tab: oyssCheck.isOyssPage && !pageCheck.isEokulLike ? "oyss" : "scores", // "scores" | "oyss" | "roster" | "progress" | "settings"
    slotKey: "yazili_1",
    selectedPreviewSlots: ["yazili_1"],
    settings: Core.normalizeUserSettings(),
    scorePacket: null,
    scorePacketsBySlot: {},
    pulledMap: {},
    progressMap: {},
    siteMap: {},
    crawlState: null,
    preferredCrawlLesson: "",
    liveRosterComparison: null,
    lastPreviewResult: null,
    lastFillResult: null,
    lastRosterResult: null,
    confirmClearCache: false,
    confirmClearScores: false,
    dismissedMergeIdsByClass: {},
    pendingSiteSyncReminder: "",
    notice: "",
    noticeTone: "info",
  };

  async function approveRosterMergeInExtension(classKey, candidate) {
    if (!classKey || !candidate) {
      return { ok: false, error: "Geçersiz birleştirme adayı." };
    }
    const stored = await storageGet([
      "hoPulledRostersByClass",
      "hoSiteRostersByClass",
      "hoScorePacketsBySlot",
      "hoScorePacket",
    ]);
    let pulledMap = Object.assign({}, stored.hoPulledRostersByClass || {});
    let siteMap = Object.assign({}, stored.hoSiteRostersByClass || {});
    let slotMap = Object.assign({}, stored.hoScorePacketsBySlot || uiState.scorePacketsBySlot || {});

    // Sınıf henüz çekilmemişse (canlı karşılaştırma uyarısından onaylandıysa) önce mevcut sınıfı kaydet
    if (!pulledMap[classKey]) {
      const pulledRes = await pullAndStoreCurrentClassRoster({ autoTriggered: true });
      if (pulledRes && pulledRes.ok && pulledRes.record) {
        pulledMap[pulledRes.record.classKey] = pulledRes.record;
      }
    }

    const res = Core.applyApprovedStudentMergeToData({
      classKey,
      className:
        (pulledMap[classKey] && pulledMap[classKey].className) ||
        (uiState.liveRosterComparison &&
          uiState.liveRosterComparison.extracted &&
          uiState.liveRosterComparison.extracted.className) ||
        "",
      pulledRecord: pulledMap[classKey] || null,
      siteRosterRecord: siteMap[classKey] || null,
      scorePacketsBySlot: slotMap,
      candidate,
    });
    if (!res || !res.ok) {
      return res || { ok: false, error: "Birleştirme uygulanamadı." };
    }

    if (res.pulledRecord) {
      pulledMap[classKey] = res.pulledRecord;
    }
    if (res.siteRosterRecord) {
      siteMap[classKey] = res.siteRosterRecord;
    }
    slotMap = res.scorePacketsBySlot || slotMap;

    const activeSlotPkt =
      slotMap[uiState.slotKey] ||
      (stored.hoScorePacket &&
        stored.hoScorePacket.targetSlot &&
        slotMap[stored.hoScorePacket.targetSlot]) ||
      stored.hoScorePacket ||
      null;

    selfRosterWriteInFlight = true;
    try {
      const patch = {
        hoPulledRostersByClass: pulledMap,
        hoSiteRostersByClass: siteMap,
        hoScorePacketsBySlot: slotMap,
      };
      if (res.pulledRecord) patch.hoLastPulledRoster = res.pulledRecord;
      if (activeSlotPkt) patch.hoScorePacket = activeSlotPkt;
      await storageSet(patch);
    } finally {
      setTimeout(() => {
        selfRosterWriteInFlight = false;
      }, 250);
    }

    uiState.pulledMap = pulledMap;
    uiState.siteMap = siteMap;
    uiState.scorePacketsBySlot = slotMap;
    if (activeSlotPkt) uiState.scorePacket = activeSlotPkt;
    if (uiState.lastRosterResult && uiState.lastRosterResult.ok && res.pulledRecord) {
      uiState.lastRosterResult = Object.assign({}, uiState.lastRosterResult, {
        record: res.pulledRecord,
        diff: Object.assign({}, uiState.lastRosterResult.diff || {}, {
          hasChanges: res.pulledRecord.hasChanges,
          newCount: (res.pulledRecord.newlyAdded || []).length,
          missingPreservedCount: (res.pulledRecord.missingPreserved || []).length,
          newlyAdded: res.pulledRecord.newlyAdded || [],
          missingPreserved: res.pulledRecord.missingPreserved || [],
          potentialMergeCandidates: res.pulledRecord.potentialMergeCandidates || [],
          potentialMergeCount: (res.pulledRecord.potentialMergeCandidates || []).length,
        }),
      });
    }

    refreshLiveRosterComparison(false);
    if (
      uiState.liveRosterComparison &&
      uiState.liveRosterComparison.diff &&
      uiState.liveRosterComparison.diff.hasChanges
    ) {
      Core.renderRosterDiffHighlightsOnPage(document, uiState.liveRosterComparison);
    } else {
      Core.clearRosterDiffHighlights(document);
    }

    // Yüklü not paketi güncellendiyse satır altı not önizlemesini anında tazele!
    if (
      res.updatedScoreRowCount > 0 &&
      (uiState.settings.autoPreviewScores || uiState.lastPreviewResult)
    ) {
      runAutoInlineScorePreview();
    }

    const scoreNote =
      res.updatedScoreRowCount > 0
        ? ` Yüklü ${res.updatedScoreRowCount} not kaydı da güncel numarayla anında güncellendi.`
        : "";
    uiState.pendingSiteSyncReminder =
      "Öğrenci birleştirmesi eklenti içinde uygulandı. Hızlı Oku sınıf listenizin de güncel kalması için 'Hızlı Oku'ya Direkt Aktar' veya 'Sınıf Listesini İndir' ile listeyi aktarın.";
    uiState.notice = `✓ Birleştirildi (${candidate.oldStudentNumber} → ${candidate.incomingStudentNumber} ${candidate.incomingFullName}).${scoreNote}`;
    uiState.noticeTone = "ok";
    renderDock();

    return {
      ok: true,
      updatedScoreRowCount: res.updatedScoreRowCount,
      updatedScoreSlots: res.updatedScoreSlots,
      comparison: uiState.liveRosterComparison,
      record: pulledMap[classKey] || null,
      notice: uiState.notice,
    };
  }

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
        const pv = runAutoInlineScorePreview();
        if ((!pv || !pv.ok) && Core.applyEokulPageScoreHighlights) {
          Core.applyEokulPageScoreHighlights(document, {
            exclude6000Plus: uiState.settings.exclude6000Plus,
          });
        }
      } else {
        Core.clearInlinePreviewRows(document);
        uiState.lastPreviewResult = null;
        if (Core.applyEokulPageScoreHighlights) {
          Core.applyEokulPageScoreHighlights(document, {
            exclude6000Plus: uiState.settings.exclude6000Plus,
          });
        }
      }
    } else if (
      document.getElementById("ho-inline-preview-banner") &&
      (prev.exclude6000Plus !== uiState.settings.exclude6000Plus ||
        prev.verifyName !== uiState.settings.verifyName ||
        prev.skipAlreadyFilled !== uiState.settings.skipAlreadyFilled ||
        prev.allowAbsentG !== uiState.settings.allowAbsentG)
    ) {
      runInlineScorePreview(false);
    } else if (
      prev.exclude6000Plus !== uiState.settings.exclude6000Plus &&
      Core.applyEokulPageScoreHighlights
    ) {
      Core.applyEokulPageScoreHighlights(document, {
        exclude6000Plus: uiState.settings.exclude6000Plus,
      });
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
        onTransferEvent: (evRes) => {
          if (evRes && evRes.ok) {
            const transferredKeys = Array.isArray(evRes.slotResults)
              ? evRes.slotResults
                  .filter((sr) => sr && sr.result && sr.result.ok)
                  .map((sr) => sr.slotKey)
              : targetSlots;
            void syncCurrentClassGradeProgress(transferredKeys).then(() => renderDock());
          }
        },
      }
    );
    uiState.lastPreviewResult = res;
    if (res && !res.ok && Core.applyEokulPageScoreHighlights) {
      Core.applyEokulPageScoreHighlights(document, {
        exclude6000Plus: uiState.settings.exclude6000Plus,
      });
    }
    if (!isAuto) {
      uiState.notice = res.ok ? "" : res.error;
      uiState.noticeTone = res.ok ? "ok" : res.noScoresForClass ? "info" : "err";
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
        const oyssInfo = Core.detectOyssPageSkeleton
          ? Core.detectOyssPageSkeleton(document)
          : { isOyssPage: false };
        // Eğer bu sayfada otomatik çekim zaten çalıştıysa onun değişiklik karşılaştırmasını koru!
        if (uiState.liveRosterComparison && uiState.liveRosterComparison.ok) {
          sendResponse({
            ok: true,
            info: Core.detectEokulPage(document),
            oyssInfo,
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
              oyssInfo,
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
              oyssInfo,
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
        if (res && res.ok) {
          void syncCurrentClassGradeProgress([res.slotKey]).then(() => renderDock());
        }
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
        if (res && res.ok) {
          const okSlots = (res.slotResults || [])
            .filter((sr) => sr && sr.result && sr.result.ok)
            .map((sr) => sr.slotKey);
          void syncCurrentClassGradeProgress(okSlots).then(() => renderDock());
        }
        sendResponse(res);
        return false;
      }
      if (msg.type === "EOKUL_START_AUTO_CRAWL") {
        startMultiClassAutoCrawl(msg.preferredLessonName)
          .then((res) => sendResponse(res))
          .catch((err) =>
            sendResponse({ ok: false, error: String(err && err.message ? err.message : err) })
          );
        return true;
      }
      if (msg.type === "EOKUL_STOP_AUTO_CRAWL") {
        stopMultiClassAutoCrawl()
          .then((res) => sendResponse(res))
          .catch((err) =>
            sendResponse({ ok: false, error: String(err && err.message ? err.message : err) })
          );
        return true;
      }
      if (msg.type === "EOKUL_REFRESH_PROGRESS") {
        syncCurrentClassGradeProgress([])
          .then((res) => {
            renderDock();
            sendResponse(res || { ok: false, error: "Durum okunamadı." });
          })
          .catch((err) =>
            sendResponse({ ok: false, error: String(err && err.message ? err.message : err) })
          );
        return true;
      }
      if (msg.type === "EOKUL_SWITCH_CLASS") {
        const classSel = document.getElementById("ddlSinifiSubesi");
        if (!classSel || !msg.optionValue) {
          sendResponse({ ok: false, error: "Sınıf değiştirilemedi." });
          return false;
        }
        dispatchSelectChange(classSel, msg.optionValue);
        sendResponse({ ok: true });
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
      if (msg.type === "EOKUL_APPROVE_ROSTER_MERGE") {
        approveRosterMergeInExtension(msg.classKey, msg.candidate)
          .then((res) => sendResponse(res))
          .catch((err) =>
            sendResponse({ ok: false, error: String(err && err.message ? err.message : err) })
          );
        return true;
      }
      if (msg.type === "EOKUL_DISMISS_ROSTER_MERGE") {
        const ck = String(msg.classKey || "");
        const cid = String(msg.candidateId || "");
        if (ck && cid) {
          const prevList = uiState.dismissedMergeIdsByClass[ck] || [];
          if (!prevList.includes(cid)) {
            uiState.dismissedMergeIdsByClass[ck] = [...prevList, cid];
          }
          renderDock();
        }
        sendResponse({ ok: true });
        return false;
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
    const parserFn =
      Core.parseScoreBundleOrPacketByVersion || Core.parseScorePacketByVersion;
    const parsed = parserFn(rawPkt, {
      fallbackSlot: preferredSlot || uiState.slotKey || "yazili_1",
    });
    if (!parsed.ok) {
      return parsed;
    }

    const incomingSlots =
      parsed.packetsBySlot && Array.isArray(parsed.slotKeys) && parsed.slotKeys.length > 0
        ? parsed.slotKeys
        : [
            Core.resolveSlotDef(
              preferredSlot || (parsed.packet && parsed.packet.targetSlot) || uiState.slotKey || "yazili_1"
            ).key,
          ];
    const incomingMap = parsed.packetsBySlot || { [incomingSlots[0]]: parsed.packet };
    const mergedSlotKeys = [];
    let totalMergedRows = 0;

    for (const rawSk of incomingSlots) {
      const sk = Core.resolveSlotDef(rawSk).key;
      const slotPkt = incomingMap[rawSk] || incomingMap[sk];
      if (!slotPkt) continue;
      const normalized = Object.assign({}, slotPkt, { targetSlot: sk });
      const merged = Core.mergeScorePacketsByClass
        ? Core.mergeScorePacketsByClass(uiState.scorePacketsBySlot[sk], normalized)
        : normalized;
      uiState.scorePacketsBySlot[sk] = merged;
      if (!uiState.selectedPreviewSlots.includes(sk)) {
        uiState.selectedPreviewSlots = [...uiState.selectedPreviewSlots, sk];
      }
      if (!mergedSlotKeys.includes(sk)) mergedSlotKeys.push(sk);
      totalMergedRows += (slotPkt.rows || []).length;
    }

    const primarySk = mergedSlotKeys[0] || uiState.slotKey || "yazili_1";
    uiState.slotKey = primarySk;
    uiState.scorePacket = uiState.scorePacketsBySlot[primarySk] || parsed.packet;
    return Object.assign({}, parsed, {
      packet: uiState.scorePacket,
      loadedSlotKeys: mergedSlotKeys,
      totalLoadedRows: totalMergedRows,
      isMultiSlotBundle: mergedSlotKeys.length > 1,
    });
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
      "hoClassProgressByClass",
      "hoSiteRostersByClass",
      "hoLastPulledRoster",
      "hoAutoCrawlState",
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
    uiState.progressMap = data.hoClassProgressByClass || {};
    uiState.siteMap = data.hoSiteRostersByClass || {};

    const pageInfoNow = Core.detectEokulPage(document);
    if (!uiState.preferredCrawlLesson) {
      uiState.preferredCrawlLesson =
        (data.hoAutoCrawlState && data.hoAutoCrawlState.preferredLessonName) ||
        pageInfoNow.lessonName ||
        (pageInfoNow.availableLessons &&
          pageInfoNow.availableLessons[0] &&
          pageInfoNow.availableLessons[0].label) ||
        "";
    }

    // Aktif çoklu sınıf otomatik taraması varsa ara PostBack'lerde yanlış sınıftan otomatik çekim yapma; doğrudan FSM adımını sürdür!
    if (data.hoAutoCrawlState && data.hoAutoCrawlState.active) {
      if (Core.isAutoCrawlStateStale(data.hoAutoCrawlState)) {
        const expired = Object.assign({}, data.hoAutoCrawlState, {
          active: false,
          phase: "stopped",
        });
        uiState.crawlState = expired;
        await storageSet({ hoAutoCrawlState: expired });
      } else {
        uiState.crawlState = data.hoAutoCrawlState;
        uiState.open = true;
        uiState.tab = "progress";
        renderDock();
        // Yeni yüklenen e-Okul sayfasının tamamen oturması (readyState === "complete" + 1.2 sn) beklenir!
        scheduleCrawlResumeWhenWindowReady(CRAWL_TIMING.pageSettleWaitMs);
        return;
      }
    } else if (data.hoAutoCrawlState) {
      uiState.crawlState = data.hoAutoCrawlState;
    }

    // 1) Varsayılan açık: Otomatik tarihli liste çekme (veya kapalıysa yalnızca karşılaştırma + not durumu okuma)
    if (uiState.settings.autoPullRoster) {
      await runAutoPullIfEnabled();
    } else {
      refreshLiveRosterComparison(true);
      await syncCurrentClassGradeProgress([]);
    }

    // 2) Varsayılan açık: Yüklü puan paketi varsa satır altında otomatik önizleme (aktarım yalnızca tıklanınca!)
    // Not paketi yoksa/uyuşmuyorsa bile e-Okul'daki G sınav hücreleri (turuncu) ve boş not satırları (açık sarı-turuncu) belirginleştirilir.
    if (uiState.settings.autoPreviewScores && Object.keys(uiState.scorePacketsBySlot).length > 0) {
      const pv = runAutoInlineScorePreview();
      if ((!pv || !pv.ok) && Core.applyEokulPageScoreHighlights) {
        Core.applyEokulPageScoreHighlights(document, {
          exclude6000Plus: uiState.settings.exclude6000Plus,
        });
      }
    } else if (Core.applyEokulPageScoreHighlights) {
      Core.applyEokulPageScoreHighlights(document, {
        exclude6000Plus: uiState.settings.exclude6000Plus,
      });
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
        width: min(438px, calc(100vw - 24px));
        max-height: min(86vh, 690px);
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
      .progress-wrap {
        width: 100%; overflow-x: auto;
        border: 1px solid #cbd5e1; border-radius: 8px; background: #ffffff;
      }
      table.progress-tbl {
        width: 100%; border-collapse: collapse; font-size: 10.5px;
      }
      table.progress-tbl th {
        background: #f1f5f9; color: #0f172a; font-weight: 800;
        padding: 5px 4px; border-bottom: 1px solid #cbd5e1;
        text-align: center; white-space: nowrap;
      }
      table.progress-tbl th:first-child { text-align: left; padding-left: 6px; }
      table.progress-tbl td {
        padding: 4px 3px; border-bottom: 1px solid #e2e8f0;
        text-align: center; vertical-align: middle;
      }
      table.progress-tbl td:first-child { text-align: left; padding-left: 6px; white-space: nowrap; }
      table.progress-tbl tr:last-child td { border-bottom: 0; }
      table.progress-tbl tr.row-active td { background: #f0f9ff; }
      .cls-jump-btn {
        border: 0; background: transparent; color: #0369a1; padding: 0;
        font-size: 11px; font-weight: 800; cursor: pointer; text-align: left;
        text-decoration: underline;
      }
      .cls-jump-btn:hover { color: #0c4a6e; }
      .cell-pill {
        display: inline-block; padding: 1px 5px; border-radius: 4px;
        font-size: 9.5px; font-weight: 800; white-space: nowrap;
      }
      .cp-ok { background: #047857; color: #ffffff; }
      .cp-part { background: #b45309; color: #ffffff; }
      .cp-sky { background: #0369a1; color: #ffffff; }
      .cp-err { background: #be123c; color: #ffffff; }
      .cp-empty { background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1; }
      .crawl-bar-track {
        width: 100%; height: 7px; border-radius: 999px;
        background: #e2e8f0; overflow: hidden; margin-top: 5px;
      }
      .crawl-bar-fill {
        height: 100%; background: #047857; transition: width 0.25s ease;
      }
      .hidden-input { display: none; }
    `;

    if (!uiState.open) {
      const liveCmp = uiState.liveRosterComparison;
      const activeCrawl = uiState.crawlState && uiState.crawlState.active ? uiState.crawlState : null;
      let fabChangeBadge = "";
      if (activeCrawl) {
        const doneN = Math.min(activeCrawl.queue.length, (activeCrawl.currentIndex || 0) + 1);
        fabChangeBadge = `<span class="badge b-warn">🤖 ${doneN}/${activeCrawl.queue.length} Taranıyor…</span>`;
      } else if (liveCmp && liveCmp.diff && liveCmp.diff.hadPrevious) {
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
             <div style="font-size:11px;font-weight:800;margin-bottom:4px">Sayfada Gösterilecek / Aktarılacak Not Alanları:</div>
             <div style="display:flex;flex-wrap:wrap;gap:5px">
               ${loadedSlotKeys
                 .map((k) => {
                   const def = Core.resolveSlotDef(k);
                   const pkt = uiState.scorePacketsBySlot[k];
                   const checked = effectiveSelectedSlots.includes(k);
                   return `<label style="display:inline-flex;align-items:center;gap:4px;padding:3px 6px;border-radius:6px;border:1px solid ${checked ? "#0369a1" : "#94a3b8"};background:${checked ? "#e0f2fe" : "#ffffff"};color:#0f172a;font-size:11px;font-weight:800;cursor:pointer">
                     <input type="checkbox" data-ho-slot-toggle="${k}" ${checked ? "checked" : ""} />
                     <span>${escapeHtml(def.label)} (${pkt.studentCount || (pkt.rows || []).length} öğr.)</span>
                   </label>`;
                 })
                 .join("")}
             </div>
           </div>`
        : "";

    const activeClassSummary = (() => {
      if (!Core.summarizePacketClasses || loadedSlotKeys.length === 0) return null;
      const allRowsCombined = [];
      const matchingSlotLabels = [];
      for (const sk of loadedSlotKeys) {
        const pkt = uiState.scorePacketsBySlot[sk];
        if (!pkt || !Array.isArray(pkt.rows)) continue;
        allRowsCombined.push(...pkt.rows);
        const sSlot = Core.summarizePacketClasses(pkt, info.classMeta.canonicalKey);
        if (sSlot && sSlot.hasClassLabels && !sSlot.classMismatch && sSlot.activeClassRowCount > 0) {
          matchingSlotLabels.push(Core.resolveSlotDef(sk).label);
        }
      }
      const combined = Core.summarizePacketClasses(
        { rows: allRowsCombined },
        info.classMeta.canonicalKey
      );
      return Object.assign({}, combined, { matchingSlotLabels });
    })();
    const packetClassesShortText =
      activeClassSummary && activeClassSummary.classes.length > 0
        ? activeClassSummary.classes.slice(0, 6).join(", ") +
          (activeClassSummary.classes.length > 6
            ? ` (+${activeClassSummary.classes.length - 6})`
            : "")
        : "";
    const isClassWithoutScores = Boolean(
      activeClassSummary && activeClassSummary.classMismatch
    );

    const scoresTabHtml = `
      ${
        loadedSlotKeys.length > 0
          ? `<div class="box ${isClassWithoutScores ? "" : activeCompat && activeCompat.hasWarning ? "warn" : "ok"}">
               <strong>Yüklü Notlar (${loadedSlotKeys.length} alan):</strong> ${escapeHtml(
                 activePkt && activePkt.examTitle ? activePkt.examTitle : "Sınav"
               )}
               <div style="margin-top:4px;display:flex;flex-wrap:wrap;gap:4px">
                 ${
                   activeClassSummary && activeClassSummary.hasClassLabels
                     ? isClassWithoutScores
                       ? `<span class="badge b-sky">ℹ ${escapeHtml(info.classMeta.shortClassName)} için not bulunmamaktadır</span>`
                       : `<span class="badge b-ok">✓ ${escapeHtml(info.classMeta.shortClassName)}: ${activeClassSummary.activeClassRowCount} öğrenci notu hazır</span>`
                     : ""
                 }
               </div>
               ${
                 packetClassesShortText
                   ? `<div style="margin-top:4px;font-size:11px"><strong>Notu Yüklü Sınıflar:</strong> ${escapeHtml(packetClassesShortText)}</div>`
                   : ""
               }
               ${
                 isClassWithoutScores
                   ? `<div style="margin-top:4px;font-size:11px;color:#334155"><strong>${escapeHtml(info.classMeta.shortClassName)}</strong> sınıfı için henüz Hızlı Oku'dan aktarılmış bir not bulunmuyor. Bu sınıfın notlarını Hızlı Oku'dan eklentiye aktardığınızda burada otomatik olarak görünecektir.</div>`
                   : ""
               }
               ${activeCompat && activeCompat.warning ? `<div style="margin-top:4px;font-size:11px">${escapeHtml(activeCompat.warning)}</div>` : ""}
             </div>`
          : `<div class="box">
               Henüz not yüklenmedi. Hızlı Oku üzerinden <strong>"1. Eklentiye Aktar"</strong> düğmesine basın veya indirdiğiniz not dosyasını aşağıdan yükleyin.
             </div>`
      }
      <label class="field">
        <span>Not Sütunu Seçimi</span>
        <select id="ho-slot-select">${slotOptionsHtml}</select>
      </label>
      ${loadedChipsHtml}
      ${
        activeSlot && activeSlot.editableCount === 0
          ? `<div class="box warn">
               <strong>"${escapeHtml(activeSlot.label)}" not girişi şu an kapalı!</strong>
               Yine de <strong>"Satır Altında Göster"</strong> ile tüm puanları her öğrencinin altında inceleyebilirsiniz. Girişi açmak için üstten onay kutusunu işaretleyip Listele'ye basın.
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
        <button type="button" class="btn" id="ho-upload-json-btn">📂 Not Dosyası Yükle</button>
        <button type="button" class="btn" id="ho-clear-marks-btn">✕ Önizleme Temizle</button>
      </div>
      ${
        loadedSlotKeys.length > 0
          ? uiState.confirmClearScores
            ? `<div class="box warn">
                 <div>Eklentideki yüklü tüm not paketleri temizlenecek (e-Okul veya Hızlı Oku verileri etkilenmez). Onaylıyor musunuz?</div>
                 <div class="row-btns" style="margin-top:6px">
                   <button type="button" class="btn btn-danger" id="ho-confirm-clear-scores-btn">Evet, Yüklü Notları Temizle</button>
                   <button type="button" class="btn" id="ho-cancel-clear-scores-btn">Vazgeç</button>
                 </div>
               </div>`
            : `<div class="row-btns">
                 <button type="button" class="btn" id="ho-ask-clear-scores-btn">Yüklü Notları Temizle</button>
               </div>`
          : ""
      }
      <input type="file" id="ho-score-file" accept=".json,application/json" class="hidden-input" />
      ${
        uiState.lastPreviewResult && uiState.lastPreviewResult.ok
          ? `<div class="box ${uiState.lastPreviewResult.diffScoreStudents > 0 ? "err" : uiState.lastPreviewResult.emptyScoreStudents > 0 ? "warn" : "ok"}">
               <strong>Satır Altı Önizleme ${s.autoPreviewScores ? "(Otomatik Aktif)" : "Eklendi"} ✓</strong> (${escapeHtml(uiState.lastPreviewResult.selectedSlotLabels.join(", "))})<br/>
               Aktarıma Hazır: <strong>${uiState.lastPreviewResult.readyToTransferStudents ?? uiState.lastPreviewResult.matchedStudents}</strong>${uiState.lastPreviewResult.emptyScoreStudents > 0 ? ` · ⚠ Notu Boş: <strong>${uiState.lastPreviewResult.emptyScoreStudents}</strong>` : ""}${uiState.lastPreviewResult.sameScoreStudents > 0 ? ` · ✓ Aynı: <strong>${uiState.lastPreviewResult.sameScoreStudents}</strong>` : ""}${uiState.lastPreviewResult.diffScoreStudents > 0 ? ` · 🔴 Farklı (Korundu): <strong>${uiState.lastPreviewResult.diffScoreStudents}</strong>` : ""} · 🟠 G: <strong>${uiState.lastPreviewResult.absentStudents}</strong>${uiState.lastPreviewResult.skipped6000PlusStudents > 0 ? ` · 6000+ Muaf: <strong>${uiState.lastPreviewResult.skipped6000PlusStudents}</strong>` : ""} · Uyuşmazlık: <strong>${uiState.lastPreviewResult.mismatchStudents}</strong>
               ${uiState.lastPreviewResult.isReadOnlyMode ? "<br/><em>Not girişi kapalı olduğu için yalnızca önizleme gösterildi (mevcut notlarla kıyaslandı).</em>" : "<br/><em>Otomatik aktarım yapılmaz — boş notlar açık sarı-turuncu, farklı notlar kırmızı, G sınav kutuları turuncu vurgulanır; aynı notlar yalnızca puan sütununda '✓ Aynı' görünür.</em>"}
             </div>`
          : ""
      }
      ${
        uiState.lastFillResult
          ? uiState.lastFillResult.ok
            ? `<div class="box ${(uiState.lastFillResult.totalMismatch || uiState.lastFillResult.mismatchCount || 0) > 0 ? "err" : (uiState.lastFillResult.totalSkippedDiff || uiState.lastFillResult.skippedDiffCount || 0) > 0 ? "warn" : "ok"}">
                 <strong>Aktarım Özeti:</strong><br/>
                 Doldurulan: <strong>${uiState.lastFillResult.totalFilled ?? uiState.lastFillResult.filledCount ?? 0}</strong> ·
                 G: <strong>${uiState.lastFillResult.totalAbsent ?? uiState.lastFillResult.absentCount ?? 0}</strong> ·
                 ✓ Aynı: <strong>${uiState.lastFillResult.totalAlreadySame ?? uiState.lastFillResult.alreadySameCount ?? 0}</strong> ·
                 ⚠ Farklı Korunan: <strong>${uiState.lastFillResult.totalSkippedDiff ?? uiState.lastFillResult.skippedDiffCount ?? 0}</strong>${(uiState.lastFillResult.totalSkipped6000Plus || uiState.lastFillResult.skipped6000PlusCount || 0) > 0 ? ` · 6000+ Muaf: <strong>${uiState.lastFillResult.totalSkipped6000Plus ?? uiState.lastFillResult.skipped6000PlusCount}</strong>` : ""} ·
                 Uyuşmazlık: <strong>${uiState.lastFillResult.totalMismatch ?? uiState.lastFillResult.mismatchCount ?? 0}</strong>
                 <div style="margin-top:4px;font-weight:800">Son kontrol sonrası e-Okul'daki <u>Kaydet</u> düğmesine manuel basın.</div>
               </div>`
            : `<div class="box ${uiState.lastFillResult.noScoresForClass ? "" : "err"}">${escapeHtml(uiState.lastFillResult.error || "İşlem tamamlanamadı.")}</div>`
          : ""
      }
    `;

    const oyssInfo = Core.detectOyssPageSkeleton
      ? Core.detectOyssPageSkeleton(document)
      : { isOyssPage: false, questionColumnCount: 0, questionHeaders: [], editableInputCount: 0, studentRowEstimate: 0 };

    const oyssTabHtml = `
      <div class="box ${oyssInfo.isOyssPage ? "ok" : ""}">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:5px">
          <strong>📋 OYSS Not Aktar (Soru Bazlı Not Girişi)</strong>
          <span class="badge b-sky">Hazırlık Aşaması</span>
        </div>
        <div style="font-size:11px;margin-top:4px;line-height:1.45">
          <strong>Ortak Yazılı Sınav Sistemi (OYSS)</strong>, standart toplam puan girişinden farklı olarak her öğrencinin <strong>her bir sorudan aldığı puanın (S1, S2, S3, …)</strong> ayrı kutulara girildiği merkezi sınav sistemidir. Farklı branşların soru yapılarına göre ayrı veri sözleşmesiyle yapılandırılacaktır.
        </div>
      </div>
      <div class="box">
        <strong>🔍 Açık Sayfa OYSS Algılama Durumu:</strong>
        <div style="margin-top:4px;display:flex;flex-wrap:wrap;gap:4px">
          <span class="badge ${oyssInfo.isOyssPage ? "b-ok" : "b-soft"}">${oyssInfo.isOyssPage ? "✓ OYSS Sayfası Algılandı" : "ℹ Standart e-Okul Sayfası"}</span>
          ${oyssInfo.questionColumnCount > 0 ? `<span class="badge b-sky">${oyssInfo.questionColumnCount} Soru Sütunu</span>` : ""}
          ${oyssInfo.editableInputCount > 0 ? `<span class="badge b-ok">${oyssInfo.editableInputCount} Açık Giriş Kutusu</span>` : ""}
        </div>
        <div style="font-size:10.5px;color:#334155;margin-top:4px">
          ${
            oyssInfo.isOyssPage
              ? `Tespit edilen soru başlıkları: ${escapeHtml((oyssInfo.questionHeaders || []).slice(0, 12).join(", ") || "İnceleniyor")}`
              : "e-Okul içinde OYSS (Ortak Sınav / Soru Bazlı Not Girişi) ekranını açtığınızda bu sekme soru sütunlarını tanıyacak ve sonraki güncellemede soru bazlı aktarım aktif edilecektir."
          }
        </div>
      </div>
      <div class="box ok">
        <strong>📌 Planlanan OYSS Akışı:</strong>
        <ol class="guide-list">
          <li>Hızlı Oku'dan öğrenci × soru bazlı (<code>S1..Sn</code>) puan matrisi aktarımı</li>
          <li>Okul numarası öncelikli satır eşleştirmesi ve mevcut dolu soru kutularında <code>✓ Aynı</code> / <code>⚠ Farklı</code> koruması</li>
          <li>Farklı branşlara ve merkezi sınav soru şablonlarına göre yalnızca önizleme + manuel onaylı aktarım</li>
        </ol>
      </div>
    `;

    const lastR = uiState.lastRosterResult;
    const liveCmp = uiState.liveRosterComparison;
    const currentClassKey = liveCmp ? liveCmp.classKey : "";
    const savedClassRec = currentClassKey ? uiState.pulledMap[currentClassKey] || null : null;

    const buildMergeApprovalHtml = (classKey, rawCandidates) => {
      const dismissed = (uiState.dismissedMergeIdsByClass && uiState.dismissedMergeIdsByClass[classKey]) || [];
      const visible = (Array.isArray(rawCandidates) ? rawCandidates : []).filter(
        (c) => c && c.candidateId && !dismissed.includes(c.candidateId)
      );
      if (visible.length === 0) return "";
      const rowsHtml = visible
        .map(
          (c) => `
          <div style="background:#ffffff;border:1px solid #38bdf8;border-radius:6px;padding:6px 7px;margin-top:5px">
            <div style="font-size:11px;font-weight:700;color:#0f172a;line-height:1.35">
              <span style="color:#9f1239">Eski: ${escapeHtml(c.oldStudentNumber)} · ${escapeHtml(c.oldFullName)}</span>
              <span> → </span>
              <span style="color:#065f46">Güncel: ${escapeHtml(c.incomingStudentNumber)} · ${escapeHtml(c.incomingFullName)}</span>
            </div>
            <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:5px;margin-top:4px">
              <span class="badge b-sky">${escapeHtml(c.reasonLabel)} (%${c.similarityPercent})</span>
              <div style="display:flex;gap:4px">
                <button type="button" class="btn btn-primary" data-ho-merge-approve="${escapeHtml(c.candidateId)}" data-ho-merge-cls="${escapeHtml(classKey)}" style="flex:0 0 auto;padding:3px 8px;font-size:10.5px">✓ Birleştir</button>
                <button type="button" class="btn" data-ho-merge-dismiss="${escapeHtml(c.candidateId)}" data-ho-merge-cls="${escapeHtml(classKey)}" style="flex:0 0 auto;padding:3px 7px;font-size:10.5px">✕ Farklı</button>
              </div>
            </div>
          </div>`
        )
        .join("");
      return `
        <div style="margin-top:6px;padding:7px 8px;border-radius:7px;background:#f0f9ff;border:2px solid #0284c7;color:#0f172a">
          <div style="font-size:11.5px;font-weight:800;color:#0c4a6e">🔎 Olası Aynı Öğrenci Tespit Edildi — Birleştirme Onayı (${visible.length})</div>
          <div style="font-size:10.5px;color:#334155;margin-top:2px">İsim/soyad/numara benzerliği nedeniyle aynı öğrenci olabilir. Onaylarsanız eklenti listesi ve yüklü notlar anında güncel e-Okul verisiyle birleştirilir.</div>
          ${rowsHtml}
        </div>
      `;
    };

    const topMergeHtml =
      !uiState.helpOpen && liveCmp && liveCmp.ok && liveCmp.diff
        ? buildMergeApprovalHtml(liveCmp.classKey, liveCmp.diff.potentialMergeCandidates)
        : "";
    const siteSyncReminderHtml =
      !uiState.helpOpen && uiState.pendingSiteSyncReminder
        ? `<div class="box" style="margin-top:6px;border-color:#0284c7;background:#f0f9ff;color:#0f172a">
             <div style="font-size:11px;font-weight:700;color:#0c4a6e">ℹ Hızlı Oku Listesi Güncelleme Hatırlatması</div>
             <div style="font-size:10.5px;margin-top:2px">${escapeHtml(uiState.pendingSiteSyncReminder)}</div>
           </div>`
        : "";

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
            ${topMergeHtml}
            <div class="row-btns" style="margin-top:6px">
              <button type="button" class="btn btn-sky" id="ho-top-mark-diff-btn" style="padding:4px 8px;font-size:11px">👁 Sayfada İşaretle</button>
              <button type="button" class="btn btn-primary" id="ho-top-sync-pull-btn" style="padding:4px 8px;font-size:11px">⬇ Yeniden Çek</button>
            </div>
          </div>
          ${siteSyncReminderHtml}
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
          ${siteSyncReminderHtml}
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
          ${siteSyncReminderHtml}
        `;
      } else {
        topRosterAlertHtml = `
          <div class="box" id="ho-top-roster-alert">
            <strong>📅 Bu sınıf henüz tarihli çekilmedi:</strong> ${escapeHtml(liveCmp.extracted.className)} (${info.studentRowCount} öğr.). <em>👥 Liste Çek</em> sekmesinden çekim alabilir veya <em>⚙️ Ayarlar</em>'dan otomatik çekimi açabilirsiniz.
          </div>
          ${siteSyncReminderHtml}
        `;
      }
    }

    const activeDiffForRosterTab =
      (lastR && lastR.ok && lastR.diff) || (liveCmp && liveCmp.ok && liveCmp.diff) || null;
    const activeDateForRosterTab =
      (lastR && lastR.ok && lastR.record && lastR.record.extractedDateTimeTr) ||
      (savedClassRec && (savedClassRec.extractedDateTimeTr || savedClassRec.extractedDateTr)) ||
      "";

    const realClasses =
      info.realClasses && info.realClasses.length > 0
        ? info.realClasses
        : Core.getRealClassOptions(document);
    const availableLessons =
      info.availableLessons && info.availableLessons.length > 0
        ? info.availableLessons
        : Core.getRealLessonOptions(document);
    const crawl = uiState.crawlState || null;
    const isCrawlActive = Boolean(crawl && crawl.active);
    const crawlTotal = crawl && Array.isArray(crawl.queue) ? crawl.queue.length : 0;
    const crawlDone = crawl ? (crawl.completedCount || 0) + (crawl.skippedCount || 0) + (crawl.errorCount || 0) : 0;
    const crawlCurItem =
      isCrawlActive && crawl.queue[crawl.currentIndex] ? crawl.queue[crawl.currentIndex] : null;
    const crawlPct = crawlTotal > 0 ? Math.min(100, Math.round((crawlDone / crawlTotal) * 100)) : 0;

    const activeCrawlBannerHtml = isCrawlActive
      ? `<div class="box warn" id="ho-crawl-live-banner">
           <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px">
             <strong>🤖 Otomatik Sınıf Taraması: ${Math.min(crawlTotal, crawlDone + 1)} / ${crawlTotal}</strong>
             <button type="button" class="btn btn-danger" id="ho-stop-crawl-top-btn" style="flex:0 0 auto;padding:3px 9px;font-size:10.5px">⏹ Durdur</button>
           </div>
           <div style="font-size:11px;margin-top:3px">
             Şu an: <strong>${escapeHtml((crawlCurItem && crawlCurItem.shortClassName) || "…")}</strong> ·
             Ana Branş: <strong>${escapeHtml(crawl.preferredLessonName || "İlk Ders")}</strong>
           </div>
           ${crawl.phaseDetail ? `<div style="font-size:10.5px;margin-top:2px;font-weight:700">${escapeHtml(crawl.phaseDetail)}</div>` : ""}
           <div class="crawl-bar-track"><div class="crawl-bar-fill" style="width:${crawlPct}%"></div></div>
         </div>`
      : "";

    const lessonSelectOptionsHtml = availableLessons.length > 0
      ? availableLessons
          .map((l) => {
            const selected =
              Core.pickMainLessonOption([l], uiState.preferredCrawlLesson) &&
              l.label === uiState.preferredCrawlLesson;
            return `<option value="${escapeHtml(l.label)}" ${selected ? "selected" : ""}>${escapeHtml(l.label)}</option>`;
          })
          .join("")
      : `<option value="${escapeHtml(uiState.preferredCrawlLesson || "")}">${escapeHtml(uiState.preferredCrawlLesson || "İlk geçerli ders otomatik seçilir")}</option>`;

    const progressMatrix = Core.buildClassProgressMatrixRows({
      knownClasses: realClasses,
      pulledMap: uiState.pulledMap,
      progressMap: uiState.progressMap,
      crawlState: uiState.crawlState,
      activeClassKey: info.classMeta.canonicalKey,
      exclude6000Plus: s.exclude6000Plus,
    });

    function renderSlotStatusPill(groupObj) {
      if (!groupObj || groupObj.status === "empty") {
        return `<span class="cell-pill cp-empty" title="${escapeHtml((groupObj && groupObj.detailText) || "Henüz giriş yok")}">—</span>`;
      }
      const cls = groupObj.status === "complete" ? "cp-ok" : "cp-part";
      return `<span class="cell-pill ${cls}" title="${escapeHtml(groupObj.detailText)}">${escapeHtml(groupObj.compactLabel)}</span>`;
    }

    function renderRosterStatusPill(row) {
      let cls = "cp-empty";
      if (row.rosterStatus === "updated") cls = "cp-ok";
      else if (row.rosterStatus === "changed") cls = "cp-part";
      else if (row.rosterStatus === "crawling") cls = "cp-sky";
      else if (row.rosterStatus === "error") cls = "cp-err";
      else if (row.rosterStatus === "skipped") cls = "cp-part";
      return `<span class="cell-pill ${cls}" title="${escapeHtml(row.rosterDetail)}">${escapeHtml(row.rosterLabel)}</span>`;
    }

    const progressTabHtml = `
      <div class="box ok">
        <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:4px">
          <strong>📊 Sınıf Listesi &amp; Not Girişi Durum Tablosu</strong>
          <span class="badge b-sky">${progressMatrix.summary.pulledClasses}/${progressMatrix.summary.totalClasses} Liste ✓</span>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:5px">
          <span class="badge ${progressMatrix.summary.yazili1Done > 0 ? "b-ok" : "b-soft"}">1. Yazılı: ${progressMatrix.summary.yazili1Done}/${progressMatrix.summary.totalClasses}</span>
          <span class="badge ${progressMatrix.summary.yazili2Done > 0 ? "b-ok" : "b-soft"}">2. Yazılı: ${progressMatrix.summary.yazili2Done}/${progressMatrix.summary.totalClasses}</span>
          <span class="badge ${progressMatrix.summary.etkinlikDone > 0 ? "b-ok" : "b-soft"}">Etkinlik: ${progressMatrix.summary.etkinlikDone}/${progressMatrix.summary.totalClasses}</span>
          <span class="badge ${progressMatrix.summary.projeDone > 0 ? "b-ok" : "b-soft"}">Proje: ${progressMatrix.summary.projeDone}/${progressMatrix.summary.totalClasses}</span>
        </div>
      </div>
      ${
        progressMatrix.rows.length > 0
          ? `<div class="progress-wrap">
               <table class="progress-tbl" aria-label="Sınıf ve Not Girişi Durum Tablosu">
                 <thead>
                   <tr>
                     <th>Sınıf</th>
                     <th>Liste</th>
                     <th title="1. Yazılı Sınav">1.Y</th>
                     <th title="2. Yazılı Sınav">2.Y</th>
                     <th title="Ders Etkinliklerine Katılım (Sınıf Etkinliği)">Etk.</th>
                     <th title="Proje">Prj.</th>
                   </tr>
                 </thead>
                 <tbody>
                   ${progressMatrix.rows
                     .map((row) => {
                       const clsTitle = [
                         row.className,
                         row.studentCount ? `${row.studentCount} öğrenci` : "",
                         row.lessonName || "",
                         row.extractedDateTimeTr ? `Son kontrol: ${row.extractedDateTimeTr}` : "",
                       ]
                         .filter(Boolean)
                         .join(" · ");
                       return `<tr class="${row.isCurrentPage ? "row-active" : ""}">
                         <td title="${escapeHtml(clsTitle)}">
                           ${
                             row.optionValue && !isCrawlActive
                               ? `<button type="button" class="cls-jump-btn" data-ho-jump-class="${escapeHtml(row.optionValue)}">${escapeHtml(row.className)}</button>`
                               : `<strong>${escapeHtml(row.className)}</strong>`
                           }${row.studentCount ? `<div style="font-size:9px;color:#475569">${row.studentCount} öğr.</div>` : ""}
                         </td>
                         <td>${renderRosterStatusPill(row)}</td>
                         <td>${renderSlotStatusPill(row.yazili1)}</td>
                         <td>${renderSlotStatusPill(row.yazili2)}</td>
                         <td>${renderSlotStatusPill(row.etkinlik)}</td>
                         <td>${renderSlotStatusPill(row.proje)}</td>
                       </tr>`;
                     })
                     .join("")}
                 </tbody>
               </table>
             </div>`
          : `<div class="box">Henüz listelenmiş sınıf yok. <em>🤖 Tüm Sınıfları Otomatik Tara</em> ile tüm şubelerinizi tek seferde tarayabilirsiniz.</div>`
      }
      <div style="font-size:10.5px;color:#334155;line-height:1.38">
        <strong>İşaretler:</strong> <span class="cell-pill cp-ok">✓</span> Tamamlandı/Güncel · <span class="cell-pill cp-part">◐</span> Kısmi Giriş / Değişiklik · <span class="cell-pill cp-empty">—</span> Giriş Yok · Sınıf adına tıklayarak o şubeye geçebilirsiniz.
      </div>
      <div class="row-btns">
        ${
          isCrawlActive
            ? `<button type="button" class="btn btn-danger" id="ho-progress-stop-crawl-btn">⏹ Otomatik Taramayı Durdur</button>`
            : `<button type="button" class="btn btn-primary" id="ho-progress-start-crawl-btn" ${realClasses.length === 0 ? "disabled" : ""}>🤖 Tüm Sınıfları Otomatik Tara (${realClasses.length})</button>`
        }
        <button type="button" class="btn btn-sky" id="ho-progress-refresh-btn">↻ Bu Sınıfı Yenile</button>
      </div>
      ${
        stagedList.length > 0
          ? `<div class="row-btns">
               <button type="button" class="btn btn-primary" id="ho-progress-push-roster-btn">Hızlı Oku'ya Direkt Aktar (${stagedList.length} Sınıf)</button>
               <button type="button" class="btn" id="ho-progress-dl-roster-btn">💾 Sınıf Listesini İndir</button>
             </div>`
          : ""
      }
    `;

    const rosterTabHtml = `
      <div class="meta-bar" style="justify-content:space-between;align-items:center">
        <span class="badge ${s.autoPullRoster ? "b-ok" : "b-soft"}">🤖 Otomatik Liste Çekimi: ${s.autoPullRoster ? "Açık" : "Kapalı"}</span>
        <button type="button" class="btn" id="ho-roster-goto-settings-btn" style="flex:0 0 auto;padding:3px 7px;font-size:10.5px">⚙️ Ayarlar</button>
      </div>
      <div class="box ok">
        <strong>🤖 Tüm Sınıfları Otomatik Gezerek Liste Çek (${realClasses.length} Sınıf):</strong>
        <div style="font-size:11px;margin-top:3px">
          Sınıf/şube listesindeki tüm sınıfları tek tek gezer, her sınıfta yalnızca <strong>ana branşı</strong> seçip <em>Listele</em> yapar, öğrenci listesini kayıpsız çeker ve mevcut not durumlarını <strong>📊 Durum</strong> tablosunda onaylar. (Hiçbir not değiştirilmez / Kaydet'e basılmaz.)
        </div>
        <label class="field" style="margin-top:6px">
          <span>Ana Branş / Ders (Sınıf listesi için tek ders yeterlidir)</span>
          <select id="ho-crawl-lesson-select" ${isCrawlActive ? "disabled" : ""}>${lessonSelectOptionsHtml}</select>
        </label>
        <div class="row-btns" style="margin-top:7px">
          ${
            isCrawlActive
              ? `<button type="button" class="btn btn-danger" id="ho-stop-crawl-btn">⏹ Taramayı Durdur (${crawlDone}/${crawlTotal})</button>`
              : `<button type="button" class="btn btn-primary" id="ho-start-crawl-btn" ${realClasses.length === 0 ? "disabled" : ""}>🤖 Tüm Sınıfları Otomatik Gez &amp; Çek (${realClasses.length} Sınıf)</button>`
          }
          <button type="button" class="btn btn-sky" id="ho-open-progress-tab-btn" style="flex:0 1 auto">📊 Durum (${progressMatrix.summary.pulledClasses}/${progressMatrix.summary.totalClasses})</button>
        </div>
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
        activeDiffForRosterTab && activeDiffForRosterTab.potentialMergeCandidates && activeDiffForRosterTab.potentialMergeCandidates.length > 0
          ? buildMergeApprovalHtml(
              (liveCmp && liveCmp.classKey) ||
                (lastR && lastR.record && lastR.record.classKey) ||
                currentClassKey,
              activeDiffForRosterTab.potentialMergeCandidates
            )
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
                 <button type="button" class="btn" id="ho-dl-roster-btn">💾 Sınıf Listesini İndir</button>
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
          <li><strong>📝 Not Aktar:</strong> Hızlı Oku'dan <em>"1. Eklentiye Aktar"</em> deyin veya not dosyasını yükleyin. Farklı sınıflar aynı sütunda birleştirilir (önceki sınıflar silinmez). <em>Otomatik Önizleme</em> yalnızca satır altında gösterir, asla otomatik yazmaz: e-Okul'da zaten aynı not varsa <code>✓ Aynı</code>, farklı not varsa <code>⚠ Farklı</code> uyarısı gösterilir ve mevcut not korunur.</li>
          <li><strong>📋 OYSS Not Aktar:</strong> Ortak Yazılı Sınav Sistemi için her sorunun puanının (<code>S1..Sn</code>) ayrı girileceği soru bazlı aktarım sekmesi (hazırlık aşamasında).</li>
          <li><strong>👥 Liste Çek:</strong> Tek sınıfta anlık çekim yapabilir veya <em>🤖 Tüm Sınıfları Otomatik Gez &amp; Çek</em> ile tüm şubelerinizin listesini ana branş üzerinden kendiliğinden gezdirip kayıpsız toplayabilirsiniz. Silme asla yapılmaz; <em>Hızlı Oku'ya Direkt Aktar</em> veya <em>Sınıf Listesini İndir</em> ile aktarın.</li>
          <li><strong>📊 Durum:</strong> e-Okul şablonuna uygun tabloda (<code>Sınıf · Liste · 1.Y · 2.Y · Etkinlik · Proje</code>) hangi sınıfların listesinin güncellendiğini ve hangi notların girildiğini tek bakışta takip edebilirsiniz.</li>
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
                 <button type="button" class="tab ${uiState.tab === "oyss" ? "active" : ""}" data-tab="oyss"><span>📋</span><span>OYSS Not Aktar</span></button>
                 <button type="button" class="tab ${uiState.tab === "roster" ? "active" : ""}" data-tab="roster"><span>👥</span><span>Liste Çek</span></button>
                 <button type="button" class="tab ${uiState.tab === "progress" ? "active" : ""}" data-tab="progress"><span>📊</span><span>Durum</span></button>
                 <button type="button" class="tab ${uiState.tab === "settings" ? "active" : ""}" data-tab="settings"><span>⚙️</span><span>Ayarlar</span></button>
               </div>`
        }
        <div class="body">
          ${
            uiState.helpOpen
              ? helpOverlayHtml
              : `${activeCrawlBannerHtml}${topRosterAlertHtml}
                 <div class="meta-bar">
                   <span class="badge b-sky">${escapeHtml(info.classMeta.shortClassName || "Şube")}</span>
                   ${info.lessonName ? `<span class="badge b-soft">${escapeHtml(info.lessonName.slice(0, 26))}</span>` : ""}
                   <span class="badge b-ok">${escapeHtml(RUNTIME_LABEL)}</span>
                 </div>
                 ${uiState.notice ? `<div class="box ${uiState.noticeTone === "err" ? "err" : uiState.noticeTone === "warn" ? "warn" : uiState.noticeTone === "info" ? "" : "ok"}">${escapeHtml(uiState.notice)}</div>` : ""}
                 ${uiState.tab === "scores" ? scoresTabHtml : uiState.tab === "oyss" ? oyssTabHtml : uiState.tab === "roster" ? rosterTabHtml : uiState.tab === "progress" ? progressTabHtml : settingsTabHtml}`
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
      if (uiState.lastFillResult && uiState.lastFillResult.ok) {
        const okSlots = (uiState.lastFillResult.slotResults || [])
          .filter((sr) => sr && sr.result && sr.result.ok)
          .map((sr) => sr.slotKey);
        void syncCurrentClassGradeProgress(okSlots).then(() => renderDock());
      } else {
        renderDock();
      }
    });
    bind("ho-crawl-lesson-select", "change", (e) => {
      uiState.preferredCrawlLesson = e.target.value;
    });
    bind("ho-start-crawl-btn", "click", async () => {
      const res = await startMultiClassAutoCrawl(uiState.preferredCrawlLesson);
      if (!res.ok) {
        uiState.notice = res.error;
        uiState.noticeTone = "err";
        renderDock();
      }
    });
    bind("ho-stop-crawl-btn", "click", () => {
      void stopMultiClassAutoCrawl();
    });
    bind("ho-stop-crawl-top-btn", "click", () => {
      void stopMultiClassAutoCrawl();
    });
    bind("ho-progress-start-crawl-btn", "click", async () => {
      const res = await startMultiClassAutoCrawl(uiState.preferredCrawlLesson);
      if (!res.ok) {
        uiState.notice = res.error;
        uiState.noticeTone = "err";
        renderDock();
      }
    });
    bind("ho-progress-stop-crawl-btn", "click", () => {
      void stopMultiClassAutoCrawl();
    });
    bind("ho-open-progress-tab-btn", "click", () => {
      uiState.tab = "progress";
      uiState.notice = "";
      renderDock();
    });
    bind("ho-progress-refresh-btn", "click", async () => {
      const res = await syncCurrentClassGradeProgress([]);
      uiState.notice =
        res && res.ok
          ? `${res.className} not giriş durumu tablodan güncellendi (${res.updatedDateTimeTr}).`
          : (res && res.error) || "Bu sınıfın not durumu okunamadı.";
      uiState.noticeTone = res && res.ok ? "ok" : "err";
      renderDock();
    });
    bind("ho-progress-push-roster-btn", "click", async () => {
      const payload = Core.createRosterBundlePayload(
        Object.values(uiState.pulledMap || {}),
        "push"
      );
      await storageSet({ hoPendingRosterPush: payload });
      uiState.notice = `${payload.classes.length} sınıfın öğrenci listesi açık Hızlı Oku sekmesine iletildi! Hızlı Oku → 4. e-Okul Aktarım sekmesinden onaylayabilirsiniz.`;
      uiState.noticeTone = "ok";
      renderDock();
    });
    bind("ho-progress-dl-roster-btn", "click", () => {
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
      uiState.notice = `${classes.length} sınıfın öğrenci listesi bilgisayarınıza indirildi.`;
      uiState.noticeTone = "ok";
      renderDock();
    });
    shadow.querySelectorAll("[data-ho-jump-class]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const val = btn.getAttribute("data-ho-jump-class");
        const classSel = document.getElementById("ddlSinifiSubesi");
        if (val && classSel) {
          dispatchSelectChange(classSel, val);
        }
      });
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
    bind("ho-ask-clear-scores-btn", "click", () => {
      uiState.confirmClearScores = true;
      renderDock();
    });
    bind("ho-cancel-clear-scores-btn", "click", () => {
      uiState.confirmClearScores = false;
      renderDock();
    });
    bind("ho-confirm-clear-scores-btn", "click", async () => {
      uiState.scorePacketsBySlot = {};
      uiState.scorePacket = null;
      uiState.selectedPreviewSlots = [];
      uiState.lastPreviewResult = null;
      uiState.lastFillResult = null;
      uiState.confirmClearScores = false;
      Core.clearInlinePreviewRows(document);
      Core.clearPageHighlights(document);
      await storageSet({ hoScorePacket: null, hoScorePacketsBySlot: {} });
      uiState.notice = "Eklentideki yüklü not paketleri temizlendi.";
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
        "Açık Hızlı Oku sekmesinden notlar isteniyor… (Hızlı Oku'da '4. e-Okul Aktarım' sekmesi açıksa birkaç saniye içinde otomatik güncellenir.)";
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
          const loadedKeys = Array.isArray(result.loadedSlotKeys) && result.loadedSlotKeys.length > 0
            ? result.loadedSlotKeys
            : [targetKey];
          const slotNamesText = loadedKeys.map((sk) => Core.resolveSlotDef(sk).label).join(", ");
          const countText = result.isMultiSlotBundle
            ? `${loadedKeys.length} alan (${slotNamesText}) · ${result.totalLoadedRows || result.packet.studentCount} kayıt`
            : `${slotNamesText} (${result.packet.studentCount} öğr.)`;
          uiState.notice = result.compatibility.hasWarning
            ? `${countText} yüklendi. ${result.compatibility.warning}`
            : `${countText} tek seferde yüklendi ✓.`;
          uiState.noticeTone = result.compatibility.hasWarning ? "warn" : "ok";
        } catch (err) {
          uiState.notice = `Not dosyası okunamadı. Lütfen Hızlı Oku'dan indirdiğiniz geçerli not dosyasını seçin.`;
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
    shadow.querySelectorAll("[data-ho-merge-approve]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const cid = btn.getAttribute("data-ho-merge-approve") || "";
        const ck = btn.getAttribute("data-ho-merge-cls") || "";
        const pool = [
          ...((uiState.liveRosterComparison &&
            uiState.liveRosterComparison.diff &&
            uiState.liveRosterComparison.diff.potentialMergeCandidates) ||
            []),
          ...((uiState.lastRosterResult &&
            uiState.lastRosterResult.diff &&
            uiState.lastRosterResult.diff.potentialMergeCandidates) ||
            []),
        ];
        const cand = pool.find((c) => c && c.candidateId === cid);
        if (!cand) return;
        await approveRosterMergeInExtension(ck, cand);
      });
    });
    shadow.querySelectorAll("[data-ho-merge-dismiss]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const cid = btn.getAttribute("data-ho-merge-dismiss") || "";
        const ck = btn.getAttribute("data-ho-merge-cls") || "";
        if (!ck || !cid) return;
        const prev = uiState.dismissedMergeIdsByClass[ck] || [];
        if (!prev.includes(cid)) {
          uiState.dismissedMergeIdsByClass[ck] = [...prev, cid];
        }
        renderDock();
      });
    });
    bind("ho-push-roster-btn", "click", async () => {
      const payload = Core.createRosterBundlePayload(
        Object.values(uiState.pulledMap || {}),
        "push"
      );
      await storageSet({ hoPendingRosterPush: payload });
      uiState.pendingSiteSyncReminder = "";
      uiState.notice = `${payload.classes.length} sınıfın öğrenci listesi açık Hızlı Oku sekmesine iletildi! Hızlı Oku → 4. e-Okul Aktarım sekmesinden onaylayabilirsiniz.`;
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
      uiState.pendingSiteSyncReminder = "";
      uiState.notice = `${classes.length} sınıfın öğrenci listesi bilgisayarınıza indirildi.`;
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
      uiState.progressMap = {};
      uiState.crawlState = null;
      uiState.lastRosterResult = null;
      uiState.confirmClearCache = false;
      await storageSet({
        hoPulledRostersByClass: {},
        hoClassProgressByClass: {},
        hoAutoCrawlState: null,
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
      if (changes.hoClassProgressByClass) {
        uiState.progressMap = changes.hoClassProgressByClass.newValue || {};
        renderDock();
      }
      if (changes.hoAutoCrawlState) {
        uiState.crawlState = changes.hoAutoCrawlState.newValue || null;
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
