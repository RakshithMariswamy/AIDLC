"use strict";
const vscode = require("vscode");
const fs = require("fs");
const path = require("path");
const { AidlcApi } = require("./api");

const cfg = () => vscode.workspace.getConfiguration("aidlc");
const api = new AidlcApi(() => cfg().get("backendUrl", "http://127.0.0.1:8001"));

const STATUS_ICON = {
  pending: ["circle-outline"],
  running: ["sync~spin"],
  awaiting_approval: ["bell", "charts.yellow"],
  approved: ["pass-filled", "charts.green"],
  rejected: ["error", "charts.red"],
  failed: ["error", "charts.red"],
};
const MODE_ICON = { greenfield: "rocket", brownfield: "tools", discovery: "search" };
const TARGETS = [
  { label: "Plan here, build in your IDE (Recommended)", value: "hybrid", detail: "Intake to Planning run in the web; Development to DevOps & Reporting run in VS Code." },
  { label: "Plan and build in the web", value: "web", detail: "All 8 phases run in the web UI; this view shows progress." },
  { label: "Do everything in your IDE", value: "ide", detail: "All 8 phases run in VS Code; the web UI shows progress and approvals." },
];
const TARGET_SHORT = { hybrid: "plan: web · build: IDE", web: "web only", ide: "IDE only" };
const label = (s) => s.replace(/_/g, " ");

class Node extends vscode.TreeItem {
  constructor(text, state = vscode.TreeItemCollapsibleState.None) {
    super(text, state);
  }
}

class Provider {
  constructor() {
    this._emitter = new vscode.EventEmitter();
    this.onDidChangeTreeData = this._emitter.event;
  }
  refresh() { this._emitter.fire(); }
  getTreeItem(el) { return el; }

  async getChildren(el) {
    try {
      if (!el) {
        const projects = await api.listProjects();
        return projects.map((p) => {
          const n = new Node(p.name, vscode.TreeItemCollapsibleState.Expanded);
          n.kind = "project";
          n.project = p;
          n.description = p.mode === "discovery" ? p.mode : `${p.mode} · ${TARGET_SHORT[p.build_target] || p.build_target}`;
          n.contextValue = `project.${p.mode}.${p.build_target}`;
          n.iconPath = new vscode.ThemeIcon(MODE_ICON[p.mode] || "folder");
          n.tooltip = p.description || p.name;
          if (p.mode !== "discovery" && p.build_target !== "web") syncProject(p).catch(() => {});
          return n;
        });
      }
      if (el.kind === "project") {
        const p = el.project;
        if (p.mode === "discovery") {
          return (await api.artifacts(p.id)).map((a) => {
            const n = new Node(a.kind.replace(/_/g, " "));
            n.kind = "artifact";
            n.artifact = a;
            n.iconPath = new vscode.ThemeIcon("file-text");
            n.command = { command: "aidlc.openArtifact", title: "Open", arguments: [n] };
            return n;
          });
        }
        const full = await api.getProject(p.id);
        return full.pipeline.map((info, i) => {
          const n = new Node(`${i + 1}. ${info.name}`);
          n.kind = "phase";
          n.project = p;
          n.info = info;
          n.description = `${label(info.status)} · ${info.where.toUpperCase()}`;
          n.contextValue = `phase.${info.status}.${info.where}`;
          const [icon, color] = STATUS_ICON[info.status] || ["circle-outline"];
          n.iconPath = new vscode.ThemeIcon(icon, color ? new vscode.ThemeColor(color) : undefined);
          n.tooltip = info.description;
          if (info.run_id) n.command = { command: "aidlc.openOutput", title: "Open output", arguments: [n] };
          return n;
        });
      }
    } catch (e) {
      const n = new Node(e.message);
      n.iconPath = new vscode.ThemeIcon("warning");
      return el ? [] : [n];
    }
    return [];
  }
}

const provider = new Provider();

// ---------- helpers ----------
const fail = (e) => vscode.window.showErrorMessage(`AIDLC: ${e.message || e}`);

async function pickProject(arg) {
  if (arg && arg.project) return arg.project;
  const projects = await api.listProjects();
  if (!projects.length) {
    vscode.window.showInformationMessage("No AIDLC projects yet. Create one first.");
    return;
  }
  const pick = await vscode.window.showQuickPick(
    projects.map((p) => ({ label: p.name, description: p.mode, p })), { placeHolder: "Select a project" });
  return pick && pick.p;
}

