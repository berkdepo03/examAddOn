/*
 * Hızlı Oku ↔ e-Okul Çekirdek Motoru (shared-eokul-core.js) — examAddOn v1.7.2
 * Depo: https://github.com/berkdepo03/examAddOn
 *
 * - Versiyonlu JSON Veri Sözleşmesi (Score Packet v1.0.0–v1.1.0 & Roster Bundle v1.0.0–v1.1.0) ile
 *   ana site (Hızlı Oku) ve tarayıcı eklentisi (examAddOn) arasındaki uyumluluğu denetler.
 * - Gerçek e-Okul IOK10007.aspx (İlköğretim) ve OOK (Ortaöğretim) not girişi DOM yapısı ile uyumludur.
 * - #dgListem içindeki iç içe <table> hücrelerini (1.Sınav / 2.Sınav) güvenli şekilde ayrıştırır.
 * - 6000 ve üzeri okul numaralı öğrencilerde varsayılan olarak not ve performans girişi yapmaz (isteğe bağlı açılabilir).
 * - Öğrenci listesi güncellemede ASLA silme yapmaz; yeni listede eksik olan öğrencileri koruyup açıklama notu ekler.
 * - Not girişinde ASLA otomatik "Kaydet" butonuna basmaz; öğretmen son kontrolü yapıp kendisi kaydeder.
 */
