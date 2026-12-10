// Smoke test: drives all 8 phases through the plugin's API client against a live backend.
// Usage: node test/smoke.js http://127.0.0.1:8011
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { AidlcApi } = require("../api");

(async () => {
  const api = new AidlcApi(() => process.argv[2] || "http://127.0.0.1:8001");
  const doc = path.join(os.tmpdir(), "brd.txt");
  fs.writeFileSync(doc, "Customers must pay invoices within 30 days.");
  const p = await api.createProject({ name: "IDE smoke", mode: "greenfield", description: "", build_target: "ide", origin: "ide" });
  const s0 = await api.sync(p.id);
  assert.strictEqual(s0.project.build_target, "ide");
  await api.uploadDocument(p.id, doc);
  assert.strictEqual((await api.documents(p.id)).length, 1);
  for (let i = 0; i < 8; i++) {
    const { pipeline } = await api.getProject(p.id);
    const next = pipeline.find((x) => x.status !== "approved");
    const run = await api.runPhase(p.id, next.phase);
    assert.ok(["awaiting_approval", "approved"].includes(run.status), run.output);
    if (run.status === "awaiting_approval") await api.decide(run.id, true);
    console.log("approved:", next.name);
  }
  const { pipeline } = await api.getProject(p.id);
  assert.ok(pipeline.every((x) => x.status === "approved"));
  const snap = await api.sync(p.id);
  assert.ok(snap.runs.length >= 8 && snap.pipeline.every((x) => x.where === "ide"));
  assert.strictEqual((await api.sync(p.id, snap.revision)).changed, false);
  await api.deleteProject(p.id);
  console.log("OK: all 8 phases ran via the plugin API client");
})().catch((e) => { console.error(e); process.exit(1); });
