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

test("16. 6000+ öğrenci numarası eşiği (isStudentNumber6000Plus) sınır testi", () => {
  assert.equal(Core.STUDENT_NUMBER_6000_THRESHOLD, 6000);
  assert.equal(Core.isStudentNumber6000Plus("5999"), false);
  assert.equal(Core.isStudentNumber6000Plus("101"), false);
  assert.equal(Core.isStudentNumber6000Plus("6000"), true);
  assert.equal(Core.isStudentNumber6000Plus("6012"), true);
  assert.equal(Core.isStudentNumber6000Plus("06005"), true);
  assert.equal(Core.isStudentNumber6000Plus(""), false);
});

test("17. Birleşik puan+ok düğmesi (90 ↑ -> 90 ✓), tr boyamama ve 6000+ varsayılan muafiyeti", () => {
  function makeMockNode(tag, text = "") {
    const listeners = {};
    const node = {
      tagName: tag.toUpperCase(),
      id: "",
      type: "",
      value: "",
      checked: false,
      disabled: false,
      readOnly: false,
      className: "",
      style: {},
      dataset: {},
      attrs: {},
      children: [],
      parentNode: null,
      ownerDocument: null,
      _text: text,
      get textContent() {
        return this._text + this.children.map((c) => c.textContent).join("");
      },
      set textContent(v) {
        this._text = String(v);
        this.children = [];
      },
      set innerHTML(v) {
        this._text = String(v);
      },
      get innerHTML() {
        return this._text;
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
        ch.ownerDocument = this.ownerDocument;
        this.children.push(ch);
        return ch;
      },
      insertBefore(n, ref) {
        n.parentNode = this;
        n.ownerDocument = this.ownerDocument;
        const idx = this.children.indexOf(ref);
        if (idx >= 0) this.children.splice(idx, 0, n);
        else this.children.push(n);
      },
      insertAdjacentElement(pos, n) {
        if (pos === "afterend" && this.parentNode) {
          n.parentNode = this.parentNode;
          n.ownerDocument = this.ownerDocument;
          const idx = this.parentNode.children.indexOf(this);
          this.parentNode.children.splice(idx + 1, 0, n);
        }
      },
      remove() {
        if (!this.parentNode) return;
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
        this.parentNode = null;
      },
      addEventListener(ev, fn) {
        listeners[ev] = listeners[ev] || [];
        listeners[ev].push(fn);
      },
      click() {
        for (const fn of listeners.click || []) fn({ target: this });
      },
      dispatchEvent() {},
      focus() {},
      blur() {},
      cloneNode(deep) {
        const copy = makeMockNode(this.tagName, this._text);
        copy.id = this.id;
        copy.className = this.className;
        copy.attrs = { ...this.attrs };
        if (deep) {
          for (const ch of this.children) copy.appendChild(ch.cloneNode(true));
        }
        return copy;
      },
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children) {
            const matchInput =
              sel.includes("input") && ch.tagName === "INPUT";
            const matchSubRow =
              sel === 'tr[data-ho-preview-subrow="1"]' &&
              ch.tagName === "TR" &&
              ch.getAttribute("data-ho-preview-subrow") === "1";
            const matchBtnOne =
              sel === "button[data-ho-transfer-one]" &&
              ch.tagName === "BUTTON" &&
              ch.getAttribute("data-ho-transfer-one") !== null;
            const matchPill =
              sel.includes(".ho-inline-status-pill") &&
              ch.className === "ho-inline-status-pill";
            const matchMark =
              sel === "[data-ho-row-mark]" &&
              ch.getAttribute("data-ho-row-mark") !== null;
            const matchInpMark =
              sel === "[data-ho-input-mark]" &&
              ch.getAttribute("data-ho-input-mark") !== null;
            if (matchInput || matchSubRow || matchBtnOne || matchPill || matchMark || matchInpMark) {
              out.push(ch);
            }
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
    };
    return node;
  }

  const rootDiv = makeMockNode("div");
  const table = makeMockNode("table");
  table.id = "dgListem";
  const tbody = makeMockNode("tbody");
  table.appendChild(tbody);
  rootDiv.appendChild(table);

  const classSel = {
    tagName: "SELECT",
    selectedIndex: 0,
    options: [{ value: "6e", textContent: "6. Sınıf / E Şubesi" }],
  };
  const doc = {
    defaultView: { Event: function MockEvent(t) { this.type = t; } },
    getElementById(id) {
      if (id === "dgListem") return table;
      if (id === "ddlSinifiSubesi") return classSel;
      if (id === "ho-inline-preview-banner") {
        return rootDiv.children.find((c) => c.id === "ho-inline-preview-banner") || null;
      }
      return null;
    },
    querySelectorAll(sel) {
      return rootDiv.querySelectorAll(sel);
    },
    createElement(tag) {
      const el = makeMockNode(tag);
      el.ownerDocument = doc;
      return el;
    },
  };
  rootDiv.ownerDocument = doc;
  table.ownerDocument = doc;
  tbody.ownerDocument = doc;

  const hdr = doc.createElement("tr");
  hdr.appendChild(doc.createElement("td")); hdr.children[0].textContent = "Okul No";
  hdr.appendChild(doc.createElement("td")); hdr.children[1].textContent = "Adı Soyadı";
  hdr.appendChild(doc.createElement("td")); hdr.children[2].textContent = "1.Sınav";
  tbody.appendChild(hdr);

  function addStudentRow(no, name) {
    const tr = doc.createElement("tr");
    const tdNo = doc.createElement("td"); tdNo.textContent = no;
    const tdNm = doc.createElement("td"); tdNm.textContent = name;
    const tdS1 = doc.createElement("td");
    const inp = doc.createElement("input");
    inp.type = "text";
    tdS1.appendChild(inp);
    tr.appendChild(tdNo);
    tr.appendChild(tdNm);
    tr.appendChild(tdS1);
    tbody.appendChild(tr);
    return { tr, inp };
  }

  const row101 = addStudentRow("101", "ÖRNEK ÖĞRENCİ BİR");
  const row6012 = addStudentRow("6012", "ÖRNEK 6000+ ÖĞRENCİ");

  const pkt = {
    format: "hizli-oku.eokul.score-packet",
    schemaVersion: "1.1.0",
    targetSlot: "yazili_1",
    rows: [
      { schoolNumber: "101", fullName: "ÖRNEK ÖĞRENCİ BİR", className: "6-E", score: 90, status: "SCORED" },
      { schoolNumber: "6012", fullName: "ÖRNEK 6000+ ÖĞRENCİ", className: "6-E", score: 85, status: "SCORED" },
    ],
  };

  // Varsayılan (exclude6000Plus: true): 101 için tek birleşik "90 ↑" düğmesi, 6012 için muaf rozeti!
  const pv = Core.renderInlinePreviewRows(doc, pkt, { selectedSlots: ["yazili_1"] });
  assert.equal(pv.ok, true);
  assert.equal(pv.matchedStudents, 1);
  assert.equal(pv.skipped6000PlusStudents, 1);

  const subBtns = doc.querySelectorAll("button[data-ho-transfer-one]");
  assert.equal(subBtns.length, 1, "Yalnızca 101 için birleşik puan+ok düğmesi olmalı (6012 muaf)");
  assert.equal(subBtns[0].textContent, "90 ↑");
  assert.doesNotMatch(subBtns[0].textContent, /Aktar/);

  // Birleşik puan düğmesine basıldığında 101'in kutusu dolmalı, düğme "90 ✓" olmalı, tr arka planı yeşile boyanmamalı!
  subBtns[0].click();
  assert.equal(row101.inp.value, "90");
  assert.equal(subBtns[0].textContent, "90 ✓");
  assert.equal(row101.tr.style.backgroundColor || "", "", "tr arka plan rengi e-Okul hover ile çakışmaması için değiştirilmemeli");
  assert.equal(row101.inp.style.border, "2px solid #047857");

  // Toplu aktarım: 101 zaten "90" (aynı not) olduğundan yeniden yazılmaz (alreadySameCount=1), 6012 varsayılan muaf!
  const bulkDef = Core.fillScoresIntoPage(doc, pkt, { skipAlreadyFilled: false });
  assert.equal(bulkDef.ok, true);
  assert.equal(bulkDef.filledCount, 0);
  assert.equal(bulkDef.alreadySameCount, 1);
  assert.equal(bulkDef.skipped6000PlusCount, 1);
  assert.equal(row6012.inp.value, "");

  // Öğretmen kutuyu kapatırsa (exclude6000Plus: false) 6012'ye "85" aktarılır, 101 aynı kaldığı için dokunulmaz!
  const bulkAllow = Core.fillScoresIntoPage(doc, pkt, { skipAlreadyFilled: false, exclude6000Plus: false });
  assert.equal(bulkAllow.ok, true);
  assert.equal(bulkAllow.filledCount, 1);
  assert.equal(bulkAllow.alreadySameCount, 1);
  assert.equal(bulkAllow.skipped6000PlusCount, 0);
  assert.equal(row6012.inp.value, "85");
});

test("18. Varsayılan otomasyon ve güvenlik ayarları (autoPullRoster & autoPreviewScores varsayılan açık)", () => {
  assert.equal(Core.DEFAULT_USER_SETTINGS.autoPullRoster, true);
  assert.equal(Core.DEFAULT_USER_SETTINGS.autoPreviewScores, true);
  assert.equal(Core.DEFAULT_USER_SETTINGS.verifyName, true);
  assert.equal(Core.DEFAULT_USER_SETTINGS.skipAlreadyFilled, true);
  assert.equal(Core.DEFAULT_USER_SETTINGS.exclude6000Plus, true);
  assert.equal(Core.DEFAULT_USER_SETTINGS.allowAbsentG, true);

  const partial = Core.normalizeUserSettings({ autoPullRoster: false, exclude6000Plus: false });
  assert.equal(partial.autoPullRoster, false);
  assert.equal(partial.autoPreviewScores, true);
  assert.equal(partial.exclude6000Plus, false);
  assert.equal(partial.verifyName, true);
});