(function initHizliOkuEokulCore(root) {
  "use strict";

  const EXTENSION_NAME = "examAddOn";
  const EXTENSION_VERSION = "1.7.3";
  const STUDENT_NUMBER_6000_THRESHOLD = 6000;
  const REPOSITORY_URL = "https://github.com/berkdepo03/examAddOn";
  const BRIDGE_CHANNEL = "HIZLI_OKU_EOKUL_BRIDGE_V1";
  const BRIDGE_PROTOCOL_VERSION = "1.1.0";

  const DEFAULT_USER_SETTINGS = Object.freeze({
    autoPullRoster: true,
    autoPreviewScores: true,
    verifyName: true,
    skipAlreadyFilled: true,
    exclude6000Plus: true,
    allowAbsentG: true,
  });

  function normalizeUserSettings(raw) {
    const src = raw && typeof raw === "object" ? raw : {};
    return {
      autoPullRoster:
        typeof src.autoPullRoster === "boolean"
          ? src.autoPullRoster
          : DEFAULT_USER_SETTINGS.autoPullRoster,
      autoPreviewScores:
        typeof src.autoPreviewScores === "boolean"
          ? src.autoPreviewScores
          : DEFAULT_USER_SETTINGS.autoPreviewScores,
      verifyName:
        typeof src.verifyName === "boolean"
          ? src.verifyName
          : DEFAULT_USER_SETTINGS.verifyName,
      skipAlreadyFilled:
        typeof src.skipAlreadyFilled === "boolean"
          ? src.skipAlreadyFilled
          : DEFAULT_USER_SETTINGS.skipAlreadyFilled,
      exclude6000Plus:
        typeof src.exclude6000Plus === "boolean"
          ? src.exclude6000Plus
          : DEFAULT_USER_SETTINGS.exclude6000Plus,
      allowAbsentG:
        typeof src.allowAbsentG === "boolean"
          ? src.allowAbsentG
          : DEFAULT_USER_SETTINGS.allowAbsentG,
    };
  }

  const SCORE_PACKET_CONTRACT = Object.freeze({
    format: "hizli-oku.eokul.score-packet",
    supportedMajor: 1,
    minVersion: "1.0.0",
    maxKnownVersion: "1.1.0",
  });

  const ROSTER_BUNDLE_CONTRACT = Object.freeze({
    format: "hizli-oku.eokul.roster-bundle",
    classRecordFormat: "hizli-oku.eokul.roster-class",
    currentVersion: "1.1.0",
    major: 1,
    legacyAliases: Object.freeze([
      "hizli-oku-eokul-roster-bundle-v1",
      "hizli-oku-eokul-roster-v1",
    ]),
  });

  const SLOT_DEFINITIONS = [
    {
      key: "yazili_1",
      label: "1. Sınav",
      checkboxId: "chkS1",
      headerHints: ["1.sınav", "1. sınav", "1.yazılı", "1. yazılı"],
      idHints: ["txty1", "txts1", "lbly1", "lbls1"],
    },
    {
      key: "yazili_2",
      label: "2. Sınav",
      checkboxId: "chkS2",
      headerHints: ["2.sınav", "2. sınav", "2.yazılı", "2. yazılı"],
      idHints: ["txty2", "txts2", "lbly2", "lbls2"],
    },
    {
      key: "yazili_3",
      label: "3. Sınav",
      checkboxId: "chkS3",
      headerHints: ["3.sınav", "3. sınav", "3.yazılı", "3. yazılı"],
      idHints: ["txty3", "txts3", "lbly3", "lbls3"],
    },
    {
      key: "proje_1",
      aliases: ["proje"],
      label: "1. Proje",
      checkboxId: "chkPRJ1",
      headerHints: ["1.proje", "1. proje"],
      idHints: ["txtprj1", "lblprj1"],
    },
    {
      key: "proje_2",
      label: "2. Proje",
      checkboxId: "chkPRJ2",
      headerHints: ["2.proje", "2. proje"],
      idHints: ["txtprj2", "lblprj2"],
    },
    {
      key: "perf_1",
      label: "1. Ders Et.Kat.",
      checkboxId: "chkPRF1",
      headerHints: ["1.ders et", "1. ders et", "1.perf", "1. perf"],
      idHints: ["txtprf1", "lblprf1"],
    },
    {
      key: "perf_2",
      label: "2. Ders Et.Kat.",
      checkboxId: "chkPRF2",
      headerHints: ["2.ders et", "2. ders et", "2.perf", "2. perf"],
      idHints: ["txtprf2", "lblprf2"],
    },
    {
      key: "perf_3",
      label: "3. Ders Et.Kat.",
      checkboxId: "chkPRF3",
      headerHints: ["3.ders et", "3. ders et", "3.perf", "3. perf"],
      idHints: ["txtprf3", "lblprf3"],
    },
  ];

  // =========================================================================
  // 1. VERSİYONLU JSON VERİ SÖZLEŞMESİ VE UYUMLULUK MOTORU
  // =========================================================================

  function parseSemVer(raw) {
    if (typeof raw !== "string" && typeof raw !== "number") return null;
    const clean = String(raw).trim().replace(/^v/i, "");
    const m = clean.match(/^(\d+)\.(\d+)(?:\.(\d+))?(?:[-+][0-9A-Za-z.-]+)?$/);
    if (!m) return null;
    const major = Number(m[1]);
    const minor = Number(m[2]);
    const patch = m[3] !== undefined ? Number(m[3]) : 0;
    if (!Number.isFinite(major) || !Number.isFinite(minor) || !Number.isFinite(patch)) {
      return null;
    }
    return {
      raw: String(raw).trim(),
      major,
      minor,
      patch,
      canonical: `${major}.${minor}.${patch}`,
    };
  }

  function compareSemVer(a, b) {
    const va = typeof a === "string" ? parseSemVer(a) : a;
    const vb = typeof b === "string" ? parseSemVer(b) : b;
    if (!va || !vb) return 0;
    if (va.major !== vb.major) return va.major > vb.major ? 1 : -1;
    if (va.minor !== vb.minor) return va.minor > vb.minor ? 1 : -1;
    if (va.patch !== vb.patch) return va.patch > vb.patch ? 1 : -1;
    return 0;
  }

  function resolveSlotDef(slotKey) {
    const clean = String(slotKey || "yazili_1").trim().toLowerCase();
    return (
      SLOT_DEFINITIONS.find(
        (d) =>
          d.key === clean ||
          (Array.isArray(d.aliases) && d.aliases.includes(clean))
      ) || SLOT_DEFINITIONS[0]
    );
  }

  function normalizeNo(raw) {
    const s = String(raw == null ? "" : raw)
      .trim()
      .replace(/[^\dA-Za-z]/g, "");
    if (!s) return "";
    if (/^\d+$/.test(s)) return s.replace(/^0+/, "") || "0";
    return s.toUpperCase();
  }

  function isStudentNumber6000Plus(rawNo) {
    const norm = normalizeNo(rawNo);
    if (!norm || !/^\d+$/.test(norm)) return false;
    const n = Number(norm);
    return Number.isFinite(n) && n >= STUDENT_NUMBER_6000_THRESHOLD;
  }

  /**
   * Score Packet Major v1 (v1.0.0 – v1.x) ayrıştırıcı adaptörü.
   * İleride v2.0.0 kırıcı şema değişikliği yapıldığında buraya `parseScorePacketMajorV2`
   * eklenerek çoklu sürüm desteği sıfır karmaşa ile yönetilir.
   */
  function parseScorePacketMajorV1(rawObj, parsedVer, compatibilityStatus, warningMessage, options) {
    if (!Array.isArray(rawObj.rows)) {
      return {
        ok: false,
        compatibilityStatus: "invalid_structure",
        detectedVersion: parsedVer.canonical,
        error: `JSON v${parsedVer.canonical} puan paketinde 'rows' öğrenci dizisi bulunamadı.`,
      };
    }

    const fallbackSlot = (options && options.fallbackSlot) || "yazili_1";
    const resolvedSlot = resolveSlotDef(rawObj.targetSlot || fallbackSlot).key;
    const normalizedRows = [];

    for (const row of rawObj.rows) {
      if (!row || typeof row !== "object") continue;
      const schoolNumber = normalizeNo(
        row.schoolNumber ?? row.studentNumber ?? row.no ?? ""
      );
      const fullName = String(row.fullName ?? row.name ?? "")
        .replace(/\s+/g, " ")
        .trim();
      const rawScore =
        row.rawScore === null || row.rawScore === undefined || row.rawScore === ""
          ? null
          : Number.isFinite(Number(row.rawScore))
            ? Number(row.rawScore)
            : null;
      const bonusDelta = Number.isFinite(Number(row.bonusDelta))
        ? Number(row.bonusDelta)
        : 0;

      let score = null;
      if (row.score !== null && row.score !== undefined && row.score !== "") {
        if (String(row.score).trim().toUpperCase() === "G") {
          score = "G";
        } else if (Number.isFinite(Number(row.score))) {
          score = Number(row.score);
        }
      }

      const rawStatus = String(row.status || "").trim().toUpperCase();
      const status =
        rawStatus ||
        (score === "G"
          ? "ABSENT_G"
          : !schoolNumber
            ? "MISSING_NO"
            : score !== null
              ? "SCORED"
              : "SKIP");

      normalizedRows.push({
        schoolNumber,
        fullName,
        className: String(row.className || "").trim(),
        ...(row.gradeLevel ? { gradeLevel: String(row.gradeLevel).trim() } : {}),
        ...(row.branchName ? { branchName: String(row.branchName).trim() } : {}),
        ...(row.examTitle ? { examTitle: String(row.examTitle).trim() } : {}),
        ...(row.targetSlot ? { targetSlot: String(row.targetSlot).trim() } : {}),
        rawScore,
        bonusDelta,
        score: status === "ABSENT_G" ? null : score,
        status,
        sourceNote: String(row.sourceNote || "").trim(),
      });
    }

    const producerRaw =
      rawObj.producer && typeof rawObj.producer === "object"
        ? rawObj.producer
        : null;
    const producer = {
      name: String(
        (producerRaw && producerRaw.name) || rawObj.source || "Hızlı Oku"
      ).trim(),
      appVersion: String((producerRaw && producerRaw.appVersion) || "").trim(),
      channel: String(
        (producerRaw && producerRaw.channel) ||
          (rawObj.format ? "json-file" : "legacy-v1.0")
      ).trim(),
    };

    const compatibility = {
      status: compatibilityStatus,
      isCompatible: true,
      hasWarning: Boolean(warningMessage),
      warning: warningMessage || "",
      detectedFormat: String(rawObj.format || SCORE_PACKET_CONTRACT.format),
      detectedVersion: parsedVer.canonical,
      detectedMajor: parsedVer.major,
      parserAdapter: "score-packet-v1",
      extensionVersion: EXTENSION_VERSION,
      supportedRange: `${SCORE_PACKET_CONTRACT.minVersion} – ${SCORE_PACKET_CONTRACT.maxKnownVersion} (v${SCORE_PACKET_CONTRACT.supportedMajor}.x)`,
    };

    const packet = {
      format: SCORE_PACKET_CONTRACT.format,
      schemaVersion: parsedVer.canonical,
      contractMajor: parsedVer.major,
      producer,
      bridgeProtocolVersion: String(
        rawObj.bridgeProtocolVersion || BRIDGE_PROTOCOL_VERSION
      ),
      createdAt: String(rawObj.createdAt || ""),
      source: String(rawObj.source || producer.name || "Hızlı Oku"),
      examTitle: String(rawObj.examTitle || "Sınav"),
      gradeLevel: String(rawObj.gradeLevel || ""),
      branchName: String(rawObj.branchName || ""),
      scopeLabel: String(rawObj.scopeLabel || ""),
      targetSlot: resolvedSlot,
      bonusApplied: Boolean(rawObj.bonusApplied),
      bonusPoints: Number.isFinite(Number(rawObj.bonusPoints))
        ? Number(rawObj.bonusPoints)
        : 0,
      roundingRule: String(rawObj.roundingRule || "round"),
      absentMode: String(rawObj.absentMode || "G"),
      mergeMakeup: rawObj.mergeMakeup !== false,
      studentCount: normalizedRows.length,
      rows: normalizedRows,
      _contractCheck: compatibility,
    };

    return {
      ok: true,
      packet,
      compatibility,
    };
  }

  const SCORE_PACKET_PARSERS_BY_MAJOR = {
    1: parseScorePacketMajorV1,
  };

  /**
   * Ana siteden (Hızlı Oku) gelen Puan Paketi JSON'unu `format` ve `schemaVersion`
   * alanlarına göre doğrular ve ilgili sürüm adaptörüne yönlendirir.
   * Kırıcı (Major) uyumsuzlukta sessizce devam etmez; iki tarafın versiyonunu açıkça raporlar.
   */
  function parseScorePacketByVersion(rawInput, options) {
    let rawObj = rawInput;
    if (typeof rawInput === "string") {
      try {
        rawObj = JSON.parse(rawInput);
      } catch (err) {
        return {
          ok: false,
          compatibilityStatus: "invalid_json",
          error: `JSON sözdizimi hatası: ${err && err.message ? err.message : String(err)}`,
        };
      }
    }

    if (!rawObj || typeof rawObj !== "object" || Array.isArray(rawObj)) {
      return {
        ok: false,
        compatibilityStatus: "invalid_structure",
        error: "Geçerli bir JSON nesnesi bulunamadı.",
      };
    }

    const declaredFormat = typeof rawObj.format === "string" ? rawObj.format.trim() : "";
    const declaredSchemaRaw =
      typeof rawObj.schemaVersion === "string"
        ? rawObj.schemaVersion.trim()
        : typeof rawObj.jsonVersion === "string"
          ? rawObj.jsonVersion.trim()
          : "";

    // Yanlış dosya türü tespiti (ör. Öğrenci Listesi JSON'unu Puan Yükleme alanına yükleme)
    const looksLikeRoster =
      declaredFormat === ROSTER_BUNDLE_CONTRACT.format ||
      declaredFormat === ROSTER_BUNDLE_CONTRACT.classRecordFormat ||
      ROSTER_BUNDLE_CONTRACT.legacyAliases.includes(declaredSchemaRaw) ||
      (Array.isArray(rawObj.classes) && !Array.isArray(rawObj.rows));

    if (looksLikeRoster) {
      return {
        ok: false,
        compatibilityStatus: "wrong_format",
        detectedFormat: declaredFormat || ROSTER_BUNDLE_CONTRACT.format,
        detectedVersion: declaredSchemaRaw || "bilinmiyor",
        error:
          "Yanlış dosya türü: Bu dosya bir 'Öğrenci Listesi Paketi' (hizli-oku.eokul.roster-bundle). Puan aktarımı için Hızlı Oku'dan indirilen 'Puan Paketi' JSON dosyasını (hizli-oku.eokul.score-packet) yükleyin.",
      };
    }

    if (declaredFormat && declaredFormat !== SCORE_PACKET_CONTRACT.format) {
      return {
        ok: false,
        compatibilityStatus: "wrong_format",
        detectedFormat: declaredFormat,
        detectedVersion: declaredSchemaRaw || "bilinmiyor",
        error: `Tanınmayan JSON formatı: "${declaredFormat}". Beklenen format: "${SCORE_PACKET_CONTRACT.format}".`,
      };
    }

    if (!declaredSchemaRaw) {
      return {
        ok: false,
        compatibilityStatus: "missing_version",
        error: `JSON dosyasında 'schemaVersion' alanı bulunamadı. examAddOn v${EXTENSION_VERSION} yalnızca versiyonlu Hızlı Oku Puan Paketlerini (v${SCORE_PACKET_CONTRACT.minVersion} – v${SCORE_PACKET_CONTRACT.maxKnownVersion}) kabul eder.`,
      };
    }

    const parsedVer = parseSemVer(declaredSchemaRaw);
    if (!parsedVer) {
      return {
        ok: false,
        compatibilityStatus: "invalid_version",
        detectedVersion: declaredSchemaRaw,
        error: `Geçersiz 'schemaVersion' değeri: "${declaredSchemaRaw}". SemVer (ör. 1.1.0) bekleniyordu.`,
      };
    }

    const parserFn = SCORE_PACKET_PARSERS_BY_MAJOR[parsedVer.major];
    if (!parserFn) {
      const isTooNew = parsedVer.major > SCORE_PACKET_CONTRACT.supportedMajor;
      return {
        ok: false,
        compatibilityStatus: isTooNew
          ? "incompatible_major_too_new"
          : "incompatible_major_too_old",
        detectedFormat: declaredFormat || SCORE_PACKET_CONTRACT.format,
        detectedVersion: parsedVer.canonical,
        supportedRange: `v${SCORE_PACKET_CONTRACT.minVersion} – v${SCORE_PACKET_CONTRACT.maxKnownVersion} (v${SCORE_PACKET_CONTRACT.supportedMajor}.x)`,
        error: isTooNew
          ? `Uyumsuz JSON Format Versiyonu: Gelen puan paketi v${parsedVer.canonical} (Ana Sürüm v${parsedVer.major}), ancak kurulu examAddOn v${EXTENSION_VERSION} eklentisi yalnızca v${SCORE_PACKET_CONTRACT.supportedMajor}.x (${SCORE_PACKET_CONTRACT.minVersion} – ${SCORE_PACKET_CONTRACT.maxKnownVersion}) destekler. Lütfen examAddOn eklentisini GitHub deposundan güncelleyin.`
          : `Desteklenmeyen Eski JSON Versiyonu: Gelen puan paketi v${parsedVer.canonical}. Lütfen Hızlı Oku'dan güncel formatta (v${SCORE_PACKET_CONTRACT.maxKnownVersion}) yeniden dışa aktarın.`,
      };
    }

    let compatibilityStatus = "compatible";
    let warningMessage = "";

    const cmpMax = compareSemVer(parsedVer, SCORE_PACKET_CONTRACT.maxKnownVersion);
    const cmpMin = compareSemVer(parsedVer, SCORE_PACKET_CONTRACT.minVersion);

    if (cmpMax > 0) {
      compatibilityStatus = "compatible_newer_minor";
      warningMessage = `Sürüm Uyarısı: Gelen puan paketi daha yeni bir küçük sürüm (JSON v${parsedVer.canonical}; kurulu examAddOn v${EXTENSION_VERSION} en fazla v${SCORE_PACKET_CONTRACT.maxKnownVersion} tanır). Ana sürüm (v${parsedVer.major}) uyumlu olduğu için temel alanlar okundu; yeni özellikler için examAddOn eklentisini güncellemeniz önerilir.`;
    } else if (cmpMin < 0) {
      compatibilityStatus = "compatible_legacy";
      warningMessage = `Eski alt sürüm uyarısı: JSON v${parsedVer.canonical} uyumluluk katmanıyla okundu.`;
    } else if (!declaredFormat || parsedVer.canonical === "1.0.0") {
      compatibilityStatus = "compatible_legacy";
      warningMessage = `Eski uyumlu Puan JSON sürümü algılandı (v${parsedVer.canonical}). v1.0 uyumluluk katmanı ile okundu.`;
    }

    return parserFn(rawObj, parsedVer, compatibilityStatus, warningMessage, options);
  }

  /**
   * Tek sütunlu Puan Paketi (`v1.0.0`/`v1.1.0`) VEYA Hızlı Oku `v2.22.14+` tarafından
   * üretilen Çoklu Sütun / Çoklu Sınav Birleşik Puan Paketini (`packetsBySlot` veya satır
   * bazlı `targetSlot` içeren) tek adımda doğrular ve sütunlara ayırır.
   */
  function parseScoreBundleOrPacketByVersion(rawInput, options) {
    let rawObj = rawInput;
    if (typeof rawInput === "string") {
      try {
        rawObj = JSON.parse(rawInput);
      } catch (err) {
        return {
          ok: false,
          compatibilityStatus: "invalid_json",
          error: `JSON sözdizimi hatası: ${err && err.message ? err.message : String(err)}`,
        };
      }
    }

    const baseParsed = parseScorePacketByVersion(rawObj, options);
    if (!baseParsed.ok) return baseParsed;

    const packetsBySlot = {};
    const slotKeys = [];
    const fallbackSlotKey = resolveSlotDef(
      (options && options.fallbackSlot) || baseParsed.packet.targetSlot || "yazili_1"
    ).key;

    if (
      rawObj &&
      typeof rawObj === "object" &&
      rawObj.packetsBySlot &&
      typeof rawObj.packetsBySlot === "object" &&
      !Array.isArray(rawObj.packetsBySlot)
    ) {
      for (const [rawSlotKey, rawSlotPkt] of Object.entries(rawObj.packetsBySlot)) {
        if (!rawSlotPkt || typeof rawSlotPkt !== "object") continue;
        const sk = resolveSlotDef(rawSlotPkt.targetSlot || rawSlotKey || fallbackSlotKey).key;
        const subParsed = parseScorePacketByVersion(rawSlotPkt, { fallbackSlot: sk });
        if (subParsed.ok && subParsed.packet && subParsed.packet.rows.length > 0) {
          const normalizedSub = Object.assign({}, subParsed.packet, { targetSlot: sk });
          packetsBySlot[sk] = packetsBySlot[sk]
            ? mergeScorePacketsByClass(packetsBySlot[sk], normalizedSub)
            : normalizedSub;
          if (!slotKeys.includes(sk)) slotKeys.push(sk);
        }
      }
    }

    // `packetsBySlot` yoksa ama satırlarda birden fazla farklı `targetSlot` varsa satırları otomatik sütunlara ayır
    if (slotKeys.length === 0) {
      const rowSlots = new Set(
        (baseParsed.packet.rows || [])
          .map((r) => (r && r.targetSlot ? resolveSlotDef(r.targetSlot).key : ""))
          .filter(Boolean)
      );
      if (rowSlots.size > 1) {
        const grouped = new Map();
        for (const r of baseParsed.packet.rows || []) {
          const sk = r && r.targetSlot ? resolveSlotDef(r.targetSlot).key : fallbackSlotKey;
          if (!grouped.has(sk)) grouped.set(sk, []);
          grouped.get(sk).push(r);
        }
        for (const [sk, rList] of grouped.entries()) {
          packetsBySlot[sk] = Object.assign({}, baseParsed.packet, {
            targetSlot: sk,
            studentCount: rList.length,
            rows: rList,
          });
          slotKeys.push(sk);
        }
      } else {
        const singleSk = rowSlots.size === 1 ? Array.from(rowSlots)[0] : fallbackSlotKey;
        packetsBySlot[singleSk] = Object.assign({}, baseParsed.packet, { targetSlot: singleSk });
        slotKeys.push(singleSk);
      }
    }

    const totalStudentCount = slotKeys.reduce(
      (sum, sk) => sum + ((packetsBySlot[sk] && packetsBySlot[sk].studentCount) || 0),
      0
    );
    const uniqueClassSet = new Set();
    for (const sk of slotKeys) {
      for (const r of (packetsBySlot[sk] && packetsBySlot[sk].rows) || []) {
        if (r && r.className) uniqueClassSet.add(r.className);
      }
    }

    return {
      ok: true,
      isMultiSlotBundle: slotKeys.length > 1,
      slotKeys,
      packetsBySlot,
      packet: packetsBySlot[slotKeys[0]] || baseParsed.packet,
      totalStudentCount,
      totalClassCount: uniqueClassSet.size,
      includedTemplates: Array.isArray(rawObj && rawObj.includedTemplates)
        ? rawObj.includedTemplates
        : [],
      compatibility: baseParsed.compatibility,
    };
  }

  /**
   * Eklentiden Hızlı Oku'ya aktarılacak veya JSON olarak indirilecek Kayıpsız Öğrenci
   * Listesi Paketini standart versiyonlu sözleşme zarfıyla oluşturur.
   */
  function createRosterBundlePayload(classesList, mode) {
    const now = new Date();
    const list = Array.isArray(classesList) ? classesList : [];
    const payload = {
      format: ROSTER_BUNDLE_CONTRACT.format,
      schemaVersion: ROSTER_BUNDLE_CONTRACT.currentVersion,
      contractMajor: ROSTER_BUNDLE_CONTRACT.major,
      producer: {
        name: EXTENSION_NAME,
        extensionVersion: EXTENSION_VERSION,
      },
      bridgeProtocolVersion: BRIDGE_PROTOCOL_VERSION,
      nonDestructivePolicy: "NEVER_DELETE_MISSING_STUDENTS",
      exportedAt: now.toISOString(),
      exportedDateTr: formatDateTr(now),
      exportedTimeTr: formatTimeTr(now),
      exportedDateTimeTr: formatDateTimeTr(now),
      classCount: list.length,
      classes: list,
    };
    if (mode === "push") {
      payload.pushedAt = now.toISOString();
    }
    return payload;
  }

  function getContractManifest() {
    return {
      extensionName: EXTENSION_NAME,
      extensionVersion: EXTENSION_VERSION,
      repositoryUrl: REPOSITORY_URL,
      bridgeChannel: BRIDGE_CHANNEL,
      bridgeProtocolVersion: BRIDGE_PROTOCOL_VERSION,
      scorePacket: {
        format: SCORE_PACKET_CONTRACT.format,
        supportedMajor: SCORE_PACKET_CONTRACT.supportedMajor,
        minVersion: SCORE_PACKET_CONTRACT.minVersion,
        maxKnownVersion: SCORE_PACKET_CONTRACT.maxKnownVersion,
      },
      rosterBundle: {
        format: ROSTER_BUNDLE_CONTRACT.format,
        classRecordFormat: ROSTER_BUNDLE_CONTRACT.classRecordFormat,
        version: ROSTER_BUNDLE_CONTRACT.currentVersion,
        major: ROSTER_BUNDLE_CONTRACT.major,
      },
    };
  }

  // =========================================================================
  // 2. METİN, İSİM, SINIF VE DOM AYRIŞTIRMA YARDIMCILARI
  // =========================================================================

  function normalizeTrText(raw) {
    return String(raw == null ? "" : raw)
      .normalize("NFC")
      .toLocaleLowerCase("tr-TR")
      .replace(/[^a-zçğıöşü0-9\s]/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function asciiFoldTr(raw) {
    return normalizeTrText(raw)
      .replace(/ç/g, "c")
      .replace(/ğ/g, "g")
      .replace(/ı/g, "i")
      .replace(/i̇/g, "i")
      .replace(/ö/g, "o")
      .replace(/ş/g, "s")
      .replace(/ü/g, "u");
  }

  const UNREADABLE_OR_PLACEHOLDER_IDENTITY_RE =
    /^(\[?\s*(okunaks[ıi]z|okunamad[ıi]|okunamad[ıi]\s*\/\s*anla[şs][ıi]lamad[ıi]|anla[şs][ıi]lamad[ıi]|anla[şs][ıi]lmad[ıi]|tespit\s*edilemedi|bo[şs]|bo[şs]\s*b[ıi]rak[ıi]lm[ıi][şs]|belirsiz|bilinmiyor|yok|null|undefined|n\/a|isimsiz(?:\s+[öo][ğg]renci)?)\s*\]?|[-—–_?.…]+)$/i;

  const ILLEGIBLE_OR_PLACEHOLDER_INLINE_RE =
    /\[\s*(?:okunaks[ıi]z|okunamad[ıi]|anla[şs][ıi]lamad[ıi]|bo[şs]|bos|\?+)[^\]]*\]|\b(?:okunaks[ıi]z|okunamad[ıi]|anla[şs][ıi]lamad[ıi])\b/giu;

  function stripIdentityPlaceholders(raw) {
    const s = String(raw == null ? "" : raw)
      .normalize("NFC")
      .replace(ILLEGIBLE_OR_PLACEHOLDER_INLINE_RE, " ")
      .replace(/\s+/g, " ")
      .trim();
    const lowerTr = s.toLocaleLowerCase("tr-TR");
    if (!s || UNREADABLE_OR_PLACEHOLDER_IDENTITY_RE.test(lowerTr)) return "";
    return s;
  }

  function computeDamerauLevenshtein(a, b) {
    const la = a.length;
    const lb = b.length;
    if (la === 0) return lb;
    if (lb === 0) return la;
    const d = Array.from({ length: la + 1 }, () => new Array(lb + 1).fill(0));
    for (let i = 0; i <= la; i++) d[i][0] = i;
    for (let j = 0; j <= lb; j++) d[0][j] = j;
    for (let i = 1; i <= la; i++) {
      for (let j = 1; j <= lb; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        let val = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
          val = Math.min(val, d[i - 2][j - 2] + 1);
        }
        d[i][j] = val;
      }
    }
    return d[la][lb];
  }

  function computeStrSim(a, b) {
    if (!a || !b) return 0;
    if (a === b) return 1;
    const maxLen = Math.max(a.length, b.length);
    return maxLen > 0 ? Math.max(0, 1 - computeDamerauLevenshtein(a, b) / maxLen) : 0;
  }

  function computeTokenOrCompoundSim(tokA, tokB) {
    const baseSim = computeStrSim(tokA, tokB);
    if (baseSim >= 0.88) return baseSim;
    const shorter = tokA.length <= tokB.length ? tokA : tokB;
    const longer = tokA.length <= tokB.length ? tokB : tokA;
    if (shorter.length >= 3 && longer.length >= shorter.length + 2) {
      if (longer.startsWith(shorter) || longer.endsWith(shorter)) {
        return Math.max(baseSim, Math.min(0.9, 0.74 + shorter.length * 0.025));
      }
      if (shorter.length >= 4 && longer.includes(shorter)) {
        return Math.max(baseSim, 0.78);
      }
    }
    return baseSim;
  }

  function scoreDirectedTokenSetsSim(srcTokens, dstTokens) {
    if (!srcTokens.length || !dstTokens.length) return 0;
    let sumBest = 0;
    for (const sTok of srcTokens) {
      let best = 0;
      for (const dTok of dstTokens) {
        const sim = computeTokenOrCompoundSim(sTok, dTok);
        if (sim > best) best = sim;
      }
      sumBest += best;
    }
    const avgCov = sumBest / srcTokens.length;
    const bonus = dstTokens.length > 1 && srcTokens.length >= dstTokens.length ? 0.03 : 0;
    return Math.min(1, avgCov + bonus);
  }

  function scoreTokenSetsSim(tokensA, tokensB) {
    if (!tokensA.length || !tokensB.length) return 0;
    const tokenWise = Math.max(
      scoreDirectedTokenSetsSim(tokensA, tokensB),
      scoreDirectedTokenSetsSim(tokensB, tokensA) * 0.98
    );
    const joinedA = tokensA.join("");
    const joinedB = tokensB.join("");
    const joinedSim =
      joinedA.length >= 3 && joinedB.length >= 3
        ? computeStrSim(joinedA, joinedB) * 0.99
        : 0;
    return Math.max(tokenWise, joinedSim);
  }

  /**
   * Hızlı Oku Sonuç Analizi kimlik doğrulama kurallarıyla hizalı ad-soyad uyumluluk motoru.
   * ÖNEMLİ: Bu fonksiyon YALNIZCA okul numarası birebir eşleştikten sonra çağrılır!
   * - Bitişik yazılmış çift ön adları ("CAN MERT YILMAZ" <-> "CANMERT YILMAZ") %100 uyumlu kabul eder.
   * - Soyadı uyumu + ön ad benzerliği, ters ad-soyad sırası ve küçük el yazısı/OCR harf farklarını tolere eder.
   * - Okul numarası aynı olsa bile tamamen farklı bir kişiyi (farklı soyad + ilgisiz ön ad) güvenlik için engeller.
   */
  function evaluateNameMatchForSameNumber(pageName, packetName) {
    const cleanedPage = stripIdentityPlaceholders(pageName);
    const cleanedPkt = stripIdentityPlaceholders(packetName);

    const a = asciiFoldTr(cleanedPage);
    const b = asciiFoldTr(cleanedPkt);

    if (!a) {
      return {
        compatible: false,
        reason: "true_mismatch",
        similarityPercent: 0,
        fullJoinedSim: 0,
        nameQuality: 0,
        givenSim: 0,
        surnameSim: 0,
        bestTokenOrPrefixSim: 0,
        spacingOnlyDiff: false,
      };
    }

    // Okul numarası birebir tutuyorsa ve pakette okunabilir isim yoksa (boş / "İsimsiz Öğrenci" / "[okunaksız]")
    if (!b) {
      return {
        compatible: true,
        reason: "empty_packet_name",
        similarityPercent: 100,
        fullJoinedSim: 0,
        nameQuality: 0,
        givenSim: 0,
        surnameSim: 0,
        bestTokenOrPrefixSim: 0,
        spacingOnlyDiff: false,
      };
    }

    if (a === b) {
      return {
        compatible: true,
        reason: "exact",
        similarityPercent: 100,
        fullJoinedSim: 1,
        nameQuality: 1,
        givenSim: 1,
        surnameSim: 1,
        bestTokenOrPrefixSim: 1,
        spacingOnlyDiff: false,
      };
    }

    const compactA = a.replace(/\s+/g, "");
    const compactB = b.replace(/\s+/g, "");
    if (compactA && compactB && compactA === compactB) {
      return {
        compatible: true,
        reason: "glued_exact",
        similarityPercent: 100,
        fullJoinedSim: 1,
        nameQuality: 1,
        givenSim: 1,
        surnameSim: 1,
        bestTokenOrPrefixSim: 1,
        spacingOnlyDiff: true,
      };
    }

    const tokA = a.split(" ").filter((t) => t.length >= 2);
    const tokB = b.split(" ").filter((t) => t.length >= 2);
    const fullJoinedSim =
      compactA.length >= 3 && compactB.length >= 3
        ? computeStrSim(compactA, compactB)
        : 0;

    let bestTokenOrPrefixSim = 0;
    for (const ta of tokA) {
      for (const tb of tokB) {
        const sim = computeTokenOrCompoundSim(ta, tb);
        if (sim > bestTokenOrPrefixSim) bestTokenOrPrefixSim = sim;
      }
    }

    const hasBothNameParts = tokA.length >= 2 && tokB.length >= 2;
    let givenSim = 0;
    let surnameSim = 0;
    let nameQuality = fullJoinedSim * 0.96;

    if (hasBothNameParts) {
      const aGiven = tokA.slice(0, -1);
      const aSurname = tokA[tokA.length - 1];
      const bGiven = tokB.slice(0, -1);
      const bSurname = tokB[tokB.length - 1];

      const directGiven = scoreTokenSetsSim(aGiven, bGiven);
      const directSurname = computeStrSim(aSurname, bSurname);
      const directComp = directGiven * 0.52 + directSurname * 0.48;

      // Ad-soyad sırası ters yazılmış olabilir (ör. "YILMAZ CAN MERT")
      const revGiven = scoreTokenSetsSim(aGiven, tokB.slice(1));
      const revSurname = computeStrSim(aSurname, tokB[0]);
      const revComp = (revGiven * 0.52 + revSurname * 0.48) * 0.97;

      const usedGivenA = aGiven;
      const usedGivenB = directComp >= revComp ? bGiven : tokB.slice(1);
      if (directComp >= revComp) {
        givenSim = directGiven;
        surnameSim = directSurname;
        nameQuality = Math.max(nameQuality, directComp);
      } else {
        givenSim = revGiven;
        surnameSim = revSurname;
        nameQuality = Math.max(nameQuality, revComp);
      }

      let givenAnyTokenSim = 0;
      for (const ga of usedGivenA) {
        for (const gb of usedGivenB) {
          const sim = computeTokenOrCompoundSim(ga, gb);
          if (sim > givenAnyTokenSim) givenAnyTokenSim = sim;
        }
      }

      // Çift ön adlı öğrencinin kağıtta yalnızca iki ön adını yazıp soyadını bırakması
      const aGivenJoined = aGiven.join("");
      const bGivenJoined = bGiven.join("");
      let givenOnlySim = 0;
      if ((aGiven.length >= 2 || aGivenJoined.length >= 7) && compactB.length >= 5) {
        givenOnlySim = Math.max(
          givenOnlySim,
          computeStrSim(compactB, aGivenJoined),
          scoreDirectedTokenSetsSim(tokB, aGiven)
        );
      }
      if ((bGiven.length >= 2 || bGivenJoined.length >= 7) && compactA.length >= 5) {
        givenOnlySim = Math.max(
          givenOnlySim,
          computeStrSim(compactA, bGivenJoined),
          scoreDirectedTokenSetsSim(tokA, bGiven)
        );
      }

      const similarityPercent = Math.min(
        100,
        Math.round(Math.max(fullJoinedSim, nameQuality, givenOnlySim * 0.92) * 100)
      );

      if (fullJoinedSim >= 0.76) {
        return {
          compatible: true,
          reason: "high_similarity",
          similarityPercent,
          fullJoinedSim,
          nameQuality,
          givenSim,
          surnameSim,
          bestTokenOrPrefixSim,
          spacingOnlyDiff: false,
        };
      }
      if (givenSim >= 0.55 && surnameSim >= 0.55) {
        return {
          compatible: true,
          reason: "surname_and_given_match",
          similarityPercent,
          fullJoinedSim,
          nameQuality,
          givenSim,
          surnameSim,
          bestTokenOrPrefixSim,
          spacingOnlyDiff: false,
        };
      }
      if (
        surnameSim >= 0.72 &&
        (givenSim >= 0.35 || givenAnyTokenSim >= 0.62)
      ) {
        return {
          compatible: true,
          reason: "surname_and_given_match",
          similarityPercent,
          fullJoinedSim,
          nameQuality,
          givenSim,
          surnameSim,
          bestTokenOrPrefixSim,
          spacingOnlyDiff: false,
        };
      }
      if (givenSim >= 0.8 && surnameSim >= 0.4) {
        return {
          compatible: true,
          reason: "given_and_partial_surname",
          similarityPercent,
          fullJoinedSim,
          nameQuality,
          givenSim,
          surnameSim,
          bestTokenOrPrefixSim,
          spacingOnlyDiff: false,
        };
      }
      if (
        givenOnlySim >= 0.8 &&
        Math.min(compactA.length, compactB.length) >= 5
      ) {
        return {
          compatible: true,
          reason: "given_only_match",
          similarityPercent,
          fullJoinedSim,
          nameQuality,
          givenSim: Math.max(givenSim, givenOnlySim),
          surnameSim,
          bestTokenOrPrefixSim,
          spacingOnlyDiff: false,
        };
      }

      return {
        compatible: false,
        reason: "true_mismatch",
        similarityPercent,
        fullJoinedSim,
        nameQuality,
        givenSim,
        surnameSim,
        bestTokenOrPrefixSim,
        spacingOnlyDiff: false,
      };
    }

    // Tek kelimelik ad veya soyad durumu
    const singleScore = Math.max(fullJoinedSim, bestTokenOrPrefixSim);
    const compatible = fullJoinedSim >= 0.76 || bestTokenOrPrefixSim >= 0.72;
    return {
      compatible,
      reason: compatible ? "single_part_match" : "true_mismatch",
      similarityPercent: Math.min(100, Math.round(singleScore * 100)),
      fullJoinedSim,
      nameQuality: singleScore,
      givenSim: singleScore,
      surnameSim: singleScore,
      bestTokenOrPrefixSim,
      spacingOnlyDiff: false,
    };
  }

  function areNamesCompatible(nameA, nameB) {
    const a = asciiFoldTr(stripIdentityPlaceholders(nameA));
    const b = asciiFoldTr(stripIdentityPlaceholders(nameB));
    if (!a || !b) return false;
    return evaluateNameMatchForSameNumber(nameA, nameB).compatible;
  }

  function parseEokulClassLabel(rawLabel) {
    const clean = String(rawLabel || "")
      .replace(/\s+/g, " ")
      .trim();
    if (!clean) {
      return {
        rawLabel: "",
        gradeNumber: "",
        gradeLevel: "",
        sectionLetter: "",
        shortClassName: "",
        canonicalKey: "",
      };
    }
    const mFull = clean.match(
      /(\d{1,2})\s*\.?\s*(?:s[ıi]n[ıi]f)?\s*[/\-–]\s*([A-ZÇĞİÖŞÜa-zçğıöşü0-9]{1,4})/i
    );
    if (mFull) {
      const gradeNum = mFull[1];
      const sec = mFull[2].toLocaleUpperCase("tr-TR");
      return {
        rawLabel: clean,
        gradeNumber: gradeNum,
        gradeLevel: `${gradeNum}. Sınıf`,
        sectionLetter: sec,
        shortClassName: `${gradeNum}-${sec}`,
        canonicalKey: `${gradeNum}-${asciiFoldTr(sec)}`,
      };
    }
    const mShort = clean.match(/\b(\d{1,2})\s*([A-ZÇĞİÖŞÜ])\b/);
    if (mShort) {
      const gradeNum = mShort[1];
      const sec = mShort[2].toLocaleUpperCase("tr-TR");
      return {
        rawLabel: clean,
        gradeNumber: gradeNum,
        gradeLevel: `${gradeNum}. Sınıf`,
        sectionLetter: sec,
        shortClassName: `${gradeNum}-${sec}`,
        canonicalKey: `${gradeNum}-${asciiFoldTr(sec)}`,
      };
    }
    return {
      rawLabel: clean,
      gradeNumber: "",
      gradeLevel: "",
      sectionLetter: "",
      shortClassName: clean,
      canonicalKey: asciiFoldTr(clean).replace(/\s+/g, "-"),
    };
  }

  function formatDateTr(d) {
    const dt = d instanceof Date ? d : new Date();
    const dd = String(dt.getDate()).padStart(2, "0");
    const mm = String(dt.getMonth() + 1).padStart(2, "0");
    const yyyy = dt.getFullYear();
    return `${dd}.${mm}.${yyyy}`;
  }

  function formatTimeTr(d) {
    const dt = d instanceof Date ? d : new Date();
    const hh = String(dt.getHours()).padStart(2, "0");
    const mi = String(dt.getMinutes()).padStart(2, "0");
    return `${hh}:${mi}`;
  }

  function formatDateTimeTr(d) {
    const dt = d instanceof Date ? d : new Date();
    return `${formatDateTr(dt)} ${formatTimeTr(dt)}`;
  }

  function isHelperInjectedRow(trEl) {
    if (!trEl || trEl.tagName !== "TR") return true;
    return (
      trEl.getAttribute("data-ho-preview-subrow") === "1" ||
      trEl.getAttribute("data-ho-roster-missing-row") === "1"
    );
  }

  function getDirectTableRows(tableEl) {
    if (!tableEl) return [];
    const rows = [];
    const sections = Array.from(tableEl.children || []).filter((el) =>
      /^(THEAD|TBODY|TFOOT)$/i.test(el.tagName)
    );
    if (sections.length > 0) {
      for (const sec of sections) {
        for (const ch of Array.from(sec.children || [])) {
          if (ch.tagName === "TR" && !isHelperInjectedRow(ch)) {
            rows.push(ch);
          }
        }
      }
    } else {
      for (const ch of Array.from(tableEl.children || [])) {
        if (ch.tagName === "TR" && !isHelperInjectedRow(ch)) {
          rows.push(ch);
        }
      }
    }
    return rows;
  }

  function getDirectRowCells(trEl) {
    if (!trEl) return [];
    return Array.from(trEl.children || []).filter(
      (el) => el.tagName === "TD" || el.tagName === "TH"
    );
  }

  function findGradeTable(doc) {
    if (!doc) return null;
    const byId = doc.getElementById("dgListem");
    if (byId && byId.tagName === "TABLE") return byId;
    const candidates = Array.from(doc.querySelectorAll("table"));
    for (const tbl of candidates) {
      const rows = getDirectTableRows(tbl);
      if (rows.length < 2) continue;
      const headText = getDirectRowCells(rows[0])
        .map((c) => normalizeTrText(c.textContent))
        .join(" | ");
      if (
        (headText.includes("okul no") || headText.includes("öğrenci no")) &&
        (headText.includes("adı soyadı") || headText.includes("ad soyad"))
      ) {
        return tbl;
      }
    }
    return null;
  }

  function getSelectedOptionText(doc, selectorId) {
    const sel = doc && doc.getElementById(selectorId);
    if (!sel || sel.tagName !== "SELECT") return "";
    const opt = sel.options && sel.options[sel.selectedIndex];
    return opt ? String(opt.textContent || "").replace(/\s+/g, " ").trim() : "";
  }

  function inspectHeaderColumns(headerRow) {
    const cells = getDirectRowCells(headerRow);
    const colIndexBySlot = {};
    let noColIdx = 0;
    let nameColIdx = 1;
    const headerLabels = [];

    cells.forEach((cell, idx) => {
      const raw = String(cell.textContent || "").replace(/\s+/g, " ").trim();
      const norm = normalizeTrText(raw);
      const folded = asciiFoldTr(raw);
      headerLabels.push(raw);
      if (
        norm.includes("okul no") ||
        norm === "no" ||
        norm.includes("öğrenci no") ||
        folded.includes("ogrenci no")
      ) {
        noColIdx = idx;
      } else if (
        norm.includes("adı soyadı") ||
        norm.includes("ad soyad") ||
        folded.includes("adi soyadi")
      ) {
        nameColIdx = idx;
      } else {
        for (const def of SLOT_DEFINITIONS) {
          if (
            def.headerHints.some((h) => {
              const nh = normalizeTrText(h);
              const fh = asciiFoldTr(h);
              return (nh && norm.includes(nh)) || (fh && folded.includes(fh));
            })
          ) {
            colIndexBySlot[def.key] = idx;
          }
        }
      }
    });

    return { noColIdx, nameColIdx, colIndexBySlot, headerLabels };
  }

  function readCleanCellText(cellEl) {
    if (!cellEl) return "";
    const clone = cellEl.cloneNode(true);
    if (clone.querySelectorAll) {
      clone
        .querySelectorAll(
          ".ho-inline-status-pill, .ho-roster-diff-badge, .ho-roster-diff-subnote"
        )
        .forEach((el) => el.remove());
    }
    return String(clone.textContent || "").replace(/\s+/g, " ").trim();
  }

  function findCellScoreInput(cellEl) {
    if (!cellEl) return null;
    const inputs = Array.from(
      cellEl.querySelectorAll(
        'input[type="text"], input[type="number"], input:not([type])'
      )
    );
    return (
      inputs.find((inp) => !inp.disabled && !inp.readOnly && inp.type !== "hidden") ||
      null
    );
  }

  function readCellTextOrInputValue(cellEl) {
    if (!cellEl) return "";
    const inp = cellEl.querySelector(
      'input[type="text"], input[type="number"], input:not([type])'
    );
    if (inp && typeof inp.value === "string") return inp.value.trim();
    const sp = cellEl.querySelector("span");
    if (sp) return String(sp.textContent || "").replace(/\s+/g, " ").trim();
    return String(cellEl.textContent || "").replace(/\s+/g, " ").trim();
  }

  function isPlaceholderOption(value, label) {
    const val = String(value == null ? "" : value).trim();
    const txt = String(label == null ? "" : label)
      .replace(/\s+/g, " ")
      .trim();
    if (!txt) return true;
    if (val === "" || val === "-1" || val === "0") {
      const folded = asciiFoldTr(txt);
      if (
        !folded ||
        folded.includes("seciniz") ||
        folded.includes("tumu") ||
        folded.includes("hepsi") ||
        /^-+$/.test(txt)
      ) {
        return true;
      }
      if (val === "-1" || val === "") return true;
    }
    const folded = asciiFoldTr(txt);
    if (
      folded === "seciniz" ||
      folded.startsWith("seciniz ") ||
      folded === "tumu" ||
      folded === "sinif seciniz" ||
      folded === "ders seciniz" ||
      folded === "sube seciniz"
    ) {
      return true;
    }
    return false;
  }

  function getRealClassOptions(doc) {
    const classSel = doc && doc.getElementById("ddlSinifiSubesi");
    if (!classSel || !classSel.options) return [];
    const seen = new Set();
    const out = [];
    for (const opt of Array.from(classSel.options)) {
      const rawText = String(opt.textContent || "").replace(/\s+/g, " ").trim();
      const val = String(opt.value == null ? "" : opt.value).trim();
      if (isPlaceholderOption(val, rawText)) continue;
      const parsed = parseEokulClassLabel(rawText);
      const dedupeKey = parsed.canonicalKey || val;
      if (!parsed.rawLabel || seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      out.push(
        Object.assign({ value: val }, parsed, {
          shortClassName: parsed.shortClassName || parsed.rawLabel,
          canonicalKey: parsed.canonicalKey || asciiFoldTr(parsed.rawLabel).replace(/\s+/g, "-"),
        })
      );
    }
    return out;
  }

  function getRealLessonOptions(doc) {
    const lessonSel = doc && doc.getElementById("ddlDersler");
    if (!lessonSel || !lessonSel.options) return [];
    const seen = new Set();
    const out = [];
    for (const opt of Array.from(lessonSel.options)) {
      const label = String(opt.textContent || "").replace(/\s+/g, " ").trim();
      const val = String(opt.value == null ? "" : opt.value).trim();
      if (isPlaceholderOption(val, label)) continue;
      const key = val || asciiFoldTr(label);
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        value: val,
        label,
        foldedLabel: asciiFoldTr(label),
      });
    }
    return out;
  }

  /**
   * Otomatik sınıf listesi gezgini için ilgili sınıftaki ana branş/ders seçeneğini belirler.
   * Öncelik: (1) Tercih edilen ana branşla birebir eşleşme, (2) 4+ harfli ortak anahtar kelime,
   * (3) İlk geçerli ders (sınıf öğrenci listesi dersten bağımsız olarak aynıdır).
   */
  function pickMainLessonOption(lessonOptions, preferredLessonName) {
    const list = Array.isArray(lessonOptions) ? lessonOptions : [];
    if (list.length === 0) return null;
    const prefFold = asciiFoldTr(preferredLessonName || "");
    if (!prefFold) return list[0];

    const exact = list.find((l) => (l.foldedLabel || asciiFoldTr(l.label)) === prefFold);
    if (exact) return exact;

    const contains = list.find((l) => {
      const f = l.foldedLabel || asciiFoldTr(l.label);
      return f && (f.includes(prefFold) || prefFold.includes(f));
    });
    if (contains) return contains;

    const prefTokens = prefFold.split(" ").filter((t) => t.length >= 4);
    if (prefTokens.length > 0) {
      let best = null;
      let bestHits = 0;
      for (const l of list) {
        const f = l.foldedLabel || asciiFoldTr(l.label);
        const lTokens = f.split(" ").filter((t) => t.length >= 4);
        let hits = 0;
        for (const pt of prefTokens) {
          if (lTokens.some((lt) => lt === pt || lt.startsWith(pt) || pt.startsWith(lt))) {
            hits++;
          }
        }
        if (hits > bestHits) {
          bestHits = hits;
          best = l;
        }
      }
      if (best && bestHits > 0) return best;
    }

    return list[0];
  }

  function normalizeComparableScoreVal(raw) {
    const clean = String(raw == null ? "" : raw)
      .replace(/\s+/g, "")
      .trim()
      .toUpperCase();
    if (!clean || clean === "-" || clean === "—") return "";
    if (clean === "G" || clean === "K") return clean;
    const num = Number(clean.replace(",", "."));
    if (Number.isFinite(num) && num >= 0 && num <= 100) {
      return String(Math.round(num));
    }
    return clean;
  }

  function resolvePacketRowTargetScoreVal(pktRow) {
    if (!pktRow) return "";
    const isAbs =
      pktRow.status === "ABSENT_G" ||
      String(pktRow.score || "").trim().toUpperCase() === "G";
    if (isAbs) return "G";
    return normalizeComparableScoreVal(pktRow.score);
  }

  /**
   * e-Okul hücresinde halihazırda bulunan değer (açık <input> veya kapalı/salt-okunur <span>)
   * ile Hızlı Oku paketindeki hedef notu karşılaştırır:
   * - "empty"     : e-Okul'da henüz not yok (aktarıma/önizlemeye hazır)
   * - "same"      : e-Okul'da zaten birebir AYNI not var (puan tekrarı yerine "✓ Aynı" yazılır, aktarım yapılmaz)
   * - "different" : e-Okul'da FARKLI bir not var (mevcut veri korunur, uyarı ile puan gösterilir)
   */
  function compareExistingAndTargetScore(existingRaw, pktRow) {
    const existingNorm = normalizeComparableScoreVal(existingRaw);
    const targetNorm = resolvePacketRowTargetScoreVal(pktRow);
    if (!existingNorm) {
      return { state: "empty", existingNorm: "", targetNorm };
    }
    if (targetNorm && existingNorm === targetNorm) {
      return { state: "same", existingNorm, targetNorm };
    }
    return { state: "different", existingNorm, targetNorm };
  }

  /**
   * Aynı sınav sütununa (`yazili_1` vb.) farklı zamanlarda farklı sınıfların puan paketleri
   * gönderildiğinde önceki sınıfların silinmesini engeller:
   * - Yeni paketteki sınıfların satırlarını günceller, önceki paketteki diğer sınıfları korur.
   */
  function mergeScorePacketsByClass(existingPacket, incomingPacket) {
    if (!incomingPacket || !Array.isArray(incomingPacket.rows)) return existingPacket || null;
    if (!existingPacket || !Array.isArray(existingPacket.rows) || existingPacket.rows.length === 0) {
      return incomingPacket;
    }

    const incomingSummary = summarizePacketClasses(incomingPacket, "");
    const existingSummary = summarizePacketClasses(existingPacket, "");
    if (!incomingSummary.hasClassLabels || !existingSummary.hasClassLabels) {
      return incomingPacket;
    }

    const incomingClassKeys = new Set(
      incomingSummary.entries.map((e) => e.canonicalKey).filter(Boolean)
    );
    const keptPrevRows = existingPacket.rows.filter((r) => {
      const rawCls = String((r && r.className) || "").trim();
      if (!rawCls) return false;
      const cm = parseEokulClassLabel(rawCls);
      const key = cm.canonicalKey || asciiFoldTr(rawCls);
      return key && !incomingClassKeys.has(key);
    });

    if (keptPrevRows.length === 0) {
      return incomingPacket;
    }

    const mergedRows = [...keptPrevRows, ...incomingPacket.rows].sort((a, b) => {
      const ca = String((a && a.className) || "");
      const cb = String((b && b.className) || "");
      if (ca !== cb) return ca.localeCompare(cb, "tr", { numeric: true });
      const na = Number(normalizeNo(a && a.schoolNumber));
      const nb = Number(normalizeNo(b && b.schoolNumber));
      if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
      return String((a && a.fullName) || "").localeCompare(String((b && b.fullName) || ""), "tr");
    });

    const mergedSummary = summarizePacketClasses({ rows: mergedRows }, "");
    const clsPreview =
      mergedSummary.classes.slice(0, 6).join(", ") +
      (mergedSummary.classes.length > 6 ? ` (+${mergedSummary.classes.length - 6})` : "");

    return Object.assign({}, incomingPacket, {
      scopeLabel:
        mergedSummary.classCount > 1
          ? `Birleşik (${mergedSummary.classCount} Sınıf: ${clsPreview})`
          : incomingPacket.scopeLabel || clsPreview,
      studentCount: mergedRows.length,
      rows: mergedRows,
      mergedClassCount: mergedSummary.classCount,
    });
  }

  /**
   * e-Okul OYSS (Ortak Yazılı Sınav Sistemi — soru bazlı not girişi) sayfalarının
   * DOM yapısını salt-okunur tespit eder (yaklaşan soru bazlı aktarım modülü için altyapı).
   */
  function detectOyssPageSkeleton(doc) {
    if (!doc) {
      return {
        isOyssPage: false,
        pageTitle: "",
        urlHint: "",
        questionColumnCount: 0,
        questionHeaders: [],
        editableInputCount: 0,
        studentRowEstimate: 0,
      };
    }
    const locHref =
      (doc.location && doc.location.href) ||
      (doc.defaultView && doc.defaultView.location && doc.defaultView.location.href) ||
      "";
    const title = String(doc.title || "").trim();
    const bodyTextFold = asciiFoldTr(
      (doc.body && doc.body.textContent ? String(doc.body.textContent).slice(0, 1200) : "") +
        " " +
        title +
        " " +
        locHref
    );
    const hasOyssKeyword =
      bodyTextFold.includes("oyss") ||
      bodyTextFold.includes("ortak yazili") ||
      bodyTextFold.includes("ortak sinav") ||
      bodyTextFold.includes("soru bazli") ||
      bodyTextFold.includes("soru puani");

    const questionHeaders = [];
    let editableInputCount = 0;
    let studentRowEstimate = 0;

    try {
      const tables = Array.from(doc.querySelectorAll("table") || []);
      for (const tbl of tables) {
        const rows = getDirectTableRows(tbl);
        if (rows.length < 2) continue;
        const hdrCells = getDirectRowCells(rows[0]);
        const qCols = [];
        hdrCells.forEach((cell) => {
          const txt = String(cell.textContent || "").replace(/\s+/g, " ").trim();
          if (/^(?:s\.?\s*\d{1,2}|soru\s*\d{1,2}|\d{1,2}\.?\s*soru)$/i.test(txt)) {
            qCols.push(txt);
          }
        });
        if (qCols.length >= 2) {
          questionHeaders.push(...qCols);
          studentRowEstimate = Math.max(studentRowEstimate, rows.length - 1);
          const inputs = tbl.querySelectorAll
            ? tbl.querySelectorAll('input[type="text"], input[type="number"], input:not([type])')
            : [];
          editableInputCount += Array.from(inputs || []).filter(
            (inp) => !inp.disabled && !inp.readOnly && inp.type !== "hidden"
          ).length;
        }
      }
    } catch {}

    return {
      isOyssPage: Boolean(hasOyssKeyword || questionHeaders.length >= 3),
      pageTitle: title,
      urlHint: locHref,
      questionColumnCount: questionHeaders.length,
      questionHeaders: questionHeaders.slice(0, 30),
      editableInputCount,
      studentRowEstimate,
    };
  }

  function isValidEnteredEokulScoreValue(rawVal) {
    const clean = String(rawVal == null ? "" : rawVal).trim().toUpperCase();
    if (!clean || clean === "-" || clean === "—") return false;
    if (clean === "G") return true;
    const num = Number(clean.replace(",", "."));
    return Number.isFinite(num) && num >= 0 && num <= 100;
  }

  /**
   * Bir sınıfın öğrenci satırlarındaki mevcut e-Okul notlarını analiz ederek
   * e-Okul şablonuna uygun (1. Yazılı, 2. Yazılı, Sınıf Etkinliği, Proje) onay/ilerleme özetini çıkarır.
   */
  function summarizeSlotProgressFromStudents(students, options) {
    const opts = Object.assign(
      { exclude6000Plus: true, transferredSlots: null },
      options || {}
    );
    const list = Array.isArray(students) ? students : [];
    const transferredSet = new Set(
      Array.isArray(opts.transferredSlots) ? opts.transferredSlots : []
    );

    let eligibleCount = 0;
    let excluded6000Count = 0;
    const eligibleStudents = [];
    for (const st of list) {
      const no = normalizeNo(st.schoolNumber || st.studentNumber || st.no);
      if (opts.exclude6000Plus && isStudentNumber6000Plus(no)) {
        excluded6000Count++;
        continue;
      }
      eligibleCount++;
      eligibleStudents.push(st);
    }

    const bySlot = {};
    for (const def of SLOT_DEFINITIONS) {
      let filledCount = 0;
      let absentGCount = 0;
      for (const st of eligibleStudents) {
        const val = st && st.existingScores ? st.existingScores[def.key] : "";
        if (isValidEnteredEokulScoreValue(val)) {
          filledCount++;
          if (String(val).trim().toUpperCase() === "G") absentGCount++;
        }
      }
      const status =
        eligibleCount > 0 && filledCount >= eligibleCount
          ? "complete"
          : filledCount > 0
            ? "partial"
            : "empty";
      bySlot[def.key] = {
        key: def.key,
        label: def.label,
        filledCount,
        absentGCount,
        eligibleCount,
        status,
        transferredInSession: transferredSet.has(def.key),
      };
    }

    function summarizeGroup(slotKeys, shortPrefix) {
      const slots = slotKeys.map((k) => bySlot[k]).filter(Boolean);
      const completeSlots = slots.filter((s) => s.status === "complete");
      const activeSlots = slots.filter((s) => s.filledCount > 0);
      const anyTransferred = slots.some((s) => s.transferredInSession);

      if (slots.length === 1) {
        const one = slots[0];
        return {
          status: one.status,
          filledCount: one.filledCount,
          eligibleCount: one.eligibleCount,
          completedSlotCount: one.status === "complete" ? 1 : 0,
          activeSlotCount: one.filledCount > 0 ? 1 : 0,
          compactLabel:
            one.status === "complete"
              ? `✓ ${one.filledCount}/${one.eligibleCount}`
              : one.status === "partial"
                ? `◐ ${one.filledCount}/${one.eligibleCount}`
                : "—",
          detailText:
            one.filledCount > 0
              ? `${one.label}: ${one.filledCount}/${one.eligibleCount} öğrenci girildi${one.absentGCount > 0 ? ` (${one.absentGCount} G)` : ""}${anyTransferred ? " · (Kaydet onayı bekleniyor)" : ""}`
              : `${one.label}: henüz giriş yok`,
          transferredInSession: anyTransferred,
        };
      }

      const doneLabels = completeSlots.map((s) => {
        const m = s.key.match(/(\d+)$/);
        return m ? `${m[1]}.${shortPrefix}` : s.label;
      });
      const partialSlot = slots.find((s) => s.status === "partial") || null;

      let status = "empty";
      let compactLabel = "—";
      if (completeSlots.length > 0 && !partialSlot) {
        status = "complete";
        compactLabel =
          completeSlots.length === 1
            ? `✓ ${doneLabels[0]}`
            : `✓ ${completeSlots.length}×`;
      } else if (completeSlots.length > 0 && partialSlot) {
        status = "partial";
        compactLabel = `✓${completeSlots.length} ◐`;
      } else if (partialSlot) {
        status = "partial";
        compactLabel = `◐ ${partialSlot.filledCount}/${partialSlot.eligibleCount}`;
      }

      const detailLines = slots
        .filter((s) => s.filledCount > 0)
        .map(
          (s) =>
            `${s.label}: ${s.filledCount}/${s.eligibleCount}${s.status === "complete" ? " ✓" : ""}`
        );

      return {
        status,
        filledCount: activeSlots.reduce((sum, s) => sum + s.filledCount, 0),
        eligibleCount,
        completedSlotCount: completeSlots.length,
        activeSlotCount: activeSlots.length,
        compactLabel,
        detailText:
          detailLines.length > 0
            ? detailLines.join(" | ") +
              (anyTransferred ? " · (Kaydet onayı bekleniyor)" : "")
            : "Henüz giriş yok",
        transferredInSession: anyTransferred,
      };
    }

    const yazili1 = summarizeGroup(["yazili_1"], "Y");
    const yazili2 = summarizeGroup(["yazili_2"], "Y");
    const yazili3 = summarizeGroup(["yazili_3"], "Y");
    const etkinlik = summarizeGroup(["perf_1", "perf_2", "perf_3"], "Et");
    const proje = summarizeGroup(["proje_1", "proje_2"], "Prj");

    return {
      totalStudents: list.length,
      eligibleCount,
      excluded6000Count,
      exclude6000Plus: Boolean(opts.exclude6000Plus),
      bySlot,
      groups: {
        yazili1,
        yazili2,
        yazili3,
        etkinlik,
        proje,
      },
    };
  }

  function inspectClassGradeProgressFromPage(doc, options) {
    const extracted = extractRosterFromPage(doc);
    if (!extracted.ok) return extracted;
    const classKey =
      extracted.canonicalClassKey ||
      asciiFoldTr(extracted.className).replace(/\s+/g, "-") ||
      "sinif";
    const slotProgress = summarizeSlotProgressFromStudents(extracted.students, options);
    const now = new Date();
    return {
      ok: true,
      classKey,
      className: extracted.className,
      eokulClassLabel: extracted.eokulClassLabel,
      lessonName: extracted.lessonName,
      studentCount: extracted.studentCount,
      updatedAt: now.toISOString(),
      updatedDateTimeTr: formatDateTimeTr(now),
      slotProgress,
    };
  }

  const AUTO_CRAWL_STALE_MS = 15 * 60 * 1000;

  /**
   * Kontrollü ve yavaş e-Okul sunucularına dayanıklı otomatik veri çekim bekleme süreleri (ms).
   * - Sayfa tamamen yüklenmeden ve ASP.NET PostBack/UpdatePanel tamamlanmadan asla veri çekilmez.
   * - Veri geldiği doğrulandıktan sonra çekimden önce 1.5 sn ek doğrulama beklemesi,
   *   çekim sonrasında sonraki sınıfa geçmeden önce 1.1 sn sakin bekleme uygulanır.
   */
  const AUTO_CRAWL_TIMING = Object.freeze({
    pageSettleWaitMs: 1200,
    afterClassSelectWaitMs: 1400,
    afterLessonSelectWaitMs: 1000,
    afterListClickInitialWaitMs: 1400,
    preExtractVerifyWaitMs: 1500,
    afterExtractNextClassMs: 1100,
    readyPollIntervalMs: 650,
    retryListAfterMs: 10000,
    maxWaitForPageReadyMs: 20000,
  });

  /**
   * #dgListem öğrenci tablosunun deterministik parmak izini çıkarır.
   * Aynı sayfada (UpdatePanel / yavaş yenileme) önceki sınıfın bayat satırlarının
   * yeni seçilen sınıf adına yanlışlıkla çekilmesini engellemek için kullanılır.
   */
  function computeTableRosterSignature(doc) {
    const table = findGradeTable(doc);
    if (!table) return "";
    const rows = getDirectTableRows(table);
    if (rows.length < 2) return "";
    const headerInfo = inspectHeaderColumns(rows[0]);
    const { noColIdx, nameColIdx } = headerInfo;
    const keys = [];
    for (let i = 1; i < rows.length; i++) {
      const cells = getDirectRowCells(rows[i]);
      if (cells.length < 2) continue;
      const noTxt = normalizeNo(readCleanCellText(cells[noColIdx]));
      const nameTxt = asciiFoldTr(readCleanCellText(cells[nameColIdx]));
      if (noTxt && nameTxt) {
        keys.push(`${noTxt}:${nameTxt.slice(0, 12)}`);
      }
    }
    if (keys.length === 0) return "";
    const sample =
      keys.length <= 6
        ? keys.join("|")
        : [
            keys[0],
            keys[1],
            keys[Math.floor(keys.length / 2)],
            keys[keys.length - 2],
            keys[keys.length - 1],
          ].join("|");
    return `${keys.length}#${sample}`;
  }

  /**
   * Sayfanın veya ASP.NET WebForms UpdatePanel'in hâlâ yüklenme / sunucu bekleme
   * durumunda olup olmadığını denetler.
   */
  function isPageBusyLoading(doc) {
    if (!doc) return true;
    if (typeof doc.readyState === "string" && doc.readyState !== "complete") {
      return true;
    }
    try {
      const win = doc.defaultView || (typeof window !== "undefined" ? window : null);
      const prm =
        win &&
        win.Sys &&
        win.Sys.WebForms &&
        win.Sys.WebForms.PageRequestManager &&
        typeof win.Sys.WebForms.PageRequestManager.getInstance === "function"
          ? win.Sys.WebForms.PageRequestManager.getInstance()
          : null;
      if (prm && typeof prm.get_isInAsyncPostBack === "function" && prm.get_isInAsyncPostBack()) {
        return true;
      }
    } catch {}
    try {
      if (typeof doc.querySelectorAll === "function") {
        const busyEls = doc.querySelectorAll(
          "[id*='UpdateProgress'], [id*='updProgress'], .loading, .progress-overlay"
        );
        for (const el of Array.from(busyEls || [])) {
          if (!el || !el.style) continue;
          const disp = String(el.style.display || "").toLowerCase();
          const vis = String(el.style.visibility || "").toLowerCase();
          if (disp === "block" || disp === "flex" || (disp !== "none" && vis === "visible")) {
            return true;
          }
        }
      }
    } catch {}
    return false;
  }

  /**
   * Veri çekiminden önce sayfanın tamamen yüklendiğini, hedef sınıfın seçili olduğunu
   * ve tablonun önceki sınıftan kalan bayat veri olmadığını doğrular.
   */
  function evaluateCrawlExtractionReadiness(doc, crawlState, target, options) {
    const opts = Object.assign({ pageReloadedSinceAction: false }, options || {});
    if (isPageBusyLoading(doc)) {
      return {
        ready: false,
        reason: "page_loading",
        waitingMessage: "Sayfa ve e-Okul verisi hâlâ yükleniyor, bekleniyor…",
        tableSignature: "",
        studentRowCount: 0,
      };
    }

    const info = detectEokulPage(doc);
    const classSel = doc && doc.getElementById("ddlSinifiSubesi");
    const targetVal = target && target.value ? String(target.value) : "";
    const targetKey = target && target.canonicalKey ? String(target.canonicalKey) : "";
    const curVal = classSel ? String(classSel.value || "") : info.selectedClassValue || "";
    const curKey = (info.classMeta && info.classMeta.canonicalKey) || "";

    const matchesTargetClass =
      (!targetVal && !targetKey) ||
      (targetVal && curVal === targetVal) ||
      (targetKey && curKey === targetKey);

    if (!matchesTargetClass) {
      return {
        ready: false,
        reason: "class_not_ready",
        waitingMessage: `${(target && target.shortClassName) || "Hedef sınıf"} seçiminin sayfaya yansıması bekleniyor…`,
        tableSignature: "",
        studentRowCount: info.studentRowCount || 0,
      };
    }

    if (!info.hasTable || info.studentRowCount === 0) {
      return {
        ready: false,
        reason: "table_empty",
        waitingMessage: `${(target && target.shortClassName) || "Sınıf"} öğrenci tablosunun yüklenmesi bekleniyor…`,
        tableSignature: "",
        studentRowCount: 0,
      };
    }

    const tableSig = computeTableRosterSignature(doc);
    const preSig = crawlState && crawlState.preActionSignature ? String(crawlState.preActionSignature) : "";
    const preClassKey = crawlState && crawlState.preActionClassKey ? String(crawlState.preActionClassKey) : "";
    const switchedFromDifferentClass = Boolean(
      preClassKey && targetKey && preClassKey !== targetKey
    );

    if (
      !opts.pageReloadedSinceAction &&
      switchedFromDifferentClass &&
      preSig &&
      tableSig &&
      tableSig === preSig
    ) {
      return {
        ready: false,
        reason: "stale_previous_table",
        waitingMessage: "Önceki sınıfın tablosu yenileniyor; yeni sınıf listesinin gelmesi bekleniyor…",
        tableSignature: tableSig,
        studentRowCount: info.studentRowCount,
      };
    }

    return {
      ready: true,
      reason: "ready",
      waitingMessage: `${(target && target.shortClassName) || "Sınıf"} listesi doğrulandı (${info.studentRowCount} öğr.).`,
      tableSignature: tableSig,
      studentRowCount: info.studentRowCount,
    };
  }

  function createAutoCrawlState(params) {
    const p = params || {};
    const rawClasses = Array.isArray(p.classes) ? p.classes : [];
    const now = new Date();
    const queue = rawClasses.map((c) => ({
      value: String(c.value == null ? "" : c.value),
      rawLabel: String(c.rawLabel || c.shortClassName || ""),
      shortClassName: String(c.shortClassName || c.rawLabel || ""),
      canonicalKey: String(
        c.canonicalKey || asciiFoldTr(c.shortClassName || c.rawLabel || "").replace(/\s+/g, "-")
      ),
      status: "pending", // "pending" | "done" | "skipped" | "error"
      studentCount: 0,
      hasChanges: false,
      newCount: 0,
      missingPreservedCount: 0,
      extractedDateTimeTr: "",
      lessonName: "",
      note: "",
    }));

    return {
      active: queue.length > 0,
      stoppedByUser: false,
      runId: `crawl-${now.getTime()}`,
      startedAt: now.toISOString(),
      startedDateTimeTr: formatDateTimeTr(now),
      finishedAt: "",
      finishedDateTimeTr: "",
      lastStepAt: now.getTime(),
      phaseStartedAt: now.getTime(),
      phaseDetail: "Başlatılıyor…",
      preActionSignature: "",
      preActionClassKey: "",
      actionPageInstanceId: "",
      preferredLessonName: String(p.preferredLessonName || "").trim(),
      startClassValue: String(p.startClassValue || ""),
      startClassKey: String(p.startClassKey || ""),
      queue,
      currentIndex: 0,
      phase: "select_class", // "select_class" | "select_lesson_and_list" | "click_list" | "verify_before_extract" | "extract_current"
      stepAttempts: 0,
      completedCount: 0,
      skippedCount: 0,
      errorCount: 0,
      changedCount: 0,
    };
  }

  function isAutoCrawlStateStale(crawlState, nowMs) {
    if (!crawlState || !crawlState.active) return false;
    const ref = Number(crawlState.lastStepAt) || Date.parse(crawlState.startedAt || "") || 0;
    const cur = typeof nowMs === "number" ? nowMs : Date.now();
    return ref > 0 && cur - ref > AUTO_CRAWL_STALE_MS;
  }

  function markAutoCrawlItemResult(crawlState, index, result) {
    if (!crawlState || !Array.isArray(crawlState.queue)) return crawlState;
    const next = JSON.parse(JSON.stringify(crawlState));
    const item = next.queue[index];
    if (!item) return next;

    const r = result || {};
    item.status = r.status || "done";
    if (typeof r.studentCount === "number") item.studentCount = r.studentCount;
    if (typeof r.hasChanges === "boolean") item.hasChanges = r.hasChanges;
    if (typeof r.newCount === "number") item.newCount = r.newCount;
    if (typeof r.missingPreservedCount === "number") {
      item.missingPreservedCount = r.missingPreservedCount;
    }
    if (r.extractedDateTimeTr) item.extractedDateTimeTr = r.extractedDateTimeTr;
    if (r.lessonName) item.lessonName = r.lessonName;
    if (r.note !== undefined) item.note = String(r.note || "");

    next.completedCount = next.queue.filter((q) => q.status === "done").length;
    next.skippedCount = next.queue.filter((q) => q.status === "skipped").length;
    next.errorCount = next.queue.filter((q) => q.status === "error").length;
    next.changedCount = next.queue.filter((q) => q.status === "done" && q.hasChanges).length;
    next.currentIndex = index + 1;
    next.stepAttempts = 0;
    next.preActionSignature = "";
    next.preActionClassKey = "";
    next.actionPageInstanceId = "";
    next.lastStepAt = Date.now();
    next.phaseStartedAt = Date.now();

    if (next.currentIndex >= next.queue.length) {
      const doneNow = new Date();
      next.active = false;
      next.phase = "finished";
      next.phaseDetail = "Tüm sınıflar tamamlandı ✓";
      next.finishedAt = doneNow.toISOString();
      next.finishedDateTimeTr = formatDateTimeTr(doneNow);
    } else {
      next.phase = "select_class";
      next.phaseDetail = "Sonraki sınıfa geçiliyor…";
    }
    return next;
  }

  /**
   * Eklenti içindeki e-Okul şablonlu Sınıf & Not Girişi Durum Tablosu satırlarını üretir.
   * Sütunlar: Sınıf | Liste Durumu | 1. Yazılı | 2. Yazılı | Sınıf Etkinliği | Proje
   */
  function buildClassProgressMatrixRows(params) {
    const p = params || {};
    const knownClasses = Array.isArray(p.knownClasses) ? p.knownClasses : [];
    const pulledMap = p.pulledMap && typeof p.pulledMap === "object" ? p.pulledMap : {};
    const progressMap = p.progressMap && typeof p.progressMap === "object" ? p.progressMap : {};
    const crawlState = p.crawlState && typeof p.crawlState === "object" ? p.crawlState : null;
    const activeClassKey = String(p.activeClassKey || "").trim();
    const exclude6000Plus = p.exclude6000Plus !== false;

    const byKey = new Map();
    const addKeyMeta = (key, meta) => {
      if (!key) return;
      const prev = byKey.get(key) || {
        classKey: key,
        className: meta.className || key.toUpperCase(),
        optionValue: meta.optionValue || "",
        orderHint: byKey.size,
      };
      if (meta.className && (!prev.className || prev.className === key.toUpperCase())) {
        prev.className = meta.className;
      }
      if (meta.optionValue && !prev.optionValue) {
        prev.optionValue = meta.optionValue;
      }
      byKey.set(key, prev);
    };

    for (const cls of knownClasses) {
      const k =
        cls.canonicalKey ||
        asciiFoldTr(cls.shortClassName || cls.rawLabel || "").replace(/\s+/g, "-");
      addKeyMeta(k, {
        className: cls.shortClassName || cls.rawLabel || k,
        optionValue: cls.value || "",
      });
    }
    if (crawlState && Array.isArray(crawlState.queue)) {
      for (const q of crawlState.queue) {
        addKeyMeta(q.canonicalKey, {
          className: q.shortClassName || q.rawLabel || q.canonicalKey,
          optionValue: q.value || "",
        });
      }
    }
    for (const [k, rec] of Object.entries(pulledMap)) {
      if (!rec) continue;
      addKeyMeta(k, { className: rec.className || k });
    }
    for (const [k, rec] of Object.entries(progressMap)) {
      if (!rec) continue;
      addKeyMeta(k, { className: rec.className || k });
    }

    const crawlByKey = new Map();
    if (crawlState && Array.isArray(crawlState.queue)) {
      crawlState.queue.forEach((q, idx) => {
        crawlByKey.set(q.canonicalKey, Object.assign({ queueIndex: idx }, q));
      });
    }

    const rows = [];
    for (const [classKey, meta] of byKey.entries()) {
      const pulled = pulledMap[classKey] || null;
      const prog = progressMap[classKey] || null;
      const crawlItem = crawlByKey.get(classKey) || null;
      const isCrawlingNow = Boolean(
        crawlState &&
          crawlState.active &&
          crawlItem &&
          crawlItem.queueIndex === crawlState.currentIndex
      );

      let slotProgress = (prog && prog.slotProgress) || (pulled && pulled.slotProgress) || null;
      if (!slotProgress && pulled && Array.isArray(pulled.students)) {
        slotProgress = summarizeSlotProgressFromStudents(pulled.students, {
          exclude6000Plus,
        });
      }

      const emptyGroup = {
        status: "empty",
        filledCount: 0,
        eligibleCount: 0,
        completedSlotCount: 0,
        activeSlotCount: 0,
        compactLabel: "—",
        detailText: "Henüz taranmadı",
        transferredInSession: false,
      };
      const groups = (slotProgress && slotProgress.groups) || {
        yazili1: emptyGroup,
        yazili2: emptyGroup,
        yazili3: emptyGroup,
        etkinlik: emptyGroup,
        proje: emptyGroup,
      };

      let rosterStatus = "pending"; // "crawling" | "updated" | "changed" | "skipped" | "error" | "pending"
      let rosterLabel = "Bekliyor";
      let rosterDetail = "Henüz liste çekilmedi.";
      const diffSum = pulled && pulled.diffSummary ? pulled.diffSummary : null;
      const dateStr =
        (pulled && (pulled.extractedDateTimeTr || pulled.extractedDateTr)) ||
        (prog && prog.updatedDateTimeTr) ||
        "";

      if (isCrawlingNow) {
        rosterStatus = "crawling";
        rosterLabel = "Taranıyor…";
        rosterDetail = "Otomatik sınıf listesi çekiliyor.";
      } else if (crawlItem && crawlItem.status === "skipped") {
        rosterStatus = "skipped";
        rosterLabel = "Atlandı";
        rosterDetail = crawlItem.note || "Bu sınıfta listelenecek ders bulunamadı.";
      } else if (crawlItem && crawlItem.status === "error") {
        rosterStatus = "error";
        rosterLabel = "Hata";
        rosterDetail = crawlItem.note || "Liste okunamadı.";
      } else if (pulled) {
        const hasDiff = Boolean(pulled.hasChanges || (diffSum && diffSum.hasChanges));
        if (hasDiff) {
          rosterStatus = "changed";
          const parts = [];
          const newC = (diffSum && diffSum.newCount) || 0;
          const missC = (diffSum && diffSum.missingPreservedCount) || 0;
          if (newC > 0) parts.push(`+${newC}`);
          if (missC > 0) parts.push(`-${missC}`);
          rosterLabel = parts.length > 0 ? `✓ ${parts.join("/")}` : "✓ Değişti";
          rosterDetail = `Güncellendi (${dateStr}) · +${newC} yeni, -${missC} çıkan (silinmedi)`;
        } else {
          rosterStatus = "updated";
          rosterLabel = "✓ Güncel";
          rosterDetail = `Liste güncel (${dateStr} · ${pulled.studentCount || 0} öğrenci)`;
        }
      }

      rows.push({
        classKey,
        className: meta.className,
        optionValue: meta.optionValue,
        isCurrentPage: Boolean(activeClassKey && classKey === activeClassKey),
        studentCount:
          (pulled && pulled.studentCount) ||
          (prog && prog.studentCount) ||
          (crawlItem && crawlItem.studentCount) ||
          0,
        lessonName:
          (prog && prog.lessonName) ||
          (pulled && pulled.lessonName) ||
          (crawlItem && crawlItem.lessonName) ||
          "",
        extractedDateTimeTr: dateStr,
        rosterStatus,
        rosterLabel,
        rosterDetail,
        yazili1: groups.yazili1,
        yazili2: groups.yazili2,
        yazili3: groups.yazili3,
        etkinlik: groups.etkinlik,
        proje: groups.proje,
      });
    }

    rows.sort((a, b) =>
      String(a.className || "").localeCompare(String(b.className || ""), "tr", {
        numeric: true,
      })
    );

    const summary = {
      totalClasses: rows.length,
      pulledClasses: rows.filter(
        (r) => r.rosterStatus === "updated" || r.rosterStatus === "changed"
      ).length,
      changedClasses: rows.filter((r) => r.rosterStatus === "changed").length,
      yazili1Done: rows.filter((r) => r.yazili1.status === "complete").length,
      yazili1Any: rows.filter((r) => r.yazili1.status !== "empty").length,
      yazili2Done: rows.filter((r) => r.yazili2.status === "complete").length,
      yazili2Any: rows.filter((r) => r.yazili2.status !== "empty").length,
      etkinlikDone: rows.filter((r) => r.etkinlik.status === "complete").length,
      etkinlikAny: rows.filter((r) => r.etkinlik.status !== "empty").length,
      projeDone: rows.filter((r) => r.proje.status === "complete").length,
      projeAny: rows.filter((r) => r.proje.status !== "empty").length,
    };

    return { rows, summary };
  }

  function detectEokulPage(doc) {
    const table = findGradeTable(doc);
    const classSel = doc && doc.getElementById("ddlSinifiSubesi");
    const lessonSel = doc && doc.getElementById("ddlDersler");
    const saveCell = doc && doc.getElementById("IOMToolbarActive1_kaydet_b");
    const listBtn = doc && doc.getElementById("btnListele");

    const isEokulLike = Boolean(table || (classSel && lessonSel));
    const rawClassLabel = getSelectedOptionText(doc, "ddlSinifiSubesi");
    const classMeta = parseEokulClassLabel(rawClassLabel);
    const lessonName = getSelectedOptionText(doc, "ddlDersler");
    const academicYear = getSelectedOptionText(
      doc,
      "OKLMenu1_ddlHizliOgretimYili"
    );

    const rows = table ? getDirectTableRows(table) : [];
    const headerInfo =
      rows.length > 0
        ? inspectHeaderColumns(rows[0])
        : { noColIdx: 0, nameColIdx: 1, colIndexBySlot: {}, headerLabels: [] };
    const dataRows = rows.slice(1).filter((tr) => {
      const cells = getDirectRowCells(tr);
      if (cells.length < 2) return false;
      const noTxt = normalizeNo(readCleanCellText(cells[headerInfo.noColIdx]));
      const nameTxt = readCleanCellText(cells[headerInfo.nameColIdx]);
      return Boolean(noTxt && nameTxt);
    });

    const lblAciklamaEl = doc && doc.getElementById("lblAciklama");
    const pageLockNoticeText = lblAciklamaEl
      ? String(lblAciklamaEl.textContent || "").replace(/\s+/g, " ").trim()
      : "";
    const pageLockNoticeFolded = asciiFoldTr(pageLockNoticeText);
    const hasGlobalCloseWord =
      pageLockNoticeFolded.includes("kapatilmistir") ||
      pageLockNoticeFolded.includes("kapatildi") ||
      pageLockNoticeFolded.includes("suresini");

    const slotStates = {};
    for (const def of SLOT_DEFINITIONS) {
      const colIdx = headerInfo.colIndexBySlot[def.key];
      let editableCount = 0;
      if (typeof colIdx === "number") {
        for (const tr of dataRows) {
          const cells = getDirectRowCells(tr);
          if (findCellScoreInput(cells[colIdx])) editableCount++;
        }
      }
      const chk = doc && doc.getElementById(def.checkboxId);
      const lockedByNotice = Boolean(
        hasGlobalCloseWord &&
          def.headerHints.some((h) => pageLockNoticeFolded.includes(asciiFoldTr(h)))
      );
      slotStates[def.key] = {
        key: def.key,
        label: def.label,
        colIdx: typeof colIdx === "number" ? colIdx : null,
        editableCount,
        lockedByNotice,
        lockNoticeText: lockedByNotice ? pageLockNoticeText : "",
        checkboxId: def.checkboxId,
        checkboxExists: Boolean(chk),
        checkboxChecked: Boolean(chk && chk.checked),
      };
    }

    const availableClasses =
      classSel && classSel.options
        ? Array.from(classSel.options)
            .map((opt) => ({
              value: opt.value,
              ...parseEokulClassLabel(opt.textContent),
            }))
            .filter((c) => c.rawLabel)
        : [];
    const realClasses = getRealClassOptions(doc);
    const availableLessons = getRealLessonOptions(doc);
    const selectedClassValue =
      classSel && classSel.tagName === "SELECT" ? String(classSel.value || "") : "";
    const selectedLessonValue =
      lessonSel && lessonSel.tagName === "SELECT" ? String(lessonSel.value || "") : "";

    return {
      isEokulLike,
      hasTable: Boolean(table),
      tableId: table ? table.id || "dgListem" : null,
      studentRowCount: dataRows.length,
      classMeta,
      lessonName,
      academicYear,
      pageLockNoticeText,
      availableClasses,
      realClasses,
      availableLessons,
      selectedClassValue,
      selectedLessonValue,
      headerInfo,
      slotStates,
      hasSaveToolbar: Boolean(saveCell),
      hasListButton: Boolean(listBtn),
    };
  }

  function extractRosterFromPage(doc) {
    const info = detectEokulPage(doc);
    if (!info.hasTable) {
      return {
        ok: false,
        error: "Sayfada e-Okul öğrenci listesi tablosu (#dgListem) bulunamadı.",
      };
    }
    const table = findGradeTable(doc);
    const rows = getDirectTableRows(table);
    const { noColIdx, nameColIdx, colIndexBySlot } = info.headerInfo;
    const students = [];

    for (let i = 1; i < rows.length; i++) {
      const cells = getDirectRowCells(rows[i]);
      if (cells.length < 2) continue;
      const rawNo = readCleanCellText(cells[noColIdx]);
      const rawName = readCleanCellText(cells[nameColIdx]);
      const normNo = normalizeNo(rawNo);
      if (!normNo || !rawName) continue;

      const existingScores = {};
      for (const [slotKey, cIdx] of Object.entries(colIndexBySlot)) {
        const val = readCellTextOrInputValue(cells[cIdx]);
        if (val !== "") existingScores[slotKey] = val;
      }

      students.push({
        schoolNumber: normNo,
        fullName: rawName,
        className: info.classMeta.shortClassName || info.classMeta.rawLabel,
        existingScores,
      });
    }

    const now = new Date();
    const slotProgress = summarizeSlotProgressFromStudents(students, {
      exclude6000Plus: true,
    });
    return {
      ok: true,
      format: ROSTER_BUNDLE_CONTRACT.classRecordFormat,
      schemaVersion: ROSTER_BUNDLE_CONTRACT.currentVersion,
      contractMajor: ROSTER_BUNDLE_CONTRACT.major,
      producer: {
        name: EXTENSION_NAME,
        extensionVersion: EXTENSION_VERSION,
      },
      nonDestructivePolicy: "NEVER_DELETE_MISSING_STUDENTS",
      extractedAt: now.toISOString(),
      extractedDateTr: formatDateTr(now),
      extractedTimeTr: formatTimeTr(now),
      extractedDateTimeTr: formatDateTimeTr(now),
      source: "e-Okul (examAddOn Köprüsü)",
      className: info.classMeta.shortClassName || info.classMeta.rawLabel || "Bilinmeyen Sınıf",
      canonicalClassKey: info.classMeta.canonicalKey || "",
      eokulClassLabel: info.classMeta.rawLabel || "",
      gradeLevel: info.classMeta.gradeLevel || "",
      sectionLetter: info.classMeta.sectionLetter || "",
      lessonName: info.lessonName || "",
      academicYear: info.academicYear || "",
      studentCount: students.length,
      slotProgress,
      students,
    };
  }

  /**
   * Seçici Olası Aynı Öğrenci Algılama Motoru:
   * Yalnızca ad/soyad benzerliği, soyad + ad benzerliği, aynı numara (farklı yazım)
   * veya tek rakam yakın numara + isim benzerliği olan çiftleri 1-e-1 eşleştirir.
   * İlgisiz farklı öğrenciler için asla gereksiz birleştirme önerisi oluşturmaz.
   */
  function evaluateRosterMergePairSimilarity(oldStu, incStu) {
    const noA = normalizeNo(oldStu && (oldStu.schoolNumber || oldStu.studentNumber || oldStu.no));
    const noB = normalizeNo(incStu && (incStu.schoolNumber || incStu.studentNumber || incStu.no));
    const nameA = String((oldStu && (oldStu.fullName || oldStu.name)) || "").trim();
    const nameB = String((incStu && (incStu.fullName || incStu.name)) || "").trim();
    const foldedA = asciiFoldTr(nameA);
    const foldedB = asciiFoldTr(nameB);
    if (!foldedA || !foldedB) return null;

    const compactA = foldedA.replace(/\s+/g, "");
    const compactB = foldedB.replace(/\s+/g, "");
    const fullSim = computeStrSim(compactA, compactB);

    const tokA = foldedA.split(" ").filter((t) => t.length >= 2);
    const tokB = foldedB.split(" ").filter((t) => t.length >= 2);
    const surA = tokA.length >= 2 ? tokA[tokA.length - 1] : "";
    const surB = tokB.length >= 2 ? tokB[tokB.length - 1] : "";
    const givenA = tokA.length >= 2 ? tokA.slice(0, -1) : tokA;
    const givenB = tokB.length >= 2 ? tokB.slice(0, -1) : tokB;

    const surnameSim = surA && surB ? computeStrSim(surA, surB) : 0;
    const givenJoinedSim =
      givenA.length > 0 && givenB.length > 0
        ? computeStrSim(givenA.join(""), givenB.join(""))
        : 0;

    let bestGivenTokenSim = 0;
    for (const ga of givenA) {
      for (const gb of givenB) {
        let s = computeStrSim(ga, gb);
        if (Math.min(ga.length, gb.length) >= 4 && (ga.startsWith(gb) || gb.startsWith(ga))) {
          s = Math.max(s, 0.85);
        }
        if (s > bestGivenTokenSim) bestGivenTokenSim = s;
      }
    }

    const namesCompat = areNamesCompatible(nameA, nameB);
    const sameNo = Boolean(noA && noB && noA === noB);
    const bothDigits = /^\d+$/.test(noA) && /^\d+$/.test(noB);
    const numDist = bothDigits && noA !== noB ? computeDamerauLevenshtein(noA, noB) : 99;
    const nearNo =
      bothDigits && noA !== noB && numDist === 1 && Math.min(noA.length, noB.length) >= 3;

    if (sameNo) {
      return {
        score: 96,
        reasonCode: "SAME_NUM_NAME_CHANGED",
        reasonLabel: "Aynı Okul No · Ad/Soyad Güncellenmiş",
        similarityPercent: Math.max(60, Math.round(fullSim * 100)),
      };
    }

    if (compactA === compactB || (namesCompat && fullSim >= 0.88)) {
      return {
        score: 98,
        reasonCode: "EXACT_NAME_NUM_CHANGED",
        reasonLabel: "Aynı Ad Soyad · Numara Değişmiş",
        similarityPercent: Math.min(100, Math.round(Math.max(fullSim, 0.96) * 100)),
      };
    }

    if (
      namesCompat ||
      (surnameSim >= 0.85 &&
        surA.length >= 3 &&
        surB.length >= 3 &&
        (givenJoinedSim >= 0.58 || bestGivenTokenSim >= 0.78)) ||
      (fullSim >= 0.78 && Math.min(compactA.length, compactB.length) >= 6)
    ) {
      const pct = Math.min(
        97,
        Math.round(
          Math.max(fullSim, (surnameSim + Math.max(givenJoinedSim, bestGivenTokenSim)) / 2) * 100
        )
      );
      return {
        score: 82 + Math.round(fullSim * 12),
        reasonCode: "SIMILAR_NAME_NUM_CHANGED",
        reasonLabel:
          surnameSim >= 0.85
            ? "Aynı/Benzer Soyad ve Ad · Numara Farklı"
            : "Benzer Ad Soyad · Numara Farklı",
        similarityPercent: Math.max(75, pct),
      };
    }

    if (
      nearNo &&
      (surnameSim >= 0.7 ||
        bestGivenTokenSim >= 0.72 ||
        givenJoinedSim >= 0.68 ||
        fullSim >= 0.65)
    ) {
      const pct = Math.min(
        92,
        Math.round(Math.max(fullSim, surnameSim, bestGivenTokenSim) * 100)
      );
      return {
        score: 76 + Math.round(fullSim * 10),
        reasonCode: "NEAR_NUM_AND_NAME_SIMILARITY",
        reasonLabel: "Yakın Okul No · Benzer İsim/Soyisim",
        similarityPercent: Math.max(70, pct),
      };
    }

    return null;
  }

  function detectPotentialRosterMergeCandidates(
    missingPreserved,
    newlyAdded,
    existingApprovedMerges
  ) {
    const outList = Array.isArray(missingPreserved) ? missingPreserved : [];
    const incList = Array.isArray(newlyAdded) ? newlyAdded : [];
    if (outList.length === 0 || incList.length === 0) return [];

    const alreadyMergedPairs = new Set();
    if (Array.isArray(existingApprovedMerges)) {
      for (const m of existingApprovedMerges) {
        const oN = normalizeNo(m && m.oldStudentNumber);
        const nN = normalizeNo(m && m.newStudentNumber);
        if (oN && nN) alreadyMergedPairs.add(`${oN}__${nN}`);
      }
    }

    const scoredPairs = [];
    for (const outStu of outList) {
      const oldNo = normalizeNo(outStu && (outStu.schoolNumber || outStu.studentNumber));
      if (!oldNo) continue;
      for (const incStu of incList) {
        const incNo = normalizeNo(incStu && (incStu.schoolNumber || incStu.studentNumber));
        if (!incNo) continue;
        if (alreadyMergedPairs.has(`${oldNo}__${incNo}`)) continue;
        const evalRes = evaluateRosterMergePairSimilarity(outStu, incStu);
        if (evalRes) {
          scoredPairs.push({
            oldStu: outStu,
            incStu,
            oldNo,
            incNo,
            evalRes,
          });
        }
      }
    }

    scoredPairs.sort((a, b) => {
      if (b.evalRes.score !== a.evalRes.score) return b.evalRes.score - a.evalRes.score;
      return b.evalRes.similarityPercent - a.evalRes.similarityPercent;
    });

    const usedOldNos = new Set();
    const usedNewNos = new Set();
    const candidates = [];
    for (const p of scoredPairs) {
      if (usedOldNos.has(p.oldNo) || usedNewNos.has(p.incNo)) continue;
      usedOldNos.add(p.oldNo);
      usedNewNos.add(p.incNo);
      candidates.push({
        candidateId: `merge:${p.oldNo}->${p.incNo}`,
        oldStudentNumber: String(p.oldStu.schoolNumber || p.oldStu.studentNumber || p.oldNo).trim(),
        oldFullName: String(p.oldStu.fullName || p.oldStu.name || "").trim(),
        incomingStudentNumber: String(p.incStu.schoolNumber || p.incStu.studentNumber || p.incNo).trim(),
        incomingFullName: String(p.incStu.fullName || p.incStu.name || "").trim(),
        reasonCode: p.evalRes.reasonCode,
        reasonLabel: p.evalRes.reasonLabel,
        similarityPercent: p.evalRes.similarityPercent,
      });
    }
    return candidates;
  }

  /**
   * Öğretmenin eklenti içinde onayladığı öğrenci birleştirmesini tek adımda:
   * 1) Çekilmiş sınıf listesi kaydına (`pulledRecord`, `approvedMerges` dahil),
   * 2) Hızlı Oku referans listesine (`siteRosterRecord`),
   * 3) Eklentide yüklü tüm not paketlerine (`scorePacketsBySlot`)
   * kayıpsız olarak uygular (eski not ve geçmiş verileri korunur).
   */
  function applyApprovedStudentMergeToData(params) {
    const p = params || {};
    const cand = p.candidate || {};
    const oldNo = normalizeNo(cand.oldStudentNumber);
    const newNo = normalizeNo(cand.incomingStudentNumber || cand.newStudentNumber);
    const oldName = String(cand.oldFullName || "").trim();
    const newName = String(cand.incomingFullName || cand.newFullName || oldName).trim();
    if (!oldNo || !newNo || !newName) {
      return {
        ok: false,
        error: "Birleştirme için geçerli eski/yeni numara ve ad soyad bilgisi eksik.",
      };
    }

    const nowDate = p.mergedAtIso ? new Date(p.mergedAtIso) : new Date();
    const mergedAt = Number.isFinite(nowDate.getTime())
      ? nowDate.toISOString()
      : new Date().toISOString();
    const dateTr = formatDateTimeTr(nowDate);
    const rawClassKey =
      p.classKey ||
      (p.pulledRecord && (p.pulledRecord.canonicalClassKey || p.pulledRecord.classKey)) ||
      p.className ||
      "";
    const classKey = rawClassKey
      ? parseEokulClassLabel(rawClassKey).canonicalKey || asciiFoldTr(rawClassKey)
      : "";

    const mergeInstruction = {
      oldStudentNumber: oldNo,
      oldFullName: oldName,
      newStudentNumber: newNo,
      newFullName: newName,
      reasonLabel: cand.reasonLabel || "Öğretmen Onaylı Birleştirme",
      mergedAt,
    };

    // 1) Çekilmiş sınıf listesi kaydını güncelle (approvedMerges kaydı Hızlı Oku'ya da aktarılır)
    let nextPulled = p.pulledRecord ? Object.assign({}, p.pulledRecord) : null;
    if (nextPulled) {
      const prevMerges = Array.isArray(nextPulled.approvedMerges)
        ? nextPulled.approvedMerges.slice()
        : [];
      const dupIdx = prevMerges.findIndex(
        (m) =>
          normalizeNo(m && m.oldStudentNumber) === oldNo &&
          normalizeNo(m && m.newStudentNumber) === newNo
      );
      if (dupIdx >= 0) prevMerges[dupIdx] = mergeInstruction;
      else prevMerges.push(mergeInstruction);
      nextPulled.approvedMerges = prevMerges;

      const prevMissing = Array.isArray(nextPulled.missingPreserved)
        ? nextPulled.missingPreserved
        : [];
      const nextMissing = prevMissing.filter(
        (m) => normalizeNo(m && (m.schoolNumber || m.studentNumber)) !== oldNo
      );

      const prevNew = Array.isArray(nextPulled.newlyAdded) ? nextPulled.newlyAdded : [];
      const matchedNewItem = prevNew.find(
        (n) => normalizeNo(n && (n.schoolNumber || n.studentNumber)) === newNo
      );
      const nextNew = prevNew.filter(
        (n) => normalizeNo(n && (n.schoolNumber || n.studentNumber)) !== newNo
      );

      const mergedNote = `Öğretmen onayıyla e-Okul güncel kaydıyla birleştirildi (Eski: ${oldNo} ${oldName} → Güncel: ${newNo} ${newName} · ${dateTr}).`;
      const prevMergedList = Array.isArray(nextPulled.mergedNonDestructiveList)
        ? nextPulled.mergedNonDestructiveList
        : [];
      let foundNewInMerged = false;
      const nextMergedList = [];
      for (const item of prevMergedList) {
        const iNo = normalizeNo(item && (item.schoolNumber || item.studentNumber));
        if (iNo === oldNo && oldNo !== newNo) {
          continue;
        }
        if (iNo === newNo) {
          foundNewInMerged = true;
          nextMergedList.push(
            Object.assign({}, item, {
              schoolNumber: newNo,
              fullName: newName,
              previousNumber: oldNo,
              previousName: oldName,
              syncStatus: "MERGED_UPDATED",
              statusNote: mergedNote,
            })
          );
        } else {
          nextMergedList.push(item);
        }
      }
      if (!foundNewInMerged) {
        nextMergedList.push(
          Object.assign({}, matchedNewItem || {}, {
            schoolNumber: newNo,
            fullName: newName,
            className: (matchedNewItem && matchedNewItem.className) || nextPulled.className || "",
            previousNumber: oldNo,
            previousName: oldName,
            syncStatus: "MERGED_UPDATED",
            statusNote: mergedNote,
          })
        );
      }
      nextMergedList.sort((a, b) => {
        const na = Number(normalizeNo(a && a.schoolNumber));
        const nb = Number(normalizeNo(b && b.schoolNumber));
        if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
        return String((a && a.schoolNumber) || "").localeCompare(
          String((b && b.schoolNumber) || ""),
          "tr",
          { numeric: true }
        );
      });

      const remainingCands = detectPotentialRosterMergeCandidates(
        nextMissing,
        nextNew,
        prevMerges
      );

      const prevSummary = nextPulled.diffSummary || {};
      const nextHasChanges =
        Boolean(prevSummary.hadPrevious) &&
        (nextNew.length > 0 ||
          nextMissing.length > 0 ||
          (prevSummary.reactivatedCount || 0) > 0 ||
          (prevSummary.nameUpdatedCount || 0) > 0);

      nextPulled.missingPreserved = nextMissing;
      nextPulled.newlyAdded = nextNew;
      nextPulled.mergedNonDestructiveList = nextMergedList;
      nextPulled.potentialMergeCandidates = remainingCands;
      nextPulled.hasChanges = nextHasChanges;
      nextPulled.diffSummary = Object.assign({}, prevSummary, {
        hasChanges: nextHasChanges,
        keptCount: (prevSummary.keptCount || 0) + 1,
        newCount: nextNew.length,
        missingPreservedCount: nextMissing.length,
        mergedCount: prevMerges.length,
        potentialMergeCount: remainingCands.length,
      });
    }

    // 2) Hızlı Oku referans sınıf listesi varsa (hoSiteRostersByClass) orada da numara/ad güncelle
    let nextSite = p.siteRosterRecord ? Object.assign({}, p.siteRosterRecord) : null;
    if (nextSite && Array.isArray(nextSite.students)) {
      let updatedSite = false;
      nextSite.students = nextSite.students.map((st) => {
        const sNo = normalizeNo(st && (st.schoolNumber || st.studentNumber || st.no));
        if (sNo === oldNo) {
          updatedSite = true;
          return Object.assign({}, st, {
            schoolNumber: newNo,
            studentNumber: newNo,
            fullName: newName,
          });
        }
        return st;
      });
      if (Array.isArray(nextSite.mergedNonDestructiveList)) {
        nextSite.mergedNonDestructiveList = nextSite.mergedNonDestructiveList.map((st) => {
          const sNo = normalizeNo(st && (st.schoolNumber || st.studentNumber || st.no));
          if (sNo === oldNo) {
            return Object.assign({}, st, {
              schoolNumber: newNo,
              studentNumber: newNo,
              fullName: newName,
            });
          }
          return st;
        });
      }
      if (updatedSite) {
        nextSite.updatedAt = mergedAt;
      }
    }

    // 3) Eklentide yüklü not paketleri (hoScorePacketsBySlot) varsa ilgili öğrencinin numara/adını anında güncelle!
    const rawSlotMap = p.scorePacketsBySlot || {};
    const nextScorePacketsBySlot = {};
    let updatedScoreRowCount = 0;
    const updatedScoreSlots = [];
    const oldFoldCompact = asciiFoldTr(oldName).replace(/\s+/g, "");

    for (const [slotKey, pkt] of Object.entries(rawSlotMap)) {
      if (!pkt || !Array.isArray(pkt.rows)) {
        nextScorePacketsBySlot[slotKey] = pkt;
        continue;
      }
      let slotChanged = false;
      const nextRows = pkt.rows.map((r) => {
        if (!r) return r;
        const rClassRaw = String(r.className || "").trim();
        const rClassKey = rClassRaw
          ? parseEokulClassLabel(rClassRaw).canonicalKey || asciiFoldTr(rClassRaw)
          : "";
        const classMatches = !classKey || !rClassKey || rClassKey === classKey;
        if (!classMatches) return r;

        const rNo = normalizeNo(r.schoolNumber || r.studentNumber || r.no);
        const rNameCompact = asciiFoldTr(r.fullName || r.name || "").replace(/\s+/g, "");
        const matchedByNo = rNo === oldNo;
        const matchedByExactName =
          !matchedByNo &&
          oldFoldCompact.length >= 5 &&
          rNameCompact === oldFoldCompact &&
          rNo !== newNo;

        if (matchedByNo || matchedByExactName) {
          slotChanged = true;
          updatedScoreRowCount++;
          return Object.assign({}, r, {
            schoolNumber: newNo,
            fullName: newName,
          });
        }
        return r;
      });

      if (slotChanged) {
        updatedScoreSlots.push(slotKey);
        nextScorePacketsBySlot[slotKey] = Object.assign({}, pkt, { rows: nextRows });
      } else {
        nextScorePacketsBySlot[slotKey] = pkt;
      }
    }

    return {
      ok: true,
      mergeInstruction,
      pulledRecord: nextPulled,
      siteRosterRecord: nextSite,
      scorePacketsBySlot: nextScorePacketsBySlot,
      updatedScoreRowCount,
      updatedScoreSlots,
    };
  }

  /**
   * Kayıpsız Öğrenci Listesi Karşılaştırma Motoru (Eklenti İçi Koruma):
   * - Önceki listede (veya Hızlı Oku'da) bulunan ama güncel e-Okul listesinde görünmeyen
   *   öğrencileri ASLA silmez; `MISSING_FROM_EOKUL` durumu ve açık açıklama notuyla korur.
   */
  function computeZeroLossRosterDiff(
    prevStudents,
    incomingStudents,
    classLabel,
    dateTr,
    existingApprovedMerges
  ) {
    const stamp = dateTr || formatDateTr(new Date());
    const prevList = Array.isArray(prevStudents) ? prevStudents : [];
    const nextList = Array.isArray(incomingStudents) ? incomingStudents : [];
    const hadPrevious = prevList.length > 0;

    const prevByNo = new Map();
    for (const st of prevList) {
      const k = normalizeNo(st.schoolNumber || st.studentNumber || st.no);
      if (!k) continue;
      prevByNo.set(k, {
        schoolNumber: k,
        fullName: String(st.fullName || st.name || "").replace(/\s+/g, " ").trim(),
        className: st.className || classLabel || "",
        existingStatus: st.syncStatus || st.enrollmentStatus || "active",
      });
    }

    const seenIncomingNos = new Set();
    const matchedPrevNos = new Set();
    const keptActive = [];
    const newlyAdded = [];
    const reactivated = [];
    const nameUpdated = [];

    for (const st of nextList) {
      const k = normalizeNo(st.schoolNumber || st.studentNumber || st.no);
      const cleanName = String(st.fullName || st.name || "")
        .replace(/\s+/g, " ")
        .trim();
      if (!k || !cleanName || seenIncomingNos.has(k)) continue;
      seenIncomingNos.add(k);

      const prev = prevByNo.get(k);
      if (prev && areNamesCompatible(prev.fullName, cleanName)) {
        matchedPrevNos.add(k);
        const wasMissingOrPassive =
          prev.existingStatus === "passive" ||
          prev.existingStatus === "MISSING_FROM_EOKUL";
        const nameChanged = prev.fullName !== cleanName;
        const entry = {
          schoolNumber: k,
          fullName: cleanName,
          previousName: nameChanged ? prev.fullName : undefined,
          className: st.className || classLabel || "",
          existingScores: st.existingScores || {},
          syncStatus: wasMissingOrPassive ? "REACTIVATED" : "ACTIVE",
          statusNote: wasMissingOrPassive
            ? `Önceki kayıtta pasif/eksik görünüyordu; güncel e-Okul listesinde tekrar aktif tespit edildi (${stamp}).`
            : nameChanged
              ? `e-Okul güncel yazımına göre ad-soyad güncellendi (${stamp}).`
              : "Güncel e-Okul listesinde aktif.",
        };
        keptActive.push(entry);
        if (wasMissingOrPassive) reactivated.push(entry);
        if (nameChanged) nameUpdated.push(entry);
      } else {
        const entry = {
          schoolNumber: k,
          fullName: cleanName,
          className: st.className || classLabel || "",
          existingScores: st.existingScores || {},
          syncStatus: hadPrevious ? "NEW_IN_EOKUL" : "ACTIVE",
          statusNote: hadPrevious
            ? `Önceki listede yer almayan yeni öğrenci — e-Okul'dan eklendi (${stamp}).`
            : `e-Okul'dan ilk kez çekildi (${stamp}).`,
        };
        newlyAdded.push(entry);
      }
    }

    // KRİTİK KURAL: Önceki listede olup güncel e-Okul listesinde bulunmayan öğrenciler ASLA SİLİNMEZ!
    const missingPreserved = [];
    if (hadPrevious) {
      for (const [k, prev] of prevByNo.entries()) {
        if (matchedPrevNos.has(k)) continue;
        missingPreserved.push({
          schoolNumber: prev.schoolNumber,
          fullName: prev.fullName,
          className: prev.className || classLabel || "",
          syncStatus: "MISSING_FROM_EOKUL",
          preserved: true,
          statusNote: `e-Okul güncel sınıf listesinde bulunmamaktadır (${stamp}); sınıftan ayrıldığı veya nakil olduğu için silinmeden pasif uyarı ile korundu (geçmiş verileri saklanır).`,
        });
      }
    }

    const potentialMergeCandidates = hadPrevious
      ? detectPotentialRosterMergeCandidates(
          missingPreserved,
          newlyAdded,
          existingApprovedMerges
        )
      : [];

    const mergedNonDestructiveList = [
      ...keptActive,
      ...newlyAdded,
      ...missingPreserved,
    ].sort((a, b) => {
      const na = Number(a.schoolNumber);
      const nb = Number(b.schoolNumber);
      if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
      return String(a.schoolNumber).localeCompare(String(b.schoolNumber), "tr", {
        numeric: true,
      });
    });

    const hasChanges =
      hadPrevious &&
      (newlyAdded.length > 0 ||
        missingPreserved.length > 0 ||
        reactivated.length > 0 ||
        nameUpdated.length > 0);

    return {
      hadPrevious,
      hasChanges,
      previousCount: prevByNo.size,
      incomingCount: seenIncomingNos.size,
      keptCount: keptActive.length,
      newCount: newlyAdded.length,
      reactivatedCount: reactivated.length,
      nameUpdatedCount: nameUpdated.length,
      missingPreservedCount: missingPreserved.length,
      potentialMergeCount: potentialMergeCandidates.length,
      keptActive,
      newlyAdded,
      reactivated,
      nameUpdated,
      missingPreserved,
      potentialMergeCandidates,
      mergedNonDestructiveList,
    };
  }

  /**
   * Açık e-Okul sayfasındaki güncel sınıf listesini hafızadaki kayıtlı sınıf listesiyle
   * (öncelik: daha yeni olan kayıt; önceki çekim veya Hızlı Oku referansı) karşılaştırır.
   * Depolamayı değiştirmez — hem canlı üst uyarı hem de e-Okul sayfa içi işaretleme için kullanılır.
   */
  function resolveRosterBaselineEntry(classKey, pulledMap, siteMap) {
    const pulled = pulledMap && classKey ? pulledMap[classKey] || null : null;
    const site = siteMap && classKey ? siteMap[classKey] || null : null;
    if (pulled && site) {
      // Önceki çekimin zamanı varsa ve güncel referans olarak kullanılmak isteniyorsa
      // her iki kaynak da karşılaştırmaya uygundur; en son çekilen listeyi baz al,
      // önceki çekim yoksa Hızlı Oku kaydını baz al.
      return {
        source: "previous_pull",
        sourceLabel: "Önceki Eklenti Çekimi",
        entry: pulled,
        referenceAt: pulled.extractedAt || "",
        referenceDateTimeTr:
          pulled.extractedDateTimeTr || pulled.extractedDateTr || "",
      };
    }
    if (pulled) {
      return {
        source: "previous_pull",
        sourceLabel: "Önceki Eklenti Çekimi",
        entry: pulled,
        referenceAt: pulled.extractedAt || "",
        referenceDateTimeTr:
          pulled.extractedDateTimeTr || pulled.extractedDateTr || "",
      };
    }
    if (site) {
      return {
        source: "hizli_oku",
        sourceLabel: "Hızlı Oku Kayıtlı Listesi",
        entry: site,
        referenceAt: site.syncedAt || site.extractedAt || "",
        referenceDateTimeTr:
          site.extractedDateTimeTr || site.extractedDateTr || "Hızlı Oku Kaydı",
      };
    }
    return {
      source: "none",
      sourceLabel: "Kayıtlı Liste Yok",
      entry: null,
      referenceAt: "",
      referenceDateTimeTr: "",
    };
  }

  function comparePageRosterWithStored(doc, pulledMap, siteMap) {
    const extracted = extractRosterFromPage(doc);
    if (!extracted.ok) return extracted;
    const classKey =
      extracted.canonicalClassKey ||
      asciiFoldTr(extracted.className).replace(/\s+/g, "-") ||
      "sinif";
    const baseline = resolveRosterBaselineEntry(classKey, pulledMap, siteMap);
    const prevStudents = baseline.entry
      ? baseline.entry.mergedNonDestructiveList || baseline.entry.students || []
      : [];
    const existingApprovedMerges =
      (pulledMap && pulledMap[classKey] && pulledMap[classKey].approvedMerges) || [];
    const diff = computeZeroLossRosterDiff(
      prevStudents,
      extracted.students,
      extracted.className,
      extracted.extractedDateTimeTr,
      existingApprovedMerges
    );
    return {
      ok: true,
      classKey,
      extracted,
      baseline: {
        source: baseline.source,
        sourceLabel: baseline.sourceLabel,
        referenceAt: baseline.referenceAt,
        referenceDateTimeTr: baseline.referenceDateTimeTr,
        hasBaseline: Boolean(baseline.entry),
      },
      diff,
    };
  }

  function clearRosterDiffHighlights(doc) {
    if (!doc) return 0;
    let removed = 0;
    const banner = doc.getElementById("ho-roster-diff-banner");
    if (banner) {
      banner.remove();
      removed++;
    }
    doc.querySelectorAll('tr[data-ho-roster-missing-row="1"]').forEach((tr) => {
      tr.remove();
      removed++;
    });
    doc
      .querySelectorAll(".ho-roster-diff-badge, .ho-roster-diff-subnote")
      .forEach((el) => {
        el.remove();
        removed++;
      });
    doc.querySelectorAll("[data-ho-roster-row-mark]").forEach((tr) => {
      tr.removeAttribute("data-ho-roster-row-mark");
      if (tr.dataset.hoRosterPrevBg !== undefined) {
        tr.style.backgroundColor = tr.dataset.hoRosterPrevBg;
        delete tr.dataset.hoRosterPrevBg;
      }
      if (tr.dataset.hoRosterPrevBorder !== undefined) {
        tr.style.borderLeft = tr.dataset.hoRosterPrevBorder;
        delete tr.dataset.hoRosterPrevBorder;
      }
    });
    return removed;
  }

  /**
   * e-Okul sayfasındaki #dgListem tablosunda yeni gelen / tekrar aktif / adı değişen
   * öğrencilerin yanına ve altına yüksek kontrastlı rozetler yerleştirir; listeden çıkan
   * öğrencileri ise üst bilgi şeridi ve tablo altı bilgilendirme satırlarıyla gösterir.
   * ASP.NET Form1 gönderimini ve sonraki liste çekimlerini kesinlikle etkilemez.
   */
  function renderRosterDiffHighlightsOnPage(doc, comparison, options) {
    const opts = Object.assign({ showTopBanner: true }, options || {});
    if (!doc || !comparison || !comparison.ok) {
      return { ok: false, error: "Karşılaştırma sonucu bulunamadı." };
    }
    const table = findGradeTable(doc);
    if (!table) {
      return { ok: false, error: "e-Okul tablosu (#dgListem) bulunamadı." };
    }

    clearRosterDiffHighlights(doc);

    const diff = comparison.diff;
    const extracted = comparison.extracted;
    const baseline = comparison.baseline || {};
    const info = detectEokulPage(doc);
    const { noColIdx, nameColIdx } = info.headerInfo;
    const rows = getDirectTableRows(table);
    const totalCols = Math.max(
      rows.length > 0 ? getDirectRowCells(rows[0]).length : 3,
      3
    );

    const newByNo = new Map((diff.newlyAdded || []).map((x) => [x.schoolNumber, x]));
    const reactivatedByNo = new Map(
      (diff.reactivated || []).map((x) => [x.schoolNumber, x])
    );
    const nameUpdatedByNo = new Map(
      (diff.nameUpdated || []).map((x) => [x.schoolNumber, x])
    );

    let markedNewRows = 0;
    let markedReactivatedRows = 0;
    let markedNameUpdatedRows = 0;

    if (diff.hadPrevious) {
      for (let i = 1; i < rows.length; i++) {
        const tr = rows[i];
        const cells = getDirectRowCells(tr);
        if (cells.length < 2) continue;
        const rowNo = normalizeNo(readCleanCellText(cells[noColIdx]));
        if (!rowNo) continue;
        const nameCell = cells[nameColIdx];
        if (!nameCell) continue;

        const isNew = newByNo.get(rowNo);
        const isReactivated = reactivatedByNo.get(rowNo);
        const isNameChanged = nameUpdatedByNo.get(rowNo);
        if (!isNew && !isReactivated && !isNameChanged) continue;

        if (tr.dataset.hoRosterPrevBg === undefined) {
          tr.dataset.hoRosterPrevBg = tr.style.backgroundColor || "";
        }
        if (tr.dataset.hoRosterPrevBorder === undefined) {
          tr.dataset.hoRosterPrevBorder = tr.style.borderLeft || "";
        }
        tr.setAttribute("data-ho-roster-row-mark", "1");

        const badge = doc.createElement("span");
        badge.className = "ho-roster-diff-badge";

        const sub = doc.createElement("div");
        sub.className = "ho-roster-diff-subnote";
        sub.style.cssText =
          "margin-top:2px;font-size:10.5px;font-weight:700;font-family:system-ui,-apple-system,sans-serif;line-height:1.3;";

        if (isNew) {
          markedNewRows++;
          tr.style.backgroundColor = "#ecfdf5";
          tr.style.borderLeft = "4px solid #047857";
          badge.textContent = "+ Yeni Öğrenci";
          badge.style.cssText =
            "display:inline-block;margin-left:6px;padding:1px 6px;border-radius:4px;background:#047857;color:#ffffff;font-size:10px;font-weight:800;font-family:system-ui,-apple-system,sans-serif;vertical-align:middle;";
          sub.textContent = `Önceki kayıtlı listede yoktu · Çekim: ${extracted.extractedDateTimeTr || extracted.extractedDateTr}`;
          sub.style.color = "#065f46";
        } else if (isReactivated) {
          markedReactivatedRows++;
          tr.style.backgroundColor = "#f0f9ff";
          tr.style.borderLeft = "4px solid #0369a1";
          badge.textContent = "↺ Tekrar Aktif";
          badge.style.cssText =
            "display:inline-block;margin-left:6px;padding:1px 6px;border-radius:4px;background:#0369a1;color:#ffffff;font-size:10px;font-weight:800;font-family:system-ui,-apple-system,sans-serif;vertical-align:middle;";
          sub.textContent = `Önceki kayıtta pasif/eksikti, listede tekrar aktif (${extracted.extractedDateTimeTr || extracted.extractedDateTr})`;
          sub.style.color = "#075985";
        } else if (isNameChanged) {
          markedNameUpdatedRows++;
          tr.style.backgroundColor = "#f5f3ff";
          tr.style.borderLeft = "4px solid #6d28d9";
          badge.textContent = "✎ Ad Güncellendi";
          badge.style.cssText =
            "display:inline-block;margin-left:6px;padding:1px 6px;border-radius:4px;background:#6d28d9;color:#ffffff;font-size:10px;font-weight:800;font-family:system-ui,-apple-system,sans-serif;vertical-align:middle;";
          sub.textContent = isNameChanged.previousName
            ? `Önceki yazım: ${isNameChanged.previousName}`
            : "e-Okul yazımı güncellendi";
          sub.style.color = "#5b21b6";
        }

        nameCell.appendChild(badge);
        nameCell.appendChild(sub);
      }

      // Listeden çıkan öğrencileri tablonun altına silinmeden korunan bilgi satırları olarak ekle
      const missingList = diff.missingPreserved || [];
      if (missingList.length > 0 && rows.length > 0) {
        let insertAnchor = rows[rows.length - 1];
        for (const m of missingList) {
          const mTr = doc.createElement("tr");
          mTr.setAttribute("data-ho-roster-missing-row", "1");
          mTr.style.cssText =
            "background-color:#fffbeb;color:#78350f;font-family:system-ui,-apple-system,sans-serif;font-size:11.5px;border-left:4px solid #b45309;";

          const tdNo = doc.createElement("td");
          tdNo.style.cssText =
            "padding:5px 6px;border:1px solid #f59e0b;font-weight:800;color:#78350f;text-align:center;";
          tdNo.textContent = m.schoolNumber;
          mTr.appendChild(tdNo);

          const tdInfo = doc.createElement("td");
          tdInfo.colSpan = Math.max(1, totalCols - 1);
          tdInfo.style.cssText =
            "padding:5px 8px;border:1px solid #f59e0b;color:#78350f;text-align:left;";

          const pill = doc.createElement("span");
          pill.textContent = "⚠ Listeden Çıkan (Silinmedi)";
          pill.style.cssText =
            "display:inline-block;margin-right:6px;padding:1px 6px;border-radius:4px;background:#b45309;color:#ffffff;font-size:10px;font-weight:800;vertical-align:middle;";

          const nm = doc.createElement("strong");
          nm.textContent = m.fullName;
          nm.style.color = "#0f172a";

          const note = doc.createElement("div");
          note.textContent = m.statusNote;
          note.style.cssText = "margin-top:2px;font-size:10.5px;font-weight:600;color:#78350f;";

          tdInfo.appendChild(pill);
          tdInfo.appendChild(nm);
          tdInfo.appendChild(note);
          mTr.appendChild(tdInfo);

          insertAnchor.insertAdjacentElement("afterend", mTr);
          insertAnchor = mTr;
        }
      }
    }

    if (opts.showTopBanner && table.parentNode) {
      const banner = doc.createElement("div");
      banner.id = "ho-roster-diff-banner";
      const hasDiff = Boolean(diff.hasChanges);
      const borderCol = !diff.hadPrevious
        ? "#0369a1"
        : hasDiff
          ? "#b45309"
          : "#047857";
      const bgCol = !diff.hadPrevious
        ? "#f0f9ff"
        : hasDiff
          ? "#fffbeb"
          : "#ecfdf5";

      banner.style.cssText = `display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:8px 11px;margin:6px 0;border-radius:8px;border:2px solid ${borderCol};background:${bgCol};color:#0f172a;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:12px;`;

      const left = doc.createElement("div");
      left.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:6px;";

      const titleBadge = doc.createElement("span");
      titleBadge.textContent = !diff.hadPrevious
        ? "📅 İlk Liste Çekimi"
        : hasDiff
          ? "🔔 Sınıf Listesinde Değişiklik Var"
          : "✓ Sınıf Listesi Güncel (Değişiklik Yok)";
      titleBadge.style.cssText = `padding:2px 7px;border-radius:5px;background:${borderCol};color:#ffffff;font-weight:800;font-size:11px;`;
      left.appendChild(titleBadge);

      const dateBadge = doc.createElement("span");
      dateBadge.textContent = `Çekim Tarihi: ${extracted.extractedDateTimeTr || extracted.extractedDateTr}`;
      dateBadge.style.cssText =
        "padding:2px 7px;border-radius:5px;background:#ffffff;color:#0f172a;border:1px solid #94a3b8;font-weight:800;font-size:11px;";
      left.appendChild(dateBadge);

      if (diff.hadPrevious && baseline.referenceDateTimeTr) {
        const refBadge = doc.createElement("span");
        refBadge.textContent = `Kıyaslanan: ${baseline.sourceLabel} (${baseline.referenceDateTimeTr})`;
        refBadge.style.cssText =
          "padding:2px 6px;border-radius:5px;background:#e2e8f0;color:#0f172a;font-weight:700;font-size:10.5px;";
        left.appendChild(refBadge);
      }

      if (diff.hadPrevious) {
        if (diff.newCount > 0) {
          const bNew = doc.createElement("span");
          bNew.textContent = `+${diff.newCount} Yeni Öğrenci`;
          bNew.style.cssText =
            "padding:2px 7px;border-radius:5px;background:#047857;color:#ffffff;font-weight:800;font-size:11px;";
          left.appendChild(bNew);
        }
        if (diff.missingPreservedCount > 0) {
          const bMiss = doc.createElement("span");
          bMiss.textContent = `-${diff.missingPreservedCount} Listeden Çıkan (Silinmedi)`;
          bMiss.style.cssText =
            "padding:2px 7px;border-radius:5px;background:#b45309;color:#ffffff;font-weight:800;font-size:11px;";
          left.appendChild(bMiss);
        }
        if (diff.reactivatedCount > 0) {
          const bRe = doc.createElement("span");
          bRe.textContent = `↺ ${diff.reactivatedCount} Tekrar Aktif`;
          bRe.style.cssText =
            "padding:2px 7px;border-radius:5px;background:#0369a1;color:#ffffff;font-weight:800;font-size:11px;";
          left.appendChild(bRe);
        }
        if (diff.nameUpdatedCount > 0) {
          const bNm = doc.createElement("span");
          bNm.textContent = `✎ ${diff.nameUpdatedCount} Ad Değişti`;
          bNm.style.cssText =
            "padding:2px 7px;border-radius:5px;background:#6d28d9;color:#ffffff;font-weight:800;font-size:11px;";
          left.appendChild(bNm);
        }
      } else {
        const bInit = doc.createElement("span");
        bInit.textContent = `${extracted.studentCount} aktif öğrenci`;
        bInit.style.cssText =
          "padding:2px 6px;border-radius:5px;background:#e0f2fe;color:#075985;font-weight:800;font-size:11px;";
        left.appendChild(bInit);
      }

      const closeBtn = doc.createElement("button");
      closeBtn.type = "button";
      closeBtn.id = "ho-roster-banner-close";
      closeBtn.textContent = "✕ İşaretleri Kaldır";
      closeBtn.style.cssText =
        "padding:4px 9px;border-radius:6px;border:1px solid #64748b;background:#ffffff;color:#0f172a;font-size:11px;font-weight:800;cursor:pointer;";
      closeBtn.addEventListener("click", () => clearRosterDiffHighlights(doc));

      banner.appendChild(left);
      banner.appendChild(closeBtn);
      table.parentNode.insertBefore(banner, table);
    }

    return {
      ok: true,
      hadPrevious: diff.hadPrevious,
      hasChanges: diff.hasChanges,
      markedNewRows,
      markedReactivatedRows,
      markedNameUpdatedRows,
      missingShownRows: (diff.missingPreserved || []).length,
      extractedDateTimeTr: extracted.extractedDateTimeTr,
    };
  }

  function setInputValueReliably(inputEl, nextVal) {
    const strVal = String(nextVal);
    try {
      inputEl.focus();
    } catch {}
    const proto =
      inputEl.ownerDocument &&
      inputEl.ownerDocument.defaultView &&
      inputEl.ownerDocument.defaultView.HTMLInputElement
        ? inputEl.ownerDocument.defaultView.HTMLInputElement.prototype
        : typeof window !== "undefined" && window.HTMLInputElement
          ? window.HTMLInputElement.prototype
          : null;
    const desc = proto ? Object.getOwnPropertyDescriptor(proto, "value") : null;
    if (desc && typeof desc.set === "function") {
      try {
        desc.set.call(inputEl, strVal);
      } catch {
        inputEl.value = strVal;
      }
    } else {
      inputEl.value = strVal;
    }
    const EventCtor =
      (inputEl.ownerDocument &&
        inputEl.ownerDocument.defaultView &&
        inputEl.ownerDocument.defaultView.Event) ||
      Event;
    inputEl.dispatchEvent(new EventCtor("input", { bubbles: true }));
    inputEl.dispatchEvent(new EventCtor("change", { bubbles: true }));
    try {
      inputEl.blur();
    } catch {}
  }

  function markScoreInputEl(inputEl, tone) {
    if (!inputEl || !inputEl.style) return;
    if (inputEl.dataset && inputEl.dataset.hoPrevInputBorder === undefined) {
      inputEl.dataset.hoPrevInputBorder = inputEl.style.border || "";
      inputEl.dataset.hoPrevInputBg = inputEl.style.backgroundColor || "";
      inputEl.dataset.hoPrevInputColor = inputEl.style.color || "";
      inputEl.dataset.hoPrevInputFontWeight = inputEl.style.fontWeight || "";
    }
    inputEl.setAttribute("data-ho-input-mark", tone || "ok");
    if (tone === "filled") {
      inputEl.style.border = "2px solid #047857";
      inputEl.style.backgroundColor = "#ecfdf5";
    } else if (tone === "absent") {
      inputEl.style.border = "2px solid #c2410c";
      inputEl.style.backgroundColor = "#fed7aa";
      inputEl.style.color = "#9a3412";
      inputEl.style.fontWeight = "800";
    } else if (tone === "mismatch" || tone === "diff") {
      inputEl.style.border = "2px solid #be123c";
      inputEl.style.backgroundColor = "#fee2e2";
    } else if (tone === "kept") {
      inputEl.style.border = "2px solid #526071";
      inputEl.style.backgroundColor = "#f1f5f9";
    }
  }

  function saveCellHighlightPrevStyle(el) {
    if (!el || !el.style || !el.dataset) return;
    if (el.dataset.hoPrevCellBg === undefined) {
      el.dataset.hoPrevCellBg = el.style.backgroundColor || "";
      el.dataset.hoPrevCellBorder = el.style.border || "";
      el.dataset.hoPrevCellBorderLeft = el.style.borderLeft || "";
      el.dataset.hoPrevCellColor = el.style.color || "";
      el.dataset.hoPrevCellFontWeight = el.style.fontWeight || "";
    }
  }

  function restoreCellHighlight(el) {
    if (!el || !el.style) return;
    if (typeof el.removeAttribute === "function") {
      el.removeAttribute("data-ho-cell-highlight");
    }
    if (el.dataset && el.dataset.hoPrevCellBg !== undefined) {
      el.style.backgroundColor = el.dataset.hoPrevCellBg;
      el.style.border = el.dataset.hoPrevCellBorder;
      el.style.borderLeft = el.dataset.hoPrevCellBorderLeft;
      el.style.color = el.dataset.hoPrevCellColor;
      el.style.fontWeight = el.dataset.hoPrevCellFontWeight;
      delete el.dataset.hoPrevCellBg;
      delete el.dataset.hoPrevCellBorder;
      delete el.dataset.hoPrevCellBorderLeft;
      delete el.dataset.hoPrevCellColor;
      delete el.dataset.hoPrevCellFontWeight;
    }
  }

  function clearScoreVisualHighlights(doc) {
    if (!doc || typeof doc.querySelectorAll !== "function") return 0;
    const marked = doc.querySelectorAll("[data-ho-cell-highlight]");
    let count = 0;
    marked.forEach((el) => {
      restoreCellHighlight(el);
      count++;
    });
    return count;
  }

  function applyCellVisualHighlight(tdEl, kind, options) {
    if (!tdEl || !tdEl.style) return;
    const opts = options || {};
    saveCellHighlightPrevStyle(tdEl);
    if (typeof tdEl.setAttribute === "function") {
      tdEl.setAttribute("data-ho-cell-highlight", kind);
    }
    const inp = opts.styleInput !== false ? findCellScoreInput(tdEl) : null;

    if (kind === "diff_row") {
      tdEl.style.backgroundColor = "#fee2e2";
      if (opts.isFirstCell) tdEl.style.borderLeft = "4px solid #be123c";
    } else if (kind === "diff_cell") {
      tdEl.style.backgroundColor = "#fecaca";
      tdEl.style.border = "2px solid #be123c";
      if (inp && inp.style) {
        saveCellHighlightPrevStyle(inp);
        inp.setAttribute("data-ho-cell-highlight", "diff_cell");
        inp.style.backgroundColor = "#fee2e2";
        inp.style.border = "2px solid #be123c";
      }
    } else if (kind === "empty_row") {
      tdEl.style.backgroundColor = "#fef3c7";
      if (opts.isFirstCell) tdEl.style.borderLeft = "4px solid #d97706";
    } else if (kind === "empty_cell") {
      tdEl.style.backgroundColor = "#fde68a";
      tdEl.style.border = "1.5px solid #d97706";
      if (inp && inp.style) {
        saveCellHighlightPrevStyle(inp);
        inp.setAttribute("data-ho-cell-highlight", "empty_cell");
        inp.style.backgroundColor = "#fffbeb";
        inp.style.border = "1.5px solid #d97706";
      }
    } else if (kind === "absent_g_cell") {
      tdEl.style.backgroundColor = "#fed7aa";
      tdEl.style.border = "2px solid #c2410c";
      tdEl.style.color = "#9a3412";
      tdEl.style.fontWeight = "800";
      if (inp && inp.style) {
        saveCellHighlightPrevStyle(inp);
        inp.setAttribute("data-ho-cell-highlight", "absent_g_cell");
        inp.style.backgroundColor = "#fed7aa";
        inp.style.border = "2px solid #c2410c";
        inp.style.color = "#9a3412";
        inp.style.fontWeight = "800";
      }
    }
  }

  function clearRowCellHighlights(cells, options) {
    const opts = options || {};
    const skipInputEl = opts.skipInputEl || null;
    for (let c = 0; c < cells.length; c++) {
      const td = cells[c];
      if (!td) continue;
      if (td.getAttribute && td.getAttribute("data-ho-cell-highlight")) {
        restoreCellHighlight(td);
      }
      const inp = findCellScoreInput(td);
      if (
        inp &&
        inp !== skipInputEl &&
        inp.getAttribute &&
        inp.getAttribute("data-ho-cell-highlight")
      ) {
        restoreCellHighlight(inp);
      }
    }
  }

  function applyRowVisualHighlightsForStudent(cells, rowState) {
    if (!Array.isArray(cells) || cells.length === 0) return;
    const st = rowState || {};
    const rowTone = st.rowTone || "none"; // "diff" | "empty" | "none"
    const diffCols = st.diffColIndices || new Set();
    const emptyCols = st.emptyColIndices || new Set();
    const absentGCols = st.absentGColIndices || new Set();

    clearRowCellHighlights(cells);

    if (rowTone === "diff") {
      for (let c = 0; c < cells.length; c++) {
        applyCellVisualHighlight(cells[c], "diff_row", {
          isFirstCell: c === 0,
          styleInput: false,
        });
      }
      for (const colIdx of diffCols) {
        if (cells[colIdx]) {
          applyCellVisualHighlight(cells[colIdx], "diff_cell", { styleInput: true });
        }
      }
    } else if (rowTone === "empty") {
      for (let c = 0; c < cells.length; c++) {
        applyCellVisualHighlight(cells[c], "empty_row", {
          isFirstCell: c === 0,
          styleInput: false,
        });
      }
      for (const colIdx of emptyCols) {
        if (cells[colIdx] && !absentGCols.has(colIdx)) {
          applyCellVisualHighlight(cells[colIdx], "empty_cell", { styleInput: true });
        }
      }
    }

    // Sınava girmedi (G) olan sınav hücreleri yalnızca kendi sınav hücresinde belirgin turuncu vurgulanır
    for (const colIdx of absentGCols) {
      if (diffCols.has(colIdx)) continue;
      if (cells[colIdx]) {
        applyCellVisualHighlight(cells[colIdx], "absent_g_cell", { styleInput: true });
      }
    }
  }

  function refreshStudentSubrowToneAfterTransfer(doc, rowNo, studentTr, effectiveSlotKeys) {
    if (!doc || !rowNo || !studentTr) return;
    const info = detectEokulPage(doc);
    const cells = getDirectRowCells(studentTr);
    const slots =
      Array.isArray(effectiveSlotKeys) && effectiveSlotKeys.length > 0
        ? effectiveSlotKeys
        : ["yazili_1"];

    const emptyColIndices = new Set();
    const absentGColIndices = new Set();
    const examSlotKeys = ["yazili_1", "yazili_2", "yazili_3"];

    for (const sk of examSlotKeys) {
      const st = info.slotStates[sk];
      if (!st || st.colIdx === null || !cells[st.colIdx]) continue;
      const v = normalizeComparableScoreVal(readCellTextOrInputValue(cells[st.colIdx]));
      if (v === "G") absentGColIndices.add(st.colIdx);
    }

    for (const sk of slots) {
      const st = info.slotStates[sk];
      if (!st || st.colIdx === null || !cells[st.colIdx]) continue;
      const v = normalizeComparableScoreVal(readCellTextOrInputValue(cells[st.colIdx]));
      if (!v) emptyColIndices.add(st.colIdx);
      else if (v === "G" && sk.startsWith("yazili_")) absentGColIndices.add(st.colIdx);
    }

    // Satırdaki mevcut td vurgularını güncelle (doldurulan input'un yeşil çerçevesini koru)
    const filledInputs = new Map();
    for (let c = 0; c < cells.length; c++) {
      const inp = findCellScoreInput(cells[c]);
      if (inp && inp.getAttribute && inp.getAttribute("data-ho-input-mark")) {
        filledInputs.set(c, {
          el: inp,
          border: inp.style.border,
          bg: inp.style.backgroundColor,
          color: inp.style.color,
          fw: inp.style.fontWeight,
        });
      }
    }

    applyRowVisualHighlightsForStudent(cells, {
      rowTone: emptyColIndices.size > 0 ? "empty" : "none",
      diffColIndices: new Set(),
      emptyColIndices,
      absentGColIndices,
    });

    for (const [cIdx, saved] of filledInputs.entries()) {
      if (absentGColIndices.has(cIdx)) continue;
      saved.el.style.border = saved.border;
      saved.el.style.backgroundColor = saved.bg;
      if (saved.color) saved.el.style.color = saved.color;
      if (saved.fw) saved.el.style.fontWeight = saved.fw;
    }

    // Alt önizleme satırı da artık boş değilse açık sarı-turuncudan sade maviye dönsün
    if (emptyColIndices.size === 0) {
      const subRows = Array.from(doc.querySelectorAll('tr[data-ho-preview-subrow="1"]'));
      const targetSub = subRows.find((tr) => tr.getAttribute("data-ho-for-no") === String(rowNo));
      if (targetSub && targetSub.getAttribute("data-ho-row-tone") === "empty") {
        targetSub.setAttribute("data-ho-row-tone", "normal");
        targetSub.style.backgroundColor = "#f0f9ff";
        targetSub.style.borderBottom = "2px solid #7dd3fc";
        const subCells = getDirectRowCells(targetSub);
        subCells.forEach((td, idx) => {
          td.style.borderColor = "#bae6fd";
          td.style.backgroundColor = absentGColIndices.has(idx) ? "#ffedd5" : "#f0f9ff";
        });
      }
    }
  }

  /**
   * Yüklü puan paketi olmadan (veya aktif sınıfa ait puan paketi henüz yokken) bile
   * e-Okul not tablosundaki G (Sınava Girmedi) sınav hücrelerini turuncu,
   * kısmen not girilmiş sınavlarda notu boş kalan öğrencileri satır boyunca açık sarı-turuncu vurgular.
   */
  function applyEokulPageScoreHighlights(doc, options) {
    const opts = Object.assign({ exclude6000Plus: true }, options || {});
    const info = detectEokulPage(doc);
    if (!info.hasTable) {
      return { ok: false, emptyRowCount: 0, absentGCellCount: 0 };
    }
    const table = findGradeTable(doc);
    const rows = getDirectTableRows(table);
    const { noColIdx, nameColIdx } = info.headerInfo;
    const examSlotKeys = ["yazili_1", "yazili_2", "yazili_3"];

    clearScoreVisualHighlights(doc);

    // Hangi sınav sütunlarında en az 1 not girilmiş olduğunu tespit et
    const examColIndices = [];
    const filledCountByCol = new Map();
    for (const sk of examSlotKeys) {
      const st = info.slotStates[sk];
      if (!st || st.colIdx === null) continue;
      examColIndices.push({ slotKey: sk, colIdx: st.colIdx });
      filledCountByCol.set(st.colIdx, 0);
    }

    const parsedRows = [];
    for (let i = 1; i < rows.length; i++) {
      const tr = rows[i];
      const cells = getDirectRowCells(tr);
      if (cells.length < 2) continue;
      const rowNo = normalizeNo(readCleanCellText(cells[noColIdx]));
      const rowName = readCleanCellText(cells[nameColIdx]);
      if (!rowNo || !rowName) continue;
      const is6000 = Boolean(opts.exclude6000Plus && isStudentNumber6000Plus(rowNo));
      const valsByCol = new Map();
      for (const { colIdx } of examColIndices) {
        if (!cells[colIdx]) continue;
        const val = normalizeComparableScoreVal(readCellTextOrInputValue(cells[colIdx]));
        valsByCol.set(colIdx, val);
        if (val !== "" && !is6000) {
          filledCountByCol.set(colIdx, (filledCountByCol.get(colIdx) || 0) + 1);
        }
      }
      parsedRows.push({ tr, cells, rowNo, is6000, valsByCol });
    }

    const activeGradedCols = new Set(
      examColIndices
        .filter(({ colIdx }) => (filledCountByCol.get(colIdx) || 0) > 0)
        .map(({ colIdx }) => colIdx)
    );

    let emptyRowCount = 0;
    let absentGCellCount = 0;

    for (const pr of parsedRows) {
      const emptyCols = new Set();
      const absentGCols = new Set();
      for (const { colIdx } of examColIndices) {
        const val = pr.valsByCol.get(colIdx) || "";
        if (val === "G") {
          absentGCols.add(colIdx);
          absentGCellCount++;
        } else if (!val && !pr.is6000 && activeGradedCols.has(colIdx)) {
          emptyCols.add(colIdx);
        }
      }
      if (emptyCols.size > 0 || absentGCols.size > 0) {
        if (emptyCols.size > 0) emptyRowCount++;
        applyRowVisualHighlightsForStudent(pr.cells, {
          rowTone: emptyCols.size > 0 ? "empty" : "none",
          diffColIndices: new Set(),
          emptyColIndices: emptyCols,
          absentGColIndices: absentGCols,
        });
      }
    }

    return { ok: true, emptyRowCount, absentGCellCount };
  }

  function syncInlineSubrowPillState(doc, rowNo, slotKey, displayVal, tone) {
    if (!doc || !rowNo || !slotKey) return;
    const subRows = Array.from(doc.querySelectorAll('tr[data-ho-preview-subrow="1"]'));
    const targetSub = subRows.find((tr) => tr.getAttribute("data-ho-for-no") === String(rowNo));
    if (!targetSub) return;
    const btns = Array.from(targetSub.querySelectorAll("button[data-ho-transfer-one]"));
    const btn = btns.find((b) => b.getAttribute("data-ho-transfer-one") === String(slotKey));
    if (!btn) return;
    if (tone === "filled" || tone === "absent") {
      btn.textContent = `${displayVal} ✓`;
      btn.setAttribute("data-ho-transferred", "1");
      btn.style.background = tone === "absent" ? "#c2410c" : "#0369a1";
      btn.style.borderColor = tone === "absent" ? "#9a3412" : "#075985";
      btn.title = `${displayVal} değeri e-Okul kutusuna aktarıldı (tekrar tıklayarak yeniden yazabilirsiniz).`;
    } else if (tone === "closed") {
      btn.textContent = `${displayVal} ⚠`;
      btn.style.background = "#b45309";
      btn.style.borderColor = "#92400e";
    }
  }

  function clearPageHighlights(doc) {
    if (!doc) return;
    clearScoreVisualHighlights(doc);
    doc.querySelectorAll("[data-ho-row-mark]").forEach((tr) => {
      tr.removeAttribute("data-ho-row-mark");
      if (tr.dataset.hoPrevBg !== undefined) {
        tr.style.backgroundColor = tr.dataset.hoPrevBg;
        delete tr.dataset.hoPrevBg;
      }
      if (tr.dataset.hoPrevBorderLeft !== undefined) {
        tr.style.borderLeft = tr.dataset.hoPrevBorderLeft;
        delete tr.dataset.hoPrevBorderLeft;
      }
      tr.style.outline = "";
    });
    doc.querySelectorAll("[data-ho-input-mark]").forEach((inp) => {
      inp.removeAttribute("data-ho-input-mark");
      if (inp.dataset && inp.dataset.hoPrevInputBorder !== undefined) {
        inp.style.border = inp.dataset.hoPrevInputBorder;
        delete inp.dataset.hoPrevInputBorder;
      }
      if (inp.dataset && inp.dataset.hoPrevInputBg !== undefined) {
        inp.style.backgroundColor = inp.dataset.hoPrevInputBg;
        delete inp.dataset.hoPrevInputBg;
      }
      if (inp.dataset && inp.dataset.hoPrevInputColor !== undefined) {
        inp.style.color = inp.dataset.hoPrevInputColor;
        delete inp.dataset.hoPrevInputColor;
      }
      if (inp.dataset && inp.dataset.hoPrevInputFontWeight !== undefined) {
        inp.style.fontWeight = inp.dataset.hoPrevInputFontWeight;
        delete inp.dataset.hoPrevInputFontWeight;
      }
    });
    doc.querySelectorAll(".ho-inline-status-pill").forEach((el) => el.remove());
    const saveEl = doc.getElementById("IOMToolbarActive1_kaydet_b");
    if (saveEl) {
      saveEl.style.outline = "";
      saveEl.style.backgroundColor = "";
    }
  }

  function attachInlineRowBadge(cellEl, text, bgColor, textColor) {
    if (!cellEl) return;
    const doc = cellEl.ownerDocument;
    const old = cellEl.querySelector(".ho-inline-status-pill");
    if (old) old.remove();
    const pill = doc.createElement("span");
    pill.className = "ho-inline-status-pill";
    pill.textContent = text;
    pill.style.cssText = [
      "display:inline-block",
      "margin-left:4px",
      "padding:1px 5px",
      "border-radius:4px",
      "font-size:10px",
      "font-weight:800",
      "font-family:system-ui,-apple-system,sans-serif",
      "vertical-align:middle",
      `background:${bgColor}`,
      `color:${textColor}`,
    ].join(";");
    cellEl.appendChild(pill);
  }

  function activateSlotAndList(doc, slotKey) {
    const def = resolveSlotDef(slotKey);
    const chk = doc && doc.getElementById(def.checkboxId);
    const listBtn = doc && doc.getElementById("btnListele");
    if (!chk) {
      return {
        ok: false,
        error: `Sayfada "${def.label}" onay kutusu (#${def.checkboxId}) bulunamadı.`,
      };
    }
    chk.checked = true;
    const EventCtor =
      (doc.defaultView && doc.defaultView.Event) || Event;
    chk.dispatchEvent(new EventCtor("change", { bubbles: true }));
    if (listBtn) {
      listBtn.click();
      return {
        ok: true,
        clickedList: true,
        message: `"${def.label}" kutusu işaretlendi ve Listele butonuna basıldı.`,
      };
    }
    return {
      ok: true,
      clickedList: false,
      message: `"${def.label}" kutusu işaretlendi. Şimdi sayfadaki Listele butonuna basın.`,
    };
  }

  function fillScoresIntoPage(doc, scorePacket, options) {
    const parsedCheck =
      scorePacket && scorePacket._contractCheck
        ? { ok: true, packet: scorePacket, compatibility: scorePacket._contractCheck }
        : parseScorePacketByVersion(scorePacket, {
            fallbackSlot: (options && options.targetSlot) || "yazili_1",
          });
    if (!parsedCheck.ok) {
      return {
        ok: false,
        compatibilityStatus: parsedCheck.compatibilityStatus,
        error: parsedCheck.error,
      };
    }
    const normalizedPacket = parsedCheck.packet;

    const opts = Object.assign(
      {
        targetSlot: normalizedPacket.targetSlot || "yazili_1",
        verifyName: true,
        skipAlreadyFilled: true,
        allowAbsentG: true,
        exclude6000Plus: true,
        filterByActiveClass: true,
      },
      options || {}
    );
    const slotDef = resolveSlotDef(opts.targetSlot);
    const info = detectEokulPage(doc);
    if (!info.hasTable) {
      return {
        ok: false,
        error: "Sayfada e-Okul not giriş tablosu (#dgListem) bulunamadı.",
      };
    }

    const slotState = info.slotStates[slotDef.key];
    if (!slotState || slotState.colIdx === null) {
      return {
        ok: false,
        error: `Tabloda "${slotDef.label}" sütunu bulunamadı.`,
      };
    }

    if (slotState.editableCount === 0) {
      return {
        ok: false,
        needsCheckboxActivation: true,
        checkboxId: slotDef.checkboxId,
        slotKey: slotDef.key,
        slotLabel: slotDef.label,
        error: `"${slotDef.label}" kutuları şu an düzenlemeye kapalı (yalnızca salt-okunur görünüyor). Üstten "${slotDef.label}" onay kutusunu (#${slotDef.checkboxId}) işaretleyip "Listele" butonuna bastıktan sonra doldurabilirsiniz.`,
      };
    }

    const rawRows = Array.isArray(normalizedPacket.rows) ? normalizedPacket.rows : [];
    if (rawRows.length === 0) {
      return {
        ok: false,
        error: "Eklentide aktarılacak herhangi bir öğrenci notu bulunmuyor.",
      };
    }

    const activeCanon = info.classMeta.canonicalKey;
    const activeLabel = info.classMeta.shortClassName || info.classMeta.rawLabel || "";
    const idxInfo = buildPacketIndexForActiveClass(
      normalizedPacket,
      activeCanon,
      opts.filterByActiveClass
    );
    if (idxInfo.classMismatch) {
      const clsListText = idxInfo.packetClasses.slice(0, 8).join(", ") +
        (idxInfo.packetClasses.length > 8 ? ` (+${idxInfo.packetClasses.length - 8})` : "");
      return {
        ok: false,
        classMismatch: true,
        noScoresForClass: true,
        activeClassLabel: activeLabel,
        packetClasses: idxInfo.packetClasses,
        error: `${activeLabel} sınıfı için henüz Hızlı Oku'dan aktarılmış bir not bulunmamaktadır. (Eklentide şu an yalnızca ${clsListText} sınıf(lar)ının notları bulunuyor.)`,
      };
    }
    const packetByNo = idxInfo.byNo;
    const matchedClassSubset = idxInfo.matchedClassSubset;

    if (!opts.preserveExistingHighlights) {
      clearPageHighlights(doc);
    }

    const table = findGradeTable(doc);
    const tableRows = getDirectTableRows(table);
    const { noColIdx, nameColIdx } = info.headerInfo;
    const matchedPacketNos = new Set();

    let filledCount = 0;
    let absentCount = 0;
    let mismatchCount = 0;
    let alreadySameCount = 0;
    let skippedDiffCount = 0;
    let skippedFilledCount = 0;
    let skipped6000PlusCount = 0;
    let notFoundInPacketCount = 0;
    let skippedEmptyScoreCount = 0;
    const details = [];

    for (let i = 1; i < tableRows.length; i++) {
      const tr = tableRows[i];
      const cells = getDirectRowCells(tr);
      if (cells.length < 2) continue;

      const rowNo = normalizeNo(readCleanCellText(cells[noColIdx]));
      const rowName = readCleanCellText(cells[nameColIdx]);
      if (!rowNo || !rowName) continue;

      if (opts.exclude6000Plus && isStudentNumber6000Plus(rowNo)) {
        skipped6000PlusCount++;
        attachInlineRowBadge(cells[nameColIdx], "6000+ Muaf", "#526071", "#ffffff");
        details.push({
          schoolNumber: rowNo,
          pageName: rowName,
          outcome: "SKIPPED_6000_PLUS",
          message:
            "6000 ve üzeri okul numarası — varsayılan koruma açık olduğu için not/performans girişi yapılmadı.",
        });
        continue;
      }

      const inputEl = findCellScoreInput(cells[slotState.colIdx]);
      if (!inputEl) continue;

      const pktRow = packetByNo.get(rowNo);
      if (!pktRow) {
        notFoundInPacketCount++;
        details.push({
          schoolNumber: rowNo,
          pageName: rowName,
          outcome: "NOT_IN_PACKET",
          message: "Bu öğrenci için not bulunmuyor (dokunulmadı).",
        });
        continue;
      }

      matchedPacketNos.add(rowNo);
      if (tr.dataset.hoPrevBorderLeft === undefined) {
        tr.dataset.hoPrevBorderLeft = tr.style.borderLeft || "";
      }
      tr.setAttribute("data-ho-row-mark", "1");

      const nameEval = opts.verifyName
        ? evaluateNameMatchForSameNumber(rowName, pktRow.fullName)
        : { compatible: true, reason: "skipped", similarityPercent: 100 };
      if (!nameEval.compatible) {
        mismatchCount++;
        tr.style.borderLeft = "4px solid #be123c";
        markScoreInputEl(inputEl, "mismatch");
        attachInlineRowBadge(cells[nameColIdx], "İsim Uyuşmadı!", "#be123c", "#ffffff");
        details.push({
          schoolNumber: rowNo,
          pageName: rowName,
          packetName: pktRow.fullName,
          similarityPercent: nameEval.similarityPercent,
          outcome: "MISMATCH",
          message: `Numara tutuyor fakat Ad Soyad uyuşmuyor (e-Okul: "${rowName}" · Hızlı Oku: "${pktRow.fullName}" · Benzerlik %${nameEval.similarityPercent}) — güvenlik nedeniyle atlandı.`,
        });
        continue;
      }

      const currentVal = readCellTextOrInputValue(cells[slotState.colIdx]);
      const cmpScore = compareExistingAndTargetScore(currentVal, pktRow);
      if (cmpScore.state === "same") {
        alreadySameCount++;
        skippedFilledCount++;
        if (cmpScore.existingNorm === "G" && slotDef.key.startsWith("yazili_")) {
          applyCellVisualHighlight(cells[slotState.colIdx], "absent_g_cell", { styleInput: true });
        } else {
          markScoreInputEl(inputEl, "kept");
        }
        details.push({
          schoolNumber: rowNo,
          pageName: rowName,
          existingValue: cmpScore.existingNorm,
          outcome: "ALREADY_SAME",
          message: `Kutuda zaten aynı "${cmpScore.existingNorm}" notu mevcut — dokunulmadı.`,
        });
        continue;
      }
      if (opts.skipAlreadyFilled && cmpScore.state === "different") {
        skippedDiffCount++;
        skippedFilledCount++;
        applyRowVisualHighlightsForStudent(cells, {
          rowTone: "diff",
          diffColIndices: new Set([slotState.colIdx]),
          emptyColIndices: new Set(),
          absentGColIndices: new Set(),
        });
        markScoreInputEl(inputEl, "diff");
        attachInlineRowBadge(
          cells[nameColIdx],
          `⚠ Farklı (${cmpScore.existingNorm} ≠ ${cmpScore.targetNorm})`,
          "#be123c",
          "#ffffff"
        );
        details.push({
          schoolNumber: rowNo,
          pageName: rowName,
          existingValue: cmpScore.existingNorm,
          targetValue: cmpScore.targetNorm,
          outcome: "SKIPPED_DIFF",
          message: `Kutuda farklı bir not ("${cmpScore.existingNorm}") var (Hızlı Oku: "${cmpScore.targetNorm}") — mevcut veri korunduğu için değiştirilmedi.`,
        });
        continue;
      }

      const isAbsentG =
        pktRow.status === "ABSENT_G" ||
        String(pktRow.score || "").toUpperCase() === "G";

      if (isAbsentG) {
        if (!opts.allowAbsentG) {
          skippedEmptyScoreCount++;
          details.push({
            schoolNumber: rowNo,
            pageName: rowName,
            outcome: "SKIPPED_ABSENT",
            message: "Girmeyen öğrenci (G yazma kapalı — boş bırakıldı).",
          });
          continue;
        }
        setInputValueReliably(inputEl, "G");
        absentCount++;
        clearRowCellHighlights(cells, { skipInputEl: inputEl });
        if (slotDef.key.startsWith("yazili_")) {
          applyCellVisualHighlight(cells[slotState.colIdx], "absent_g_cell", { styleInput: true });
        }
        markScoreInputEl(inputEl, "absent");
        attachInlineRowBadge(cells[nameColIdx], "G ✓", "#c2410c", "#ffffff");
        syncInlineSubrowPillState(doc, rowNo, slotDef.key, "G", "absent");
        refreshStudentSubrowToneAfterTransfer(doc, rowNo, tr, [slotDef.key]);
        details.push({
          schoolNumber: rowNo,
          pageName: rowName,
          writtenValue: "G",
          outcome: "ABSENT_G",
          message: "Sınava girmedi (G) işlendi.",
        });
        continue;
      }

      const numScore = Number(pktRow.score);
      if (
        pktRow.score === null ||
        pktRow.score === undefined ||
        pktRow.score === "" ||
        !Number.isFinite(numScore) ||
        numScore < 0 ||
        numScore > 100
      ) {
        skippedEmptyScoreCount++;
        details.push({
          schoolNumber: rowNo,
          pageName: rowName,
          outcome: "SKIPPED_EMPTY",
          message: "Geçerli 0–100 puan bulunmadığı için boş bırakıldı.",
        });
        continue;
      }

      const intScore = Math.round(numScore);
      setInputValueReliably(inputEl, String(intScore));
      filledCount++;
      clearRowCellHighlights(cells, { skipInputEl: inputEl });
      markScoreInputEl(inputEl, "filled");
      attachInlineRowBadge(cells[nameColIdx], `${intScore} ✓`, "#047857", "#ffffff");
      syncInlineSubrowPillState(doc, rowNo, slotDef.key, String(intScore), "filled");
      refreshStudentSubrowToneAfterTransfer(doc, rowNo, tr, [slotDef.key]);
      details.push({
        schoolNumber: rowNo,
        pageName: rowName,
        writtenValue: intScore,
        outcome: "FILLED",
        message: `${intScore} puan yazıldı.`,
      });
    }

    const unmatchedInPage = [];
    for (const [k, r] of packetByNo.entries()) {
      if (!matchedPacketNos.has(k)) {
        if (opts.exclude6000Plus && isStudentNumber6000Plus(k)) continue;
        unmatchedInPage.push({
          schoolNumber: k,
          fullName: r.fullName || "",
          score: r.status === "ABSENT_G" ? "G" : r.score,
          className: r.className || "",
          statusNote:
            "Hızlı Oku paketinde yer alıyor ancak bu e-Okul sayfasında bulunamadı (nakil/ayrılmış veya farklı şube olabilir).",
        });
      }
    }

    const saveEl = doc.getElementById("IOMToolbarActive1_kaydet_b");
    if (saveEl && (filledCount > 0 || absentCount > 0)) {
      saveEl.style.outline = "3px solid #047857";
      saveEl.style.backgroundColor = "#dcfce7";
    }

    return {
      ok: true,
      slotKey: slotDef.key,
      slotLabel: slotDef.label,
      schemaVersion: normalizedPacket.schemaVersion,
      activeClassLabel: info.classMeta.shortClassName || info.classMeta.rawLabel || "",
      matchedClassSubset,
      filledCount,
      absentCount,
      mismatchCount,
      alreadySameCount,
      skippedDiffCount,
      skippedFilledCount,
      skipped6000PlusCount,
      missingNumberCount: idxInfo.missingNumberRows.length,
      missingNumberRows: idxInfo.missingNumberRows,
      notFoundInPacketCount,
      skippedEmptyScoreCount,
      unmatchedInPage,
      details,
    };
  }

  function clearInlinePreviewRows(doc) {
    if (!doc) return 0;
    clearScoreVisualHighlights(doc);
    const removed = doc.querySelectorAll('tr[data-ho-preview-subrow="1"]');
    const count = removed.length;
    removed.forEach((tr) => tr.remove());
    const banner = doc.getElementById("ho-inline-preview-banner");
    if (banner) banner.remove();
    return count;
  }

  function normalizePacketsBySlot(packetsInput, fallbackSlot) {
    const out = {};
    if (!packetsInput || typeof packetsInput !== "object") return out;
    if (Array.isArray(packetsInput.rows)) {
      const checked = parseScorePacketByVersion(packetsInput, { fallbackSlot });
      if (checked.ok) {
        out[checked.packet.targetSlot] = checked.packet;
      }
      return out;
    }
    for (const [rawKey, pkt] of Object.entries(packetsInput)) {
      if (pkt && typeof pkt === "object" && Array.isArray(pkt.rows)) {
        const checked = parseScorePacketByVersion(pkt, {
          fallbackSlot: rawKey || fallbackSlot || "yazili_1",
        });
        if (checked.ok) {
          const slotKey = resolveSlotDef(rawKey || checked.packet.targetSlot).key;
          out[slotKey] = Object.assign({}, checked.packet, { targetSlot: slotKey });
        }
      }
    }
    return out;
  }

  function summarizePacketClasses(pkt, activeCanon) {
    const rawRows = Array.isArray(pkt && pkt.rows) ? pkt.rows : [];
    const countsByCanon = new Map();
    const labelByCanon = new Map();
    let labeledRows = 0;

    for (const r of rawRows) {
      const rawCls = String((r && r.className) || "").trim();
      if (!rawCls) continue;
      labeledRows++;
      const cm = parseEokulClassLabel(rawCls);
      const key = cm.canonicalKey || asciiFoldTr(rawCls);
      if (!key) continue;
      if (!labelByCanon.has(key)) {
        labelByCanon.set(key, cm.shortClassName || rawCls);
      }
      countsByCanon.set(key, (countsByCanon.get(key) || 0) + 1);
    }

    const entries = Array.from(labelByCanon.entries())
      .map(([canonKey, label]) => ({
        canonicalKey: canonKey,
        label,
        count: countsByCanon.get(canonKey) || 0,
      }))
      .sort((a, b) => a.label.localeCompare(b.label, "tr", { numeric: true }));

    const cleanActive = String(activeCanon || "").trim();
    const activeEntry = cleanActive
      ? entries.find((e) => e.canonicalKey === cleanActive) || null
      : null;

    return {
      hasClassLabels: labeledRows > 0 && entries.length > 0,
      totalRows: rawRows.length,
      classCount: entries.length,
      classes: entries.map((e) => e.label),
      entries,
      hasActiveClass: !cleanActive || !entries.length || Boolean(activeEntry),
      activeClassRowCount: activeEntry ? activeEntry.count : 0,
      classMismatch: Boolean(cleanActive && entries.length > 0 && !activeEntry),
    };
  }

  function buildPacketIndexForActiveClass(pkt, activeCanon, filterByActiveClass) {
    const rawRows = Array.isArray(pkt && pkt.rows) ? pkt.rows : [];
    const summary = summarizePacketClasses(pkt, activeCanon);
    let candidateRows = rawRows;
    let matchedClassSubset = false;
    let classMismatch = false;

    if (filterByActiveClass && activeCanon && summary.hasClassLabels) {
      const sameClass = rawRows.filter((r) => {
        const cm = parseEokulClassLabel(r.className || "");
        return cm.canonicalKey && cm.canonicalKey === activeCanon;
      });
      if (sameClass.length > 0) {
        candidateRows = sameClass;
        matchedClassSubset = true;
      } else {
        // Açık e-Okul sınıfı bu JSON paketinde hiç yok — başka sınıftan yanlış eşleştirme yapma!
        candidateRows = [];
        classMismatch = true;
      }
    }

    const byNo = new Map();
    const missingNumberRows = [];
    for (const r of candidateRows) {
      const k = normalizeNo(r.schoolNumber || r.studentNumber || r.no);
      if (k) {
        byNo.set(k, r);
      } else {
        missingNumberRows.push({
          fullName: String(r.fullName || "").trim(),
          score: r.status === "ABSENT_G" ? "G" : r.score,
          className: String(r.className || "").trim(),
          status: r.status || "MISSING_NO",
          statusNote:
            "Okul numarası boş/eksik olduğu için güvenlik nedeniyle otomatik eşleştirilmedi; Hızlı Oku'da okul numarasını tamamlayın.",
        });
      }
    }
    return {
      byNo,
      missingNumberRows,
      matchedClassSubset,
      classMismatch,
      packetClasses: summary.classes,
      classSummary: summary,
      totalRows: candidateRows.length,
    };
  }

  function transferSingleCellScore(doc, studentTr, slotKey, pktRow, options) {
    const opts = Object.assign(
      {
        verifyName: true,
        skipAlreadyFilled: true,
        allowAbsentG: true,
        exclude6000Plus: true,
      },
      options || {}
    );
    const info = detectEokulPage(doc);
    const slotDef = resolveSlotDef(slotKey);
    const slotState = info.slotStates[slotDef.key];
    if (!slotState || slotState.colIdx === null) {
      return { ok: false, error: `"${slotDef.label}" sütunu bulunamadı.` };
    }
    const cells = getDirectRowCells(studentTr);
    const rowNo = normalizeNo(readCleanCellText(cells[info.headerInfo.noColIdx]));
    const rowName = readCleanCellText(cells[info.headerInfo.nameColIdx]);

    if (opts.exclude6000Plus && isStudentNumber6000Plus(rowNo)) {
      return {
        ok: false,
        outcome: "SKIPPED_6000_PLUS",
        schoolNumber: rowNo,
        error:
          "6000 ve üzeri okul numaralı öğrencilerde not/performans girişi varsayılan olarak kapalıdır.",
      };
    }

    const nameEval = opts.verifyName
      ? evaluateNameMatchForSameNumber(rowName, pktRow.fullName)
      : { compatible: true, reason: "skipped", similarityPercent: 100 };
    if (!nameEval.compatible) {
      return {
        ok: false,
        outcome: "MISMATCH",
        similarityPercent: nameEval.similarityPercent,
        error: `Ad Soyad uyuşmadığı için güvenlik nedeniyle aktarılmadı (e-Okul: "${rowName}" · Hızlı Oku: "${pktRow.fullName}" · Benzerlik %${nameEval.similarityPercent}).`,
      };
    }

    const inputEl = findCellScoreInput(cells[slotState.colIdx]);
    if (!inputEl) {
      return {
        ok: false,
        needsCheckboxActivation: true,
        checkboxId: slotDef.checkboxId,
        slotKey: slotDef.key,
        slotLabel: slotDef.label,
        error: `"${slotDef.label}" veri girişi şu an pasif (salt-okunur). Giriş açıldığında puanın kendisine tıklayarak aktarabilirsiniz.`,
      };
    }

    const curVal = readCellTextOrInputValue(cells[slotState.colIdx]);
    const cmpSingle = compareExistingAndTargetScore(curVal, pktRow);
    if (cmpSingle.state === "same") {
      return {
        ok: true,
        outcome: "ALREADY_SAME",
        existingValue: cmpSingle.existingNorm,
        message: `e-Okul kutusunda zaten aynı "${cmpSingle.existingNorm}" notu kayıtlı — dokunulmadı.`,
      };
    }
    if (opts.skipAlreadyFilled && cmpSingle.state === "different") {
      return {
        ok: false,
        outcome: "SKIPPED_DIFF",
        existingValue: cmpSingle.existingNorm,
        targetValue: cmpSingle.targetNorm,
        error: `e-Okul'da farklı not ("${cmpSingle.existingNorm}") mevcut (Hızlı Oku: "${cmpSingle.targetNorm}") — mevcut veri koruması açık olduğu için üzerine yazılmadı.`,
      };
    }

    const isAbsentG =
      pktRow.status === "ABSENT_G" ||
      String(pktRow.score || "").toUpperCase() === "G";

    if (isAbsentG) {
      if (!opts.allowAbsentG) {
        return { ok: false, outcome: "SKIPPED_ABSENT", error: "G yazma kapalı." };
      }
      setInputValueReliably(inputEl, "G");
      clearRowCellHighlights(cells, { skipInputEl: inputEl });
      if (slotDef.key.startsWith("yazili_")) {
        applyCellVisualHighlight(cells[slotState.colIdx], "absent_g_cell", { styleInput: true });
      }
      markScoreInputEl(inputEl, "absent");
      attachInlineRowBadge(cells[info.headerInfo.nameColIdx], "G ✓", "#c2410c", "#ffffff");
      refreshStudentSubrowToneAfterTransfer(doc, rowNo, studentTr, opts.activeSlots || [slotDef.key]);
      const saveEl = doc.getElementById("IOMToolbarActive1_kaydet_b");
      if (saveEl) {
        saveEl.style.outline = "3px solid #047857";
        saveEl.style.backgroundColor = "#dcfce7";
      }
      return { ok: true, outcome: "ABSENT_G", writtenValue: "G", schoolNumber: rowNo };
    }

    const numScore = Number(pktRow.score);
    if (
      pktRow.score === null ||
      pktRow.score === undefined ||
      pktRow.score === "" ||
      !Number.isFinite(numScore) ||
      numScore < 0 ||
      numScore > 100
    ) {
      return { ok: false, outcome: "SKIPPED_EMPTY", error: "Geçerli 0–100 puan yok." };
    }

    const intScore = Math.round(numScore);
    setInputValueReliably(inputEl, String(intScore));
    clearRowCellHighlights(cells, { skipInputEl: inputEl });
    markScoreInputEl(inputEl, "filled");
    attachInlineRowBadge(cells[info.headerInfo.nameColIdx], `${intScore} ✓`, "#047857", "#ffffff");
    refreshStudentSubrowToneAfterTransfer(doc, rowNo, studentTr, opts.activeSlots || [slotDef.key]);
    const saveEl = doc.getElementById("IOMToolbarActive1_kaydet_b");
    if (saveEl) {
      saveEl.style.outline = "3px solid #047857";
      saveEl.style.backgroundColor = "#dcfce7";
    }
    return { ok: true, outcome: "FILLED", writtenValue: intScore, schoolNumber: rowNo };
  }

  function renderInlinePreviewRows(doc, packetsInput, options) {
    const opts = Object.assign(
      {
        selectedSlots: null,
        fallbackSlot: "yazili_1",
        verifyName: true,
        skipAlreadyFilled: true,
        allowAbsentG: true,
        exclude6000Plus: true,
        filterByActiveClass: true,
        showTopBanner: true,
        onTransferEvent: null,
        onExclude6000Change: null,
      },
      options || {}
    );

    const info = detectEokulPage(doc);
    if (!info.hasTable) {
      return {
        ok: false,
        error: "Sayfada e-Okul not giriş tablosu (#dgListem) bulunamadı.",
      };
    }

    clearInlinePreviewRows(doc);

    const packetsBySlot = normalizePacketsBySlot(packetsInput, opts.fallbackSlot);
    const availableSlotKeys = Object.keys(packetsBySlot);
    if (availableSlotKeys.length === 0) {
      return {
        ok: false,
        error: "Satır altında gösterilecek yüklü bir not listesi bulunmuyor.",
      };
    }

    const requestedSlots =
      Array.isArray(opts.selectedSlots) && opts.selectedSlots.length > 0
        ? opts.selectedSlots
            .map((k) => resolveSlotDef(k).key)
            .filter((k) => Boolean(packetsBySlot[k]))
        : availableSlotKeys;

    const activeSlots = requestedSlots.length > 0 ? requestedSlots : availableSlotKeys;
    const validSlots = activeSlots.filter((k) => {
      const st = info.slotStates[k];
      return st && st.colIdx !== null;
    });

    if (validSlots.length === 0) {
      return {
        ok: false,
        error: "Seçili not sütunu bu e-Okul tablosunda bulunamadı.",
      };
    }

    const activeCanon = info.classMeta.canonicalKey;
    const activeLabel = info.classMeta.shortClassName || info.classMeta.rawLabel || "";
    const allValidLoadedSlots = availableSlotKeys.filter((k) => {
      const st = info.slotStates[k];
      return st && st.colIdx !== null;
    });

    const indexBySlot = {};
    for (const slotKey of validSlots) {
      indexBySlot[slotKey] = buildPacketIndexForActiveClass(
        packetsBySlot[slotKey],
        activeCanon,
        opts.filterByActiveClass
      );
    }

    // Seçili sütun(lar)da bu sınıf yoksa ancak yüklü başka bir sütunda bu sınıfın notları varsa otomatik onu dahil et
    let effectiveValidSlots = validSlots;
    if (
      validSlots.length > 0 &&
      validSlots.every((k) => Boolean(indexBySlot[k] && indexBySlot[k].classMismatch))
    ) {
      const matchingOtherSlots = [];
      for (const sk of allValidLoadedSlots) {
        if (indexBySlot[sk]) continue;
        const idxOther = buildPacketIndexForActiveClass(
          packetsBySlot[sk],
          activeCanon,
          opts.filterByActiveClass
        );
        if (!idxOther.classMismatch && idxOther.byNo.size > 0) {
          indexBySlot[sk] = idxOther;
          matchingOtherSlots.push(sk);
        }
      }
      if (matchingOtherSlots.length > 0) {
        effectiveValidSlots = matchingOtherSlots;
      }
    }

    const allSlotsClassMismatched =
      effectiveValidSlots.length > 0 &&
      effectiveValidSlots.every((k) => Boolean(indexBySlot[k] && indexBySlot[k].classMismatch));

    const table = findGradeTable(doc);

    const hasAnyMatchedStudentOnPage = (() => {
      if (allSlotsClassMismatched) return false;
      const tblRows = getDirectTableRows(table);
      const { noColIdx: nIdx, nameColIdx: nmIdx } = info.headerInfo;
      for (let i = 1; i < tblRows.length; i++) {
        const c = getDirectRowCells(tblRows[i]);
        if (c.length < 2) continue;
        const rNo = normalizeNo(readCleanCellText(c[nIdx]));
        const rNm = readCleanCellText(c[nmIdx]);
        if (!rNo || !rNm) continue;
        for (const sk of effectiveValidSlots) {
          if (indexBySlot[sk].byNo.has(rNo)) return true;
        }
      }
      return false;
    })();

    // Açık sınıf için eklentide yüklü not yoksa boş alt satırlar basmak yerine sade ve anlaşılır bir bilgilendirme göster (yönlendirme yapma)
    if (allSlotsClassMismatched || !hasAnyMatchedStudentOnPage) {
      const allPacketClasses = Array.from(
        new Set(effectiveValidSlots.flatMap((k) => indexBySlot[k].packetClasses || []))
      );
      const clsPreview =
        allPacketClasses.slice(0, 8).join(", ") +
        (allPacketClasses.length > 8 ? ` (+${allPacketClasses.length - 8} sınıf daha)` : "");
      const infoMsg = `${activeLabel} sınıfı için henüz Hızlı Oku'dan aktarılmış bir not bulunmamaktadır.`;

      if (opts.showTopBanner && table && table.parentNode) {
        const banner = doc.createElement("div");
        banner.id = "ho-inline-preview-banner";
        banner.style.cssText =
          "display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:8px 11px;margin:6px 0;border-radius:8px;border:1.5px solid #0369a1;background:#f0f9ff;color:#0f172a;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:12px;";

        const left = doc.createElement("div");
        left.style.cssText = "display:flex;flex-direction:column;gap:3px;min-width:0;flex:1 1 320px;";
        left.innerHTML = `<div style="display:flex;flex-wrap:wrap;align-items:center;gap:6px">
            <span style="padding:2px 7px;border-radius:5px;background:#0369a1;color:#ffffff;font-weight:800;font-size:11px">ℹ Bilgi</span>
            <strong style="font-size:12px;color:#0f172a">${activeLabel} sınıfı için aktarılmış herhangi bir not bulunmamaktadır.</strong>
          </div>
          ${
            clsPreview
              ? `<div style="font-size:11px;color:#334155">Şu an eklentide yalnızca <strong>${clsPreview}</strong> sınıf(lar)ının notları yüklüdür. <strong>${activeLabel}</strong> notlarını Hızlı Oku'dan eklentiye aktardığınızda burada otomatik görünecektir.</div>`
              : `<div style="font-size:11px;color:#334155"><strong>${activeLabel}</strong> notlarını Hızlı Oku'dan eklentiye aktardığınızda burada otomatik görünecektir.</div>`
          }`;

        const right = doc.createElement("div");
        right.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:5px;";

        const closeBtn = doc.createElement("button");
        closeBtn.type = "button";
        closeBtn.id = "ho-banner-remove-preview";
        closeBtn.textContent = "✕ Kapat";
        closeBtn.style.cssText =
          "padding:4px 9px;border-radius:6px;border:1px solid #64748b;background:#ffffff;color:#0f172a;font-size:11px;font-weight:800;cursor:pointer;";
        closeBtn.addEventListener("click", () => clearInlinePreviewRows(doc));
        right.appendChild(closeBtn);

        banner.appendChild(left);
        banner.appendChild(right);
        table.parentNode.insertBefore(banner, table);
      }

      return {
        ok: false,
        classMismatch: true,
        noScoresForClass: true,
        activeClassLabel: activeLabel,
        packetClasses: allPacketClasses,
        insertedRows: 0,
        matchedStudents: 0,
        readyToTransferStudents: 0,
        sameScoreStudents: 0,
        diffScoreStudents: 0,
        absentStudents: 0,
        mismatchStudents: 0,
        unmatchedStudents: info.studentRowCount,
        selectedSlots: effectiveValidSlots,
        selectedSlotLabels: effectiveValidSlots.map((k) => resolveSlotDef(k).label),
        isReadOnlyMode: true,
        error: infoMsg,
      };
    }

    const rows = getDirectTableRows(table);
    const headerCells = rows.length > 0 ? getDirectRowCells(rows[0]) : [];
    const totalCols = Math.max(headerCells.length, 3);
    const { noColIdx, nameColIdx } = info.headerInfo;

    const colIdxToSlotKey = new Map();
    for (const slotKey of effectiveValidSlots) {
      const colIdx = info.slotStates[slotKey].colIdx;
      colIdxToSlotKey.set(colIdx, slotKey);
    }

    let insertedRows = 0;
    let matchedStudents = 0;
    let readyToTransferStudents = 0;
    let sameScoreStudents = 0;
    let diffScoreStudents = 0;
    let emptyScoreStudents = 0;
    let absentStudents = 0;
    let mismatchStudents = 0;
    let skipped6000PlusStudents = 0;
    let unmatchedStudents = 0;
    const examSlotKeysForAbsent = ["yazili_1", "yazili_2", "yazili_3"];
    const missingNumberRowsAll = [];
    for (const slotKey of effectiveValidSlots) {
      const missingForSlot = (indexBySlot[slotKey] && indexBySlot[slotKey].missingNumberRows) || [];
      for (const mr of missingForSlot) {
        missingNumberRowsAll.push(Object.assign({ slotKey }, mr));
      }
    }
    const missingNumberCount = missingNumberRowsAll.length;
    let editableSlotCount = 0;
    let lockedNoticeSlotCount = 0;

    for (const slotKey of effectiveValidSlots) {
      if ((info.slotStates[slotKey] && info.slotStates[slotKey].editableCount) > 0) {
        editableSlotCount++;
      }
      if (info.slotStates[slotKey] && info.slotStates[slotKey].lockedByNotice) {
        lockedNoticeSlotCount++;
      }
    }
    const isReadOnlyMode = editableSlotCount === 0;
    const hasEokulLockNotice = lockedNoticeSlotCount > 0;

    for (let i = 1; i < rows.length; i++) {
      const studentTr = rows[i];
      const cells = getDirectRowCells(studentTr);
      if (cells.length < 2) continue;

      const rowNo = normalizeNo(readCleanCellText(cells[noColIdx]));
      const rowName = readCleanCellText(cells[nameColIdx]);
      if (!rowNo || !rowName) continue;

      const isExcluded6000Row = Boolean(opts.exclude6000Plus && isStudentNumber6000Plus(rowNo));

      let rowHasAnyMatch = false;
      let rowHasMismatch = false;
      let rowHasAbsent = false;
      let rowHasDiff = false;
      let rowHasReady = false;
      let rowSameCount = 0;
      const sourceHints = [];
      const diffHints = [];
      const rowSlotMatches = [];
      const diffColIndices = new Set();
      const emptyColIndices = new Set();
      const absentGColIndices = new Set();

      // e-Okul'da halihazırda 'G' (Sınava Girmedi) girilmiş sınav hücrelerini (sadece o sınav hücresi!) tespit et
      for (const exSk of examSlotKeysForAbsent) {
        const exSt = info.slotStates[exSk];
        if (!exSt || exSt.colIdx === null || !cells[exSt.colIdx]) continue;
        const exVal = normalizeComparableScoreVal(readCellTextOrInputValue(cells[exSt.colIdx]));
        if (exVal === "G") {
          absentGColIndices.add(exSt.colIdx);
          if (effectiveValidSlots.includes(exSk)) rowHasAbsent = true;
        }
      }

      if (!isExcluded6000Row) {
        for (const slotKey of effectiveValidSlots) {
          const slotColIdx = info.slotStates[slotKey].colIdx;
          const existingRaw = readCellTextOrInputValue(cells[slotColIdx]);
          const existingNorm = normalizeComparableScoreVal(existingRaw);
          if (!existingNorm) {
            emptyColIndices.add(slotColIdx);
          }

          const pktRow = indexBySlot[slotKey].byNo.get(rowNo) || null;
          if (!pktRow) continue;
          const nameEval = opts.verifyName
            ? evaluateNameMatchForSameNumber(rowName, pktRow.fullName)
            : { compatible: true, reason: "skipped", similarityPercent: 100 };
          if (!nameEval.compatible) {
            rowHasMismatch = true;
            rowSlotMatches.push({ slotKey, pktRow, mismatch: true, nameEval });
          } else {
            rowHasAnyMatch = true;
            const scoreCmp = compareExistingAndTargetScore(existingRaw, pktRow);
            const isAbs =
              pktRow.status === "ABSENT_G" || String(pktRow.score || "").toUpperCase() === "G";
            if (isAbs && scoreCmp.state !== "different") {
              rowHasAbsent = true;
              if (slotKey.startsWith("yazili_")) {
                absentGColIndices.add(slotColIdx);
              }
            }
            if (scoreCmp.state === "same") {
              rowSameCount++;
            } else if (scoreCmp.state === "different") {
              rowHasDiff = true;
              diffColIndices.add(slotColIdx);
              const slotDef = resolveSlotDef(slotKey);
              diffHints.push(
                `${effectiveValidSlots.length > 1 ? `${slotDef.label}: ` : ""}e-Okul ${scoreCmp.existingNorm} ≠ Hızlı Oku ${scoreCmp.targetNorm}`
              );
            } else {
              rowHasReady = true;
            }
            if (pktRow.sourceNote) {
              const slotDef = resolveSlotDef(slotKey);
              sourceHints.push(
                effectiveValidSlots.length > 1
                  ? `${slotDef.label}: ${pktRow.sourceNote}`
                  : pktRow.sourceNote
              );
            } else if (typeof pktRow.rawScore === "number" && pktRow.bonusDelta > 0) {
              sourceHints.push(`Ham ${pktRow.rawScore} (+${pktRow.bonusDelta} Ek)`);
            }
            rowSlotMatches.push({
              slotKey,
              pktRow,
              mismatch: false,
              isAbsentG: isAbs,
              nameEval,
              scoreCmp,
            });
          }
        }
      }

      const rowHasEmptyScore = Boolean(!isExcluded6000Row && emptyColIndices.size > 0);
      const rowAllSame = Boolean(
        rowHasAnyMatch && !rowHasMismatch && !rowHasDiff && !rowHasReady && rowSameCount > 0
      );

      // e-Okul öğrenci satırına satır boyunca renk vurgularını uygula (td tabanlı — e-Okul hover ile bozulmaz!)
      // - Çarpıklık (farklı not): Satır boyunca açık kırmızı + ilgili sınav hücresi koyu kırmızı
      // - Notu girilmemiş (boş alan): Satır boyunca açık sarı-turuncu
      // - Sınava girmeyen (G): SADECE o sınav hücresi turuncu (satırın geri kalanı boyanmaz!)
      const studentRowTone = isExcluded6000Row
        ? "none"
        : rowHasDiff
          ? "diff"
          : rowHasEmptyScore
            ? "empty"
            : "none";
      applyRowVisualHighlightsForStudent(cells, {
        rowTone: studentRowTone,
        diffColIndices,
        emptyColIndices,
        absentGColIndices,
      });

      const subRowTone = isExcluded6000Row
        ? "excluded"
        : rowHasDiff
          ? "diff"
          : rowHasEmptyScore
            ? "empty"
            : "normal";

      const subTr = doc.createElement("tr");
      subTr.setAttribute("data-ho-preview-subrow", "1");
      subTr.setAttribute("data-ho-for-no", rowNo);
      subTr.setAttribute("data-ho-row-tone", subRowTone);
      subTr.style.cssText =
        subRowTone === "excluded"
          ? "background-color:#f8fafc;color:#1e293b;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:11px;border-bottom:2px solid #cbd5e1;"
          : subRowTone === "diff"
            ? "background-color:#fef2f2;color:#991b1b;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:11px;border-bottom:2px solid #be123c;"
            : subRowTone === "empty"
              ? "background-color:#fffbeb;color:#0f172a;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:11px;border-bottom:2px solid #f59e0b;"
              : "background-color:#f0f9ff;color:#0f172a;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:11px;border-bottom:2px solid #7dd3fc;";

      if (rowHasEmptyScore) emptyScoreStudents++;
      if (rowHasAbsent && !isExcluded6000Row) absentStudents++;

      if (isExcluded6000Row) {
        skipped6000PlusStudents++;
      } else if (rowHasMismatch) {
        mismatchStudents++;
      } else if (rowHasAnyMatch) {
        matchedStudents++;
        if (rowHasDiff) diffScoreStudents++;
        else if (rowAllSame) sameScoreStudents++;
        else readyToTransferStudents++;
      } else {
        unmatchedStudents++;
      }

      const matchBySlot = new Map(rowSlotMatches.map((m) => [m.slotKey, m]));

      for (let c = 0; c < totalCols; c++) {
        const td = doc.createElement("td");
        td.style.cssText =
          subRowTone === "excluded"
            ? "padding:3px 5px;vertical-align:middle;border:1px solid #cbd5e1;background-color:#f8fafc;color:#1e293b;"
            : subRowTone === "diff"
              ? "padding:3px 5px;vertical-align:middle;border:1px solid #fca5a5;background-color:#fef2f2;color:#991b1b;"
              : subRowTone === "empty"
                ? "padding:3px 5px;vertical-align:middle;border:1px solid #fcd34d;background-color:#fffbeb;color:#0f172a;"
                : "padding:3px 5px;vertical-align:middle;border:1px solid #bae6fd;background-color:#f0f9ff;color:#0f172a;";

        if (c === noColIdx) {
          td.style.textAlign = "left";
          td.style.whiteSpace = "nowrap";
          const tag = doc.createElement("span");
          tag.textContent = isExcluded6000Row ? "🔒 6000+" : "⚡ Hızlı Oku";
          tag.style.cssText = isExcluded6000Row
            ? "display:inline-block;padding:1px 5px;border-radius:4px;background:#526071;color:#ffffff;font-size:10px;font-weight:800;"
            : rowHasDiff
              ? "display:inline-block;padding:1px 5px;border-radius:4px;background:#be123c;color:#ffffff;font-size:10px;font-weight:800;"
              : "display:inline-block;padding:1px 5px;border-radius:4px;background:#0369a1;color:#ffffff;font-size:10px;font-weight:800;";
          td.appendChild(tag);
        } else if (c === nameColIdx) {
          td.style.textAlign = "left";
          if (isExcluded6000Row) {
            const sp6 = doc.createElement("span");
            sp6.textContent = "6000+ Muaf";
            sp6.style.cssText =
              "display:inline-block;padding:1px 5px;border-radius:4px;background:#526071;color:#ffffff;font-size:10px;font-weight:800;margin-right:5px;";
            td.appendChild(sp6);
            const note6 = doc.createElement("span");
            note6.textContent = "Not / performans girişi kapalı (varsayılan)";
            note6.style.cssText = "font-size:10.5px;font-weight:700;color:#475569;";
            td.appendChild(note6);
          } else if (rowHasMismatch) {
            const firstMis = rowSlotMatches.find((m) => m.mismatch);
            const pktNm = firstMis && firstMis.pktRow && firstMis.pktRow.fullName ? firstMis.pktRow.fullName : "";
            const simPct = firstMis && firstMis.nameEval ? firstMis.nameEval.similarityPercent : 0;
            const sp = doc.createElement("span");
            sp.textContent = "⚠ İsim Uyuşmadı — Aktarım Engellendi";
            sp.title = pktNm
              ? `e-Okul: ${rowName} | Hızlı Oku: ${pktNm} (Benzerlik: %${simPct})`
              : "Ad Soyad uyuşmadığı için güvenlik nedeniyle aktarım engellendi.";
            sp.style.cssText =
              "display:inline-block;padding:1px 6px;border-radius:4px;background:#be123c;color:#ffffff;font-size:10px;font-weight:800;margin-right:5px;";
            td.appendChild(sp);
            if (pktNm) {
              const misHint = doc.createElement("span");
              misHint.textContent = `Hızlı Oku: ${pktNm}`;
              misHint.style.cssText = "font-size:10.5px;font-weight:700;color:#b91c1c;";
              td.appendChild(misHint);
            }
          } else if (rowHasDiff) {
            const diffTag = doc.createElement("span");
            diffTag.textContent = "⚠ Farklı Not";
            diffTag.style.cssText =
              "display:inline-block;padding:1px 6px;border-radius:4px;background:#be123c;color:#ffffff;font-size:10px;font-weight:800;margin-right:5px;";
            td.appendChild(diffTag);
            const diffDetail = doc.createElement("span");
            diffDetail.textContent = `${diffHints.join(" · ")} (Mevcut not korundu)`;
            diffDetail.style.cssText = "font-size:10.5px;font-weight:700;color:#b91c1c;";
            td.appendChild(diffDetail);
          } else if (rowAllSame) {
            // Adı Soyadı altında gereksiz "✓ Aynı" ibaresi gösterilmez; sınav puanı sütunu altındaki "✓ Aynı" yeterlidir.
          } else if (rowHasAnyMatch) {
            const okTag = doc.createElement("span");
            okTag.textContent = "✓ Eşleşti";
            okTag.style.cssText =
              "display:inline-block;padding:1px 5px;border-radius:4px;background:#047857;color:#ffffff;font-size:10px;font-weight:800;margin-right:5px;";
            td.appendChild(okTag);
            const detail = doc.createElement("span");
            const uniqueHints = Array.from(new Set(sourceHints));
            detail.textContent =
              uniqueHints.length > 0
                ? uniqueHints.join(" · ")
                : effectiveValidSlots.map((k) => resolveSlotDef(k).label).join(", ");
            detail.style.cssText = "font-size:10.5px;font-weight:700;color:#1e293b;";
            td.appendChild(detail);
          } else if (rowHasEmptyScore) {
            const missTag = doc.createElement("span");
            missTag.textContent = "⚠ Notu Girilmemiş";
            missTag.style.cssText =
              "display:inline-block;padding:1px 6px;border-radius:4px;background:#b45309;color:#ffffff;font-size:10px;font-weight:800;margin-right:5px;";
            td.appendChild(missTag);
            const noneSp = doc.createElement("span");
            noneSp.textContent = "Bu öğrenci için not bulunmuyor";
            noneSp.style.cssText = "font-size:10.5px;font-weight:700;color:#92400e;";
            td.appendChild(noneSp);
          } else {
            const noneSp = doc.createElement("span");
            noneSp.textContent = "Bu öğrenci için not bulunmuyor";
            noneSp.style.cssText = "font-size:10.5px;font-weight:600;color:#475569;";
            td.appendChild(noneSp);
          }
        } else if (colIdxToSlotKey.has(c)) {
          const slotKey = colIdxToSlotKey.get(c);
          const slotDef = resolveSlotDef(slotKey);
          const match = matchBySlot.get(slotKey);
          td.style.textAlign = "center";
          td.style.backgroundColor = isExcluded6000Row
            ? "#f1f5f9"
            : diffColIndices.has(c)
              ? "#fee2e2"
              : absentGColIndices.has(c)
                ? "#ffedd5"
                : emptyColIndices.has(c)
                  ? "#fef3c7"
                  : "#e0f2fe";

          if (isExcluded6000Row) {
            const skipPill = doc.createElement("span");
            skipPill.textContent = "Muaf";
            skipPill.title =
              "6000 ve üzeri okul numaralı öğrencilerde not ve performans girişi varsayılan olarak kapalıdır.";
            skipPill.style.cssText =
              "display:inline-block;padding:2px 6px;border-radius:5px;background:#526071;color:#ffffff;font-size:10px;font-weight:800;white-space:nowrap;";
            td.appendChild(skipPill);
          } else if (!match) {
            const dash = doc.createElement("span");
            dash.textContent = "—";
            dash.style.cssText = "color:#64748b;font-weight:700;";
            td.appendChild(dash);
          } else if (match.mismatch) {
            const errBadge = doc.createElement("span");
            errBadge.textContent = "✕";
            errBadge.title = "İsim uyuşmazlığı nedeniyle atlandı";
            errBadge.style.cssText =
              "display:inline-block;padding:1px 6px;border-radius:4px;background:#be123c;color:#ffffff;font-weight:900;font-size:11px;";
            td.appendChild(errBadge);
          } else {
            const valText = match.isAbsentG
              ? "G"
              : match.pktRow.score !== null && match.pktRow.score !== undefined && match.pktRow.score !== ""
                ? String(Math.round(Number(match.pktRow.score)))
                : "—";

            const scoreMetaHint =
              match.pktRow.rawScore !== null && match.pktRow.rawScore !== undefined
                ? ` (Ham: ${match.pktRow.rawScore}${match.pktRow.bonusDelta > 0 ? `, +${match.pktRow.bonusDelta} Ek` : ""})`
                : "";

            const hasEditableInput = Boolean(findCellScoreInput(cells[c]));
            const cmp = match.scoreCmp || { state: "empty", existingNorm: "", targetNorm: valText };

            if (valText === "—") {
              const emptyPill = doc.createElement("span");
              emptyPill.textContent = "—";
              emptyPill.style.cssText =
                "display:inline-block;padding:1px 6px;border-radius:5px;background:#e2e8f0;color:#334155;font-size:11px;font-weight:800;";
              td.appendChild(emptyPill);
            } else if (cmp.state === "same") {
              // e-Okul'da zaten aynı puan kayıtlı -> puan yerine sadece sınav sütunu altında "✓ Aynı" göster, aktarım yapma!
              const samePill = doc.createElement("span");
              samePill.textContent = "✓ Aynı";
              samePill.setAttribute("data-ho-score-state", "same");
              samePill.title = `${slotDef.label}: e-Okul'da zaten "${cmp.existingNorm}" kayıtlı — Hızlı Oku notuyla birebir aynı, aktarım gerekmez.`;
              samePill.style.cssText =
                "display:inline-block;padding:2px 7px;border-radius:5px;background:#047857;color:#ffffff;font-size:10.5px;font-weight:800;white-space:nowrap;";
              td.appendChild(samePill);
            } else if (cmp.state === "different") {
              // e-Okul'da farklı not var (çarpıklık!) -> kırmızı uyarı ile mevcut veriyi koru!
              if (hasEditableInput && opts.skipAlreadyFilled === false) {
                const diffBtn = doc.createElement("button");
                diffBtn.type = "button";
                diffBtn.textContent = `⚠ ${valText} ↑`;
                diffBtn.setAttribute("data-ho-transfer-one", slotKey);
                diffBtn.setAttribute("data-ho-score-val", valText);
                diffBtn.setAttribute("data-ho-score-state", "different");
                diffBtn.title = `Farklı Not: e-Okul'da "${cmp.existingNorm}", Hızlı Oku'da "${valText}" var. Tıklayarak üzerine yazabilirsiniz (Dolu kutu koruma kapalı).`;
                diffBtn.style.cssText =
                  "display:inline-flex;align-items:center;justify-content:center;gap:3px;min-width:52px;padding:2px 7px;border-radius:5px;border:1px solid #9f1239;background:#be123c;color:#ffffff;font-family:ui-monospace,monospace;font-size:11.5px;font-weight:900;cursor:pointer;line-height:1.25;white-space:nowrap;";
                diffBtn.addEventListener("click", () => {
                  const res = transferSingleCellScore(doc, studentTr, slotKey, match.pktRow, {
                    verifyName: opts.verifyName,
                    skipAlreadyFilled: false,
                    allowAbsentG: opts.allowAbsentG,
                    exclude6000Plus: opts.exclude6000Plus,
                    activeSlots: effectiveValidSlots,
                  });
                  if (res.ok) {
                    diffBtn.textContent = `${valText} ✓`;
                    diffBtn.setAttribute("data-ho-transferred", "1");
                    diffBtn.style.background = "#0369a1";
                    diffBtn.style.borderColor = "#075985";
                  }
                  if (typeof opts.onTransferEvent === "function") opts.onTransferEvent(res);
                });
                td.appendChild(diffBtn);
              } else {
                const diffPill = doc.createElement("span");
                diffPill.textContent = `⚠ Farklı: ${valText}`;
                diffPill.setAttribute("data-ho-score-state", "different");
                diffPill.title = `${slotDef.label}: e-Okul'da "${cmp.existingNorm}" kayıtlı, Hızlı Oku'da "${valText}" görünüyor. Mevcut veri korunduğu için aktarım yapılmaz.`;
                diffPill.style.cssText =
                  "display:inline-block;padding:2px 7px;border-radius:5px;background:#be123c;color:#ffffff;font-family:ui-monospace,monospace;font-size:11px;font-weight:900;white-space:nowrap;";
                td.appendChild(diffPill);
              }
            } else if (hasEditableInput) {
              // e-Okul hücresi BOŞ ve veri girişi AÇIK -> yalnızca kullanıcı tıklarsa aktarılır!
              const mergedBtn = doc.createElement("button");
              mergedBtn.type = "button";
              mergedBtn.textContent = `${valText} ↑`;
              mergedBtn.setAttribute("data-ho-transfer-one", slotKey);
              mergedBtn.setAttribute("data-ho-score-val", valText);
              mergedBtn.setAttribute("data-ho-score-state", "empty");
              mergedBtn.title = `Tıklayın: ${slotDef.label} kutusuna ${valText} aktar${scoreMetaHint}`;
              mergedBtn.style.cssText = match.isAbsentG
                ? "display:inline-flex;align-items:center;justify-content:center;gap:3px;min-width:44px;padding:2px 7px;border-radius:5px;border:1px solid #9a3412;background:#c2410c;color:#ffffff;font-family:ui-monospace,monospace;font-size:12px;font-weight:900;cursor:pointer;line-height:1.25;white-space:nowrap;"
                : "display:inline-flex;align-items:center;justify-content:center;gap:3px;min-width:44px;padding:2px 7px;border-radius:5px;border:1px solid #065f46;background:#047857;color:#ffffff;font-family:ui-monospace,monospace;font-size:12px;font-weight:900;cursor:pointer;line-height:1.25;white-space:nowrap;";
              mergedBtn.addEventListener("click", () => {
                const res = transferSingleCellScore(doc, studentTr, slotKey, match.pktRow, {
                  verifyName: opts.verifyName,
                  skipAlreadyFilled: opts.skipAlreadyFilled,
                  allowAbsentG: opts.allowAbsentG,
                  exclude6000Plus: opts.exclude6000Plus,
                  activeSlots: effectiveValidSlots,
                });
                if (res.ok) {
                  mergedBtn.textContent = res.outcome === "ALREADY_SAME" ? "✓ Aynı" : `${valText} ✓`;
                  mergedBtn.setAttribute("data-ho-transferred", "1");
                  mergedBtn.style.background = match.isAbsentG ? "#c2410c" : "#0369a1";
                  mergedBtn.style.borderColor = match.isAbsentG ? "#9a3412" : "#075985";
                  mergedBtn.title = `${valText} değeri e-Okul kutusuna aktarıldı.`;
                } else {
                  mergedBtn.textContent = `${valText} ⚠`;
                  mergedBtn.style.background = "#b45309";
                  mergedBtn.style.borderColor = "#92400e";
                  if (res.error) mergedBtn.title = res.error;
                }
                if (typeof opts.onTransferEvent === "function") opts.onTransferEvent(res);
              });
              td.appendChild(mergedBtn);
            } else {
              // Veri girişi pasifken (kapalıyken) sade salt-okunur puan önizleme rozeti
              const scorePill = doc.createElement("span");
              scorePill.textContent = valText;
              scorePill.setAttribute("data-ho-score-state", "empty_readonly");
              scorePill.title = `${slotDef.label} · Hızlı Oku Puanı: ${valText}${scoreMetaHint} (e-Okul veri girişi şu an kapalı / sadece önizleme)`;
              scorePill.style.cssText = match.isAbsentG
                ? "display:inline-block;min-width:30px;padding:2px 7px;border-radius:5px;background:#c2410c;color:#ffffff;font-family:ui-monospace,monospace;font-size:12px;font-weight:900;white-space:nowrap;"
                : "display:inline-block;min-width:30px;padding:2px 7px;border-radius:5px;background:#047857;color:#ffffff;font-family:ui-monospace,monospace;font-size:12px;font-weight:900;white-space:nowrap;";
              td.appendChild(scorePill);
            }
          }
        } else if (
          c === totalCols - 1 &&
          effectiveValidSlots.length > 1 &&
          !isReadOnlyMode &&
          !isExcluded6000Row &&
          rowHasAnyMatch &&
          !rowHasMismatch &&
          rowHasReady
        ) {
          td.style.textAlign = "center";
          const rowAllBtn = doc.createElement("button");
          rowAllBtn.type = "button";
          rowAllBtn.textContent = "↑ Tümü";
          rowAllBtn.title = "Bu öğrencinin yalnızca boş olan not alanlarını tek seferde aktar";
          rowAllBtn.style.cssText =
            "border:1px solid #065f46;background:#047857;color:#ffffff;border-radius:4px;padding:2px 6px;font-size:9.5px;font-weight:800;cursor:pointer;white-space:nowrap;";
          rowAllBtn.addEventListener("click", () => {
            let okCnt = 0;
            for (const m of rowSlotMatches) {
              if (m.mismatch) continue;
              const r = transferSingleCellScore(doc, studentTr, m.slotKey, m.pktRow, {
                verifyName: opts.verifyName,
                skipAlreadyFilled: opts.skipAlreadyFilled,
                allowAbsentG: opts.allowAbsentG,
                exclude6000Plus: opts.exclude6000Plus,
                activeSlots: effectiveValidSlots,
              });
              if (r.ok && (r.outcome === "FILLED" || r.outcome === "ABSENT_G")) {
                okCnt++;
                syncInlineSubrowPillState(
                  doc,
                  rowNo,
                  m.slotKey,
                  String(r.writtenValue),
                  r.outcome === "ABSENT_G" ? "absent" : "filled"
                );
              }
            }
            if (okCnt > 0) {
              rowAllBtn.textContent = `✓ ${okCnt}`;
              rowAllBtn.style.background = "#0369a1";
            }
          });
          td.appendChild(rowAllBtn);
        }

        subTr.appendChild(td);
      }

      studentTr.insertAdjacentElement("afterend", subTr);
      insertedRows++;
    }

    if (opts.showTopBanner && table.parentNode) {
      const slotNames = effectiveValidSlots.map((k) => resolveSlotDef(k).label).join(", ");
      const banner = doc.createElement("div");
      banner.id = "ho-inline-preview-banner";
      banner.style.cssText =
        "display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;margin:6px 0;border-radius:8px;border:2px solid #0369a1;background:#f0f9ff;color:#0f172a;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;font-size:12px;";

      const allAlreadySame = Boolean(
        matchedStudents > 0 &&
          readyToTransferStudents === 0 &&
          diffScoreStudents === 0 &&
          emptyScoreStudents === 0 &&
          sameScoreStudents > 0
      );

      const leftDiv = doc.createElement("div");
      leftDiv.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:6px;";
      leftDiv.innerHTML = `<span style="padding:2px 7px;border-radius:5px;background:#0369a1;color:#ffffff;font-weight:800;font-size:11px">⚡ Hızlı Oku Not Önizleme</span>
        <strong style="color:#0f172a">${slotNames}</strong>
        ${
          allAlreadySame
            ? `<span style="padding:2px 7px;border-radius:5px;background:#047857;color:#ffffff;font-weight:800;font-size:11px">✓ Tüm Notlar Zaten Aynı (${sameScoreStudents})</span>`
            : `<span style="padding:2px 6px;border-radius:5px;background:#dcfce7;color:#065f46;border:1px solid #86efac;font-weight:800;font-size:11px">Aktarıma Hazır: ${readyToTransferStudents}</span>`
        }
        ${!allAlreadySame && sameScoreStudents > 0 ? `<span style="padding:2px 6px;border-radius:5px;background:#047857;color:#ffffff;font-weight:800;font-size:11px">✓ Aynı (Girilmiş): ${sameScoreStudents}</span>` : ""}
        ${emptyScoreStudents > 0 ? `<span style="padding:2px 6px;border-radius:5px;background:#fef3c7;color:#92400e;border:1px solid #d97706;font-weight:800;font-size:11px">⚠ Notu Boş: ${emptyScoreStudents}</span>` : ""}
        ${diffScoreStudents > 0 ? `<span style="padding:2px 6px;border-radius:5px;background:#be123c;color:#ffffff;font-weight:800;font-size:11px">⚠ Farklı Not (Korundu): ${diffScoreStudents}</span>` : ""}
        ${absentStudents > 0 ? `<span style="padding:2px 6px;border-radius:5px;background:#c2410c;color:#ffffff;font-weight:800;font-size:11px">🟠 Girmedi (G): ${absentStudents}</span>` : ""}
        ${skipped6000PlusStudents > 0 ? `<span style="padding:2px 6px;border-radius:5px;background:#526071;color:#ffffff;font-weight:800;font-size:11px">6000+ Muaf: ${skipped6000PlusStudents}</span>` : ""}
        ${mismatchStudents > 0 ? `<span style="padding:2px 6px;border-radius:5px;background:#be123c;color:#ffffff;font-weight:800;font-size:11px">İsim Uyuşmazlığı: ${mismatchStudents}</span>` : ""}
        ${missingNumberCount > 0 ? `<span title="Okul numarası eksik olan notlar yanlış öğrenciye yazılmaması için otomatik eşleştirilmez; Hızlı Oku'da okul numarasını tamamlayın." style="padding:2px 6px;border-radius:5px;background:#b45309;color:#ffffff;font-weight:800;font-size:11px">⚠ Okul No Eksik (Aktarılmadı): ${missingNumberCount}</span>` : ""}
        ${unmatchedStudents > 0 ? `<span style="padding:2px 6px;border-radius:5px;background:#e2e8f0;color:#1e293b;font-weight:700;font-size:11px">Notu Yok: ${unmatchedStudents}</span>` : ""}
        <span style="padding:2px 6px;border-radius:5px;background:${isReadOnlyMode || hasEokulLockNotice ? "#fffbeb" : "#ecfdf5"};color:${isReadOnlyMode || hasEokulLockNotice ? "#92400e" : "#065f46"};border:1px solid ${isReadOnlyMode || hasEokulLockNotice ? "#f59e0b" : "#34d399"};font-weight:800;font-size:11px">${
          isReadOnlyMode
            ? "🔒 Not Girişi Kapalı (Yalnızca Önizleme — Aktarım Yapılmaz)"
            : hasEokulLockNotice
              ? "⚠️ e-Okul Giriş Süresi Dolmuş (Yalnızca Önizleme)"
              : allAlreadySame
                ? "✓ Mevcut Notlar Birebir Aynı — Aktarım Gerekmez"
                : "👁 Yalnızca Önizleme — Kutulara Otomatik Yazılmaz, Yalnızca Tıkladığınızda Aktarılır"
        }</span>`;

      const rightDiv = doc.createElement("div");
      rightDiv.style.cssText = "display:flex;flex-wrap:wrap;align-items:center;gap:6px;";

      // 6000+ öğrenci not/performans muafiyet kutusu (varsayılan seçili)
      const label6000 = doc.createElement("label");
      label6000.title =
        "Varsayılan olarak 6000 ve üzeri okul numaralı öğrencilere sınav notu, proje ve ders etkinliklerine katılım (performans) girişi yapılmaz. Giriş yapmak için işareti kaldırabilirsiniz.";
      label6000.style.cssText =
        "display:inline-flex;align-items:center;gap:5px;padding:4px 8px;border-radius:6px;border:1px solid #94a3b8;background:#ffffff;color:#0f172a;font-size:11px;font-weight:800;cursor:pointer;";
      const chk6000 = doc.createElement("input");
      chk6000.type = "checkbox";
      chk6000.id = "ho-banner-exclude-6000";
      chk6000.checked = opts.exclude6000Plus !== false;
      const txt6000 = doc.createElement("span");
      txt6000.textContent = "6000+ Not/Performans Girişi Yok";
      label6000.appendChild(chk6000);
      label6000.appendChild(txt6000);
      chk6000.addEventListener("change", () => {
        const nextVal = Boolean(chk6000.checked);
        if (typeof opts.onExclude6000Change === "function") {
          opts.onExclude6000Change(nextVal);
        }
        renderInlinePreviewRows(
          doc,
          packetsBySlot,
          Object.assign({}, opts, { exclude6000Plus: nextVal })
        );
      });
      rightDiv.appendChild(label6000);

      if (!isReadOnlyMode && readyToTransferStudents > 0) {
        const allBtn = doc.createElement("button");
        allBtn.type = "button";
        allBtn.id = "ho-banner-transfer-all";
        allBtn.textContent =
          effectiveValidSlots.length > 1
            ? `⬆ Boş Kutulara Aktar (${effectiveValidSlots.length} Sütun)`
            : `⬆ ${slotNames} Boş Kutulara Aktar (${readyToTransferStudents})`;
        allBtn.style.cssText =
          "padding:5px 10px;border-radius:6px;border:1px solid #065f46;background:#047857;color:#ffffff;font-size:11.5px;font-weight:800;cursor:pointer;";
        allBtn.addEventListener("click", () => {
          const batchRes = fillMultipleSlotsIntoPage(doc, packetsBySlot, effectiveValidSlots, {
            verifyName: opts.verifyName,
            skipAlreadyFilled: opts.skipAlreadyFilled,
            allowAbsentG: opts.allowAbsentG,
            exclude6000Plus: chk6000.checked,
            filterByActiveClass: opts.filterByActiveClass,
          });
          allBtn.textContent = `✓ Aktarıldı (${batchRes.totalFilled} + ${batchRes.totalAbsent}G${batchRes.totalSkipped6000Plus > 0 ? ` · ${batchRes.totalSkipped6000Plus} Muaf` : ""})`;
          if (typeof opts.onTransferEvent === "function") opts.onTransferEvent(batchRes);
        });
        rightDiv.appendChild(allBtn);
      }

      const closeBtn = doc.createElement("button");
      closeBtn.type = "button";
      closeBtn.id = "ho-banner-remove-preview";
      closeBtn.textContent = "✕ Önizlemeyi Kaldır";
      closeBtn.style.cssText =
        "padding:5px 9px;border-radius:6px;border:1px solid #64748b;background:#ffffff;color:#0f172a;font-size:11px;font-weight:800;cursor:pointer;";
      closeBtn.addEventListener("click", () => {
        clearInlinePreviewRows(doc);
      });
      rightDiv.appendChild(closeBtn);

      banner.appendChild(leftDiv);
      banner.appendChild(rightDiv);
      table.parentNode.insertBefore(banner, table);
    }

    return {
      ok: true,
      insertedRows,
      matchedStudents,
      readyToTransferStudents,
      sameScoreStudents,
      diffScoreStudents,
      emptyScoreStudents,
      absentStudents,
      mismatchStudents,
      skipped6000PlusStudents,
      missingNumberCount,
      missingNumberRows: missingNumberRowsAll,
      unmatchedStudents,
      exclude6000Plus: opts.exclude6000Plus !== false,
      selectedSlots: effectiveValidSlots,
      selectedSlotLabels: effectiveValidSlots.map((k) => resolveSlotDef(k).label),
      isReadOnlyMode,
      activeClassLabel: info.classMeta.shortClassName || info.classMeta.rawLabel || "",
    };
  }

  function fillMultipleSlotsIntoPage(doc, packetsInput, selectedSlots, options) {
    const packetsBySlot = normalizePacketsBySlot(packetsInput, "yazili_1");
    const slots =
      Array.isArray(selectedSlots) && selectedSlots.length > 0
        ? selectedSlots.map((k) => resolveSlotDef(k).key).filter((k) => Boolean(packetsBySlot[k]))
        : Object.keys(packetsBySlot);
    if (slots.length === 0) {
      return { ok: false, error: "Aktarılacak uyumlu ve geçerli sütun paketi bulunamadı." };
    }

    const slotResults = [];
    const closedSlots = [];
    let totalFilled = 0;
    let totalAbsent = 0;
    let totalMismatch = 0;
    let totalAlreadySame = 0;
    let totalSkippedDiff = 0;
    let totalSkippedFilled = 0;
    let totalSkipped6000Plus = 0;

    for (let idx = 0; idx < slots.length; idx++) {
      const slotKey = slots[idx];
      const res = fillScoresIntoPage(
        doc,
        packetsBySlot[slotKey],
        Object.assign({}, options || {}, {
          targetSlot: slotKey,
          preserveExistingHighlights: idx > 0,
        })
      );
      slotResults.push({ slotKey, slotLabel: resolveSlotDef(slotKey).label, result: res });
      if (res.ok) {
        totalFilled += res.filledCount || 0;
        totalAbsent += res.absentCount || 0;
        totalMismatch += res.mismatchCount || 0;
        totalAlreadySame += res.alreadySameCount || 0;
        totalSkippedDiff += res.skippedDiffCount || 0;
        totalSkippedFilled += res.skippedFilledCount || 0;
        totalSkipped6000Plus = Math.max(totalSkipped6000Plus, res.skipped6000PlusCount || 0);
      } else if (res.needsCheckboxActivation) {
        closedSlots.push({
          slotKey,
          slotLabel: resolveSlotDef(slotKey).label,
          checkboxId: res.checkboxId,
        });
      }
    }

    return {
      ok: totalFilled > 0 || totalAbsent > 0 || closedSlots.length < slots.length,
      needsCheckboxActivation: closedSlots.length === slots.length && closedSlots.length > 0,
      closedSlots,
      slotResults,
      totalFilled,
      totalAbsent,
      totalMismatch,
      totalAlreadySame,
      totalSkippedDiff,
      totalSkippedFilled,
      totalSkipped6000Plus,
      error:
        closedSlots.length === slots.length
          ? `Seçili sütun(lar) şu an pasif (salt-okunur): ${closedSlots.map((c) => c.slotLabel).join(", ")}.`
          : "",
    };
  }

  root.HizliOkuEokulCore = {
    EXTENSION_NAME,
    VERSION: EXTENSION_VERSION,
    STUDENT_NUMBER_6000_THRESHOLD,
    REPOSITORY_URL,
    BRIDGE_CHANNEL,
    BRIDGE_PROTOCOL_VERSION,
    SCORE_PACKET_CONTRACT,
    ROSTER_BUNDLE_CONTRACT,
    DEFAULT_USER_SETTINGS,
    normalizeUserSettings,
    SLOT_DEFINITIONS,
    getContractManifest,
    parseSemVer,
    compareSemVer,
    parseScorePacketByVersion,
    parseScoreBundleOrPacketByVersion,
    createRosterBundlePayload,
    resolveSlotDef,
    normalizeNo,
    isStudentNumber6000Plus,
    normalizeTrText,
    stripIdentityPlaceholders,
    evaluateNameMatchForSameNumber,
    areNamesCompatible,
    parseEokulClassLabel,
    formatDateTr,
    formatTimeTr,
    formatDateTimeTr,
    isPlaceholderOption,
    getRealClassOptions,
    getRealLessonOptions,
    pickMainLessonOption,
    normalizeComparableScoreVal,
    compareExistingAndTargetScore,
    mergeScorePacketsByClass,
    detectOyssPageSkeleton,
    isValidEnteredEokulScoreValue,
    summarizeSlotProgressFromStudents,
    inspectClassGradeProgressFromPage,
    AUTO_CRAWL_TIMING,
    computeTableRosterSignature,
    isPageBusyLoading,
    evaluateCrawlExtractionReadiness,
    createAutoCrawlState,
    isAutoCrawlStateStale,
    markAutoCrawlItemResult,
    buildClassProgressMatrixRows,
    detectEokulPage,
    extractRosterFromPage,
    summarizePacketClasses,
    detectPotentialRosterMergeCandidates,
    applyApprovedStudentMergeToData,
    computeZeroLossRosterDiff,
    resolveRosterBaselineEntry,
    comparePageRosterWithStored,
    renderRosterDiffHighlightsOnPage,
    clearRosterDiffHighlights,
    fillScoresIntoPage,
    fillMultipleSlotsIntoPage,
    transferSingleCellScore,
    renderInlinePreviewRows,
    clearInlinePreviewRows,
    clearScoreVisualHighlights,
    applyEokulPageScoreHighlights,
    activateSlotAndList,
    clearPageHighlights,
  };
})(typeof window !== "undefined" ? window : globalThis);