async function pickPhase(project, arg, filter = () => true) {
  if (arg && arg.info) return arg.info;
  const { pipeline } = await api.getProject(project.id);
  const pick = await vscode.window.showQuickPick(
    pipeline.filter(filter).map((i) => ({ label: i.name, description: label(i.status), i })),
    { placeHolder: "Select a phase" });
  return pick && pick.i;
}

function withProgress(title, fn) {
  return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title }, fn);
}

async function getRun(project, runId) {
  return (await api.listRuns(project.id)).find((r) => r.id === runId);
}

async function showText(title, content) {
  const doc = await vscode.workspace.openTextDocument({ language: "markdown", content });
  await vscode.window.showTextDocument(doc, { preview: true });
  try { await vscode.commands.executeCommand("markdown.showPreviewToSide"); } catch { /* preview optional */ }
  return title;
}

const workspaceFolder = () => {
  const f = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
  return f && f.uri.fsPath;
};
const sameDir = (a, b) => !!a && !!b && path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();
const projectDir = (project) => path.join(workspaceFolder(), "aidlc", project.name.replace(/[^\w.-]+/g, "_"));

function saveOutput(project, phaseKey, run) {
  if (!workspaceFolder() || !cfg().get("saveOutputsToWorkspace", true)) return;
  const dir = projectDir(project);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${phaseKey}.md`), run.output, "utf8");
}

// Pull the shared project state from the backend into the workspace (web -> IDE).
const lastRevision = new Map();
async function syncProject(project, { force = false } = {}) {
  const ws = workspaceFolder();
  if (!ws || !cfg().get("saveOutputsToWorkspace", true)) return;
  if (!force && project.workspace_path && !sameDir(project.workspace_path, ws)) return; // bound to another folder
  const snap = await api.sync(project.id, force ? "" : lastRevision.get(project.id) || "");
  if (!snap.changed) return;
  lastRevision.set(project.id, snap.revision);
  if (!sameDir(snap.project.workspace_path, ws)) await api.bindWorkspace(project.id, ws);
  const dir = projectDir(project);
  fs.mkdirSync(dir, { recursive: true });
  for (const run of snap.runs) {
    if (run.status === "approved" || run.status === "awaiting_approval") {
      fs.writeFileSync(path.join(dir, `${run.phase}.md`), run.output, "utf8");
    }
  }
  const rows = snap.pipeline.map((p) => `| ${p.name} | ${p.where.toUpperCase()} | ${label(p.status)} |`).join("\n");
  const docs = snap.documents.map((d) => `- ${d.filename}`).join("\n") || "_none_";
  fs.writeFileSync(path.join(dir, "_context.md"),
    `# ${project.name}\n\nBuild target: ${TARGET_SHORT[snap.project.build_target]}\n\n${snap.project.description}\n\n` +
    `## Pipeline\n| Phase | Runs in | Status |\n|---|---|---|\n${rows}\n\n## Business requirement documents\n${docs}\n\n` +
    "_Synced from the AIDLC platform. Do not edit by hand._\n", "utf8");
}

// Phases owned by the web can't run here; offer to open the web UI instead.
async function ideCanRun(info) {
  if (info.where !== "web") return true;
  const c = await vscode.window.showInformationMessage(
    `"${info.name}" runs in the web UI for this project. Run it there; the result syncs here automatically.`, "Open Web UI");
  if (c === "Open Web UI") vscode.commands.executeCommand("aidlc.openWeb");
  return false;
}

async function runPhase(project, info, feedback = "") {
  const run = await withProgress(`AIDLC: running ${info.name} agent...`, () => api.runPhase(project.id, info.phase, feedback));
  if (run.status === "approved") saveOutput(project, info.phase, run);
  return run;
}

async function decide(project, info, runId, approve, feedback = "") {
  const run = await api.decide(runId, approve, feedback);
  if (run.status === "approved") saveOutput(project, info.phase, await getRun(project, runId));
  return run;
}

// Human approval gate. Returns "approved" | "rerun" | "stop".
async function gate(project, info, run) {
  for (;;) {
    const choice = await vscode.window.showInformationMessage(
      `${info.name} is ready for review.`,
      { modal: true, detail: run.output.slice(0, 500) + (run.output.length > 500 ? "\n..." : "") },
      "Approve", "Review output", "Request changes");
    if (choice === "Approve") {
      await decide(project, info, run.id, true);
      return "approved";
    }
    if (choice === "Review output") { await showText(info.name, run.output); continue; }
    if (choice === "Request changes") {
      const feedback = await vscode.window.showInputBox({ prompt: `What should the ${info.name} agent change?`, ignoreFocusOut: true });
      if (!feedback) continue;
      await decide(project, info, run.id, false, feedback);
      return { rerun: feedback };
    }
    return "stop";
  }
}