test("19. 3 simgeli sekme (Not Aktar · Liste Çek · Ayarlar), ? yardım/sürüm butonu ve hoUserSettings senkronizasyonu", () => {
  const popupHtml = fs.readFileSync(path.join(PROJECT_ROOT, "extension", "popup.html"), "utf8");
  assert.match(popupHtml, /data-tab="scores".*Not Aktar/);
  assert.match(popupHtml, /data-tab="roster".*Liste Çek/);
  assert.match(popupHtml, /data-tab="settings".*Ayarlar/);
  assert.doesNotMatch(popupHtml, /data-tab="help"/, "Sürüm/Yardım ayrı sekme değil ? butonuyla açılmalı");
  assert.match(popupHtml, /id="btn-toggle-help"[^>]*>\?<\/button>/);
  assert.match(popupHtml, /id="set-auto-pull-roster"[^>]*checked/);
  assert.match(popupHtml, /id="set-auto-preview-scores"[^>]*checked/);

  const usSrc = fs.readFileSync(path.join(PROJECT_ROOT, "userscript", "examAddOn.user.js"), "utf8");
  assert.match(usSrc, /"hoUserSettings"/);
  assert.match(usSrc, /ho-help-toggle-btn/);
  assert.match(usSrc, /ho-set-auto-pull/);
  assert.match(usSrc, /ho-set-auto-preview/);
});

