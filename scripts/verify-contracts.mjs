#!/usr/bin/env node
/**
 * examAddOn Sürüm, JSON Sözleşme ve Violentmonkey Userscript Doğrulama Testleri
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, "..");

const pkg = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, "package.json"), "utf8"));
const manifest = JSON.parse(
  fs.readFileSync(path.join(PROJECT_ROOT, "extension", "manifest.json"), "utf8")
);
const coreSrc = fs.readFileSync(
  path.join(PROJECT_ROOT, "extension", "shared-eokul-core.js"),
  "utf8"
);

const sandbox = {};
vm.runInNewContext(coreSrc, sandbox, { filename: "shared-eokul-core.js" });
const Core = sandbox.HizliOkuEokulCore;
assert.ok(Core, "HizliOkuEokulCore yüklenmeli");

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log(`  ✓ ${name}`);
}

console.log("[examAddOn verify-contracts] Testler çalıştırılıyor…");

test("1. Sürüm tutarlılığı: package.json == manifest.json == shared-eokul-core.js", () => {
  assert.equal(pkg.version, manifest.version);
  assert.equal(pkg.version, Core.VERSION);
  assert.equal(pkg.contracts.scorePacket.format, Core.SCORE_PACKET_CONTRACT.format);
  assert.equal(
    pkg.contracts.scorePacket.maxKnownVersion,
    Core.SCORE_PACKET_CONTRACT.maxKnownVersion
  );
  assert.equal(pkg.contracts.rosterBundle.format, Core.ROSTER_BUNDLE_CONTRACT.format);
  assert.equal(pkg.contracts.rosterBundle.version, Core.ROSTER_BUNDLE_CONTRACT.currentVersion);
});

test("2. Puan Paketi v1.1.0 (güncel kanonik sözleşme) uyarısız kabul edilir", () => {
  const res = Core.parseScorePacketByVersion({
    format: "hizli-oku.eokul.score-packet",
    schemaVersion: "1.1.0",
    contractMajor: 1,
    producer: { name: "Hızlı Oku", appVersion: "2.22.3", channel: "web-export" },
    targetSlot: "yazili_1",
    rows: [
      { schoolNumber: "101", fullName: "ÖRNEK ÖĞRENCİ BİR", className: "6-E", score: 92, status: "SCORED" },
      { schoolNumber: "102", fullName: "ÖRNEK ÖĞRENCİ İKİ", className: "6-E", score: null, status: "ABSENT_G" },
    ],
  });
  assert.equal(res.ok, true);
  assert.equal(res.compatibility.status, "compatible");
  assert.equal(res.compatibility.hasWarning, false);
  assert.equal(res.packet.schemaVersion, "1.1.0");
  assert.equal(res.packet.studentCount, 2);
});

test("3. Eski Puan Paketi v1.0.0 (format alansız legacy) v1 uyumluluk adaptörü ile okunur", () => {
  const res = Core.parseScorePacketByVersion({
    schemaVersion: "1.0.0",
    targetSlot: "yazili_1",
    rows: [{ schoolNumber: "101", fullName: "ÖRNEK ÖĞRENCİ BİR", score: 85, status: "SCORED" }],
  });
  assert.equal(res.ok, true);
  assert.equal(res.compatibility.status, "compatible_legacy");
  assert.equal(res.compatibility.hasWarning, true);
  assert.equal(res.packet.schemaVersion, "1.0.0");
});

test("4. Aynı Major içinde daha yeni Minor (v1.2.0) açık sürüm uyarısıyla okunur", () => {
  const res = Core.parseScorePacketByVersion({
    format: "hizli-oku.eokul.score-packet",
    schemaVersion: "1.2.0",
    contractMajor: 1,
    targetSlot: "yazili_2",
    rows: [{ schoolNumber: "101", fullName: "ÖRNEK ÖĞRENCİ BİR", score: 90, status: "SCORED" }],
  });
  assert.equal(res.ok, true);
  assert.equal(res.compatibility.status, "compatible_newer_minor");
  assert.equal(res.compatibility.hasWarning, true);
  assert.match(res.compatibility.warning, /v1\.2\.0/);
});

test("5. Kırıcı Major sürüm (v2.0.0) sessizce bozulmadan açık hata ile reddedilir", () => {
  const res = Core.parseScorePacketByVersion({
    format: "hizli-oku.eokul.score-packet",
    schemaVersion: "2.0.0",
    contractMajor: 2,
    targetSlot: "yazili_1",
    rows: [{ schoolNumber: "101", fullName: "ÖRNEK ÖĞRENCİ BİR", score: 90 }],
  });
  assert.equal(res.ok, false);
  assert.equal(res.compatibilityStatus, "incompatible_major_too_new");
  assert.match(res.error, /v2\.0\.0/);
  assert.match(res.error, /examAddOn/);
});

test("6. schemaVersion eksik JSON sessizce kabul edilmez", () => {
  const res = Core.parseScorePacketByVersion({
    targetSlot: "yazili_1",
    rows: [{ schoolNumber: "101", fullName: "ÖRNEK ÖĞRENCİ BİR", score: 90 }],
  });
  assert.equal(res.ok, false);
  assert.equal(res.compatibilityStatus, "missing_version");
});

test("7. Yanlış dosya türü (Liste Paketi JSON'u Puan alanına yüklenirse) tespit edilir", () => {
  const bundle = Core.createRosterBundlePayload(
    [
      {
        className: "6-E",
        students: [{ schoolNumber: "101", fullName: "ÖRNEK ÖĞRENCİ BİR" }],
      },
    ],
    "export"
  );
  const res = Core.parseScorePacketByVersion(bundle);
  assert.equal(res.ok, false);
  assert.equal(res.compatibilityStatus, "wrong_format");
});

test("8. Liste Paketi üretimi standart v1.1.0 zarfı, tarih-saat ve NEVER_DELETE_MISSING_STUDENTS taşır", () => {
  const bundle = Core.createRosterBundlePayload(
    [{ className: "6-E", students: [{ schoolNumber: "101", fullName: "ÖRNEK ÖĞRENCİ BİR" }] }],
    "export"
  );
  assert.equal(bundle.format, "hizli-oku.eokul.roster-bundle");
  assert.equal(bundle.schemaVersion, "1.1.0");
  assert.equal(bundle.contractMajor, 1);
  assert.equal(bundle.producer.name, "examAddOn");
  assert.equal(bundle.producer.extensionVersion, pkg.version);
  assert.equal(bundle.nonDestructivePolicy, "NEVER_DELETE_MISSING_STUDENTS");
  assert.match(bundle.exportedDateTr, /^\d{2}\.\d{2}\.\d{4}$/);
  assert.match(bundle.exportedTimeTr, /^\d{2}:\d{2}$/);
  assert.match(bundle.exportedDateTimeTr, /^\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}$/);
});

test("9. Kayıpsız liste karşılaştırması hasChanges bayrağını ve eksik öğrenci korumasını doğrular", () => {
  const prev = [
    { schoolNumber: "101", fullName: "ÖRNEK ÖĞRENCİ BİR" },
    { schoolNumber: "102", fullName: "ÖRNEK ÖĞRENCİ İKİ" },
  ];
  const same = Core.computeZeroLossRosterDiff(prev, prev, "6-E", "28.12.2026 20:40");
  assert.equal(same.hasChanges, false);
  assert.equal(same.newCount, 0);
  assert.equal(same.missingPreservedCount, 0);

  const incoming = [
    { schoolNumber: "101", fullName: "ÖRNEK ÖĞRENCİ BİR" },
    { schoolNumber: "103", fullName: "YENİ ÖĞRENCİ ÜÇ" },
  ];
  const diff = Core.computeZeroLossRosterDiff(prev, incoming, "6-E", "28.12.2026 20:40");
  assert.equal(diff.hasChanges, true);
  assert.equal(diff.keptCount, 1);
  assert.equal(diff.newCount, 1);
  assert.equal(diff.missingPreservedCount, 1);
  assert.equal(diff.missingPreserved[0].schoolNumber, "102");
  assert.equal(diff.missingPreserved[0].syncStatus, "MISSING_FROM_EOKUL");
  assert.equal(diff.mergedNonDestructiveList.length, 3);
});

test("10. JSON Schema dosyaları geçerli JSON olarak ayrıştırılır", () => {
  const s1 = JSON.parse(
    fs.readFileSync(path.join(PROJECT_ROOT, "schemas", "score-packet.v1.schema.json"), "utf8")
  );
  const s2 = JSON.parse(
    fs.readFileSync(path.join(PROJECT_ROOT, "schemas", "roster-bundle.v1.schema.json"), "utf8")
  );
  assert.equal(s1.properties.format.const, Core.SCORE_PACKET_CONTRACT.format);
  assert.equal(s2.properties.format.const, Core.ROSTER_BUNDLE_CONTRACT.format);
});

test("11. Violentmonkey tek dosya userscript (userscript/examAddOn.user.js) başlığı ve GM köprüsü doğrulanır", () => {
  const usPath = path.join(PROJECT_ROOT, "userscript", "examAddOn.user.js");
  assert.ok(fs.existsSync(usPath), "userscript/examAddOn.user.js üretilmiş olmalı");
  const usSrc = fs.readFileSync(usPath, "utf8");
  assert.match(usSrc, /\/\/ ==UserScript==/);
  assert.match(usSrc, new RegExp(`// @version\\s+${pkg.version.replace(/\./g, "\\.")}`));
  assert.match(usSrc, /\/\/ @match\s+https:\/\/e-okul\.meb\.gov\.tr\/\*/);
  assert.match(usSrc, /\/\/ @match\s+http:\/\/localhost\/\*/);
  assert.match(usSrc, /\/\/ @match\s+file:\/\/\/\*/);
  assert.match(usSrc, /\/\/ @grant\s+GM_getValue/);
  assert.match(usSrc, /\/\/ @grant\s+GM_setValue/);
  assert.match(usSrc, /\/\/ @grant\s+GM_addValueChangeListener/);

  // Violentmonkey sandbox ortamında sözdizimi ve GM_* adaptör başlatma doğrulaması
  const gmStore = new Map();
  const gmListeners = new Map();
  const posted = [];
  const winMock = {
    location: { protocol: "http:", hostname: "localhost", href: "http://localhost:3000/" },
    addEventListener() {},
    postMessage(msg) {
      posted.push(msg);
    },
  };
  const usSandbox = {
    window: winMock,
    unsafeWindow: winMock,
    document: { title: "Hızlı Oku" },
    console,
    Promise,
    setTimeout,
    clearTimeout,
    GM_info: { scriptHandler: "Violentmonkey" },
    GM_getValue(k, def) {
      return gmStore.has(k) ? gmStore.get(k) : def;
    },
    GM_setValue(k, v) {
      const prev = gmStore.get(k);
      gmStore.set(k, v);
      const list = gmListeners.get(k) || [];
      for (const cb of list) cb(k, prev, v, false);
    },
    GM_addValueChangeListener(k, cb) {
      const list = gmListeners.get(k) || [];
      list.push(cb);
      gmListeners.set(k, list);
    },
  };
  vm.runInNewContext(usSrc, usSandbox, { filename: "examAddOn.user.js" });
  assert.ok(winMock.HizliOkuEokulCore, "Userscript çekirdeği yüklemeli");
  assert.equal(winMock.__HIZLI_OKU_EXT_API__.__runtimeLabel, "Violentmonkey");
  assert.equal(winMock.__HIZLI_OKU_SITE_BRIDGE_LOADED__, true);
});