async function runAll(project) {
  for (;;) {
    const { pipeline } = await api.getProject(project.id);
    const next = pipeline.find((p) => p.status !== "approved");
    if (!next) {
      provider.refresh();
      vscode.window.showInformationMessage(`AIDLC: all ${pipeline.length} phases approved for "${project.name}".`);
      return;
    }
    let run;
    let feedback = "";
    if (next.status === "awaiting_approval") {
      run = await getRun(project, next.run_id);
    } else {
      if (!(await ideCanRun(next))) { await syncProject(project, { force: true }).catch(() => {}); return; }
      if (next.status === "rejected" && next.run_id) feedback = (await getRun(project, next.run_id)).feedback || "";
      run = await runPhase(project, next, feedback);
    }
    provider.refresh();
    if (run.status === "failed") {
      await showText(next.name, run.output);
      vscode.window.showErrorMessage(`AIDLC: ${next.name} failed. See the output tab.`);
      return;
    }
    if (run.status === "awaiting_approval") {
      const result = await gate(project, next, run);
      provider.refresh();
      if (result === "stop") return;
    }
  }
}

// ---------- commands ----------
const guarded = (fn) => async (...args) => { try { await fn(...args); } catch (e) { fail(e); } };

async function createProject() {
  const mode = await vscode.window.showQuickPick([
    { label: "greenfield", description: "New application from business requirement documents" },
    { label: "brownfield", description: "Modify an existing system" },
    { label: "discovery", description: "Analyse legacy code (reverse engineering)" },
  ], { placeHolder: "Project type" });
  if (!mode) return;
  const name = await vscode.window.showInputBox({ prompt: "Project name", ignoreFocusOut: true });
  if (!name) return;
  const description = (await vscode.window.showInputBox({ prompt: "Description / notes (optional)", ignoreFocusOut: true })) || "";
  let source_path = "";
  let files = [];
  if (mode.label === "greenfield") {
    files = (await vscode.window.showOpenDialog({
      canSelectMany: true, openLabel: "Attach business requirement documents (any format)",
    })) || [];
    if (!files.length && !description.trim()) {
      vscode.window.showWarningMessage("AIDLC: attach at least one business requirement document or add notes.");
      return;
    }
  } else {
    const ws = vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders[0];
    source_path = (await vscode.window.showInputBox({
      prompt: "Path to the existing codebase (must be readable by the backend)",
      value: ws ? ws.uri.fsPath : "", ignoreFocusOut: true,
    })) || "";
    if (!source_path) return;
  }
  let build_target = "hybrid";
  if (mode.label !== "discovery") {
    const t = await vscode.window.showQuickPick(TARGETS.map((x) => ({ label: x.label, description: x.detail, value: x.value })),
      { placeHolder: "Where should this project be built?" });
    if (!t) return;
    build_target = t.value;
  }
  const project = await api.createProject({ name, description, mode: mode.label, source_path, build_target, origin: "ide", workspace_path: workspaceFolder() || "" });
  for (const f of files) await api.uploadDocument(project.id, f.fsPath);
  provider.refresh();
  const next = mode.label === "discovery" ? "Run discovery scan" : "Run all phases";
  const choice = await vscode.window.showInformationMessage(`AIDLC: project "${name}" created.`, next, "Later");
  if (choice === "Run discovery scan") await scan({ project });
  else if (choice === "Run all phases") await runAll(project);
}

async function scan(arg) {
  const project = await pickProject(arg);
  if (!project) return;
  const r = await withProgress("AIDLC: scanning code...", () => api.scan(project.id));
  provider.refresh();
  vscode.window.showInformationMessage(`AIDLC: scanned ${r.stats.files_scanned} files, ${r.stats.edges} relationships.`);
}