test("20. Sınıfa ait not yoksa sade bilgilendirme gösterilir (Sınıf Uyuşmazlığı, JSON jargonu ve yönlendirme yok)", () => {
  function mkEl(tag, text = "") {
    return {
      tagName: tag.toUpperCase(),
      id: "",
      type: "",
      className: "",
      style: {},
      dataset: {},
      attrs: {},
      children: [],
      parentNode: null,
      ownerDocument: null,
      _text: text,
      get textContent() {
        return this._text + this.children.map((c) => c.textContent).join("");
      },
      set textContent(v) {
        this._text = String(v);
        this.children = [];
      },
      set innerHTML(v) {
        this._text = String(v);
      },
      get innerHTML() {
        return this._text;
      },
      setAttribute(k, v) {
        this.attrs[k] = String(v);
      },
      getAttribute(k) {
        return this.attrs[k] ?? null;
      },
      appendChild(ch) {
        ch.parentNode = this;
        ch.ownerDocument = this.ownerDocument;
        this.children.push(ch);
        return ch;
      },
      insertBefore(n, ref) {
        n.parentNode = this;
        n.ownerDocument = this.ownerDocument;
        const idx = this.children.indexOf(ref);
        if (idx >= 0) this.children.splice(idx, 0, n);
        else this.children.push(n);
      },
      remove() {
        if (!this.parentNode) return;
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
      },
      addEventListener() {},
      cloneNode(deep) {
        const cp = mkEl(this.tagName, this._text);
        cp.id = this.id;
        cp.className = this.className;
        cp.attrs = { ...this.attrs };
        if (deep) for (const ch of this.children) cp.appendChild(ch.cloneNode(true));
        return cp;
      },
      querySelector() { return null; },
      querySelectorAll() { return []; },
    };
  }

  const wrap = mkEl("div");
  const tbl = mkEl("table");
  tbl.id = "dgListem";
  const tbody = mkEl("tbody");
  tbl.appendChild(tbody);
  wrap.appendChild(tbl);

  const hdr = mkEl("tr");
  hdr.appendChild(mkEl("td", "Okul No"));
  hdr.appendChild(mkEl("td", "Adı Soyadı"));
  hdr.appendChild(mkEl("td", "1.Sınav"));
  tbody.appendChild(hdr);
  const stu = mkEl("tr");
  stu.appendChild(mkEl("td", "101"));
  stu.appendChild(mkEl("td", "ÖRNEK ÖĞRENCİ BİR"));
  stu.appendChild(mkEl("td", ""));
  tbody.appendChild(stu);

  const sel = {
    tagName: "SELECT",
    selectedIndex: 0,
    options: [
      { value: "6e", textContent: "6. Sınıf / E Şubesi" },
      { value: "5o", textContent: "5. Sınıf / O Şubesi" },
    ],
  };
  const doc = {
    getElementById(id) {
      if (id === "dgListem") return tbl;
      if (id === "ddlSinifiSubesi") return sel;
      if (id === "ho-inline-preview-banner") {
        return wrap.children.find((c) => c.id === "ho-inline-preview-banner") || null;
      }
      return null;
    },
    querySelectorAll() { return []; },
    createElement(tag) {
      const e = mkEl(tag);
      e.ownerDocument = doc;
      return e;
    },
  };
  wrap.ownerDocument = doc;

  const only5o = {
    format: "hizli-oku.eokul.score-packet",
    schemaVersion: "1.1.0",
    targetSlot: "yazili_1",
    rows: [
      { schoolNumber: "201", fullName: "DENEME ÖĞRENCİ A", className: "5-O", score: 88, status: "SCORED" },
    ],
  };

  const res = Core.renderInlinePreviewRows(doc, only5o, { selectedSlots: ["yazili_1"] });
  assert.equal(res.ok, false);
  assert.equal(res.noScoresForClass, true);
  assert.equal(res.insertedRows, 0);
  assert.doesNotMatch(res.error, /Sınıf Uyuşmazlığı|JSON/i);

  const banner = doc.getElementById("ho-inline-preview-banner");
  assert.ok(banner, "Sade bilgi şeridi eklenmeli");
  const bannerTxt = banner.textContent;
  assert.match(bannerTxt, /6-E sınıfı için aktarılmış herhangi bir not bulunmamaktadır/);
  assert.doesNotMatch(bannerTxt, /Sınıf Uyuşmazlığı/i);
  assert.doesNotMatch(bannerTxt, /JSON/i);
  assert.doesNotMatch(bannerTxt, /'ye Geç|↪/);
});

test("21. Bitişik çift ön adlar, benzerlik toleransı, gerçek uyuşmazlık engeli ve okul no önceliği (v1.5.2)", () => {
  // 1) Bitişik 1.+2. ön adlar (%100 kurgusal örnekler) her zaman %100 uyumlu sayılmalı
  const glued1 = Core.evaluateNameMatchForSameNumber("CAN MERT YILMAZ", "CANMERT YILMAZ");
  assert.equal(glued1.compatible, true);
  assert.equal(glued1.reason, "glued_exact");
  assert.equal(glued1.similarityPercent, 100);
  assert.equal(glued1.spacingOnlyDiff, true);
  assert.equal(Core.areNamesCompatible("CAN MERT YILMAZ", "CANMERT YILMAZ"), true);

  const glued2 = Core.evaluateNameMatchForSameNumber("ECE NUR DEMİR", "ECENUR DEMİR");
  assert.equal(glued2.compatible, true);
  assert.equal(glued2.reason, "glued_exact");

  const glued3 = Core.evaluateNameMatchForSameNumber("ADA POYRAZ KAYA", "ADAPOYRAZ KAYA");
  assert.equal(glued3.compatible, true);
  assert.equal(glued3.reason, "glued_exact");

  // 2) Bitişik ön ad + 1 harf OCR farkı veya tek ön ad yazılması veya yer tutucu isim (numara tutarken)
  const gluedOcr = Core.evaluateNameMatchForSameNumber("CAN MERT YILMAZ", "KANMERT YILMAZ");
  assert.equal(gluedOcr.compatible, true);

  const partialGiven = Core.evaluateNameMatchForSameNumber("CAN MERT YILMAZ", "CAN YILMAZ");
  assert.equal(partialGiven.compatible, true);

  const reversedOrder = Core.evaluateNameMatchForSameNumber("CAN MERT YILMAZ", "YILMAZ CAN MERT");
  assert.equal(reversedOrder.compatible, true);

  const placeholderPkt = Core.evaluateNameMatchForSameNumber("CAN MERT YILMAZ", "İsimsiz Öğrenci");
  assert.equal(placeholderPkt.compatible, true);
  assert.equal(placeholderPkt.reason, "empty_packet_name");

  // 3) Gerçek kimlik çakışması (numara aynı olsa bile farklı kişi) hâlâ ENGELLENMELİ!
  const trueMis1 = Core.evaluateNameMatchForSameNumber(
    "ÖRNEK ÖĞRENCİ ÜÇ",
    "UYUŞMAYAN TEST ÖĞRENCİSİ"
  );
  assert.equal(trueMis1.compatible, false);
  assert.equal(trueMis1.reason, "true_mismatch");

  const trueMis2 = Core.evaluateNameMatchForSameNumber("AHMET KAYA", "MEHMET DEMİR");
  assert.equal(trueMis2.compatible, false);

  const trueMis3 = Core.evaluateNameMatchForSameNumber("MEHMET KAYA", "MEHMET DEMİR");
  assert.equal(trueMis3.compatible, false);

  // 4) Kayıpsız liste karşılaştırmasında bitişik kayıt <-> boşluklu e-Okul kaydı "yeni+çıkan" değil "Ad Güncellendi" olmalı
  const rosterDiff = Core.computeZeroLossRosterDiff(
    [{ schoolNumber: "301", fullName: "CANMERT YILMAZ" }],
    [{ schoolNumber: "301", fullName: "CAN MERT YILMAZ" }],
    "6-E",
    "28.12.2026 22:30"
  );
  assert.equal(rosterDiff.keptCount, 1);
  assert.equal(rosterDiff.newCount, 0);
  assert.equal(rosterDiff.missingPreservedCount, 0);
  assert.equal(rosterDiff.nameUpdatedCount, 1);
});

test("22. e-Okul not aktarımında okul no zorunlu anahtardır: bitişik ön ad aktarılır, farklı/eksik no asla yazılmaz", () => {
  function mkNode(tag, text = "") {
    const node = {
      tagName: tag.toUpperCase(),
      id: "",
      type: "",
      value: "",
      disabled: false,
      readOnly: false,
      className: "",
      style: {},
      dataset: {},
      attrs: {},
      children: [],
      parentNode: null,
      ownerDocument: null,
      _text: text,
      get textContent() {
        return this._text + this.children.map((c) => c.textContent).join("");
      },
      set textContent(v) {
        this._text = String(v);
        this.children = [];
      },
      set innerHTML(v) {
        this._text = String(v);
      },
      get innerHTML() {
        return this._text;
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
        ch.ownerDocument = this.ownerDocument;
        this.children.push(ch);
        return ch;
      },
      insertBefore(n, ref) {
        n.parentNode = this;
        n.ownerDocument = this.ownerDocument;
        const idx = this.children.indexOf(ref);
        if (idx >= 0) this.children.splice(idx, 0, n);
        else this.children.push(n);
      },
      insertAdjacentElement(pos, n) {
        if (pos === "afterend" && this.parentNode) {
          n.parentNode = this.parentNode;
          n.ownerDocument = this.ownerDocument;
          const idx = this.parentNode.children.indexOf(this);
          this.parentNode.children.splice(idx + 1, 0, n);
        }
      },
      remove() {
        if (!this.parentNode) return;
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
      },
      addEventListener() {},
      dispatchEvent() {},
      focus() {},
      blur() {},
      cloneNode(deep) {
        const cp = mkNode(this.tagName, this._text);
        cp.id = this.id;
        cp.className = this.className;
        cp.attrs = { ...this.attrs };
        if (deep) for (const ch of this.children) cp.appendChild(ch.cloneNode(true));
        return cp;
      },
      querySelector(sel) {
        return this.querySelectorAll(sel)[0] || null;
      },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children) {
            const matchInput = sel.includes("input") && ch.tagName === "INPUT";
            const matchSub =
              sel === 'tr[data-ho-preview-subrow="1"]' &&
              ch.tagName === "TR" &&
              ch.getAttribute("data-ho-preview-subrow") === "1";
            const matchPill =
              sel.includes(".ho-inline-status-pill") &&
              ch.className === "ho-inline-status-pill";
            if (matchInput || matchSub || matchPill) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
    };
    return node;
  }

  const wrap = mkNode("div");
  const tbl = mkNode("table");
  tbl.id = "dgListem";
  const tbody = mkNode("tbody");
  tbl.appendChild(tbody);
  wrap.appendChild(tbl);
  const classSel = {
    tagName: "SELECT",
    selectedIndex: 0,
    options: [{ value: "6e", textContent: "6. Sınıf / E Şubesi" }],
  };
  const doc = {
    defaultView: { Event: function MockEvent(t) { this.type = t; } },
    getElementById(id) {
      if (id === "dgListem") return tbl;
      if (id === "ddlSinifiSubesi") return classSel;
      if (id === "ho-inline-preview-banner") {
        return wrap.children.find((c) => c.id === "ho-inline-preview-banner") || null;
      }
      return null;
    },
    querySelectorAll(sel) {
      return wrap.querySelectorAll(sel);
    },
    createElement(tag) {
      const el = mkNode(tag);
      el.ownerDocument = doc;
      return el;
    },
  };
  wrap.ownerDocument = doc;
  tbl.ownerDocument = doc;
  tbody.ownerDocument = doc;

  const hdr = doc.createElement("tr");
  hdr.appendChild(doc.createElement("td")); hdr.children[0].textContent = "Okul No";
  hdr.appendChild(doc.createElement("td")); hdr.children[1].textContent = "Adı Soyadı";
  hdr.appendChild(doc.createElement("td")); hdr.children[2].textContent = "1.Sınav";
  tbody.appendChild(hdr);

  const addRow = (no, nm) => {
    const tr = doc.createElement("tr");
    const tdNo = doc.createElement("td"); tdNo.textContent = no;
    const tdNm = doc.createElement("td"); tdNm.textContent = nm;
    const tdS1 = doc.createElement("td");
    const inp = doc.createElement("input"); inp.type = "text";
    tdS1.appendChild(inp);
    tr.appendChild(tdNo); tr.appendChild(tdNm); tr.appendChild(tdS1);
    tbody.appendChild(tr);
    return { tr, inp };
  };

  const rGlued = addRow("401", "CAN MERT YILMAZ");
  const rMismatch = addRow("402", "ÖRNEK ÖĞRENCİ İKİ");
  const rDiffNo = addRow("403", "DENİZ ARSLAN");
  const rMissingNoTarget = addRow("404", "SELİN ÇELİK");

  const pkt = {
    format: "hizli-oku.eokul.score-packet",
    schemaVersion: "1.1.0",
    targetSlot: "yazili_1",
    rows: [
      { schoolNumber: "401", fullName: "CANMERT YILMAZ", className: "6-E", score: 94, status: "SCORED" },
      { schoolNumber: "402", fullName: "BAMBAŞKA BİRİSİ", className: "6-E", score: 80, status: "SCORED" },
      { schoolNumber: "999", fullName: "DENİZ ARSLAN", className: "6-E", score: 88, status: "SCORED" },
      { schoolNumber: "", fullName: "SELİN ÇELİK", className: "6-E", score: 77, status: "MISSING_NO" },
    ],
  };

  const pv = Core.renderInlinePreviewRows(doc, pkt, { selectedSlots: ["yazili_1"] });
  assert.equal(pv.ok, true);
  assert.equal(pv.matchedStudents, 1, "Bitişik ön adlı 401 uyarısız eşleşmeli");
  assert.equal(pv.mismatchStudents, 1, "Gerçek isim çakışması olan 402 engellenmeli");
  assert.equal(pv.missingNumberCount, 1, "Okul numarası eksik satır açıkça raporlanmalı");

  const fill = Core.fillScoresIntoPage(doc, pkt, { skipAlreadyFilled: false });
  assert.equal(fill.ok, true);
  assert.equal(fill.filledCount, 1);
  assert.equal(fill.mismatchCount, 1);
  assert.equal(fill.missingNumberCount, 1);
  assert.equal(rGlued.inp.value, "94", "401 bitişik ön adlı öğrenciye 94 yazılmalı");
  assert.equal(rMismatch.inp.value, "", "402 gerçek kimlik uyuşmazlığı nedeniyle boş kalmalı");
  assert.equal(rDiffNo.inp.value, "", "403 farklı okul numarası (999) nedeniyle ASLA yazılmamalı");
  assert.equal(rMissingNoTarget.inp.value, "", "404 eksik okul numarası nedeniyle ASLA yazılmamalı");
});

test("23. Otomatik çoklu sınıf gezgini: placeholder filtreleme, ana branş seçimi ve FSM geçişleri (v1.6.0)", () => {
  const mockDoc = {
    getElementById(id) {
      if (id === "ddlSinifiSubesi") {
        return {
          tagName: "SELECT",
          value: "c1",
          options: [
            { value: "-1", textContent: "Seçiniz" },
            { value: "c1", textContent: "6. Sınıf / E Şubesi" },
            { value: "c2", textContent: "5. Sınıf / O Şubesi" },
            { value: "c2dup", textContent: "5. Sınıf / O Şubesi" },
            { value: "0", textContent: "Tümü" },
          ],
        };
      }
      if (id === "ddlDersler") {
        return {
          tagName: "SELECT",
          value: "609",
          options: [
            { value: "0", textContent: "Seçiniz" },
            { value: "610", textContent: "SEÇMELİ ROBOTİK KODLAMA" },
            { value: "609", textContent: "BİLİŞİM TEKNOLOJİLERİ VE YAZILIM" },
          ],
        };
      }
      return null;
    },
  };

  const realClasses = Core.getRealClassOptions(mockDoc);
  assert.equal(realClasses.length, 2, "Placeholder ve tekrar eden sınıf elenmeli");
  assert.equal(realClasses[0].shortClassName, "6-E");
  assert.equal(realClasses[1].shortClassName, "5-O");

  const realLessons = Core.getRealLessonOptions(mockDoc);
  assert.equal(realLessons.length, 2);

  // Ana branş tam eşleşme önceliği
  const pickedExact = Core.pickMainLessonOption(realLessons, "BİLİŞİM TEKNOLOJİLERİ VE YAZILIM");
  assert.equal(pickedExact.value, "609");

  // Anahtar kelime eşleşmesi
  const pickedKeyword = Core.pickMainLessonOption(realLessons, "BİLİŞİM");
  assert.equal(pickedKeyword.value, "609");

  // İlgili sınıfta ana branş yoksa ilk gerçek dersi seçmeli (sınıf listesi dersten bağımsızdır)
  const pickedFallback = Core.pickMainLessonOption(realLessons, "MATEMATİK");
  assert.equal(pickedFallback.value, "610");

  // FSM yaşam döngüsü testi
  let crawl = Core.createAutoCrawlState({
    classes: realClasses,
    preferredLessonName: "BİLİŞİM TEKNOLOJİLERİ VE YAZILIM",
  });
  assert.equal(crawl.active, true);
  assert.equal(crawl.queue.length, 2);
  assert.equal(crawl.phase, "select_class");
  assert.equal(Core.isAutoCrawlStateStale(crawl, Date.now()), false);
  assert.equal(Core.isAutoCrawlStateStale(crawl, Date.now() + 20 * 60 * 1000), true);

  crawl = Core.markAutoCrawlItemResult(crawl, 0, {
    status: "done",
    studentCount: 34,
    hasChanges: false,
    extractedDateTimeTr: "28.12.2026 23:35",
  });
  assert.equal(crawl.active, true);
  assert.equal(crawl.completedCount, 1);
  assert.equal(crawl.currentIndex, 1);

  crawl = Core.markAutoCrawlItemResult(crawl, 1, {
    status: "done",
    studentCount: 31,
    hasChanges: true,
    newCount: 1,
    extractedDateTimeTr: "28.12.2026 23:36",
  });
  assert.equal(crawl.active, false);
  assert.equal(crawl.phase, "finished");
  assert.equal(crawl.completedCount, 2);
  assert.equal(crawl.changedCount, 1);
});

test("24. e-Okul şablonlu Sınıf & Not Girişi Durum Tablosu (1.Y, 2.Y, Etkinlik, Proje + 6000+ muafiyeti)", () => {
  const sampleStudents = [
    { schoolNumber: "101", fullName: "ÖRNEK ÖĞRENCİ BİR", existingScores: { yazili_1: "90", perf_1: "95", proje_1: "100" } },
    { schoolNumber: "102", fullName: "ÖRNEK ÖĞRENCİ İKİ", existingScores: { yazili_1: "G", perf_1: "85" } },
    { schoolNumber: "6012", fullName: "ÖRNEK 6000+ ÖĞRENCİ", existingScores: {} },
  ];

  // 6000+ muaf açıkken 2/2 uygun öğrenci girildiği için 1. Yazılı ve 1. Etkinlik "complete", Proje 1/2 "partial" olmalı
  const prog = Core.summarizeSlotProgressFromStudents(sampleStudents, { exclude6000Plus: true });
  assert.equal(prog.eligibleCount, 2);
  assert.equal(prog.excluded6000Count, 1);
  assert.equal(prog.groups.yazili1.status, "complete");
  assert.equal(prog.groups.yazili1.compactLabel, "✓ 2/2");
  assert.equal(prog.groups.yazili2.status, "empty");
  assert.equal(prog.groups.etkinlik.status, "complete");
  assert.equal(prog.groups.proje.status, "partial");
  assert.equal(prog.groups.proje.compactLabel, "◐ 1/2");

  const matrix = Core.buildClassProgressMatrixRows({
    knownClasses: [
      { value: "c1", shortClassName: "5-A", canonicalKey: "5-a" },
      { value: "c2", shortClassName: "6-E", canonicalKey: "6-e" },
    ],
    pulledMap: {
      "6-e": {
        className: "6-E",
        studentCount: 3,
        extractedDateTimeTr: "28.12.2026 23:36",
        hasChanges: false,
        slotProgress: prog,
      },
    },
    progressMap: {},
    activeClassKey: "6-e",
  });

  assert.equal(matrix.summary.totalClasses, 2);
  assert.equal(matrix.summary.pulledClasses, 1);
  assert.equal(matrix.summary.yazili1Done, 1);
  assert.equal(matrix.summary.etkinlikDone, 1);
  assert.equal(matrix.summary.projeDone, 0);
  const row5a = matrix.rows.find((r) => r.classKey === "5-a");
  const row6e = matrix.rows.find((r) => r.classKey === "6-e");
  assert.equal(row5a.rosterStatus, "pending");
  assert.equal(row6e.rosterStatus, "updated");
  assert.equal(row6e.yazili1.status, "complete");

  // Popup, Userscript ve Tek Dosya HTML'de Durum sekmesi ve kalıcı crawl anahtarları mevcut olmalı
  const popupHtml = fs.readFileSync(path.join(PROJECT_ROOT, "extension", "popup.html"), "utf8");
  assert.match(popupHtml, /data-tab="progress".*Durum/);
  assert.match(popupHtml, /id="btn-start-auto-crawl"/);

  const usSrc = fs.readFileSync(path.join(PROJECT_ROOT, "userscript", "examAddOn.user.js"), "utf8");
  assert.match(usSrc, /"hoAutoCrawlState"/);
  assert.match(usSrc, /"hoClassProgressByClass"/);
  assert.match(usSrc, /ho-start-crawl-btn/);

  const htmlSrc = fs.readFileSync(path.join(PROJECT_ROOT, "standalone", "examAddOn-tek-dosya.html"), "utf8");
  assert.match(htmlSrc, /btn-lab-auto-crawl/);
  assert.match(htmlSrc, /data-ext-tab="progress"/);
});

test("25. Kontrollü bekleme takvimi, yavaş sayfa koruması ve bayat tablo engeli (v1.6.1)", () => {
  // 1) Bekleme süreleri güvenli alt sınırların üzerinde olmalı
  assert.ok(Core.AUTO_CRAWL_TIMING.pageSettleWaitMs >= 1000);
  assert.ok(Core.AUTO_CRAWL_TIMING.afterClassSelectWaitMs >= 1200);
  assert.ok(Core.AUTO_CRAWL_TIMING.afterLessonSelectWaitMs >= 900);
  assert.ok(Core.AUTO_CRAWL_TIMING.preExtractVerifyWaitMs >= 1500);
  assert.ok(Core.AUTO_CRAWL_TIMING.afterExtractNextClassMs >= 1000);
  assert.ok(Core.AUTO_CRAWL_TIMING.maxWaitForPageReadyMs >= 15000);

  function mkCell(txt) {
    return {
      tagName: "TD",
      textContent: txt,
      children: [],
      cloneNode() { return { textContent: txt, querySelectorAll() { return []; } }; },
      querySelector() { return null; },
      querySelectorAll() { return []; },
    };
  }
  function mkRow(cells) {
    return {
      tagName: "TR",
      children: cells,
      getAttribute() { return null; },
    };
  }
  function makeMockDoc({ readyState = "complete", asyncBusy = false, selectedClassVal = "c2", selectedClassLabel = "5. Sınıf / O Şubesi", students = [] }) {
    const tbody = {
      tagName: "TBODY",
      children: [
        mkRow([mkCell("Okul No"), mkCell("Adı Soyadı"), mkCell("1.Sınav")]),
        ...students.map(([no, nm, s1]) => mkRow([mkCell(no), mkCell(nm), mkCell(s1 || "")])),
      ],
    };
    const tbl = { id: "dgListem", tagName: "TABLE", children: [tbody] };
    const classSel = {
      tagName: "SELECT",
      value: selectedClassVal,
      selectedIndex: 0,
      options: [{ value: selectedClassVal, textContent: selectedClassLabel }],
    };
    return {
      readyState,
      defaultView: {
        Sys: {
          WebForms: {
            PageRequestManager: {
              getInstance: () => ({ get_isInAsyncPostBack: () => asyncBusy }),
            },
          },
        },
      },
      getElementById(id) {
        if (id === "dgListem") return students.length > 0 ? tbl : null;
        if (id === "ddlSinifiSubesi") return classSel;
        return null;
      },
      querySelectorAll() { return []; },
    };
  }

  const target5o = { value: "c2", shortClassName: "5-O", canonicalKey: "5-o" };

  // 2) Sayfa hâlâ yükleniyorsa (readyState !== "complete") asla hazır dönmemeli!
  const docLoading = makeMockDoc({
    readyState: "interactive",
    students: [["201", "DENEME ÖĞRENCİ A", "90"]],
  });
  assert.equal(Core.isPageBusyLoading(docLoading), true);
  const resLoading = Core.evaluateCrawlExtractionReadiness(docLoading, {}, target5o);
  assert.equal(resLoading.ready, false);
  assert.equal(resLoading.reason, "page_loading");

  // 3) ASP.NET UpdatePanel async postback aktifken asla hazır dönmemeli!
  const docAsync = makeMockDoc({
    readyState: "complete",
    asyncBusy: true,
    students: [["201", "DENEME ÖĞRENCİ A", "90"]],
  });
  assert.equal(Core.isPageBusyLoading(docAsync), true);
  const resAsync = Core.evaluateCrawlExtractionReadiness(docAsync, {}, target5o);
  assert.equal(resAsync.ready, false);
  assert.equal(resAsync.reason, "page_loading");

  // 4) Sınıf değişmiş ama UpdatePanel tablosu hâlâ önceki sınıfın (6-E) bayat satırlarını gösteriyorsa ENGELLENMELİ!
  const oldClassDoc = makeMockDoc({
    selectedClassVal: "c1",
    selectedClassLabel: "6. Sınıf / E Şubesi",
    students: [["101", "ÖRNEK ÖĞRENCİ BİR", "90"], ["102", "ÖRNEK ÖĞRENCİ İKİ", "80"]],
  });
  const oldSig = Core.computeTableRosterSignature(oldClassDoc);
  assert.ok(oldSig.length > 0);

  const staleDoc = makeMockDoc({
    selectedClassVal: "c2",
    selectedClassLabel: "5. Sınıf / O Şubesi",
    students: [["101", "ÖRNEK ÖĞRENCİ BİR", "90"], ["102", "ÖRNEK ÖĞRENCİ İKİ", "80"]],
  });
  const resStale = Core.evaluateCrawlExtractionReadiness(
    staleDoc,
    { preActionSignature: oldSig, preActionClassKey: "6-e" },
    target5o,
    { pageReloadedSinceAction: false }
  );
  assert.equal(resStale.ready, false);
  assert.equal(resStale.reason, "stale_previous_table");

  // 5) Gerçek yeni sınıf (5-O) satırları yüklendiğinde hazır dönmeli!
  const freshDoc = makeMockDoc({
    selectedClassVal: "c2",
    selectedClassLabel: "5. Sınıf / O Şubesi",
    students: [["201", "DENEME ÖĞRENCİ A", "92"], ["202", "DENEME ÖĞRENCİ B", "84"]],
  });
  const resFresh = Core.evaluateCrawlExtractionReadiness(
    freshDoc,
    { preActionSignature: oldSig, preActionClassKey: "6-e" },
    target5o,
    { pageReloadedSinceAction: false }
  );
  assert.equal(resFresh.ready, true);
  assert.equal(resFresh.reason, "ready");
  assert.equal(resFresh.studentRowCount, 2);
});

test("26. Çoklu sınıf birleştirme, kapalı sütunda önizleme, ✓ Aynı / ⚠ Farklı koruması ve sıfır otomatik yazma (v1.7.0)", () => {
  // 1) mergeScorePacketsByClass: 6-E varken 5-O gelince 6-E ASLA silinmemeli; 6-E güncellenince 5-O korunmalı!
  const pkt6e = {
    format: "hizli-oku.eokul.score-packet",
    schemaVersion: "1.1.0",
    targetSlot: "yazili_1",
    rows: [
      { schoolNumber: "101", fullName: "DENEME ÖĞRENCİ BİR", className: "6-E", score: 88, status: "SCORED" },
      { schoolNumber: "102", fullName: "DENEME ÖĞRENCİ İKİ", className: "6-E", score: 74, status: "SCORED" },
      { schoolNumber: "103", fullName: "DENEME ÖĞRENCİ ÜÇ", className: "6-E", score: 92, status: "SCORED" },
    ],
  };
  const pkt5o = {
    format: "hizli-oku.eokul.score-packet",
    schemaVersion: "1.1.0",
    targetSlot: "yazili_1",
    rows: [
      { schoolNumber: "201", fullName: "ÖRNEK BEŞİNCİ SINIF", className: "5-O", score: 95, status: "SCORED" },
    ],
  };
  const merged = Core.mergeScorePacketsByClass(pkt6e, pkt5o);
  assert.equal(merged.studentCount, 4, "6-E (3) + 5-O (1) birlikte korunmalı");
  assert.equal(merged.mergedClassCount, 2);
  const sum = Core.summarizePacketClasses(merged, "6-e");
  assert.equal(sum.classMismatch, false, "6-E başka sınıf eklendikten sonra da mevcut kalmalı");
  assert.equal(sum.activeClassRowCount, 3);

  // 2) compareExistingAndTargetScore: empty / same / different ayrımları
  assert.equal(Core.compareExistingAndTargetScore("", { score: 88 }).state, "empty");
  assert.equal(Core.compareExistingAndTargetScore("88", { score: 88 }).state, "same");
  assert.equal(Core.compareExistingAndTargetScore("70", { score: 88 }).state, "different");
  assert.equal(Core.compareExistingAndTargetScore("G", { status: "ABSENT_G", score: "G" }).state, "same");

  function mkNode(tag, text = "") {
    const node = {
      tagName: tag.toUpperCase(),
      id: "",
      type: "",
      value: "",
      checked: false,
      disabled: false,
      readOnly: false,
      className: "",
      title: "",
      style: {},
      dataset: {},
      attrs: {},
      children: [],
      listeners: {},
      parentNode: null,
      ownerDocument: null,
      _text: text,
      get textContent() {
        return this._text + this.children.map((c) => c.textContent).join("");
      },
      set textContent(v) {
        this._text = String(v);
        this.children = [];
      },
      set innerHTML(v) {
        this._text = String(v);
      },
      get innerHTML() {
        return this._text;
      },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k] ?? null; },
      removeAttribute(k) { delete this.attrs[k]; },
      appendChild(ch) {
        ch.parentNode = this;
        ch.ownerDocument = this.ownerDocument;
        this.children.push(ch);
        return ch;
      },
      insertBefore(n, ref) {
        n.parentNode = this;
        n.ownerDocument = this.ownerDocument;
        const idx = this.children.indexOf(ref);
        if (idx >= 0) this.children.splice(idx, 0, n);
        else this.children.push(n);
      },
      insertAdjacentElement(pos, el) {
        if (pos === "afterend" && this.parentNode) {
          el.parentNode = this.parentNode;
          el.ownerDocument = this.ownerDocument;
          const idx = this.parentNode.children.indexOf(this);
          this.parentNode.children.splice(idx + 1, 0, el);
        }
      },
      remove() {
        if (!this.parentNode) return;
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
      },
      addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
      dispatchEvent(ev) {
        const list = this.listeners[ev.type] || [];
        for (const fn of list) fn({ target: this });
      },
      click() { this.dispatchEvent({ type: "click" }); },
      cloneNode(deep) {
        const cp = mkNode(this.tagName, this._text);
        cp.id = this.id;
        cp.value = this.value;
        cp.attrs = { ...this.attrs };
        if (deep) for (const ch of this.children) cp.appendChild(ch.cloneNode(true));
        return cp;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children || []) {
            let hit = false;
            if (sel === 'tr[data-ho-preview-subrow="1"]') hit = ch.tagName === "TR" && ch.attrs["data-ho-preview-subrow"] === "1";
            else if (sel === "button[data-ho-transfer-one]") hit = ch.tagName === "BUTTON" && "data-ho-transfer-one" in ch.attrs;
            else if (sel === 'span[data-ho-score-state="same"]') hit = ch.tagName === "SPAN" && ch.attrs["data-ho-score-state"] === "same";
            else if (sel === 'span[data-ho-score-state="different"]') hit = ch.tagName === "SPAN" && ch.attrs["data-ho-score-state"] === "different";
            else if (sel.includes("input")) hit = ch.tagName === "INPUT";
            else if (sel === ".ho-inline-status-pill") hit = ch.className === "ho-inline-status-pill";
            if (hit) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
    };
    return node;
  }

  function buildGradeDoc({ editable = true }) {
    const wrap = mkNode("div");
    const tbl = mkNode("table");
    tbl.id = "dgListem";
    const tbody = mkNode("tbody");
    tbl.appendChild(tbody);
    wrap.appendChild(tbl);
    const sel = {
      tagName: "SELECT",
      selectedIndex: 0,
      options: [{ value: "6e", textContent: "6. Sınıf / E Şubesi" }],
    };
    const doc = {
      defaultView: { Event: function MockEvent(t) { this.type = t; } },
      getElementById(id) {
        if (id === "dgListem") return tbl;
        if (id === "ddlSinifiSubesi") return sel;
        if (id === "ho-inline-preview-banner") {
          return wrap.children.find((c) => c.id === "ho-inline-preview-banner") || null;
        }
        return null;
      },
      querySelectorAll(s) { return wrap.querySelectorAll(s); },
      createElement(t) { const el = mkNode(t); el.ownerDocument = doc; return el; },
    };
    wrap.ownerDocument = doc; tbl.ownerDocument = doc; tbody.ownerDocument = doc;

    const hdr = doc.createElement("tr");
    hdr.appendChild(doc.createElement("td")); hdr.children[0].textContent = "Okul No";
    hdr.appendChild(doc.createElement("td")); hdr.children[1].textContent = "Adı Soyadı";
    hdr.appendChild(doc.createElement("td")); hdr.children[2].textContent = "1.Sınav";
    tbody.appendChild(hdr);

    const inputs = {};
    const addRow = (no, nm, existingVal) => {
      const tr = doc.createElement("tr");
      const tdNo = doc.createElement("td"); tdNo.textContent = no;
      const tdNm = doc.createElement("td"); tdNm.textContent = nm;
      const tdS1 = doc.createElement("td");
      if (editable) {
        const inp = doc.createElement("input");
        inp.type = "text";
        inp.value = existingVal;
        tdS1.appendChild(inp);
        inputs[no] = inp;
      } else if (existingVal) {
        const sp = doc.createElement("span");
        sp.textContent = existingVal;
        tdS1.appendChild(sp);
      }
      tr.appendChild(tdNo); tr.appendChild(tdNm); tr.appendChild(tdS1);
      tbody.appendChild(tr);
      return tr;
    };

    // 101: e-Okul'da zaten 88 var (AYNI) | 102: e-Okul'da 60 var (FARKLI: Hızlı Oku 74) | 103: e-Okul'da BOŞ (AKTARIMA HAZIR: 92)
    addRow("101", "DENEME ÖĞRENCİ BİR", "88");
    addRow("102", "DENEME ÖĞRENCİ İKİ", "60");
    addRow("103", "DENEME ÖĞRENCİ ÜÇ", "");
    return { doc, inputs };
  }

  // 3) AÇIK sütunda satır altı önizleme: ASLA otomatik yazmaz; 101 -> "✓ Aynı" (puan gizli), 102 -> "⚠ Farklı: 74" (korunur), 103 -> "92 ↑"
  const openEnv = buildGradeDoc({ editable: true });
  const pvOpen = Core.renderInlinePreviewRows(openEnv.doc, merged, { selectedSlots: ["yazili_1"] });
  assert.equal(pvOpen.ok, true);
  assert.equal(pvOpen.sameScoreStudents, 1);
  assert.equal(pvOpen.diffScoreStudents, 1);
  assert.equal(pvOpen.readyToTransferStudents, 1);
  // Sıfır otomatik veri girişi: 103 boş kalmalı, 102'nin mevcut 60 notu bozulmamalı!
  assert.equal(openEnv.inputs["103"].value, "", "Otomatik önizleme asla boş inputa otomatik puan yazmamalı!");
  assert.equal(openEnv.inputs["102"].value, "60", "Farklı mevcut not korunmalı!");
  assert.equal(openEnv.inputs["101"].value, "88");

  const samePills = openEnv.doc.querySelectorAll('span[data-ho-score-state="same"]');
  assert.equal(samePills.length, 1);
  assert.equal(samePills[0].textContent, "✓ Aynı");
  assert.doesNotMatch(samePills[0].textContent, /88/, "Aynı puan tekrar yazılmamalı, yalnızca '✓ Aynı' gösterilmeli");

  const diffPills = openEnv.doc.querySelectorAll('span[data-ho-score-state="different"]');
  assert.equal(diffPills.length, 1);
  assert.equal(diffPills[0].textContent, "⚠ Farklı: 74");

  const transferBtns = openEnv.doc.querySelectorAll("button[data-ho-transfer-one]");
  assert.equal(transferBtns.length, 1, "Yalnızca boş olan 103 için aktarım düğmesi olmalı");
  assert.equal(transferBtns[0].textContent, "92 ↑");

  const openBanner = openEnv.doc.getElementById("ho-inline-preview-banner");
  assert.match(openBanner.textContent, /✓ Aynı \(Girilmiş\): 1/);
  assert.match(openBanner.textContent, /⚠ Farklı Not \(Korundu\): 1/);
  assert.match(openBanner.textContent, /Otomatik Yazılmaz/);

  // Toplu aktarımda da (varsayılan skipAlreadyFilled: true) 102'nin 60 notu ASLA ezilmemeli, yalnızca 103 doldurulmalı!
  const fillRes = Core.fillScoresIntoPage(openEnv.doc, merged, { targetSlot: "yazili_1" });
  assert.equal(fillRes.ok, true);
  assert.equal(fillRes.filledCount, 1);
  assert.equal(fillRes.alreadySameCount, 1);
  assert.equal(fillRes.skippedDiffCount, 1);
  assert.equal(openEnv.inputs["102"].value, "60", "Farklı not toplu aktarımda da korunmalı");
  assert.equal(openEnv.inputs["103"].value, "92");

  // 4) KAPALI / salt-okunur sütunda (checkbox işaretli değilken) bile 6-E için ASLA "not bulunmamaktadır" çıkmamalı!
  const closedEnv = buildGradeDoc({ editable: false });
  const pvClosed = Core.renderInlinePreviewRows(closedEnv.doc, merged, { selectedSlots: ["yazili_1"] });
  assert.equal(pvClosed.ok, true, "Kapalı sütunda da 6-E notları önizlenmeli, hatalı 'not bulunmamaktadır' çıkmamalı");
  assert.equal(pvClosed.isReadOnlyMode, true);
  assert.equal(pvClosed.sameScoreStudents, 1);
  assert.equal(pvClosed.diffScoreStudents, 1);
  assert.equal(pvClosed.readyToTransferStudents, 1);
  const closedBanner = closedEnv.doc.getElementById("ho-inline-preview-banner");
  assert.doesNotMatch(closedBanner.textContent, /not bulunmamaktadır/i);
  assert.match(closedBanner.textContent, /Not Girişi Kapalı/);
});

