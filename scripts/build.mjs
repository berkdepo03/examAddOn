#!/usr/bin/env node
/**
 * examAddOn Sıfır Bağımlılıklı Paketleyici (scripts/build.mjs)
 * - Sürüm tutarlılığını (package.json == manifest.json == shared-eokul-core.js) doğrular.
 * - Üretilen tek-dosya çıktıları (GitHub'dan doğrudan indirilebilir):
 *     1) userscript/examAddOn.user.js           — Firefox Violentmonkey / Tampermonkey tek dosya (.user.js)
 *     2) standalone/examAddOn-tek-dosya.html    — Tek dosya HTML test laboratuvarı + Violentmonkey indirici + Bookmarklet + ZIP
 * - Yerel dağıtım çıktıları (dist/):
 *     3) dist/examAddOn-vX.Y.Z.zip              — Chrome / Edge / Firefox Manifest V3 paketi
 *     4) dist/examAddOn-vX.Y.Z.user.js          — Sürümlü Violentmonkey kopyası
 *     5) dist/hizli-oku-eokul-eklenti-test.html — Tek dosya HTML kopyası
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");
const EXT_DIR = path.join(PROJECT_ROOT, "extension");
const DIST_DIR = path.join(PROJECT_ROOT, "dist");
const USERSCRIPT_DIR = path.join(PROJECT_ROOT, "userscript");
const STANDALONE_DIR = path.join(PROJECT_ROOT, "standalone");

const EXTENSION_FILES = [
  "manifest.json",
  "shared-eokul-core.js",
  "content-eokul.js",
  "content-hizlioku.js",
  "popup.html",
  "popup.css",
  "popup.js",
  "README.txt",
];

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32Buf(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function readExtensionFileMap() {
  const out = {};
  for (const name of EXTENSION_FILES) {
    const full = path.join(EXT_DIR, name);
    if (!fs.existsSync(full)) {
      throw new Error(`Eklenti dosyası bulunamadı: ${full}`);
    }
    out[name] = fs.readFileSync(full, "utf8");
  }
  return out;
}

function loadCoreMetadata(coreSource) {
  const sandbox = {};
  vm.runInNewContext(coreSource, sandbox, { filename: "shared-eokul-core.js" });
  if (!sandbox.HizliOkuEokulCore) {
    throw new Error("shared-eokul-core.js HizliOkuEokulCore nesnesini dışa aktarmadı.");
  }
  return sandbox.HizliOkuEokulCore.getContractManifest();
}

function buildZipBuffer(files, rootFolderName) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const [name, text] of Object.entries(files)) {
    const entryName = `${rootFolderName}/${name}`;
    const nameBuf = Buffer.from(entryName, "utf8");
    const dataBuf = Buffer.from(text, "utf8");
    const crc = crc32Buf(dataBuf);

    const localHdr = Buffer.alloc(30);
    localHdr.writeUInt32LE(0x04034b50, 0);
    localHdr.writeUInt16LE(20, 4);
    localHdr.writeUInt16LE(0x0800, 6);
    localHdr.writeUInt16LE(0, 8);
    localHdr.writeUInt16LE(0, 10);
    localHdr.writeUInt16LE(0, 12);
    localHdr.writeUInt32LE(crc, 14);
    localHdr.writeUInt32LE(dataBuf.length, 18);
    localHdr.writeUInt32LE(dataBuf.length, 22);
    localHdr.writeUInt16LE(nameBuf.length, 26);
    localHdr.writeUInt16LE(0, 28);
    localParts.push(localHdr, nameBuf, dataBuf);

    const centralHdr = Buffer.alloc(46);
    centralHdr.writeUInt32LE(0x02014b50, 0);
    centralHdr.writeUInt16LE(20, 4);
    centralHdr.writeUInt16LE(20, 6);
    centralHdr.writeUInt16LE(0x0800, 8);
    centralHdr.writeUInt16LE(0, 10);
    centralHdr.writeUInt16LE(0, 12);
    centralHdr.writeUInt16LE(0, 14);
    centralHdr.writeUInt32LE(crc, 16);
    centralHdr.writeUInt32LE(dataBuf.length, 20);
    centralHdr.writeUInt32LE(dataBuf.length, 24);
    centralHdr.writeUInt16LE(nameBuf.length, 28);
    centralHdr.writeUInt16LE(0, 30);
    centralHdr.writeUInt16LE(0, 32);
    centralHdr.writeUInt16LE(0, 34);
    centralHdr.writeUInt16LE(0, 36);
    centralHdr.writeUInt32LE(0, 38);
    centralHdr.writeUInt32LE(offset, 42);
    centralParts.push(centralHdr, nameBuf);

    offset += localHdr.length + nameBuf.length + dataBuf.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const entryCount = Object.keys(files).length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entryCount, 8);
  eocd.writeUInt16LE(entryCount, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function escapeScriptJson(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/**
 * Tek Dosya Violentmonkey / Tampermonkey Userscript (.user.js) üreticisi:
 * - Firefox Violentmonkey'e doğrudan sürükle-bırak veya GitHub Raw bağlantısıyla 1 tıkla kurulur.
 * - GM_getValue / GM_setValue / GM_addValueChangeListener aracılığıyla Hızlı Oku sekmesi ile
 *   canlı e-Okul (ve yerel .html) sekmeleri arasında gerçek zamanlı çift yönlü köprü kurar.
 */
function buildViolentmonkeyUserscript(files, contract) {
  const version = contract.extensionVersion;
  const rawUrl = "https://raw.githubusercontent.com/berkdepo03/examAddOn/main/userscript/examAddOn.user.js";
  const coreSource = files["shared-eokul-core.js"].trim();
  const contentEokulSource = files["content-eokul.js"].trim();
  const contentSiteSource = files["content-hizlioku.js"].trim();

  return `// ==UserScript==
// @name         Hızlı Oku ↔ e-Okul Köprüsü (examAddOn)
// @namespace    https://github.com/berkdepo03/examAddOn
// @version      ${version}
// @description  Hızlı Oku sınav puanlarını versiyonlu JSON sözleşmesiyle (v${contract.scorePacket.minVersion}–v${contract.scorePacket.maxKnownVersion}) e-Okul not girişine güvenli aktarır ve e-Okul sınıf listelerini kayıpsız (öğrenci silmeden) Hızlı Oku'ya çeker.
// @author       berkdepo03
// @homepageURL  https://github.com/berkdepo03/examAddOn
// @supportURL   https://github.com/berkdepo03/examAddOn/issues
// @downloadURL  ${rawUrl}
// @updateURL    ${rawUrl}
// @match        https://e-okul.meb.gov.tr/*
// @match        http://localhost/*
// @match        http://127.0.0.1/*
// @match        http://192.168.*/*
// @match        file:///*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_addValueChangeListener
// @grant        GM_info
// @grant        unsafeWindow
// @run-at       document-idle
// ==/UserScript==

/*
 * BU DOSYA scripts/build.mjs TARAFINDAN OTOMATİK ÜRETİLMİŞTİR — DOĞRUDAN DÜZENLEMEYİN.
 * Kaynak: extension/shared-eokul-core.js + extension/content-eokul.js + extension/content-hizlioku.js
 * Sürüm: examAddOn v${version} | Puan JSON: v${contract.scorePacket.minVersion}–v${contract.scorePacket.maxKnownVersion} | Liste JSON: v${contract.rosterBundle.version}
 */
(function bootstrapExamAddOnUserscript() {
  "use strict";

  const WATCHED_KEYS = [
    "hoUserSettings",
    "hoScorePacket",
    "hoScorePacketsBySlot",
    "hoPulledRostersByClass",
    "hoClassProgressByClass",
    "hoAutoCrawlState",
    "hoLastPulledRoster",
    "hoPendingRosterPush",
    "hoSiteRostersByClass",
    "hoSitePullRequest",
  ];

  function createGmStorageExtApi() {
    const hasSyncGm =
      typeof GM_getValue === "function" && typeof GM_setValue === "function";
    const hasAsyncGm =
      typeof GM !== "undefined" &&
      GM &&
      typeof GM.getValue === "function" &&
      typeof GM.setValue === "function";

    const handlerName =
      typeof GM_info !== "undefined" && GM_info && GM_info.scriptHandler
        ? String(GM_info.scriptHandler)
        : "Violentmonkey";

    const listeners = new Set();
    const memoryFallback = Object.create(null);

    function emitChange(key, oldValue, newValue) {
      const changes = { [key]: { oldValue, newValue } };
      for (const fn of listeners) {
        try {
          fn(changes, "local");
        } catch (err) {
          console.error("[examAddOn userscript] storage listener hatası:", err);
        }
      }
    }

    if (typeof GM_addValueChangeListener === "function") {
      for (const key of WATCHED_KEYS) {
        try {
          GM_addValueChangeListener(key, function onGmKeyChange(name, oldVal, newVal) {
            emitChange(name, oldVal, newVal);
          });
        } catch {}
      }
    }

    function readOne(key) {
      if (hasSyncGm) {
        try {
          return Promise.resolve(GM_getValue(key, undefined));
        } catch {
          return Promise.resolve(undefined);
        }
      }
      if (hasAsyncGm) {
        return Promise.resolve(GM.getValue(key, undefined)).catch(() => undefined);
      }
      return Promise.resolve(memoryFallback[key]);
    }

    function writeOne(key, val) {
      if (hasSyncGm) {
        try {
          const prev = GM_getValue(key, undefined);
          GM_setValue(key, val);
          if (typeof GM_addValueChangeListener !== "function") {
            emitChange(key, prev, val);
          }
          return Promise.resolve(true);
        } catch {
          return Promise.resolve(false);
        }
      }
      if (hasAsyncGm) {
        return Promise.resolve(GM.getValue(key, undefined))
          .then((prev) =>
            Promise.resolve(GM.setValue(key, val)).then(() => {
              if (typeof GM_addValueChangeListener !== "function") {
                emitChange(key, prev, val);
              }
              return true;
            })
          )
          .catch(() => false);
      }
      const prev = memoryFallback[key];
      memoryFallback[key] = val;
      emitChange(key, prev, val);
      return Promise.resolve(true);
    }

    return {
      __runtimeMode: "userscript",
      __runtimeLabel: handlerName,
      storage: {
        local: {
          get(keys, cb) {
            const keyList = Array.isArray(keys)
              ? keys
              : typeof keys === "string"
                ? [keys]
                : keys && typeof keys === "object"
                  ? Object.keys(keys)
                  : WATCHED_KEYS;
            const defaults =
              keys && typeof keys === "object" && !Array.isArray(keys) ? keys : {};
            const p = Promise.all(
              keyList.map((k) =>
                readOne(k).then((v) => [k, v !== undefined ? v : defaults[k]])
              )
            ).then((entries) => {
              const out = {};
              for (const [k, v] of entries) {
                if (v !== undefined) out[k] = v;
              }
              if (typeof cb === "function") cb(out);
              return out;
            });
            return p;
          },
          set(obj, cb) {
            const entries = obj && typeof obj === "object" ? Object.entries(obj) : [];
            const p = Promise.all(entries.map(([k, v]) => writeOne(k, v))).then(() => {
              if (typeof cb === "function") cb();
              return true;
            });
            return p;
          },
        },
        onChanged: {
          addListener(fn) {
            if (typeof fn === "function") listeners.add(fn);
          },
          removeListener(fn) {
            listeners.delete(fn);
          },
        },
      },
      runtime: {
        onMessage: {
          addListener() {},
        },
      },
    };
  }

  window.__HIZLI_OKU_EXT_API__ = createGmStorageExtApi();

  // 1. Çekirdek Motor (shared-eokul-core.js)
${coreSource}

  // 2. Sayfa Türüne Göre Köprü Başlatma
  const loc = window.location;
  const host = String((loc && loc.hostname) || "").toLowerCase();
  const proto = String((loc && loc.protocol) || "").toLowerCase();
  const isLocalSite =
    (proto === "http:" || proto === "https:") &&
    (host === "localhost" || host === "127.0.0.1" || /^192\.168\.\d+\.\d+$/.test(host));
  const isEokulOrFile =
    host === "e-okul.meb.gov.tr" || host.endsWith(".e-okul.meb.gov.tr") || proto === "file:";

  if (isLocalSite) {
${contentSiteSource}
  } else if (isEokulOrFile) {
${contentEokulSource}
  }
})();
`;
}