function activate(context) {
  const reg = (id, fn) => context.subscriptions.push(vscode.commands.registerCommand(id, guarded(fn)));
  context.subscriptions.push(vscode.window.registerTreeDataProvider("aidlcProjects", provider));

  reg("aidlc.refresh", () => provider.refresh());
  reg("aidlc.createProject", createProject);
  reg("aidlc.scan", scan);
  reg("aidlc.openWeb", () => vscode.env.openExternal(vscode.Uri.parse(cfg().get("webUrl", "http://localhost:5173"))));

  reg("aidlc.runAll", async (arg) => {
    const project = await pickProject(arg);
    if (project) await runAll(project);
  });

  reg("aidlc.runPhase", async (arg) => {
    const project = await pickProject(arg);
    if (!project) return;
    const info = await pickPhase(project, arg);
    if (!info) return;
    if (!(await ideCanRun(info))) return;
    const run = await runPhase(project, info);
    provider.refresh();
    if (run.status === "failed") await showText(info.name, run.output);
    else if (run.status === "awaiting_approval") await gate(project, info, run);
    provider.refresh();
  });

  reg("aidlc.rerunPhase", async (arg) => {
    const project = await pickProject(arg);
    if (!project) return;
    const info = await pickPhase(project, arg);
    if (!info) return;
    if (!(await ideCanRun(info))) return;
    const feedback = (await vscode.window.showInputBox({ prompt: `Feedback for the ${info.name} agent`, ignoreFocusOut: true })) || "";
    const run = await runPhase(project, info, feedback);
    provider.refresh();
    if (run.status === "awaiting_approval") await gate(project, info, run);
    provider.refresh();
  });

  const decision = (approve) => async (arg) => {
    const project = await pickProject(arg);
    if (!project) return;
    const info = await pickPhase(project, arg, (i) => i.status === "awaiting_approval");
    if (!info) return;
    let feedback = "";
    if (!approve) feedback = (await vscode.window.showInputBox({ prompt: "Reason / requested changes", ignoreFocusOut: true })) || "";
    await decide(project, info, info.run_id, approve, feedback);
    provider.refresh();
  };
  reg("aidlc.approve", decision(true));
  reg("aidlc.reject", decision(false));

  reg("aidlc.openOutput", async (arg) => {
    const project = await pickProject(arg);
    if (!project) return;
    const info = await pickPhase(project, arg, (i) => i.run_id);
    if (!info) return;
    const run = await getRun(project, info.run_id);
    await showText(info.name, `# ${info.name} (${label(run.status)})\n\n_agent: ${run.agent_key} · model: ${run.model_used}_\n\n${run.output}`);
  });

  reg("aidlc.openArtifact", async (arg) => showText(arg.artifact.kind, arg.artifact.content));

  reg("aidlc.uploadDocs", async (arg) => {
    const project = await pickProject(arg);
    if (!project) return;
    const files = (await vscode.window.showOpenDialog({ canSelectMany: true, openLabel: "Upload (any format)" })) || [];
    if (!files.length) return;
    await withProgress("AIDLC: uploading documents...", async () => {
      for (const f of files) await api.uploadDocument(project.id, f.fsPath);
    });
    vscode.window.showInformationMessage(`AIDLC: uploaded ${files.length} document(s). Re-run a phase to use them.`);
  });

  reg("aidlc.deleteProject", async (arg) => {
    const project = await pickProject(arg);
    if (!project) return;
    const ok = await vscode.window.showWarningMessage(`Delete project "${project.name}"?`, { modal: true }, "Delete");
    if (ok !== "Delete") return;
    await api.deleteProject(project.id);
    provider.refresh();
  });

  reg("aidlc.sync", async (arg) => {
    const project = await pickProject(arg);
    if (!project) return;
    if (!workspaceFolder()) { vscode.window.showWarningMessage("AIDLC: open a folder to sync into."); return; }
    await syncProject(project, { force: true });
    provider.refresh();
    vscode.window.showInformationMessage(`AIDLC: "${project.name}" synced to ${path.join("aidlc", project.name)}.`);
  });

  context.subscriptions.push(vscode.window.registerUriHandler({
    handleUri: guarded(async (uri) => {
      const m = /^\/project\/(\d+)/.exec(uri.path);
      if (!m) return;
      const project = (await api.getProject(Number(m[1]))).project;
      if (workspaceFolder()) await syncProject(project, { force: true });
      provider.refresh();
      await vscode.commands.executeCommand("aidlcProjects.focus");
      vscode.window.showInformationMessage(`AIDLC: opened "${project.name}".`);
    }),
  }));

  let timer;
  const setupTimer = () => {
    if (timer) clearInterval(timer);
    const s = cfg().get("autoRefreshSeconds", 0);
    timer = s > 0 ? setInterval(() => provider.refresh(), s * 1000) : undefined;
  };
  setupTimer();
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration("aidlc")) { setupTimer(); provider.refresh(); } }),
    { dispose: () => timer && clearInterval(timer) });
}

function deactivate() {}

module.exports = { activate, deactivate };