test("27. Yeni OYSS Not Aktar sekmesi ve soru bazlı (S1..Sn) sayfa algılayıcısı (v1.7.0)", () => {
  const mkC = (txt, hasInput = false) => ({
    tagName: "TD",
    textContent: txt,
    children: hasInput ? [{ tagName: "INPUT", type: "text", disabled: false, readOnly: false }] : [],
  });
  const oyssTbl = {
    tagName: "TABLE",
    children: [
      {
        tagName: "TBODY",
        children: [
          { tagName: "TR", getAttribute() { return null; }, children: [mkC("Okul No"), mkC("Adı Soyadı"), mkC("S1"), mkC("S2"), mkC("S3"), mkC("S4")] },
          { tagName: "TR", getAttribute() { return null; }, children: [mkC("101"), mkC("ÖRNEK ÖĞRENCİ"), mkC("", true), mkC("", true), mkC("", true), mkC("", true)] },
        ],
      },
    ],
    querySelectorAll() {
      return [
        { type: "text", disabled: false, readOnly: false },
        { type: "text", disabled: false, readOnly: false },
        { type: "text", disabled: false, readOnly: false },
        { type: "text", disabled: false, readOnly: false },
      ];
    },
  };
  const oyssDoc = {
    title: "e-Okul OYSS Ortak Yazılı Sınav Not Girişi",
    location: { href: "https://e-okul.meb.gov.tr/IlkOgretim/OKL/OYSS_NotGirisi.aspx" },
    body: { textContent: "OYSS Ortak Yazılı Sınav Sistemi Soru Bazlı Puan Girişi" },
    querySelectorAll(sel) { return sel === "table" ? [oyssTbl] : []; },
  };
  const oyssRes = Core.detectOyssPageSkeleton(oyssDoc);
  assert.equal(oyssRes.isOyssPage, true);
  assert.equal(oyssRes.questionColumnCount, 4);
  assert.deepEqual(Array.from(oyssRes.questionHeaders), ["S1", "S2", "S3", "S4"]);
  assert.equal(oyssRes.editableInputCount, 4);

  const popupHtml = fs.readFileSync(path.join(PROJECT_ROOT, "extension", "popup.html"), "utf8");
  assert.match(popupHtml, /data-tab="oyss".*OYSS Not Aktar/);

  const usSrc = fs.readFileSync(path.join(PROJECT_ROOT, "userscript", "examAddOn.user.js"), "utf8");
  assert.match(usSrc, /data-tab="oyss"/);
  assert.match(usSrc, /OYSS Not Aktar/);

  const htmlSrc = fs.readFileSync(path.join(PROJECT_ROOT, "standalone", "examAddOn-tek-dosya.html"), "utf8");
  assert.match(htmlSrc, /data-ext-tab="oyss"/);
  assert.match(htmlSrc, /OYSS Not Aktar/);
});