function buildSingleHtmlTestPage(files, contract, userscriptSource) {
  const coreSource = files["shared-eokul-core.js"];
  const contentSource = files["content-eokul.js"];

  const bookmarkletSource = `(function(){try{if(document.getElementById('hizli-oku-eokul-dock-host')){var b=document.getElementById('hizli-oku-eokul-dock-host').shadowRoot&&document.getElementById('hizli-oku-eokul-dock-host').shadowRoot.getElementById('ho-open-btn');if(b)b.click();return;}${coreSource}\n${contentSource}}catch(e){console.error('examAddOn hatasi:',e);}})();`;

  const embeddedFilesJson = escapeScriptJson(files);
  const embeddedUserscriptJson = escapeScriptJson(userscriptSource);
  const bookmarkletHrefJson = escapeScriptJson(
    "javascript:" + encodeURIComponent(bookmarkletSource)
  );
  const coreSourceSafe = coreSource.replace(/<\/script>/gi, "<\\/script>");
  const version = contract.extensionVersion;
  const scoreVer = contract.scorePacket.maxKnownVersion;
  const rosterVer = contract.rosterBundle.version;

  return `<!doctype html>
<html lang="tr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>examAddOn v${version} — Violentmonkey (.user.js), Test Laboratuvarı &amp; Kurulum Aracı (Tek Dosya)</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      background: #f1f5f9;
      color: #0f172a;
      font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      font-size: 13px;
      line-height: 1.45;
    }
    .topbar {
      background: #0369a1;
      color: #ffffff;
      padding: 12px 18px;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      border-bottom: 3px solid #075985;
    }
    .topbar h1 { margin: 0; font-size: 16px; font-weight: 900; }
    .topbar p { margin: 2px 0 0; font-size: 12px; color: #e0f2fe; }
    .top-badges { display: flex; flex-wrap: wrap; gap: 6px; }
    .top-pill {
      padding: 4px 9px; border-radius: 999px;
      background: #ffffff; color: #0f172a;
      font-size: 11px; font-weight: 800;
    }
    .wrap { max-width: 1240px; margin: 0 auto; padding: 14px; }
    .nav-tabs { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
    .nav-tab {
      padding: 8px 14px; border-radius: 9px;
      border: 1px solid #94a3b8; background: #ffffff; color: #0f172a;
      font-size: 12.5px; font-weight: 800; cursor: pointer;
    }
    .nav-tab:hover { background: #e2e8f0; }
    .nav-tab.active { background: #0369a1; border-color: #075985; color: #ffffff; }
    .pane.hidden { display: none; }
    .grid-2 {
      display: grid;
      grid-template-columns: minmax(0, 1.35fr) minmax(320px, 0.95fr);
      gap: 14px;
      align-items: start;
    }
    @media (max-width: 960px) { .grid-2 { grid-template-columns: 1fr; } }
    .card {
      background: #ffffff; border: 1px solid #cbd5e1; border-radius: 12px;
      padding: 13px; box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06);
    }
    .card h2 { margin: 0 0 6px; font-size: 14.5px; font-weight: 900; color: #0f172a; }
    .card h3 { margin: 0 0 6px; font-size: 13px; font-weight: 800; color: #0f172a; }
    .muted { color: #475569; font-size: 12px; }
    .box {
      padding: 9px 11px; border-radius: 8px; border: 1px solid #cbd5e1;
      background: #f8fafc; color: #0f172a; font-size: 12px; margin-top: 8px;
    }
    .box.ok { background: #ecfdf5; border-color: #34d399; color: #064e3b; }
    .box.warn { background: #fffbeb; border-color: #f59e0b; color: #78350f; }
    .box.err { background: #fff1f2; border-color: #fb7185; color: #881337; }
    .btn-row { display: flex; flex-wrap: wrap; gap: 7px; margin-top: 8px; }
    .btn {
      display: inline-flex; align-items: center; justify-content: center; gap: 5px;
      padding: 7px 12px; border-radius: 8px; border: 1px solid #64748b;
      background: #ffffff; color: #0f172a; font-size: 12px; font-weight: 800;
      cursor: pointer; text-decoration: none;
    }
    .btn:hover:not(:disabled) { background: #e2e8f0; }
    .btn-sky { background: #0369a1; border-color: #075985; color: #ffffff; }
    .btn-sky:hover:not(:disabled) { background: #075985; }
    .btn-ok { background: #047857; border-color: #065f46; color: #ffffff; }
    .btn-ok:hover:not(:disabled) { background: #065f46; }
    .btn-amber { background: #b45309; border-color: #92400e; color: #ffffff; }
    .btn-amber:hover:not(:disabled) { background: #92400e; }
    .btn:disabled { opacity: 0.45; cursor: not-allowed; }
    select, input[type="text"], textarea {
      border: 1px solid #64748b; border-radius: 7px; padding: 6px 8px;
      background: #ffffff; color: #0f172a; font-size: 12px; font-weight: 700;
    }
    label.field { display: flex; flex-direction: column; gap: 3px; font-size: 11.5px; font-weight: 800; color: #1e293b; margin-top: 8px; }
    label.chk { display: flex; align-items: center; gap: 6px; font-size: 12px; font-weight: 700; color: #0f172a; margin-top: 6px; cursor: pointer; }
    .eokul-sim-bar {
      display: flex; flex-wrap: wrap; align-items: center; gap: 8px;
      padding: 8px; border-radius: 8px; background: #e0f2fe; border: 1px solid #7dd3fc; margin: 8px 0;
    }
    .eokul-sim-checks {
      display: flex; flex-wrap: wrap; gap: 8px; align-items: center;
      padding: 7px 9px; border-radius: 8px; background: #f8fafc; border: 1px solid #cbd5e1;
      margin-bottom: 8px; font-size: 11.5px; font-weight: 700;
    }
    table.eokul-tbl { width: 100%; border-collapse: collapse; font-size: 12px; }
    table.eokul-tbl td, table.eokul-tbl th { border: 1px solid #cbd5e1; padding: 5px 6px; }
    table.eokul-tbl .frmListBaslik { background: #e2e8f0; color: #0f172a; font-weight: 800; text-align: center; }
    .score-inp {
      width: 48px; text-align: center; padding: 3px 4px;
      border: 1px solid #475569; border-radius: 4px; font-weight: 800; font-family: ui-monospace, monospace;
    }
    .toolbar-save {
      display: inline-flex; align-items: center; gap: 5px; padding: 5px 10px;
      border-radius: 6px; background: #ffffff; border: 1px solid #64748b;
      font-size: 11.5px; font-weight: 800; color: #0f172a;
    }
    .badge { display: inline-block; padding: 2px 6px; border-radius: 5px; font-size: 10.5px; font-weight: 800; }
    .b-ok { background: #047857; color: #ffffff; }
    .b-warn { background: #b45309; color: #ffffff; }
    .b-err { background: #be123c; color: #ffffff; }
    .b-sky { background: #0369a1; color: #ffffff; }
    .b-soft { background: #e2e8f0; color: #0f172a; }
    .iframe-host { width: 100%; height: 520px; border: 2px solid #0369a1; border-radius: 10px; background: #ffffff; margin-top: 8px; }
    .bookmarklet-pill {
      display: inline-flex; align-items: center; gap: 8px; padding: 10px 16px; border-radius: 999px;
      background: #047857; border: 2px solid #065f46; color: #ffffff; font-size: 13.5px;
      font-weight: 900; text-decoration: none; cursor: grab; box-shadow: 0 4px 12px rgba(4, 120, 87, 0.28);
    }
    .bookmarklet-pill:hover { background: #065f46; }
    .list-scroll { max-height: 180px; overflow-y: auto; border: 1px solid #cbd5e1; border-radius: 8px; background: #ffffff; margin-top: 8px; }
    .list-row { padding: 6px 8px; border-bottom: 1px solid #e2e8f0; font-size: 11.5px; }
    .list-row:last-child { border-bottom: 0; }
    .progress-wrap { width: 100%; overflow-x: auto; border: 1px solid #cbd5e1; border-radius: 8px; background: #ffffff; margin-top: 8px; }
    table.progress-tbl { width: 100%; border-collapse: collapse; font-size: 11px; }
    table.progress-tbl th { background: #f1f5f9; color: #0f172a; font-weight: 800; padding: 5px 4px; border-bottom: 1px solid #cbd5e1; text-align: center; white-space: nowrap; }
    table.progress-tbl th:first-child { text-align: left; padding-left: 6px; }
    table.progress-tbl td { padding: 4px 4px; border-bottom: 1px solid #e2e8f0; text-align: center; vertical-align: middle; }
    table.progress-tbl td:first-child { text-align: left; padding-left: 6px; white-space: nowrap; }
    table.progress-tbl tr:last-child td { border-bottom: 0; }
    table.progress-tbl tr.row-active td { background: #f0f9ff; }
    .cell-pill { display: inline-block; padding: 1px 5px; border-radius: 4px; font-size: 10px; font-weight: 800; white-space: nowrap; }
    .cp-ok { background: #047857; color: #ffffff; }
    .cp-part { background: #b45309; color: #ffffff; }
    .cp-sky { background: #0369a1; color: #ffffff; }
    .cp-empty { background: #f1f5f9; color: #475569; border: 1px solid #cbd5e1; }
    code { background: #e2e8f0; color: #0f172a; padding: 1px 5px; border-radius: 4px; font-family: ui-monospace, monospace; font-size: 11.5px; }
    .hidden { display: none !important; }
  </style>
</head>
<body>
  <header class="topbar">
    <div>
      <h1>⚡ examAddOn v${version} — Tek Dosya Violentmonkey (.user.js), Test &amp; Kurulum Aracı</h1>
      <p>Bağımsız Eklenti Deposu (berkdepo03/examAddOn) · %100 Yerel · Firefox Violentmonkey &amp; MV3 Uyumlu</p>
    </div>
    <div class="top-badges">
      <span class="top-pill">Eklenti v${version}</span>
      <span class="top-pill">Puan JSON v${contract.scorePacket.minVersion}–v${scoreVer}</span>
      <span class="top-pill">Liste JSON v${rosterVer}</span>
    </div>
  </header>

  <div class="wrap">
    <nav class="nav-tabs" role="tablist">
      <button type="button" class="nav-tab active" data-main-tab="userscript">1. 🦊 Violentmonkey / Firefox Tek Dosya (.user.js)</button>
      <button type="button" class="nav-tab" data-main-tab="lab">2. Canlı Test Laboratuvarı (Örnek + Kendi e-Okul HTML Dosyan)</button>
      <button type="button" class="nav-tab" data-main-tab="bookmarklet">3. Kurulumsuz Yer İmi (Bookmarklet)</button>
      <button type="button" class="nav-tab" data-main-tab="install">4. Chrome &amp; Firefox MV3 Eklentisi (.zip)</button>
    </nav>

    <!-- SEKME 1: VIOLENTMONKEY / TAMPERMONKEY (.user.js) -->
    <section id="pane-userscript" class="pane">
      <div class="card">
        <h2>1. Mozilla Firefox Violentmonkey İçin Tek Dosya Kurulum (<code>examAddOn.user.js</code>)</h2>
        <p class="muted"><strong>Önemli Teknik Bilgi:</strong> Violentmonkey <code>.html</code> dosyalarını değil, yalnızca <code>// ==UserScript==</code> başlıklı tek dosya <code>.user.js</code> betiklerini sürükle-bırak ile kurar. Aşağıdaki tek tık indirme düğmesiyle gerçek <code>examAddOn.user.js</code> dosyasını indirip doğrudan Firefox penceresine (veya Violentmonkey paneline) sürükleyip bırakabilirsiniz.</p>

        <div class="btn-row" style="margin:12px 0">
          <button type="button" class="btn btn-ok" id="btn-download-userscript" style="padding:10px 16px;font-size:13px">🦊 examAddOn-v${version}.user.js İndir (Violentmonkey Sürükle-Bırak)</button>
          <button type="button" class="btn btn-sky" id="btn-copy-userscript" style="padding:10px 14px;font-size:12.5px">📋 Userscript Kodunu Panoya Kopyala</button>
          <a class="btn" href="https://raw.githubusercontent.com/berkdepo03/examAddOn/main/userscript/examAddOn.user.js" target="_blank" rel="noopener noreferrer" style="padding:10px 14px;font-size:12.5px">🌐 GitHub Raw ile 1 Tıkla Kur ↗</a>
        </div>
        <div id="userscript-status-msg" class="box ok hidden"></div>

        <div class="grid-2" style="margin-top:10px">
          <div class="box">
            <h3>Yöntem A — Sürükle-Bırak (En Hızlı)</h3>
            <ol style="margin:6px 0 0;padding-left:18px">
              <li>Yukarıdaki yeşil düğmeden <code>examAddOn-v${version}.user.js</code> dosyasını indirin.</li>
              <li>Firefox açıkken bu <code>.user.js</code> dosyasını doğrudan <strong>Firefox sekme alanına</strong> (veya Violentmonkey Kontrol Paneline) sürükleyip bırakın.</li>
              <li>Violentmonkey kurulum ekranı otomatik açılır; <strong>Kurulumu Onayla (Confirm installation)</strong> düğmesine basın.</li>
              <li>Artık hem canlı <code>e-okul.meb.gov.tr</code> hem <code>http://localhost</code> (Hızlı Oku) hem de yerel <code>.html</code> dosyalarında sağ altta <strong>⚡ examAddOn v${version}</strong> paneli otomatik çıkar!</li>
            </ol>
          </div>
          <div class="box">
            <h3>Yöntem B — Doğrudan Yapıştırarak veya GitHub'dan Otomatik Güncellemeli</h3>
            <ol style="margin:6px 0 0;padding-left:18px">
              <li>Violentmonkey eklentisi kurulu Firefox'ta yukarıdaki <strong>GitHub Raw ile 1 Tıkla Kur ↗</strong> bağlantısına tıklarsanız Violentmonkey doğrudan kurulum ekranını açar ve sonraki sürümlerde otomatik güncelleme kontrolü yapabilir.</li>
              <li>İnternetsiz ortamda <strong>Userscript Kodunu Panoya Kopyala</strong> → Violentmonkey → <strong>+ (Yeni betik)</strong> → yapıştır &amp; kaydet yolunu da kullanabilirsiniz.</li>
              <li><strong>Çift Yönlü Canlı Köprü Aktif:</strong> <code>GM_getValue</code> / <code>GM_setValue</code> / <code>GM_addValueChangeListener</code> sayesinde Hızlı Oku sekmesi ile e-Okul sekmesi arasında gerçek zamanlı puan aktarımı ve kayıpsız öğrenci listesi çekme tam çalışır.</li>
            </ol>
          </div>
        </div>
      </div>
    </section>

    <!-- SEKME 2: CANLI TEST LABORATUVARI -->
    <section id="pane-lab" class="pane hidden">
      <div class="grid-2">
        <div class="card">
          <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px">
            <div>
              <h2 id="target-heading">e-Okul Ders Notu Girişi (IOK10007.aspx Örnek Test Alanı)</h2>
              <div class="muted" id="target-subtitle">Tamamen kurgusal örnek verilerdir. Kendi kaydettiğiniz gerçek e-Okul HTML dosyasını yerelde yükleyip test edebilirsiniz.</div>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:6px">
              <button type="button" class="btn btn-sky" id="btn-load-real-html">📄 Kaydettiğim e-Okul HTML Dosyasını Yükle</button>
              <button type="button" class="btn hidden" id="btn-back-sandbox">↩ Örnek Teste Dön</button>
              <input type="file" id="input-real-html" accept=".html,.htm" class="hidden" />
            </div>
          </div>

          <div id="sandbox-container">
            <div class="eokul-sim-bar">
              <label style="font-weight:800;font-size:11.5px">Sınıf / Şube:
                <select id="ddlSinifiSubesi">
                  <option value="demo-6e" selected>6. Sınıf / E Şubesi</option>
                  <option value="demo-5o">5. Sınıf / O Şubesi</option>
                  <option value="demo-7a">7. Sınıf / A Şubesi</option>
                </select>
              </label>
              <label style="font-weight:800;font-size:11.5px">Ders:
                <select id="ddlDersler">
                  <option value="609" selected>BİLİŞİM TEKNOLOJİLERİ VE YAZILIM</option>
                  <option value="610">SEÇMELİ ROBOTİK KODLAMA</option>
                </select>
              </label>
              <span id="IOMToolbarActive1_kaydet_b" class="toolbar-save" title="Eklenti bu düğmeye ASLA otomatik basmaz; yalnızca vurgular.">💾 Kaydet (Manuel)</span>
            </div>

            <div class="eokul-sim-checks">
              <span>Not Sütunlarını Aç:</span>
              <label><input type="checkbox" id="chkS1" checked /> 1. Sınav</label>
              <label><input type="checkbox" id="chkS2" /> 2. Sınav</label>
              <label><input type="checkbox" id="chkPRJ1" /> 1. Proje</label>
              <label><input type="checkbox" id="chkPRF1" /> 1. Ders Et.Kat.</label>
              <button type="button" id="btnListele" class="btn btn-sky" style="padding:4px 10px">Listele</button>
              <button type="button" id="btn-sim-student-change" class="btn btn-amber" style="padding:4px 10px">🧪 Nakil / Yeni Öğrenci Simüle Et</button>
            </div>

            <div style="overflow-x:auto">
              <table id="dgListem" class="eokul-tbl">
                <tbody></tbody>
              </table>
            </div>
          </div>

          <div id="real-html-container" class="hidden">
            <div class="box ok" id="real-html-status"></div>
            <iframe id="real-html-iframe" class="iframe-host" title="Yerel e-Okul HTML Önizlemesi"></iframe>
          </div>
        </div>

        <div class="card">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
            <div>
              <h2>⚡ examAddOn v${version} Kontrol Paneli</h2>
              <div class="muted">Gerçek eklenti ve Violentmonkey betiğiyle birebir aynı <code>shared-eokul-core.js</code> motorunu çalıştırır.</div>
            </div>
            <button type="button" class="btn btn-sky" id="btn-lab-toggle-help" title="Kullanım Rehberi, Sürüm &amp; JSON Sözleşmesi" style="border-radius:999px;width:30px;height:30px;padding:0;font-size:14px;font-weight:900;flex-shrink:0">?</button>
          </div>
          <div id="lab-top-roster-alert" class="box hidden"></div>

          <div id="lab-ext-tabs" class="nav-tabs" style="margin-top:8px;margin-bottom:8px">
            <button type="button" class="nav-tab active" data-ext-tab="scores" style="padding:6px 10px;font-size:12px">📝 Not Aktar</button>
            <button type="button" class="nav-tab" data-ext-tab="oyss" style="padding:6px 10px;font-size:12px">📋 OYSS Not Aktar</button>
            <button type="button" class="nav-tab" data-ext-tab="roster" style="padding:6px 10px;font-size:12px">👥 Liste Çek</button>
            <button type="button" class="nav-tab" data-ext-tab="progress" style="padding:6px 10px;font-size:12px">📊 Durum</button>
            <button type="button" class="nav-tab" data-ext-tab="settings" style="padding:6px 10px;font-size:12px">⚙️ Ayarlar</button>
          </div>

          <div id="ext-pane-help" class="hidden">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:6px">
              <strong>❓ Kullanım Rehberi &amp; Sürüm Bilgisi</strong>
              <button type="button" class="btn" id="btn-lab-close-help" style="padding:4px 9px;font-size:11px">← Panele Dön</button>
            </div>
            <div class="box ok">
              <strong>📘 Hızlı Kullanım Rehberi:</strong>
              <ol style="margin:5px 0 0;padding-left:18px;font-size:11.5px">
                <li><strong>📝 Not Aktar:</strong> Puan JSON yüklendiğinde <em>Otomatik Önizleme</em> açıksa her öğrencinin satır altında puanı kendiliğinden gösterilir; puan düğmesine (ör. <code>90 ↑</code>) tıklayarak tek tek veya toplu aktarabilirsiniz.</li>
                <li><strong>👥 Liste Çek:</strong> <em>Otomatik Liste Çekimi</em> açıksa sınıf listesi tarih-saat ile hafızaya alınır ve değişiklikler (<strong>+Yeni</strong> / <strong>-Listeden Çıkan</strong>) üstte ve sayfada işaretlenir.</li>
                <li><strong>⚙️ Ayarlar:</strong> Tüm otomasyon ve güvenlik tercihlerini dilediğiniz an açıp kapatabilirsiniz.</li>
              </ol>
            </div>
            <div class="box">
              <strong>📦 Sürüm &amp; JSON Sözleşmesi:</strong><br/>
              Eklenti: <code>examAddOn v${version}</code> · Puan JSON: <code>v${contract.scorePacket.minVersion}–v${scoreVer}</code> · Liste JSON: <code>v${rosterVer}</code>
            </div>
          </div>

          <div id="ext-pane-scores">
            <div id="lab-score-pkt-box" class="box ok"></div>
            <div class="btn-row">
              <button type="button" class="btn btn-sky" id="btn-lab-upload-scores">📂 Hızlı Oku Puan JSON Yükle</button>
              <button type="button" class="btn" id="btn-lab-sample-scores">Örnek 1. Sınav</button>
              <button type="button" class="btn" id="btn-lab-add-s2">+ Örnek 2. Sınav Ekle</button>
              <input type="file" id="input-lab-scores" accept=".json,application/json" class="hidden" />
            </div>

            <label class="field">
              <span>Aktif / Yeni Yüklenecek Veri Türü</span>
              <select id="lab-slot-select">
                <option value="yazili_1">1. Sınav (chkS1)</option>
                <option value="yazili_2">2. Sınav (chkS2)</option>
                <option value="yazili_3">3. Sınav (chkS3)</option>
                <option value="proje_1">1. Proje (chkPRJ1)</option>
                <option value="proje_2">2. Proje (chkPRJ2)</option>
                <option value="perf_1">1. Ders Et.Kat. (chkPRF1)</option>
                <option value="perf_2">2. Ders Et.Kat. (chkPRF2)</option>
                <option value="perf_3">3. Ders Et.Kat. (chkPRF3)</option>
              </select>
            </label>

            <div id="lab-loaded-slots-box" class="box">
              <div style="font-size:11px;font-weight:800;margin-bottom:4px">Sayfada Satır Altında Gösterilecek / Aktarılacak Veri Türleri:</div>
              <div id="lab-loaded-slots-chips" style="display:flex;flex-wrap:wrap;gap:6px"></div>
            </div>

            <label class="chk"><input type="checkbox" id="lab-chk-mismatch-test" /> Test: 3. öğrencide isim uyuşmazlığı simüle et</label>

            <div class="btn-row">
              <button type="button" class="btn btn-sky" id="btn-lab-preview-rows">👁 Satır Altında Göster</button>
              <button type="button" class="btn btn-ok" id="btn-lab-fill">⬆ Seçili Veriyi Kutulara Aktar</button>
            </div>
            <div class="btn-row">
              <button type="button" class="btn btn-amber hidden" id="btn-lab-activate-slot">Kutuyu İşaretle &amp; Listele</button>
              <button type="button" class="btn" id="btn-lab-clear">✕ Önizleme &amp; Vurguları Temizle</button>
            </div>
            <div id="lab-fill-output" class="box hidden"></div>
          </div>

          <div id="ext-pane-oyss" class="hidden">
            <div class="box">
              <strong>📋 OYSS Not Aktar (Soru Bazlı Merkezi Sınav · Hazırlık Aşaması)</strong>
              <div style="font-size:11.5px;margin-top:4px">
                Ortak Yazılı Sınav Sistemi (OYSS) için her bir sorunun puanının (<code>S1, S2, …, Sn</code>) ayrı girileceği soru bazlı aktarım sekmesi hazırlanmıştır. Bir sonraki aşamada branş ve OYSS form yapısına göre yapılandırılacaktır.
              </div>
            </div>
          </div>

          <div id="ext-pane-roster" class="hidden">
            <div class="box ok">
              <strong>🤖 Tüm Sınıfları Otomatik Gezerek Liste Çek:</strong>
              <div style="font-size:11px;margin-top:3px">Sınıf listesini otomatik dolaşır, her sınıfta ana branşı seçip <em>Listele</em> yapar, listeyi kayıpsız çeker ve not durumlarını <strong>📊 Durum</strong> tablosunda onaylar.</div>
              <div class="btn-row" style="margin-top:7px">
                <button type="button" class="btn btn-ok" id="btn-lab-auto-crawl">🤖 Tüm Sınıfları Otomatik Gez &amp; Çek</button>
                <button type="button" class="btn btn-sky" id="btn-lab-goto-progress">📊 Durum Tablosu</button>
              </div>
              <div id="lab-crawl-status" class="box hidden" style="margin-top:6px"></div>
            </div>
            <div class="box">
              <strong>Tarihli &amp; Kayıpsız Liste Takibi:</strong> Her çekimde tarih-saat kaydedilir; önceki listede olmayan öğrenciler <strong>+ Yeni Öğrenci</strong> rozetiyle, listeden çıkan öğrenciler ise silinmeden <strong>Listeden Çıkan</strong> olarak e-Okul sayfasında ve yukarıdaki bilgi alanında gösterilir (<code>Liste JSON v${rosterVer}</code>).
            </div>
            <div class="btn-row">
              <button type="button" class="btn btn-sky" id="btn-lab-pull-roster">⬇ Listeyi Çek &amp; Tarihle Kaydet</button>
            </div>
            <div class="btn-row">
              <button type="button" class="btn" id="btn-lab-compare-roster">🔍 Kayıtlı Liste İle Karşılaştır (Sayfada Göster)</button>
              <button type="button" class="btn" id="btn-lab-clear-roster-marks">✕ İşaretleri Temizle</button>
            </div>
            <div id="lab-roster-diff" class="box hidden"></div>
            <div id="lab-roster-missing-list" class="list-scroll hidden"></div>
            <div id="lab-roster-export-row" class="btn-row hidden">
              <button type="button" class="btn btn-ok" id="btn-lab-dl-roster">💾 Hızlı Oku İçin Liste JSON İndir (v${rosterVer})</button>
            </div>
          </div>

          <div id="ext-pane-progress" class="hidden">
            <div id="lab-progress-summary" class="box ok"></div>
            <div id="lab-progress-table" class="progress-wrap"></div>
            <div class="btn-row">
              <button type="button" class="btn btn-ok" id="btn-lab-progress-crawl">🤖 Tüm Sınıfları Otomatik Tara</button>
              <button type="button" class="btn btn-sky" id="btn-lab-progress-refresh">↻ Durumu Yenile</button>
            </div>
          </div>

          <div id="ext-pane-settings" class="hidden">
            <div class="box"><strong>⚙️ Otomasyon &amp; Güvenlik Ayarları</strong></div>
            <div class="box" style="background:#ffffff">
              <label class="chk" style="margin-top:0"><input type="checkbox" id="lab-chk-auto-pull" checked /> 🤖 Otomatik sınıf listesi çek (Varsayılan: Açık)</label>
              <label class="chk"><input type="checkbox" id="lab-chk-auto-preview" checked /> 👁 Notları satır altında otomatik göster (Aktarım tıklanınca yapılır)</label>
              <label class="chk"><input type="checkbox" id="lab-chk-verify" checked /> Ad Soyad uyuşmazlığında satırı atla (Güvenlik)</label>
              <label class="chk"><input type="checkbox" id="lab-chk-skip-filled" checked /> Dolu not kutularının üzerine yazma (Mevcut notu koru)</label>
              <label class="chk"><input type="checkbox" id="lab-chk-exclude-6000" checked /> 6000 ve üzeri öğrencilerde not ve performans girişi yapma (Varsayılan)</label>
            </div>
          </div>
        </div>
      </div>
    </section>

    <!-- SEKME 3: BOOKMARKLET -->
    <section id="pane-bookmarklet" class="pane hidden">
      <div class="card">
        <h2>3. Kurulumsuz Yer İmi Aracı (Bookmarklet — Chrome, Edge &amp; Firefox)</h2>
        <p class="muted">Herhangi bir eklenti veya Violentmonkey olmadan doğrudan e-Okul sayfasında paneli açmak için aşağıdaki yeşil düğmeyi yer imleri çubuğunuza sürükleyin:</p>
        <div style="margin:14px 0;display:flex;flex-wrap:wrap;align-items:center;gap:12px">
          <a id="bookmarklet-link" class="bookmarklet-pill" href="#">⚡ examAddOn v${version}</a>
          <button type="button" class="btn" id="btn-copy-bookmarklet">📋 Yer İmi Kodunu Kopyala</button>
        </div>
        <div id="bookmarklet-copy-msg" class="box ok hidden"></div>
      </div>
    </section>

    <!-- SEKME 4: MV3 ZIP -->
    <section id="pane-install" class="pane hidden">
      <div class="card">
        <h2>4. Gerçek Chrome, Edge ve Firefox Manifest V3 Eklentisi (.zip)</h2>
        <p class="muted">examAddOn v${version} Manifest V3 eklentisini çevrimdışı olarak aşağıdan paketleyip indirebilirsiniz:</p>
        <div class="btn-row" style="margin:12px 0">
          <button type="button" class="btn btn-ok" id="btn-build-zip-offline" style="padding:10px 16px;font-size:13px">📦 examAddOn v${version} Eklentisini İndir (.zip)</button>
        </div>
        <div id="zip-status-msg" class="box ok hidden"></div>
      </div>
    </section>
  </div>

  <script>${coreSourceSafe}</script>
  <script>
  (function initSingleHtmlLab() {
    "use strict";
    const Core = window.HizliOkuEokulCore;
    const EMBEDDED_EXT_FILES = ${embeddedFilesJson};
    const EMBEDDED_USERSCRIPT = ${embeddedUserscriptJson};
    const BOOKMARKLET_HREF = ${bookmarkletHrefJson};

    const SANDBOX_ROSTERS = {
      "demo-6e": [
        { no: "101", name: "ÖRNEK ÖĞRENCİ BİR", s1: "", s2: "", prj1: "", prf1: "90" },
        { no: "102", name: "ÖRNEK ÖĞRENCİ İKİ", s1: "85", s2: "", prj1: "", prf1: "85" },
        { no: "103", name: "ÖRNEK ÖĞRENCİ ÜÇ", s1: "", s2: "", prj1: "", prf1: "95" },
        { no: "104", name: "ÖRNEK ÖĞRENCİ DÖRT", s1: "", s2: "", prj1: "", prf1: "80" },
        { no: "105", name: "ÖRNEK ÖĞRENCİ BEŞ", s1: "", s2: "", prj1: "", prf1: "100" },
        { no: "106", name: "ÖRNEK ÖĞRENCİ ALTI", s1: "", s2: "", prj1: "", prf1: "88" },
        { no: "6012", name: "ÖRNEK 6000+ ÖĞRENCİ", s1: "", s2: "", prj1: "", prf1: "" }
      ],
      "demo-5o": [
        { no: "201", name: "DENEME ÖĞRENCİ A", s1: "92", s2: "", prj1: "95", prf1: "90" },
        { no: "202", name: "DENEME ÖĞRENCİ B", s1: "84", s2: "", prj1: "88", prf1: "85" },
        { no: "203", name: "DENEME ÖĞRENCİ C", s1: "76", s2: "", prj1: "80", prf1: "80" },
        { no: "204", name: "DENEME ÖĞRENCİ D", s1: "G", s2: "", prj1: "90", prf1: "75" }
      ],
      "demo-7a": [
        { no: "301", name: "CAN MERT YILMAZ", s1: "88", s2: "90", prj1: "", prf1: "" },
        { no: "302", name: "ECE NUR DEMİR", s1: "94", s2: "96", prj1: "", prf1: "" },
        { no: "303", name: "ADA POYRAZ KAYA", s1: "78", s2: "", prj1: "", prf1: "" }
      ]
    };

    function buildDefaultSampleScorePacket() {
      return Core.parseScorePacketByVersion({
        format: Core.SCORE_PACKET_CONTRACT.format,
        schemaVersion: Core.SCORE_PACKET_CONTRACT.maxKnownVersion,
        contractMajor: Core.SCORE_PACKET_CONTRACT.supportedMajor,
        producer: { name: "Hızlı Oku", appVersion: "2.22.5", channel: "sample-test" },
        source: "Hızlı Oku (Örnek Test Paketi)",
        examTitle: "1. Dönem 1. Yazılı (Örnek)",
        scopeLabel: "6-E",
        targetSlot: "yazili_1",
        studentCount: 7,
        rows: [
          { schoolNumber: "101", fullName: "ÖRNEK ÖĞRENCİ BİR", className: "6-E", score: 90, status: "SCORED" },
          { schoolNumber: "102", fullName: "ÖRNEK ÖĞRENCİ İKİ", className: "6-E", score: 75, status: "SCORED" },
          { schoolNumber: "103", fullName: "ÖRNEK ÖĞRENCİ ÜÇ", className: "6-E", score: 65, status: "SCORED" },
          { schoolNumber: "104", fullName: "ÖRNEK ÖĞRENCİ DÖRT", className: "6-E", score: null, status: "ABSENT_G" },
          { schoolNumber: "105", fullName: "ÖRNEK ÖĞRENCİ BEŞ", className: "6-E", score: 100, status: "SCORED" },
          { schoolNumber: "106", fullName: "ÖRNEK ÖĞRENCİ ALTI", className: "6-E", score: 55, status: "SCORED" },
          { schoolNumber: "6012", fullName: "ÖRNEK 6000+ ÖĞRENCİ", className: "6-E", score: 80, status: "SCORED" }
        ]
      }).packet;
    }

    function buildDefaultSampleScorePacket2() {
      return Core.parseScorePacketByVersion({
        format: Core.SCORE_PACKET_CONTRACT.format,
        schemaVersion: Core.SCORE_PACKET_CONTRACT.maxKnownVersion,
        contractMajor: Core.SCORE_PACKET_CONTRACT.supportedMajor,
        producer: { name: "Hızlı Oku", appVersion: "2.22.3", channel: "sample-test" },
        source: "Hızlı Oku (Örnek 2. Sınav Paketi)",
        examTitle: "1. Dönem 2. Yazılı (Örnek)",
        scopeLabel: "6-E",
        targetSlot: "yazili_2",
        studentCount: 6,
        rows: [
          { schoolNumber: "101", fullName: "ÖRNEK ÖĞRENCİ BİR", className: "6-E", score: 95, status: "SCORED", sourceNote: "+5 Ek" },
          { schoolNumber: "102", fullName: "ÖRNEK ÖĞRENCİ İKİ", className: "6-E", score: 88, status: "SCORED", sourceNote: "Onaylı" },
          { schoolNumber: "103", fullName: "ÖRNEK ÖĞRENCİ ÜÇ", className: "6-E", score: 72, status: "SCORED", sourceNote: "Onaylı" },
          { schoolNumber: "104", fullName: "ÖRNEK ÖĞRENCİ DÖRT", className: "6-E", score: 80, status: "SCORED", sourceNote: "Telafi" },
          { schoolNumber: "105", fullName: "ÖRNEK ÖĞRENCİ BEŞ", className: "6-E", score: 96, status: "SCORED", sourceNote: "Onaylı" },
          { schoolNumber: "106", fullName: "ÖRNEK ÖĞRENCİ ALTI", className: "6-E", score: 70, status: "SCORED", sourceNote: "+10 Ek" }
        ]
      }).packet;
    }

    const labState = {
      mode: "sandbox",
      scorePacketsBySlot: { yazili_1: buildDefaultSampleScorePacket() },
      selectedSlots: ["yazili_1"],
      rosterSnapshotsByClass: {},
      progressByClass: {},
      crawlState: null,
      lastPulledRecord: null,
      sandboxMutationApplied: false,
    };

    function getSelectedLabSlots() {
      const loaded = Object.keys(labState.scorePacketsBySlot);
      const chosen = labState.selectedSlots.filter((k) => loaded.includes(k));
      return chosen.length > 0 ? chosen : loaded.slice(0, 1);
    }

    const $ = (id) => document.getElementById(id);
    function getTargetDocument() {
      if (labState.mode === "real_html") {
        const ifr = $("real-html-iframe");
        return ifr && ifr.contentDocument ? ifr.contentDocument : document;
      }
      return document;
    }
    function escapeHtml(s) {
      return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    // Violentmonkey (.user.js) indirme & kopyalama
    $("btn-download-userscript").addEventListener("click", () => {
      const blob = new Blob([EMBEDDED_USERSCRIPT], { type: "text/javascript;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "examAddOn-v${version}.user.js";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 300);
      const m = $("userscript-status-msg");
      m.classList.remove("hidden");
      m.textContent = "examAddOn-v${version}.user.js indirildi! Bu dosyayı doğrudan Firefox penceresine veya Violentmonkey paneline sürükleyip bırakın.";
    });

    $("btn-copy-userscript").addEventListener("click", async () => {
      const m = $("userscript-status-msg");
      m.classList.remove("hidden");
      try {
        await navigator.clipboard.writeText(EMBEDDED_USERSCRIPT);
        m.textContent = "Userscript kodu panoya kopyalandı! Violentmonkey → '+' (Yeni Betik) ekranına yapıştırıp kaydedebilirsiniz.";
      } catch {
        m.textContent = "Pano erişimi engellendi; soldaki yeşil düğmeyle .user.js dosyasını doğrudan indirebilirsiniz.";
      }
    });

    function renderSandboxTable() {
      const selVal = $("ddlSinifiSubesi").value || "demo-6e";
      const rows = SANDBOX_ROSTERS[selVal] || SANDBOX_ROSTERS["demo-6e"];
      const openS1 = $("chkS1").checked;
      const openS2 = $("chkS2").checked;
      const openPrj1 = $("chkPRJ1").checked;
      const openPrf1 = $("chkPRF1").checked;
      const tbody = document.querySelector("#dgListem tbody");
      const headerHtml = \`<tr><td class="frmListBaslik">Okul No</td><td class="frmListBaslik">Adı Soyadı</td><td class="frmListBaslik">1.Sınav</td><td class="frmListBaslik">2.Sınav</td><td class="frmListBaslik">1.Proje</td><td class="frmListBaslik">1.Ders Et.Kat.</td></tr>\`;
      const bodyHtml = rows.map((r, idx) => \`<tr>
        <td>\${escapeHtml(r.no)}</td>
        <td>\${escapeHtml(r.name)}</td>
        <td class="dataGridActive" align="center"><table><tbody><tr><td>\${openS1 ? \`<input type="text" id="dgListem_txtY1_\${idx}" class="score-inp" value="\${escapeHtml(r.s1)}" />\` : \`<span id="dgListem_lblY1_\${idx}">\${escapeHtml(r.s1)}</span>\`}</td></tr></tbody></table></td>
        <td class="dataGridActive" align="center"><table><tbody><tr><td>\${openS2 ? \`<input type="text" id="dgListem_txtY2_\${idx}" class="score-inp" value="\${escapeHtml(r.s2)}" />\` : \`<span id="dgListem_lblY2_\${idx}">\${escapeHtml(r.s2)}</span>\`}</td></tr></tbody></table></td>
        <td class="dataGridActive" align="center">\${openPrj1 ? \`<input type="text" id="dgListem_txtPRJ1_\${idx}" class="score-inp" value="\${escapeHtml(r.prj1 || "")}" />\` : \`<span id="dgListem_lblPRJ1_\${idx}">\${escapeHtml(r.prj1 || "")}</span>\`}</td>
        <td class="dataGridActive" align="center">\${openPrf1 ? \`<input type="text" id="dgListem_txtPRF1_\${idx}" class="score-inp" value="\${escapeHtml(r.prf1 || "")}" />\` : \`<span id="dgListem_lblPRF1_\${idx}">\${escapeHtml(r.prf1 || "")}</span>\`}</td>
      </tr>\`).join("");
      tbody.innerHTML = headerHtml + bodyHtml;
    }

    function renderScorePacketSummary() {
      const loaded = Object.keys(labState.scorePacketsBySlot);
      const chosen = getSelectedLabSlots();
      const firstP = labState.scorePacketsBySlot[chosen[0] || loaded[0]];
      $("lab-score-pkt-box").innerHTML = firstP
        ? \`<strong>Yüklü Puan Paketi (\${loaded.length} sütun):</strong> \${escapeHtml(firstP.examTitle || "Sınav")} · \${escapeHtml(firstP.scopeLabel || "")} (\${(firstP.rows || []).length} öğrenci) <span class="badge b-ok">JSON v\${escapeHtml(firstP.schemaVersion || "?")}</span>\`
        : "Henüz puan paketi yüklenmedi.";

      const chipsEl = $("lab-loaded-slots-chips");
      chipsEl.innerHTML = loaded.map((k) => {
        const def = Core.resolveSlotDef(k);
        const p = labState.scorePacketsBySlot[k];
        const checked = chosen.includes(k);
        return \`<label style="display:inline-flex;align-items:center;gap:4px;padding:3px 7px;border-radius:6px;border:1px solid \${checked ? "#0369a1" : "#94a3b8"};background:\${checked ? "#e0f2fe" : "#ffffff"};color:#0f172a;font-size:11px;font-weight:800;cursor:pointer"><input type="checkbox" data-lab-slot-chk="\${k}" \${checked ? "checked" : ""} /> \${escapeHtml(def.label)} (\${(p.rows || []).length}) · v\${escapeHtml(p.schemaVersion || "?")}</label>\`;
      }).join("");
      chipsEl.querySelectorAll("[data-lab-slot-chk]").forEach((chk) => {
        chk.addEventListener("change", () => {
          const k = chk.getAttribute("data-lab-slot-chk");
          const set = new Set(labState.selectedSlots);
          if (chk.checked) set.add(k); else set.delete(k);
          labState.selectedSlots = Array.from(set);
          renderScorePacketSummary();
        });
      });
      $("btn-lab-fill").textContent = chosen.length > 1
        ? \`⬆ Tüm Seçili Sütunları Aktar (\${chosen.length})\`
        : "⬆ Seçili Veriyi Kutulara Aktar";
    }

    document.querySelectorAll("[data-main-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const t = btn.getAttribute("data-main-tab");
        document.querySelectorAll("[data-main-tab]").forEach((b) => b.classList.toggle("active", b === btn));
        ["userscript", "lab", "bookmarklet", "install"].forEach((id) => $("pane-" + id).classList.toggle("hidden", id !== t));
      });
    });

    let labActiveExtTab = "scores";
    let labHelpOpen = false;
    function syncLabExtPanels() {
      $("lab-ext-tabs").classList.toggle("hidden", labHelpOpen);
      $("ext-pane-help").classList.toggle("hidden", !labHelpOpen);
      ["scores", "oyss", "roster", "progress", "settings"].forEach((id) => {
        $("ext-pane-" + id).classList.toggle("hidden", labHelpOpen || labActiveExtTab !== id);
      });
      if (!labHelpOpen && labActiveExtTab === "progress") renderLabProgressMatrix();
    }
    document.querySelectorAll("[data-ext-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        labActiveExtTab = btn.getAttribute("data-ext-tab") || "scores";
        labHelpOpen = false;
        document.querySelectorAll("[data-ext-tab]").forEach((b) => b.classList.toggle("active", b === btn));
        syncLabExtPanels();
      });
    });
    $("btn-lab-toggle-help").addEventListener("click", () => {
      labHelpOpen = !labHelpOpen;
      syncLabExtPanels();
    });
    $("btn-lab-close-help").addEventListener("click", () => {
      labHelpOpen = false;
      syncLabExtPanels();
    });

    function runLabAutoPreviewIfEnabled() {
      if (!$("lab-chk-auto-preview").checked) return;
      const chosen = getSelectedLabSlots();
      if (chosen.length === 0) return;
      Core.renderInlinePreviewRows(getTargetDocument(), buildEffectiveLabPackets(), {
        selectedSlots: chosen,
        verifyName: $("lab-chk-verify").checked,
        skipAlreadyFilled: $("lab-chk-skip-filled").checked,
        allowAbsentG: true,
        exclude6000Plus: $("lab-chk-exclude-6000").checked,
        onExclude6000Change: (v) => { $("lab-chk-exclude-6000").checked = v; },
      });
    }

    $("lab-chk-auto-preview").addEventListener("change", () => {
      if ($("lab-chk-auto-preview").checked) runLabAutoPreviewIfEnabled();
      else Core.clearInlinePreviewRows(getTargetDocument());
    });

    $("ddlSinifiSubesi").addEventListener("change", renderSandboxTable);
    $("btnListele").addEventListener("click", renderSandboxTable);
    $("btn-sim-student-change").addEventListener("click", () => {
      const selVal = $("ddlSinifiSubesi").value || "demo-6e";
      const list = SANDBOX_ROSTERS[selVal];
      if (!list) return;
      if (!labState.sandboxMutationApplied) {
        list.splice(list.length - 1, 1);
        list.push({ no: "199", name: "YENİ NAKİL ÖĞRENCİ", s1: "", s2: "" });
        labState.sandboxMutationApplied = true;
        $("btn-sim-student-change").textContent = "↺ Örnek Listeyi Eski Haline Al";
      } else {
        SANDBOX_ROSTERS["demo-6e"] = [
          { no: "101", name: "ÖRNEK ÖĞRENCİ BİR", s1: "", s2: "" },
          { no: "102", name: "ÖRNEK ÖĞRENCİ İKİ", s1: "85", s2: "" },
          { no: "103", name: "ÖRNEK ÖĞRENCİ ÜÇ", s1: "", s2: "" },
          { no: "104", name: "ÖRNEK ÖĞRENCİ DÖRT", s1: "", s2: "" },
          { no: "105", name: "ÖRNEK ÖĞRENCİ BEŞ", s1: "", s2: "" },
          { no: "106", name: "ÖRNEK ÖĞRENCİ ALTI", s1: "", s2: "" }
        ];
        labState.sandboxMutationApplied = false;
        $("btn-sim-student-change").textContent = "🧪 Nakil / Yeni Öğrenci Simüle Et";
      }
      renderSandboxTable();
      refreshLabTopRosterAlert();
    });

    $("btn-load-real-html").addEventListener("click", () => $("input-real-html").click());
    $("input-real-html").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        labState.mode = "real_html";
        $("sandbox-container").classList.add("hidden");
        $("real-html-container").classList.remove("hidden");
        $("btn-back-sandbox").classList.remove("hidden");
        $("target-heading").textContent = "Yüklü Gerçek e-Okul HTML Dosyası (Yerel Tarayıcı İçi)";
        const ifr = $("real-html-iframe");
        ifr.onload = () => {
          const info = Core.detectEokulPage(ifr.contentDocument);
          $("real-html-status").innerHTML = info.hasTable
            ? \`<strong>Gerçek e-Okul Tablosu Algılandı ✓</strong> · Sınıf: <strong>\${escapeHtml(info.classMeta.shortClassName || info.classMeta.rawLabel)}</strong> · Öğrenci: <strong>\${info.studentRowCount}</strong>\`
            : "HTML yüklendi ancak #dgListem not tablosu tespit edilemedi.";
        };
        ifr.srcdoc = String(reader.result || "");
      };
      reader.readAsText(file, "utf-8");
    });

    $("btn-back-sandbox").addEventListener("click", () => {
      labState.mode = "sandbox";
      $("real-html-container").classList.add("hidden");
      $("sandbox-container").classList.remove("hidden");
      $("btn-back-sandbox").classList.add("hidden");
      $("target-heading").textContent = "e-Okul Ders Notu Girişi (IOK10007.aspx Örnek Test Alanı)";
    });

    $("btn-lab-upload-scores").addEventListener("click", () => $("input-lab-scores").click());
    $("input-lab-scores").addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        const out = $("lab-fill-output");
        out.classList.remove("hidden");
        const parsedRes = Core.parseScorePacketByVersion(String(reader.result || "{}"), {
          fallbackSlot: $("lab-slot-select").value || "yazili_1",
        });
        if (!parsedRes.ok) {
          out.className = "box err";
          out.textContent = parsedRes.error;
          return;
        }
        const sk = parsedRes.packet.targetSlot;
        labState.scorePacketsBySlot[sk] = Core.mergeScorePacketsByClass
          ? Core.mergeScorePacketsByClass(labState.scorePacketsBySlot[sk], parsedRes.packet)
          : parsedRes.packet;
        if (!labState.selectedSlots.includes(sk)) labState.selectedSlots.push(sk);
        $("lab-slot-select").value = sk;
        renderScorePacketSummary();
        out.className = parsedRes.compatibility.hasWarning ? "box warn" : "box ok";
        out.textContent = parsedRes.compatibility.hasWarning
          ? \`\${Core.resolveSlotDef(sk).label} yüklendi (\${parsedRes.packet.studentCount} öğr. · JSON v\${parsedRes.packet.schemaVersion}). \${parsedRes.compatibility.warning}\`
          : \`\${Core.resolveSlotDef(sk).label} puan paketi yüklendi (\${parsedRes.packet.studentCount} öğr. · JSON v\${parsedRes.packet.schemaVersion} ✓).\`;
      };
      reader.readAsText(file, "utf-8");
    });

    $("btn-lab-sample-scores").addEventListener("click", () => {
      labState.scorePacketsBySlot = { yazili_1: buildDefaultSampleScorePacket() };
      labState.selectedSlots = ["yazili_1"];
      $("lab-slot-select").value = "yazili_1";
      renderScorePacketSummary();
    });
    $("btn-lab-add-s2").addEventListener("click", () => {
      labState.scorePacketsBySlot.yazili_2 = buildDefaultSampleScorePacket2();
      if (!labState.selectedSlots.includes("yazili_2")) labState.selectedSlots.push("yazili_2");
      renderScorePacketSummary();
    });

    function buildEffectiveLabPackets() {
      const cloned = JSON.parse(JSON.stringify(labState.scorePacketsBySlot));
      if ($("lab-chk-mismatch-test").checked) {
        const firstKey = getSelectedLabSlots()[0];
        if (firstKey && cloned[firstKey] && cloned[firstKey].rows && cloned[firstKey].rows[2]) {
          cloned[firstKey].rows[2].fullName = "UYUŞMAYAN TEST ÖĞRENCİSİ";
        }
      }
      return cloned;
    }

    $("btn-lab-preview-rows").addEventListener("click", () => {
      const targetDoc = getTargetDocument();
      const chosen = getSelectedLabSlots();
      const res = Core.renderInlinePreviewRows(targetDoc, buildEffectiveLabPackets(), {
        selectedSlots: chosen,
        verifyName: $("lab-chk-verify").checked,
        skipAlreadyFilled: $("lab-chk-skip-filled").checked,
        allowAbsentG: true,
        exclude6000Plus: $("lab-chk-exclude-6000").checked,
        onExclude6000Change: (v) => { $("lab-chk-exclude-6000").checked = v; },
      });
      const out = $("lab-fill-output");
      out.classList.remove("hidden");
      if (!res.ok) { out.className = "box err"; out.textContent = res.error; return; }
      out.className = "box " + (res.diffScoreStudents > 0 ? "warn" : "ok");
      out.innerHTML = \`<strong>Satır Altı Önizleme Eklendi ✓ (\${escapeHtml(res.selectedSlotLabels.join(", "))}):</strong> \${res.insertedRows} satır · Aktarıma Hazır: <strong>\${res.readyToTransferStudents ?? res.matchedStudents}</strong>\${res.sameScoreStudents > 0 ? \` · ✓ Aynı: <strong>\${res.sameScoreStudents}</strong>\` : ""}\${res.diffScoreStudents > 0 ? \` · ⚠ Farklı (Korundu): <strong>\${res.diffScoreStudents}</strong>\` : ""} · G: <strong>\${res.absentStudents}</strong>\${res.skipped6000PlusStudents > 0 ? \` · 6000+ Muaf: <strong>\${res.skipped6000PlusStudents}</strong>\` : ""} · Uyuşmazlık: <strong>\${res.mismatchStudents}</strong>\`;
    });

    $("btn-lab-fill").addEventListener("click", () => {
      const targetDoc = getTargetDocument();
      const chosen = getSelectedLabSlots();
      const res = Core.fillMultipleSlotsIntoPage(targetDoc, buildEffectiveLabPackets(), chosen, {
        verifyName: $("lab-chk-verify").checked,
        skipAlreadyFilled: $("lab-chk-skip-filled").checked,
        allowAbsentG: true,
        exclude6000Plus: $("lab-chk-exclude-6000").checked,
      });
      const out = $("lab-fill-output");
      out.classList.remove("hidden");
      $("btn-lab-activate-slot").classList.toggle("hidden", !res.needsCheckboxActivation);
      if (!res.ok) { out.className = "box warn"; out.textContent = res.error; return; }
      out.className = "box " + (res.totalMismatch > 0 ? "err" : "ok");
      out.innerHTML = \`<strong>Sonuç (\${chosen.map((k) => Core.resolveSlotDef(k).label).join(", ")}):</strong> Doldurulan: <strong>\${res.totalFilled}</strong> · G: <strong>\${res.totalAbsent}</strong> · Dolu Korunan: <strong>\${res.totalSkippedFilled}</strong>\${res.totalSkipped6000Plus > 0 ? \` · 6000+ Muaf: <strong>\${res.totalSkipped6000Plus}</strong>\` : ""} · İsim Uyuşmazlığı: <strong>\${res.totalMismatch}</strong>\`;
      syncLabCurrentClassProgress(chosen);
      renderLabProgressMatrix();
    });

    function syncLabCurrentClassProgress(transferredSlots) {
      const prog = Core.inspectClassGradeProgressFromPage(getTargetDocument(), {
        exclude6000Plus: $("lab-chk-exclude-6000").checked,
        transferredSlots: transferredSlots || [],
      });
      if (prog && prog.ok) {
        labState.progressByClass[prog.classKey] = prog;
        if (labState.rosterSnapshotsByClass[prog.classKey]) {
          labState.rosterSnapshotsByClass[prog.classKey].slotProgress = prog.slotProgress;
        }
      }
    }

    function renderLabProgressMatrix() {
      const targetDoc = getTargetDocument();
      const info = Core.detectEokulPage(targetDoc);
      const matrix = Core.buildClassProgressMatrixRows({
        knownClasses: info.realClasses || [],
        pulledMap: labState.rosterSnapshotsByClass,
        progressMap: labState.progressByClass,
        crawlState: labState.crawlState,
        activeClassKey: (info.classMeta && info.classMeta.canonicalKey) || "",
        exclude6000Plus: $("lab-chk-exclude-6000").checked,
      });
      const sm = matrix.summary;
      $("lab-progress-summary").innerHTML = \`<strong>📊 Sınıf Listesi &amp; Not Girişi Durum Tablosu</strong> · <span class="badge b-sky">\${sm.pulledClasses}/\${sm.totalClasses} Liste ✓</span> <span class="badge b-ok">1.Y: \${sm.yazili1Done}/\${sm.totalClasses}</span> <span class="badge b-ok">2.Y: \${sm.yazili2Done}/\${sm.totalClasses}</span> <span class="badge b-ok">Etk: \${sm.etkinlikDone}/\${sm.totalClasses}</span> <span class="badge b-ok">Prj: \${sm.projeDone}/\${sm.totalClasses}</span>\`;
      const pill = (g) => !g || g.status === "empty"
        ? '<span class="cell-pill cp-empty">—</span>'
        : \`<span class="cell-pill \${g.status === "complete" ? "cp-ok" : "cp-part"}" title="\${escapeHtml(g.detailText)}">\${escapeHtml(g.compactLabel)}</span>\`;
      const rPill = (r) => {
        const c = r.rosterStatus === "updated" ? "cp-ok" : r.rosterStatus === "changed" ? "cp-part" : r.rosterStatus === "crawling" ? "cp-sky" : "cp-empty";
        return \`<span class="cell-pill \${c}" title="\${escapeHtml(r.rosterDetail)}">\${escapeHtml(r.rosterLabel)}</span>\`;
      };
      $("lab-progress-table").innerHTML = \`<table class="progress-tbl"><thead><tr><th>Sınıf</th><th>Liste</th><th>1.Y</th><th>2.Y</th><th>Etk.</th><th>Prj.</th></tr></thead><tbody>\${matrix.rows.map((r) => \`<tr class="\${r.isCurrentPage ? "row-active" : ""}"><td><strong>\${escapeHtml(r.className)}</strong>\${r.studentCount ? \` <span style="font-size:10px;color:#475569">(\${r.studentCount})</span>\` : ""}</td><td>\${rPill(r)}</td><td>\${pill(r.yazili1)}</td><td>\${pill(r.yazili2)}</td><td>\${pill(r.etkinlik)}</td><td>\${pill(r.proje)}</td></tr>\`).join("")}</tbody></table>\`;
    }

    async function runLabAutoCrawlAllClasses() {
      const targetDoc = getTargetDocument();
      const classes = Core.getRealClassOptions(targetDoc);
      const lessons = Core.getRealLessonOptions(targetDoc);
      const classSel = targetDoc.getElementById("ddlSinifiSubesi");
      const lessonSel = targetDoc.getElementById("ddlDersler");
      const listBtn = targetDoc.getElementById("btnListele");
      if (!classSel || classes.length === 0) return;

      const prefLesson = (lessons[0] && lessons[0].label) || "";
      let crawl = Core.createAutoCrawlState({ classes, preferredLessonName: prefLesson });
      labState.crawlState = crawl;
      const statusBox = $("lab-crawl-status");
      statusBox.classList.remove("hidden");

      for (let i = 0; i < classes.length; i++) {
        const c = classes[i];
        const preSig = Core.computeTableRosterSignature(targetDoc);
        const preCls = (Core.detectEokulPage(targetDoc).classMeta || {}).canonicalKey || "";
        crawl.preActionSignature = preSig;
        crawl.preActionClassKey = preCls;
        statusBox.className = "box warn";
        statusBox.textContent = \`🤖 (\${i + 1}/\${classes.length}) \${c.shortClassName} seçiliyor ve listeleniyor…\`;
        classSel.value = c.value;
        classSel.dispatchEvent(new Event("change", { bubbles: true }));
        await new Promise((r) => setTimeout(r, 350));
        const chosenL = Core.pickMainLessonOption(Core.getRealLessonOptions(targetDoc), prefLesson);
        if (lessonSel && chosenL) lessonSel.value = chosenL.value;
        if (listBtn) listBtn.click();
        await new Promise((r) => setTimeout(r, 500));
        const readiness = Core.evaluateCrawlExtractionReadiness(targetDoc, crawl, c, { pageReloadedSinceAction: false });
        if (!readiness.ready) {
          statusBox.textContent = \`⏳ \${readiness.waitingMessage}\`;
          await new Promise((r) => setTimeout(r, 600));
        }
        statusBox.textContent = \`🔍 (\${i + 1}/\${classes.length}) \${c.shortClassName} doğrulandı · Çekim öncesi kontrollü bekleniyor…\`;
        await new Promise((r) => setTimeout(r, 700));
        const cmp = Core.comparePageRosterWithStored(targetDoc, labState.rosterSnapshotsByClass, {});
        if (cmp && cmp.ok) {
          const rec = Object.assign({}, cmp.extracted, {
            classKey: cmp.classKey,
            hasChanges: cmp.diff.hasChanges,
            diffSummary: cmp.diff,
            missingPreserved: cmp.diff.missingPreserved,
            newlyAdded: cmp.diff.newlyAdded,
            mergedNonDestructiveList: cmp.diff.mergedNonDestructiveList,
          });
          labState.rosterSnapshotsByClass[cmp.classKey] = rec;
          syncLabCurrentClassProgress([]);
          crawl = Core.markAutoCrawlItemResult(crawl, i, {
            status: "done",
            studentCount: rec.studentCount,
            hasChanges: cmp.diff.hasChanges,
            extractedDateTimeTr: rec.extractedDateTimeTr,
            lessonName: rec.lessonName,
          });
        }
        labState.crawlState = crawl;
        renderLabProgressMatrix();
        if (i + 1 < classes.length) {
          statusBox.textContent = \`✓ \${c.shortClassName} çekildi · 1 sn sonra sonraki sınıfa geçiliyor…\`;
          await new Promise((r) => setTimeout(r, 850));
        }
      }
      statusBox.className = "box ok";
      statusBox.textContent = \`✓ Tüm \${classes.length} sınıf tarandı ve Durum tablosunda onaylandı!\`;
      $("lab-roster-export-row").classList.remove("hidden");
      labActiveExtTab = "progress";
      document.querySelectorAll("[data-ext-tab]").forEach((b) => b.classList.toggle("active", b.getAttribute("data-ext-tab") === "progress"));
      syncLabExtPanels();
    }

    $("btn-lab-auto-crawl").addEventListener("click", () => void runLabAutoCrawlAllClasses());
    $("btn-lab-progress-crawl").addEventListener("click", () => void runLabAutoCrawlAllClasses());
    $("btn-lab-goto-progress").addEventListener("click", () => {
      labActiveExtTab = "progress";
      document.querySelectorAll("[data-ext-tab]").forEach((b) => b.classList.toggle("active", b.getAttribute("data-ext-tab") === "progress"));
      syncLabExtPanels();
    });
    $("btn-lab-progress-refresh").addEventListener("click", () => {
      syncLabCurrentClassProgress([]);
      renderLabProgressMatrix();
    });

    $("btn-lab-activate-slot").addEventListener("click", () => {
      const targetDoc = getTargetDocument();
      const chosen = getSelectedLabSlots();
      const res = Core.activateSlotAndList(targetDoc, chosen[0] || $("lab-slot-select").value);
      $("btn-lab-activate-slot").classList.add("hidden");
      const out = $("lab-fill-output");
      out.classList.remove("hidden");
      out.className = "box " + (res.ok ? "ok" : "err");
      out.textContent = res.ok ? res.message : res.error;
    });

    $("btn-lab-clear").addEventListener("click", () => {
      const targetDoc = getTargetDocument();
      Core.clearPageHighlights(targetDoc);
      Core.clearInlinePreviewRows(targetDoc);
      $("lab-fill-output").classList.add("hidden");
    });

    function refreshLabTopRosterAlert() {
      const box = $("lab-top-roster-alert");
      if (!box) return;
      const cmp = Core.comparePageRosterWithStored(
        getTargetDocument(),
        labState.rosterSnapshotsByClass,
        {}
      );
      if (!cmp || !cmp.ok) {
        box.className = "box hidden";
        return;
      }
      const d = cmp.diff;
      const b = cmp.baseline || {};
      if (d.hadPrevious && d.hasChanges) {
        box.className = "box warn";
        box.innerHTML = \`<strong>🔔 Liste Değişikliği Algılandı!</strong> <span class="badge b-soft">Son Çekim: \${escapeHtml(b.referenceDateTimeTr || "—")}</span><div style="margin-top:4px;display:flex;flex-wrap:wrap;gap:4px">\${d.newCount > 0 ? \`<span class="badge b-ok">+\${d.newCount} Yeni Öğrenci</span>\` : ""}\${d.missingPreservedCount > 0 ? \`<span class="badge b-warn">-\${d.missingPreservedCount} Listeden Çıkan</span>\` : ""}</div>\`;
      } else if (d.hadPrevious) {
        box.className = "box ok";
        box.innerHTML = \`<strong>✓ Sınıf Listesi Güncel — Değişiklik Yok</strong> <span class="badge b-ok">📅 \${escapeHtml(b.referenceDateTimeTr || "—")}</span>\`;
      } else {
        box.className = "box";
        box.innerHTML = \`<strong>📅 Henüz Kayıtlı Liste Yok:</strong> \${escapeHtml(cmp.extracted.className)} (\${cmp.extracted.studentCount} öğr.). Önce <em>2. Liste Çek</em> sekmesinden tarihli kayıt alın, ardından <em>Nakil / Yeni Öğrenci Simüle Et</em> ile farkı test edin.\`;
      }
    }

    $("btn-lab-compare-roster").addEventListener("click", () => {
      const targetDoc = getTargetDocument();
      const cmp = Core.comparePageRosterWithStored(
        targetDoc,
        labState.rosterSnapshotsByClass,
        {}
      );
      const diffBox = $("lab-roster-diff");
      const missBox = $("lab-roster-missing-list");
      diffBox.classList.remove("hidden");
      if (!cmp.ok) { diffBox.className = "box err"; diffBox.textContent = cmp.error; return; }
      Core.renderRosterDiffHighlightsOnPage(targetDoc, cmp);
      const diff = cmp.diff;
      diffBox.className = "box " + (diff.hasChanges ? "warn" : "ok");
      diffBox.innerHTML = \`<strong>\${escapeHtml(cmp.extracted.className)} Karşılaştırma</strong> <span class="badge b-sky">📅 \${escapeHtml(cmp.extracted.extractedDateTimeTr)}</span><br/>\${
        diff.hadPrevious
          ? diff.hasChanges
            ? \`Değişiklik var · Yeni: <strong>+\${diff.newCount}</strong> · Listeden Çıkan (Silinmedi): <strong>-\${diff.missingPreservedCount}</strong>\`
            : \`Değişiklik yok (\${diff.incomingCount} öğrenci güncel).\`
          : "Önce kayıtlı liste oluşturmak için 'Listeyi Çek & Tarihle Kaydet' düğmesine basın."
      }\`;
      if (diff.hadPrevious && (diff.missingPreservedCount > 0 || diff.newCount > 0)) {
        missBox.classList.remove("hidden");
        missBox.innerHTML = [
          ...diff.newlyAdded.map((n) => \`<div class="list-row"><span class="badge b-ok">+ Yeni Öğrenci</span> <strong>\${escapeHtml(n.schoolNumber)} · \${escapeHtml(n.fullName)}</strong><br/>\${escapeHtml(n.statusNote)}</div>\`),
          ...diff.missingPreserved.map((m) => \`<div class="list-row"><span class="badge b-warn">⚠ Listeden Çıkan</span> <strong>\${escapeHtml(m.schoolNumber)} · \${escapeHtml(m.fullName)}</strong><br/>\${escapeHtml(m.statusNote)}</div>\`)
        ].join("");
      } else {
        missBox.classList.add("hidden");
      }
      refreshLabTopRosterAlert();
    });

    $("btn-lab-clear-roster-marks").addEventListener("click", () => {
      Core.clearRosterDiffHighlights(getTargetDocument());
    });

    $("btn-lab-pull-roster").addEventListener("click", () => {
      const targetDoc = getTargetDocument();
      const cmp = Core.comparePageRosterWithStored(
        targetDoc,
        labState.rosterSnapshotsByClass,
        {}
      );
      const diffBox = $("lab-roster-diff");
      const missBox = $("lab-roster-missing-list");
      diffBox.classList.remove("hidden");
      if (!cmp.ok) { diffBox.className = "box err"; diffBox.textContent = cmp.error; return; }
      const extracted = cmp.extracted;
      const diff = cmp.diff;
      const key = cmp.classKey;
      const record = Object.assign({}, extracted, {
        classKey: key,
        hasChanges: diff.hasChanges,
        comparedAgainstSource: cmp.baseline.source,
        comparedAgainstDateTimeTr: cmp.baseline.referenceDateTimeTr,
        diffSummary: {
          hadPrevious: diff.hadPrevious, hasChanges: diff.hasChanges,
          previousCount: diff.previousCount, incomingCount: diff.incomingCount,
          keptCount: diff.keptCount, newCount: diff.newCount, missingPreservedCount: diff.missingPreservedCount,
        },
        missingPreserved: diff.missingPreserved,
        newlyAdded: diff.newlyAdded,
        mergedNonDestructiveList: diff.mergedNonDestructiveList,
      });
      labState.rosterSnapshotsByClass[key] = record;
      labState.lastPulledRecord = record;
      Core.renderRosterDiffHighlightsOnPage(targetDoc, cmp);
      diffBox.className = "box " + (diff.hasChanges ? "warn" : "ok");
      diffBox.innerHTML = \`<strong>\${escapeHtml(record.className)} Listesi Çekildi ✓</strong> <span class="badge b-sky">📅 \${escapeHtml(record.extractedDateTimeTr)}</span> (\${record.studentCount} aktif)<br/>\${
        diff.hadPrevious
          ? diff.hasChanges
            ? \`Korunan: <strong>\${diff.keptCount}</strong> · Yeni: <strong>+\${diff.newCount}</strong> · Listeden Çıkan (SİLİNMEDİ): <strong>-\${diff.missingPreservedCount}</strong>\`
            : "Değişiklik yok — kayıtlı listeyle birebir güncel."
          : "İlk çekim tarih damgasıyla hafızaya alındı."
      }\`;
      if (diff.hadPrevious && (diff.missingPreservedCount > 0 || diff.newCount > 0)) {
        missBox.classList.remove("hidden");
        missBox.innerHTML = [
          ...diff.newlyAdded.map((n) => \`<div class="list-row"><span class="badge b-ok">+ Yeni Öğrenci</span> <strong>\${escapeHtml(n.schoolNumber)} · \${escapeHtml(n.fullName)}</strong><br/>\${escapeHtml(n.statusNote)}</div>\`),
          ...diff.missingPreserved.map((m) => \`<div class="list-row"><span class="badge b-warn">⚠ Listeden Çıkan</span> <strong>\${escapeHtml(m.schoolNumber)} · \${escapeHtml(m.fullName)}</strong><br/>\${escapeHtml(m.statusNote)}</div>\`)
        ].join("");
      } else {
        missBox.classList.add("hidden");
      }
      $("lab-roster-export-row").classList.remove("hidden");
      syncLabCurrentClassProgress([]);
      refreshLabTopRosterAlert();
      renderLabProgressMatrix();
    });

    $("btn-lab-dl-roster").addEventListener("click", () => {
      const classes = Object.values(labState.rosterSnapshotsByClass);
      if (classes.length === 0) return;
      const bundle = Core.createRosterBundlePayload(classes, "export");
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "eokul_ogrenci_listesi_" + classes.length + "_sinif_v" + bundle.schemaVersion + ".json";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 300);
    });

    $("bookmarklet-link").setAttribute("href", BOOKMARKLET_HREF);
    $("btn-copy-bookmarklet").addEventListener("click", async () => {
      const m = $("bookmarklet-copy-msg");
      m.classList.remove("hidden");
      try {
        await navigator.clipboard.writeText(BOOKMARKLET_HREF);
        m.textContent = "Yer imi kodu panoya kopyalandı.";
      } catch {
        m.textContent = "Doğrudan yeşil düğmeyi yer imleri çubuğuna sürükleyebilirsiniz.";
      }
    });

    const crcTbl = (() => {
      const t = new Uint32Array(256);
      for (let i = 0; i < 256; i++) {
        let c = i;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        t[i] = c >>> 0;
      }
      return t;
    })();
    function crc32(bytes) {
      let c = 0xffffffff;
      for (let i = 0; i < bytes.length; i++) c = crcTbl[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
      return (c ^ 0xffffffff) >>> 0;
    }
    function buildOfflineZipBlob(fileMap) {
      const enc = new TextEncoder();
      const locals = [], centrals = [];
      let offset = 0;
      for (const [name, content] of Object.entries(fileMap)) {
        const nb = enc.encode("examAddOn/" + name);
        const db = enc.encode(content);
        const crc = crc32(db);
        const lh = new Uint8Array(30);
        const lv = new DataView(lh.buffer);
        lv.setUint32(0, 0x04034b50, true); lv.setUint16(4, 20, true); lv.setUint16(6, 0x0800, true);
        lv.setUint32(14, crc, true); lv.setUint32(18, db.length, true); lv.setUint32(22, db.length, true); lv.setUint16(26, nb.length, true);
        locals.push(lh, nb, db);
        const ch = new Uint8Array(46);
        const cv = new DataView(ch.buffer);
        cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true);
        cv.setUint32(16, crc, true); cv.setUint32(20, db.length, true); cv.setUint32(24, db.length, true); cv.setUint16(28, nb.length, true); cv.setUint32(42, offset, true);
        centrals.push(ch, nb);
        offset += lh.length + nb.length + db.length;
      }
      const cLen = centrals.reduce((s, b) => s + b.length, 0);
      const eocd = new Uint8Array(22);
      const ev = new DataView(eocd.buffer);
      const cnt = Object.keys(fileMap).length;
      ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, cnt, true); ev.setUint16(10, cnt, true);
      ev.setUint32(12, cLen, true); ev.setUint32(16, offset, true);
      return new Blob([...locals, ...centrals, eocd], { type: "application/zip" });
    }

    $("btn-build-zip-offline").addEventListener("click", () => {
      const blob = buildOfflineZipBlob(EMBEDDED_EXT_FILES);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "examAddOn-v${version}.zip";
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 300);
      const msg = $("zip-status-msg");
      msg.classList.remove("hidden");
      msg.textContent = "examAddOn-v${version}.zip indirildi!";
    });

    renderSandboxTable();
    renderScorePacketSummary();
    if ($("lab-chk-auto-pull").checked) {
      $("btn-lab-pull-roster").click();
      Core.clearRosterDiffHighlights(getTargetDocument());
    } else {
      syncLabCurrentClassProgress([]);
      refreshLabTopRosterAlert();
    }
    renderLabProgressMatrix();
    runLabAutoPreviewIfEnabled();
  })();
  </script>
</body>
</html>`;
}