test("12. Tek dosya HTML (standalone/examAddOn-tek-dosya.html) mevcut ve güncel sürümü içerir", () => {
  const htmlPath = path.join(PROJECT_ROOT, "standalone", "examAddOn-tek-dosya.html");
  assert.ok(fs.existsSync(htmlPath), "standalone/examAddOn-tek-dosya.html üretilmiş olmalı");
  const html = fs.readFileSync(htmlPath, "utf8");
  assert.match(html, new RegExp(`examAddOn v${pkg.version.replace(/\./g, "\\.")}`));
  assert.match(html, /btn-download-userscript/);
  assert.match(html, /btn-lab-compare-roster/);
  assert.match(html, /lab-top-roster-alert/);
  assert.match(html, /\/\/ ==UserScript==/);
});

test("13. e-Okul sayfa içi değişiklik işaretleme ve temiz yeniden okuma (rozet sızıntısı yok)", () => {
  function makeEl(tag, text = "") {
    const el = {
      tagName: tag.toUpperCase(),
      id: "",
      className: "",
      style: {},
      dataset: {},
      attrs: {},
      children: [],
      parentNode: null,
      _text: text,
      get textContent() {
        return this._text + this.children.map((c) => c.textContent).join("");
      },
      set textContent(v) {
        this._text = String(v);
        this.children = [];
      },
      setAttribute(k, v) {
        this.attrs[k] = String(v);
      },
      getAttribute(k) {
        return this.attrs[k] ?? null;
      },
      removeAttribute(k) {
        delete this.attrs[k];
      },
      appendChild(ch) {
        ch.parentNode = this;
        this.children.push(ch);
        return ch;
      },
      insertBefore(node, ref) {
        node.parentNode = this;
        const idx = this.children.indexOf(ref);
        if (idx >= 0) this.children.splice(idx, 0, node);
        else this.children.push(node);
      },
      insertAdjacentElement(pos, node) {
        if (pos === "afterend" && this.parentNode) {
          node.parentNode = this.parentNode;
          const idx = this.parentNode.children.indexOf(this);
          this.parentNode.children.splice(idx + 1, 0, node);
        }
      },
      remove() {
        if (!this.parentNode) return;
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
        this.parentNode = null;
      },
      addEventListener() {},
      cloneNode(deep) {
        const copy = makeEl(this.tagName, this._text);
        copy.id = this.id;
        copy.className = this.className;
        copy.attrs = { ...this.attrs };
        if (deep) {
          for (const ch of this.children) copy.appendChild(ch.cloneNode(true));
        }
        return copy;
      },
      querySelector() {
        return null;
      },
      querySelectorAll(sel) {
        const wantedClasses = sel
          .split(",")
          .map((s) => s.trim())
          .filter((s) => s.startsWith("."))
          .map((s) => s.slice(1));
        const out = [];
        const walk = (n) => {
          for (const ch of n.children) {
            if (
              (wantedClasses.length > 0 && wantedClasses.includes(ch.className)) ||
              (sel === 'tr[data-ho-roster-missing-row="1"]' &&
                ch.tagName === "TR" &&
                ch.getAttribute("data-ho-roster-missing-row") === "1") ||
              (sel === "[data-ho-roster-row-mark]" &&
                ch.getAttribute("data-ho-roster-row-mark") !== null)
            ) {
              out.push(ch);
            }
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
    };
    return el;
  }

  const rootWrap = makeEl("div");
  const table = makeEl("table");
  table.id = "dgListem";
  const tbody = makeEl("tbody");
  table.appendChild(tbody);
  rootWrap.appendChild(table);

  const mkRow = (no, name, s1 = "") => {
    const tr = makeEl("tr");
    tr.appendChild(makeEl("td", no));
    tr.appendChild(makeEl("td", name));
    tr.appendChild(makeEl("td", s1));
    return tr;
  };
  tbody.appendChild(mkRow("Okul No", "Adı Soyadı", "1.Sınav"));
  tbody.appendChild(mkRow("101", "ÖRNEK ÖĞRENCİ BİR", "90"));
  tbody.appendChild(mkRow("199", "YENİ NAKİL ÖĞRENCİ", ""));

  const classSel = {
    tagName: "SELECT",
    selectedIndex: 0,
    options: [{ value: "6e", textContent: "6. Sınıf / E Şubesi" }],
  };
  const doc = {
    getElementById(id) {
      if (id === "dgListem") return table;
      if (id === "ddlSinifiSubesi") return classSel;
      if (id === "ho-roster-diff-banner") {
        return rootWrap.children.find((c) => c.id === "ho-roster-diff-banner") || null;
      }
      return null;
    },
    querySelectorAll(sel) {
      return rootWrap.querySelectorAll(sel);
    },
    createElement(tag) {
      return makeEl(tag);
    },
  };

  const pulledMap = {
    "6-e": {
      classKey: "6-e",
      className: "6-E",
      extractedDateTimeTr: "28.12.2026 19:00",
      students: [
        { schoolNumber: "101", fullName: "ÖRNEK ÖĞRENCİ BİR" },
        { schoolNumber: "106", fullName: "ÖRNEK ÖĞRENCİ ALTI" },
      ],
    },
  };

  const cmp = Core.comparePageRosterWithStored(doc, pulledMap, {});
  assert.equal(cmp.ok, true);
  assert.equal(cmp.diff.hasChanges, true);
  assert.equal(cmp.diff.newCount, 1);
  assert.equal(cmp.diff.missingPreservedCount, 1);
  assert.equal(cmp.baseline.referenceDateTimeTr, "28.12.2026 19:00");
  assert.match(cmp.extracted.extractedDateTimeTr, /^\d{2}\.\d{2}\.\d{4} \d{2}:\d{2}$/);

  const markRes = Core.renderRosterDiffHighlightsOnPage(doc, cmp);
  assert.equal(markRes.ok, true);
  assert.equal(markRes.markedNewRows, 1);
  assert.equal(markRes.missingShownRows, 1);
  assert.ok(doc.getElementById("ho-roster-diff-banner"));

  // İşaretli tablodan tekrar okuma yapıldığında rozet metni isme karışmamalı ve çıkan satır atlanmalı!
  const reExtracted = Core.extractRosterFromPage(doc);
  assert.equal(reExtracted.ok, true);
  assert.equal(reExtracted.studentCount, 2);
  assert.equal(reExtracted.students[1].schoolNumber, "199");
  assert.equal(reExtracted.students[1].fullName, "YENİ NAKİL ÖĞRENCİ");

  Core.clearRosterDiffHighlights(doc);
  assert.equal(doc.getElementById("ho-roster-diff-banner"), null);
});

test("15. Sınıf uyuşmazlığı koruması: 5-O sayfasında yalnızca 6-E içeren JSON açıkça raporlanır", () => {
  const only6ePacket = {
    format: "hizli-oku.eokul.score-packet",
    schemaVersion: "1.1.0",
    targetSlot: "yazili_1",
    rows: [
      { schoolNumber: "101", fullName: "ÖRNEK ÖĞRENCİ BİR", className: "6-E", score: 90, status: "SCORED" },
      { schoolNumber: "102", fullName: "ÖRNEK ÖĞRENCİ İKİ", className: "6-E", score: 80, status: "SCORED" },
    ],
  };
  const sumMismatch = Core.summarizePacketClasses(only6ePacket, "5-o");
  assert.equal(sumMismatch.hasClassLabels, true);
  assert.equal(sumMismatch.classMismatch, true);
  assert.equal(sumMismatch.hasActiveClass, false);
  assert.deepEqual(Array.from(sumMismatch.classes), ["6-E"]);

  const multiClassPacket = {
    format: "hizli-oku.eokul.score-packet",
    schemaVersion: "1.1.0",
    targetSlot: "yazili_1",
    rows: [
      ...only6ePacket.rows,
      { schoolNumber: "201", fullName: "DENEME ÖĞRENCİ A", className: "5-O", score: 95, status: "SCORED" },
    ],
  };
  const sumMatch = Core.summarizePacketClasses(multiClassPacket, "5-o");
  assert.equal(sumMatch.classMismatch, false);
  assert.equal(sumMatch.hasActiveClass, true);
  assert.equal(sumMatch.activeClassRowCount, 1);
  assert.deepEqual(Array.from(sumMatch.classes), ["5-O", "6-E"]);
});

console.log(`[examAddOn verify-contracts] Tümü geçti (${passed}/${passed}) ✓`);