test("28. Seçici olası aynı öğrenci birleştirme tespiti, yanlış pozitif koruması ve eklenti içi canlı liste/not güncelleme (v1.7.1)", () => {
  // Tamamen kurgusal öğrenci verileri:
  // - 4042 DENİZ YILDIZ -> 3332 DENİZ YILDIZ (aynı ad soyad, numara değişmiş -> yakalanmalı!)
  // - 1150 KEREM AYDIN -> 1151 KEREM AYDİN (yakın no + benzer ad -> yakalanmalı!)
  // - 2092 SELİN DEMİR (yeni gelen) ve 3189 MERT ÇELİK (ayrılan) -> tamamen ilgisiz -> ASLA önerilmemeli!
  const prevStudents = [
    { schoolNumber: "100", fullName: "ECE ŞAHİN" },
    { schoolNumber: "4042", fullName: "DENİZ YILDIZ" },
    { schoolNumber: "1150", fullName: "KEREM AYDIN" },
    { schoolNumber: "3189", fullName: "MERT ÇELİK" },
  ];
  const incomingStudents = [
    { schoolNumber: "100", fullName: "ECE ŞAHİN" },
    { schoolNumber: "3332", fullName: "DENİZ YILDIZ" },
    { schoolNumber: "1151", fullName: "KEREM AYDİN" },
    { schoolNumber: "2092", fullName: "SELİN DEMİR" },
  ];

  const diff = Core.computeZeroLossRosterDiff(prevStudents, incomingStudents, "6-T", "29.12.2026 00:40");
  assert.equal(diff.newCount, 3);
  assert.equal(diff.missingPreservedCount, 3);
  assert.equal(diff.potentialMergeCount, 2, "Yalnızca benzer 2 çift önerilmeli; ilgisiz çift asla önerilmemeli");

  const exactCand = diff.potentialMergeCandidates.find((c) => c.oldStudentNumber === "4042");
  assert.ok(exactCand, "Aynı ad-soyad numara değişimi yakalanmalı");
  assert.equal(exactCand.incomingStudentNumber, "3332");
  assert.equal(exactCand.reasonCode, "EXACT_NAME_NUM_CHANGED");

  const nearCand = diff.potentialMergeCandidates.find((c) => c.oldStudentNumber === "1150");
  assert.ok(nearCand, "Benzer isim/numara çifti yakalanmalı");
  assert.equal(nearCand.incomingStudentNumber, "1151");

  const falsePos = diff.potentialMergeCandidates.find(
    (c) => c.oldStudentNumber === "3189" || c.incomingStudentNumber === "2092"
  );
  assert.equal(falsePos, undefined, "İlgisiz öğrenciler için birleştirme önerisi oluşmamalı");

  // Öğretmen 4042 -> 3332 birleştirmesini onayladığında pulledRecord, siteRosterRecord VE yüklü not paketi anında güncellenmeli!
  const pulledRecord = {
    classKey: "6-T",
    className: "6-T",
    studentCount: 4,
    students: incomingStudents,
    newlyAdded: diff.newlyAdded,
    missingPreserved: diff.missingPreserved,
    mergedNonDestructiveList: diff.mergedNonDestructiveList,
    diffSummary: {
      hadPrevious: true,
      hasChanges: true,
      keptCount: diff.keptCount,
      newCount: diff.newCount,
      missingPreservedCount: diff.missingPreservedCount,
    },
  };
  const siteRosterRecord = {
    classKey: "6-T",
    className: "6-T",
    students: prevStudents.slice(),
  };
  const scorePacketsBySlot = {
    yazili_1: {
      format: "hizli-oku.eokul.score-packet",
      schemaVersion: "1.1.0",
      targetSlot: "yazili_1",
      rows: [
        { schoolNumber: "4042", fullName: "DENİZ YILDIZ", className: "6-T", score: 88, status: "SCORED" },
        { schoolNumber: "4042", fullName: "BAŞKA SINIF ÖĞRENCİ", className: "6-E", score: 70, status: "SCORED" },
      ],
    },
  };

  const mergedRes = Core.applyApprovedStudentMergeToData({
    classKey: "6-T",
    className: "6-T",
    pulledRecord,
    siteRosterRecord,
    scorePacketsBySlot,
    candidate: exactCand,
  });
  assert.equal(mergedRes.ok, true);
  assert.equal(mergedRes.updatedScoreRowCount, 1, "Yalnızca 6-T sınıfındaki 4042 satırı güncellenmeli, 6-E etkilenmemeli");
  assert.equal(mergedRes.scorePacketsBySlot.yazili_1.rows[0].schoolNumber, "3332");
  assert.equal(mergedRes.scorePacketsBySlot.yazili_1.rows[0].score, 88);
  assert.equal(mergedRes.scorePacketsBySlot.yazili_1.rows[1].schoolNumber, "4042", "Başka sınıf satırı dokunulmadan kalmalı");

  assert.equal(mergedRes.pulledRecord.approvedMerges.length, 1);
  assert.equal(mergedRes.pulledRecord.approvedMerges[0].oldStudentNumber, "4042");
  assert.equal(mergedRes.pulledRecord.approvedMerges[0].newStudentNumber, "3332");
  assert.equal(
    mergedRes.pulledRecord.missingPreserved.some((m) => m.schoolNumber === "4042"),
    false,
    "Birleştirilen eski kayıt ayrılanlar listesinden kaldırılmalı"
  );
  assert.equal(
    mergedRes.pulledRecord.newlyAdded.some((n) => n.schoolNumber === "3332"),
    false,
    "Birleştirilen yeni kayıt yeni gelenler listesinden kaldırılmalı"
  );
  assert.equal(
    mergedRes.siteRosterRecord.students.some((s) => s.schoolNumber === "3332"),
    true,
    "Referans site listesi de güncel numarayla güncellenmeli"
  );

  // Dışa aktarılan JSON zarfı approvedMerges bilgisini Hızlı Oku'ya kayıpsız taşımalı!
  const bundle = Core.createRosterBundlePayload([mergedRes.pulledRecord], "export");
  assert.equal(bundle.classes[0].approvedMerges.length, 1);
  assert.equal(bundle.classes[0].approvedMerges[0].newStudentNumber, "3332");
});