function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, "package.json"), "utf8"));
  const files = readExtensionFileMap();
  const manifest = JSON.parse(files["manifest.json"]);
  const contract = loadCoreMetadata(files["shared-eokul-core.js"]);

  if (pkg.version !== manifest.version || pkg.version !== contract.extensionVersion) {
    throw new Error(
      `Sürüm uyuşmazlığı tespit edildi! package.json=${pkg.version}, manifest.json=${manifest.version}, shared-eokul-core.js=${contract.extensionVersion}`
    );
  }

  fs.mkdirSync(DIST_DIR, { recursive: true });
  fs.mkdirSync(USERSCRIPT_DIR, { recursive: true });
  fs.mkdirSync(STANDALONE_DIR, { recursive: true });

  // 1. Tek dosya Violentmonkey / Tampermonkey Userscript (.user.js)
  const userscriptContent = buildViolentmonkeyUserscript(files, contract);
  fs.writeFileSync(path.join(USERSCRIPT_DIR, "examAddOn.user.js"), userscriptContent, "utf8");
  fs.writeFileSync(
    path.join(DIST_DIR, `examAddOn-v${pkg.version}.user.js`),
    userscriptContent,
    "utf8"
  );

  // 2. Tek dosya Standalone HTML (Test + Violentmonkey indirici + Bookmarklet + ZIP)
  const htmlContent = buildSingleHtmlTestPage(files, contract, userscriptContent);
  fs.writeFileSync(
    path.join(STANDALONE_DIR, "examAddOn-tek-dosya.html"),
    htmlContent,
    "utf8"
  );
  fs.writeFileSync(
    path.join(DIST_DIR, "hizli-oku-eokul-eklenti-test.html"),
    htmlContent,
    "utf8"
  );

  // 3. Manifest V3 ZIP Paketi
  const zipName = `examAddOn-v${pkg.version}.zip`;
  const zipBuf = buildZipBuffer(files, "examAddOn");
  fs.writeFileSync(path.join(DIST_DIR, zipName), zipBuf);

  console.log(`[examAddOn build] OK — v${pkg.version}`);
  console.log(`  - userscript/examAddOn.user.js (${Buffer.byteLength(userscriptContent, "utf8")} bytes)`);
  console.log(`  - standalone/examAddOn-tek-dosya.html (${Buffer.byteLength(htmlContent, "utf8")} bytes)`);
  console.log(`  - dist/${zipName} (${zipBuf.length} bytes)`);
  console.log(
    `  - Score Packet Contract: ${contract.scorePacket.format} (v${contract.scorePacket.minVersion}–v${contract.scorePacket.maxKnownVersion})`
  );
  console.log(
    `  - Roster Bundle Contract: ${contract.rosterBundle.format} (v${contract.rosterBundle.version})`
  );
}

main();
