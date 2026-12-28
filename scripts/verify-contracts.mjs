#!/usr/bin/env node
/**
 * examAddOn Sürüm ve JSON Sözleşme Doğrulama Testleri (scripts/verify-contracts.mjs)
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
    producer: { name: "Hızlı Oku", appVersion: "2.22.2", channel: "web-export" },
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

test("8. Liste Paketi üretimi standart versiyon zarfı ve NEVER_DELETE_MISSING_STUDENTS taşır", () => {
  const bundle = Core.createRosterBundlePayload(
    [{ className: "6-E", students: [{ schoolNumber: "101", fullName: "ÖRNEK ÖĞRENCİ BİR" }] }],
    "export"
  );
  assert.equal(bundle.format, "hizli-oku.eokul.roster-bundle");
  assert.equal(bundle.schemaVersion, "1.0.0");
  assert.equal(bundle.contractMajor, 1);
  assert.equal(bundle.producer.name, "examAddOn");
  assert.equal(bundle.producer.extensionVersion, pkg.version);
  assert.equal(bundle.nonDestructivePolicy, "NEVER_DELETE_MISSING_STUDENTS");
});

test("9. Kayıpsız liste karşılaştırması eksik öğrenciyi ASLA silmez", () => {
  const prev = [
    { schoolNumber: "101", fullName: "ÖRNEK ÖĞRENCİ BİR" },
    { schoolNumber: "102", fullName: "ÖRNEK ÖĞRENCİ İKİ" },
  ];
  const incoming = [
    { schoolNumber: "101", fullName: "ÖRNEK ÖĞRENCİ BİR" },
    { schoolNumber: "103", fullName: "YENİ ÖĞRENCİ ÜÇ" },
  ];
  const diff = Core.computeZeroLossRosterDiff(prev, incoming, "6-E", "28.12.2026");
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

console.log(`[examAddOn verify-contracts] Tümü geçti (${passed}/${passed}) ✓`);