test("29. Boş not satırı (açık sarı-turuncu), çarpıklık (kırmızı), G sınav hücresi (yalnızca sınav kutusu turuncu) ve isim altında Aynı olmaması (v1.7.2)", () => {
  function mkEl(tag, text = "") {
    const node = {
      tagName: tag.toUpperCase(),
      id: "",
      type: "",
      value: "",
      checked: false,
      disabled: false,
      readOnly: false,
      className: "",
      title: "",
      style: {},
      dataset: {},
      attrs: {},
      children: [],
      listeners: {},
      parentNode: null,
      ownerDocument: null,
      _text: text,
      get textContent() {
        return this._text + this.children.map((c) => c.textContent).join("");
      },
      set textContent(v) {
        this._text = String(v);
        this.children = [];
      },
      set innerHTML(v) { this._text = String(v); },
      get innerHTML() { return this._text; },
      setAttribute(k, v) { this.attrs[k] = String(v); },
      getAttribute(k) { return this.attrs[k] ?? null; },
      removeAttribute(k) { delete this.attrs[k]; },
      appendChild(ch) {
        ch.parentNode = this;
        ch.ownerDocument = this.ownerDocument;
        this.children.push(ch);
        return ch;
      },
      insertBefore(n, ref) {
        n.parentNode = this;
        n.ownerDocument = this.ownerDocument;
        const idx = this.children.indexOf(ref);
        if (idx >= 0) this.children.splice(idx, 0, n);
        else this.children.push(n);
      },
      insertAdjacentElement(pos, el) {
        if (pos === "afterend" && this.parentNode) {
          el.parentNode = this.parentNode;
          el.ownerDocument = this.ownerDocument;
          const idx = this.parentNode.children.indexOf(this);
          this.parentNode.children.splice(idx + 1, 0, el);
        }
      },
      remove() {
        if (!this.parentNode) return;
        const idx = this.parentNode.children.indexOf(this);
        if (idx >= 0) this.parentNode.children.splice(idx, 1);
      },
      addEventListener(ev, fn) { (this.listeners[ev] ||= []).push(fn); },
      dispatchEvent(ev) {
        const list = this.listeners[ev.type] || [];
        for (const fn of list) fn({ target: this });
      },
      click() { this.dispatchEvent({ type: "click" }); },
      cloneNode(deep) {
        const cp = mkEl(this.tagName, this._text);
        cp.id = this.id;
        cp.value = this.value;
        cp.attrs = { ...this.attrs };
        if (deep) for (const ch of this.children) cp.appendChild(ch.cloneNode(true));
        return cp;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const ch of n.children || []) {
            let hit = false;
            if (sel === 'tr[data-ho-preview-subrow="1"]') hit = ch.tagName === "TR" && ch.attrs["data-ho-preview-subrow"] === "1";
            else if (sel === "[data-ho-cell-highlight]") hit = "data-ho-cell-highlight" in ch.attrs;
            else if (sel === "[data-ho-row-mark]") hit = "data-ho-row-mark" in ch.attrs;
            else if (sel === "[data-ho-input-mark]") hit = "data-ho-input-mark" in ch.attrs;
            else if (sel === "button[data-ho-transfer-one]") hit = ch.tagName === "BUTTON" && "data-ho-transfer-one" in ch.attrs;
            else if (sel === 'span[data-ho-score-state="same"]') hit = ch.tagName === "SPAN" && ch.attrs["data-ho-score-state"] === "same";
            else if (sel === 'span[data-ho-score-state="different"]') hit = ch.tagName === "SPAN" && ch.attrs["data-ho-score-state"] === "different";
            else if (sel.includes("input")) hit = ch.tagName === "INPUT";
            else if (sel === ".ho-inline-status-pill") hit = ch.className === "ho-inline-status-pill";
            if (hit) out.push(ch);
            walk(ch);
          }
        };
        walk(this);
        return out;
      },
    };
    return node;
  }

  const wrap = mkEl("div");
  const tbl = mkEl("table");
  tbl.id = "dgListem";
  const tbody = mkEl("tbody");
  tbl.appendChild(tbody);
  wrap.appendChild(tbl);
  const sel = {
    tagName: "SELECT",
    selectedIndex: 0,
    options: [{ value: "6e", textContent: "6. Sınıf / E Şubesi" }],
  };
  const doc = {
    defaultView: { Event: function MockEvent(t) { this.type = t; } },
    getElementById(id) {
      if (id === "dgListem") return tbl;
      if (id === "ddlSinifiSubesi") return sel;
      if (id === "ho-inline-preview-banner") {
        return wrap.children.find((c) => c.id === "ho-inline-preview-banner") || null;
      }
      return null;
    },
    querySelectorAll(s) { return wrap.querySelectorAll(s); },
    createElement(t) { const el = mkEl(t); el.ownerDocument = doc; return el; },
  };
  wrap.ownerDocument = doc; tbl.ownerDocument = doc; tbody.ownerDocument = doc;

  const hdr = doc.createElement("tr");
  ["Okul No", "Adı Soyadı", "1.Sınav", "2.Sınav"].forEach((h) => {
    const td = doc.createElement("td"); td.textContent = h; hdr.appendChild(td);
  });
  tbody.appendChild(hdr);

  const rowMap = {};
  function addStu(no, nm, s1Val, s2Val) {
    const tr = doc.createElement("tr");
    const tdNo = doc.createElement("td"); tdNo.textContent = no;
    const tdNm = doc.createElement("td"); tdNm.textContent = nm;
    const tdS1 = doc.createElement("td");
    const inp1 = doc.createElement("input"); inp1.type = "text"; inp1.value = s1Val;
    tdS1.appendChild(inp1);
    const tdS2 = doc.createElement("td");
    const inp2 = doc.createElement("input"); inp2.type = "text"; inp2.value = s2Val;
    tdS2.appendChild(inp2);
    tr.appendChild(tdNo); tr.appendChild(tdNm); tr.appendChild(tdS1); tr.appendChild(tdS2);
    tbody.appendChild(tr);
    rowMap[no] = { tr, tdNo, tdNm, tdS1, inp1, tdS2, inp2 };
  }

  // 101: Aynı (1.Sınav = 88 == 88)
  // 102: Çarpıklık (1.Sınav = 60 != 74)
  // 103: Boş (1.Sınav = "", pakette 92 var)
  // 104: Girmedi G (1.Sınav = "G", pakette G -> sadece 1.Sınav hücresi turuncu, satırın geri kalanı normal!)
  // 105: Notu hiç yok / Boş (1.Sınav = "", pakette yok -> satır boyunca açık sarı-turuncu)
  // 106: 2.Sınav çarpıklığı testi için (1.Sınav = 80 == 80, 2.Sınav = 55 != 78)
  addStu("101", "ÖRNEK AYNI ÖĞRENCİ", "88", "80");
  addStu("102", "ÖRNEK ÇARPIK ÖĞRENCİ", "60", "80");
  addStu("103", "ÖRNEK BOŞ ÖĞRENCİ", "", "80");
  addStu("104", "ÖRNEK GİRMEDİ ÖĞRENCİ", "G", "80");
  addStu("105", "ÖRNEK EKSİK NOTLU", "", "80");
  addStu("106", "ÖRNEK İKİNCİ SINAV ÇARPIK", "80", "55");

  const pktS1 = {
    format: "hizli-oku.eokul.score-packet",
    schemaVersion: "1.1.0",
    targetSlot: "yazili_1",
    rows: [
      { schoolNumber: "101", fullName: "ÖRNEK AYNI ÖĞRENCİ", className: "6-E", score: 88, status: "SCORED" },
      { schoolNumber: "102", fullName: "ÖRNEK ÇARPIK ÖĞRENCİ", className: "6-E", score: 74, status: "SCORED" },
      { schoolNumber: "103", fullName: "ÖRNEK BOŞ ÖĞRENCİ", className: "6-E", score: 92, status: "SCORED" },
      { schoolNumber: "104", fullName: "ÖRNEK GİRMEDİ ÖĞRENCİ", className: "6-E", score: "G", status: "ABSENT_G" },
      { schoolNumber: "106", fullName: "ÖRNEK İKİNCİ SINAV ÇARPIK", className: "6-E", score: 80, status: "SCORED" },
    ],
  };

  const pv1 = Core.renderInlinePreviewRows(doc, pktS1, { selectedSlots: ["yazili_1"] });
  assert.equal(pv1.ok, true);
  assert.equal(pv1.emptyScoreStudents, 2, "103 ve 105 notu boş sayılmalı");
  assert.equal(pv1.diffScoreStudents, 1, "102 çarpıklık olarak sayılmalı");
  assert.equal(pv1.absentStudents, 1, "104 G olarak sayılmalı");

  // 1) İsim altında gereksiz "Aynı" ibaresi OLMAMALI, yalnızca 1.Sınav altında "✓ Aynı" olmalı!
  const subRows = doc.querySelectorAll('tr[data-ho-preview-subrow="1"]');
  const sub101 = subRows.find((r) => r.getAttribute("data-ho-for-no") === "101");
  assert.equal(sub101.children[1].textContent.trim(), "", "Adı Soyadı altında gereksiz 'Aynı' ibaresi olmamalı");
  assert.equal(sub101.children[2].textContent.trim(), "✓ Aynı", "Sınav puanı sütunu altında '✓ Aynı' görünmeli");
  assert.equal(rowMap["101"].tdNm.getAttribute("data-ho-cell-highlight"), null, "Aynı satır boyanmamalı");

  // 2) Çarpıklık (102): satır boyunca KIRMIZI (#fee2e2), 1.Sınav hücresi koyu kırmızı (#fecaca), alt rozet kırmızı (#be123c)
  assert.equal(rowMap["102"].tdNo.style.backgroundColor, "#fee2e2");
  assert.equal(rowMap["102"].tdNm.style.backgroundColor, "#fee2e2");
  assert.equal(rowMap["102"].tdS1.style.backgroundColor, "#fecaca");
  assert.equal(rowMap["102"].tdS2.style.backgroundColor, "#fee2e2");
  assert.equal(rowMap["102"].tr.style.backgroundColor || "", "", "tr.style.backgroundColor e-Okul hover güvenliği için boş kalmalı");
  const sub102 = subRows.find((r) => r.getAttribute("data-ho-for-no") === "102");
  assert.match(sub102.children[2].children[0].style.cssText, /#be123c/, "Çarpıklık rozeti kırmızı olmalı");

  // 3) Boş not satırları (103 ve 105): satır boyunca AÇIK SARI-TURUNCU (#fef3c7)
  assert.equal(rowMap["103"].tdNo.style.backgroundColor, "#fef3c7");
  assert.equal(rowMap["103"].tdNm.style.backgroundColor, "#fef3c7");
  assert.equal(rowMap["103"].tdS1.style.backgroundColor, "#fde68a");
  assert.equal(rowMap["105"].tdNo.style.backgroundColor, "#fef3c7");
  assert.equal(rowMap["105"].tdNm.style.backgroundColor, "#fef3c7");

  // 4) Sınava Girmeyen G (104): YALNIZCA 1.Sınav hücresi TURUNCU (#fed7aa), diğer sütunlar boyanmamalı!
  assert.equal(rowMap["104"].tdS1.style.backgroundColor, "#fed7aa", "G yazılı 1.Sınav hücresi turuncu olmalı");
  assert.equal(rowMap["104"].inp1.style.backgroundColor, "#fed7aa", "G input arka planı turuncu olmalı");
  assert.equal(rowMap["104"].tdNo.getAttribute("data-ho-cell-highlight"), null, "G satırında Okul No turuncu olmamalı");
  assert.equal(rowMap["104"].tdNm.getAttribute("data-ho-cell-highlight"), null, "G satırında Ad Soyad turuncu olmamalı");
  assert.equal(rowMap["104"].tdS2.getAttribute("data-ho-cell-highlight"), null, "G satırında 2.Sınav turuncu olmamalı");

  // 5) 103'ün boş notu (92 ↑) tıklandığında 103'ün boş satır vurgusu anında temizlenmeli!
  const btn103 = doc.querySelectorAll("button[data-ho-transfer-one]")[0];
  assert.equal(btn103.textContent, "92 ↑");
  btn103.click();
  assert.equal(rowMap["103"].inp1.value, "92");
  assert.equal(rowMap["103"].tdNm.style.backgroundColor || "", "", "Not aktarıldıktan sonra boş satır rengi kalkmalı");

  // 6) 2. Sınav çarpıklığı testi (106: e-Okul 2.Sınav=55 ≠ Hızlı Oku 78 -> satır boyunca KIRMIZI!)
  const pktS2 = {
    format: "hizli-oku.eokul.score-packet",
    schemaVersion: "1.1.0",
    targetSlot: "yazili_2",
    rows: [
      { schoolNumber: "106", fullName: "ÖRNEK İKİNCİ SINAV ÇARPIK", className: "6-E", score: 78, status: "SCORED" },
    ],
  };
  const pv2 = Core.renderInlinePreviewRows(doc, pktS2, { selectedSlots: ["yazili_2"] });
  assert.equal(pv2.ok, true);
  assert.equal(pv2.diffScoreStudents, 1);
  assert.equal(rowMap["106"].tdNm.style.backgroundColor, "#fee2e2", "2. Sınav çarpıklığında satır kırmızı olmalı");
  assert.equal(rowMap["106"].tdS2.style.backgroundColor, "#fecaca", "2. Sınav çarpıklık hücresi koyu kırmızı olmalı");
  assert.equal(rowMap["104"].tdS1.style.backgroundColor, "#fed7aa", "2. Sınav incelenirken bile 1.Sınav G hücresi turuncu görünmeye devam etmeli");

  // 7) Puan paketi olmadan standalone vurgulama (applyEokulPageScoreHighlights) + tam temizlik (clearInlinePreviewRows)
  Core.clearInlinePreviewRows(doc);
  assert.equal(doc.querySelectorAll("[data-ho-cell-highlight]").length, 0, "Önizleme kaldırılınca tüm hücre vurguları temizlenmeli");
  const standaloneRes = Core.applyEokulPageScoreHighlights(doc, { exclude6000Plus: true });
  assert.equal(standaloneRes.ok, true);
  assert.equal(standaloneRes.absentGCellCount, 1, "Standalone modda 104'ün G hücresi tespit edilmeli");
  assert.equal(standaloneRes.emptyRowCount, 1, "Standalone modda yalnızca notu boş kalan 105 satırı vurgulanmalı");
  assert.equal(rowMap["104"].tdS1.style.backgroundColor, "#fed7aa");
  assert.equal(rowMap["105"].tdNm.style.backgroundColor, "#fef3c7");
  Core.clearPageHighlights(doc);
  assert.equal(doc.querySelectorAll("[data-ho-cell-highlight]").length, 0);
});

test("30. Çoklu sınav / çoklu sütun (1. Yazılı + 2. Yazılı + 1. Etkinlik) tek paket ayrıştırma ve geriye dönük uyumluluk (v1.7.3)", () => {
  const multiBundle = {
    format: "hizli-oku.eokul.score-packet",
    schemaVersion: "1.1.0",
    contractMajor: 1,
    examTitle: "5. Sınıflar + 6. Sınıflar · 1. Yazılı + 2. Yazılı + 1. Etkinlik",
    gradeLevel: "5. Sınıf + 6. Sınıf",
    branchName: "Bilişim Teknolojileri ve Yazılım",
    scopeLabel: "5. Sınıflar + 6. Sınıflar · 1. Yazılı + 2. Yazılı + 1. Etkinlik (2 Sınıf)",
    targetSlot: "yazili_1",
    isMultiSlotBundle: true,
    slots: ["yazili_1", "yazili_2", "perf_1"],
    includedTemplates: [
      { templateId: "tpl-5-y1", examTitle: "1. Dönem 1. Yazılı", gradeLevel: "5. Sınıf", branchName: "Bilişim", targetSlot: "yazili_1", targetSlotLabel: "1. Yazılı", classCount: 1, classes: ["5-O"], studentCount: 1 },
      { templateId: "tpl-6-y2", examTitle: "1. Dönem 2. Yazılı", gradeLevel: "6. Sınıf", branchName: "Bilişim", targetSlot: "yazili_2", targetSlotLabel: "2. Yazılı", classCount: 1, classes: ["6-E"], studentCount: 1 },
      { templateId: "tpl-6-p1", examTitle: "1. Etkinlik", gradeLevel: "6. Sınıf", branchName: "Bilişim", targetSlot: "perf_1", targetSlotLabel: "1. Etkinlik", classCount: 1, classes: ["6-E"], studentCount: 1 },
    ],
    packetsBySlot: {
      yazili_1: {
        format: "hizli-oku.eokul.score-packet",
        schemaVersion: "1.1.0",
        targetSlot: "yazili_1",
        gradeLevel: "5. Sınıf",
        rows: [
          { schoolNumber: "201", fullName: "DENİZ YILDIZ", className: "5-O", gradeLevel: "5. Sınıf", targetSlot: "yazili_1", score: 90, status: "SCORED" },
        ],
      },
      yazili_2: {
        format: "hizli-oku.eokul.score-packet",
        schemaVersion: "1.1.0",
        targetSlot: "yazili_2",
        gradeLevel: "6. Sınıf",
        rows: [
          { schoolNumber: "305", fullName: "KEREM AYDIN", className: "6-E", gradeLevel: "6. Sınıf", targetSlot: "yazili_2", score: 84, status: "SCORED" },
        ],
      },
      perf_1: {
        format: "hizli-oku.eokul.score-packet",
        schemaVersion: "1.1.0",
        targetSlot: "perf_1",
        gradeLevel: "6. Sınıf",
        rows: [
          { schoolNumber: "305", fullName: "KEREM AYDIN", className: "6-E", gradeLevel: "6. Sınıf", targetSlot: "perf_1", score: 95, status: "SCORED" },
        ],
      },
    },
    rows: [
      { schoolNumber: "201", fullName: "DENİZ YILDIZ", className: "5-O", gradeLevel: "5. Sınıf", targetSlot: "yazili_1", score: 90, status: "SCORED" },
      { schoolNumber: "305", fullName: "KEREM AYDIN", className: "6-E", gradeLevel: "6. Sınıf", targetSlot: "yazili_2", score: 84, status: "SCORED" },
      { schoolNumber: "305", fullName: "KEREM AYDIN", className: "6-E", gradeLevel: "6. Sınıf", targetSlot: "perf_1", score: 95, status: "SCORED" },
    ],
  };

  const parsedMulti = Core.parseScoreBundleOrPacketByVersion(multiBundle);
  assert.equal(parsedMulti.ok, true);
  assert.equal(parsedMulti.isMultiSlotBundle, true);
  assert.deepEqual(Array.from(parsedMulti.slotKeys), ["yazili_1", "yazili_2", "perf_1"]);
  assert.equal(parsedMulti.totalStudentCount, 3);
  assert.equal(parsedMulti.totalClassCount, 2);
  assert.equal(parsedMulti.packetsBySlot.yazili_1.rows[0].score, 90);
  assert.equal(parsedMulti.packetsBySlot.yazili_1.rows[0].gradeLevel, "5. Sınıf");
  assert.equal(parsedMulti.packetsBySlot.yazili_2.rows[0].score, 84);
  assert.equal(parsedMulti.packetsBySlot.perf_1.rows[0].score, 95);

  // Eski tek sütunlu v1.1.0 puan paketi de tek geçişte uyumlu okunmalı
  const singleLegacy = {
    format: "hizli-oku.eokul.score-packet",
    schemaVersion: "1.1.0",
    targetSlot: "yazili_1",
    rows: [{ schoolNumber: "401", fullName: "SELİN DEMİR", className: "7-A", score: 88, status: "SCORED" }],
  };
  const parsedSingle = Core.parseScoreBundleOrPacketByVersion(singleLegacy);
  assert.equal(parsedSingle.ok, true);
  assert.equal(parsedSingle.isMultiSlotBundle, false);
  assert.deepEqual(Array.from(parsedSingle.slotKeys), ["yazili_1"]);
  assert.equal(parsedSingle.packetsBySlot.yazili_1.rows[0].score, 88);
});

console.log(`[examAddOn verify-contracts] Tümü geçti (${passed}/${passed}) ✓`);
