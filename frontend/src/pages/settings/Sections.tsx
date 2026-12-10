import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useState } from "react";
import { api, BUILD_TARGETS } from "../../api";
import { Banner, CsvField, NumField, Panel, SaveBar, SectionHeader, SwitchRow, useSection } from "./common";

const PHASES: [string, string][] = [
  ["intake", "Phase 0 - Intake"], ["requirements", "Phase 1 - Requirements"], ["architecture", "Phase 2 - Architecture"],
  ["planning", "Phase 3 - Planning"], ["development", "Phase 4 - Development"], ["review_security", "Phase 5 - Code Review & Security"],
  ["qa", "Phase 6 - QA & Testing"], ["devops", "Phase 7 - DevOps & Reporting"],
];

function Shell({ title, help, s, children, extra }: {
  title: string; help: string; s: ReturnType<typeof useSection<any>>; children: React.ReactNode; extra?: React.ReactNode;
}) {
  if (!s.cfg) return null;
  return (
    <Stack spacing={2} sx={{ maxWidth: 900 }}>
      <SectionHeader title={title} help={help} />
      <Banner msg={s.msg} onClose={() => s.setMsg(null)} />
      {children}
      <SaveBar onSave={s.save}>{extra}</SaveBar>
    </Stack>
  );
}

// ---------------- Benchmarks ----------------
export function Benchmarks() {
  const s = useSection<any>("benchmarks");
  const c = s.cfg;
  if (!c) return null;
  const set = (p: object) => s.setCfg({ ...c, ...p });
  const ov = (k: string, f: "score" | "attempts", v: string) =>
    set({ phase_overrides: { ...c.phase_overrides, [k]: { ...(c.phase_overrides[k] || {}), [f]: v } } });
  return (
    <Shell s={s} title="Benchmarks"
      help="Configure the artifact quality score that the LLM repair loop must reach before a phase is saved.">
      <Panel>
        <SwitchRow title="Enable benchmark loop" help="Runs automatic repair attempts when generated artifacts miss the score."
          checked={c.enabled} onChange={(v) => set({ enabled: v })} />
        <Stack direction="row" spacing={2}>
          <NumField label="Target score" value={c.target_score} onChange={(v) => set({ target_score: v })} />
          <NumField label="Repair attempts" value={c.repair_attempts} onChange={(v) => set({ repair_attempts: v })} />
        </Stack>
        <Stack direction="row" spacing={2}>
          <NumField label="Extra token budget %" value={c.extra_token_pct} onChange={(v) => set({ extra_token_pct: v })} />
          <NumField label="Repair time minutes" value={c.repair_minutes} onChange={(v) => set({ repair_minutes: v })} />
        </Stack>
      </Panel>
      <Stack direction="row" spacing={2}>
        <Panel><SwitchRow title="Require non-regression" checked={c.non_regression}
          help="Keep the best-scoring draft; never replace it with a worse one." onChange={(v) => set({ non_regression: v })} /></Panel>
        <Panel><SwitchRow title="Flag human review fallback" checked={c.human_review_fallback}
          help="Force a human approval if the target is not reached." onChange={(v) => set({ human_review_fallback: v })} /></Panel>
      </Stack>
      <Panel>
        <Typography fontWeight={600}>Per-phase overrides</Typography>
        <Typography variant="caption" color="text.secondary">Leave blank to use the global benchmark.</Typography>
        {PHASES.map(([k, label]) => (
          <Stack key={k} direction="row" spacing={2} alignItems="center">
            <Typography sx={{ flex: 1 }} variant="body2">{label}</Typography>
            <TextField sx={{ width: 110 }} placeholder="Score" type="number" value={c.phase_overrides[k]?.score ?? ""}
              onChange={(e) => ov(k, "score", e.target.value)} />
            <TextField sx={{ width: 110 }} placeholder="Attempts" type="number" value={c.phase_overrides[k]?.attempts ?? ""}
              onChange={(e) => ov(k, "attempts", e.target.value)} />
          </Stack>
        ))}
      </Panel>
    </Shell>
  );
}

// ---------------- Agent validation ----------------
export function Validation() {
  const s = useSection<any>("validation");
  const c = s.cfg;
  if (!c) return null;
  const set = (p: object) => s.setCfg({ ...c, ...p });
  return (
    <Shell s={s} title="Agent Validation" help="Rules every agent output is checked against before it reaches the approval gate.">
      <Panel>
        <SwitchRow title="Enable validation" checked={c.enabled} onChange={(v) => set({ enabled: v })} />
        <NumField label="Minimum characters" value={c.min_chars} onChange={(v) => set({ min_chars: v })} />
        <SwitchRow title="Require Markdown headings" checked={c.require_headings} onChange={(v) => set({ require_headings: v })} />
        <CsvField label="Forbidden phrases (comma separated)" value={c.forbidden_phrases} onChange={(v) => set({ forbidden_phrases: v })} />
        <TextField select label="When validation fails" value={c.on_fail} onChange={(e) => set({ on_fail: e.target.value })}
          helperText="Warn keeps the run for review with the issues listed; Reject marks it rejected automatically.">
          <MenuItem value="warn">Warn and continue to approval</MenuItem>
          <MenuItem value="reject">Auto-reject</MenuItem>
        </TextField>
      </Panel>
    </Shell>
  );
}

// ---------------- Agent configuration ----------------
export function AgentConfig() {
  const s = useSection<any>("agent_config");
  const c = s.cfg;
  if (!c) return null;
  const set = (p: object) => s.setCfg({ ...c, ...p });
  return (
    <Shell s={s} title="Agent Configuration" help="Defaults applied to every agent run.">
      <Panel>
        <TextField multiline minRows={4} label="Global instructions" value={c.global_instructions}
          helperText="Appended to every agent's system prompt."
          onChange={(e) => set({ global_instructions: e.target.value })} />
        <Stack direction="row" spacing={2}>
          <NumField label="Default temperature (new agents)" value={c.default_temperature} onChange={(v) => set({ default_temperature: v })} />
          <NumField label="Max context characters" value={c.max_context_chars} onChange={(v) => set({ max_context_chars: v })} />
        </Stack>
        <SwitchRow title="Include approved upstream outputs" help="Feed earlier approved phases into each agent's context."
          checked={c.include_approved_outputs} onChange={(v) => set({ include_approved_outputs: v })} />
        <SwitchRow title="Human approval gate on new agents" checked={c.default_hitl_gate}
          onChange={(v) => set({ default_hitl_gate: v })} />
      </Panel>
    </Shell>
  );
}

// ---------------- Connection profiles ----------------
const CONN_TYPES = ["github", "gitlab", "azure_devops", "jira", "confluence", "slack", "teams", "webhook", "other"];
export function Connections() {
  const s = useSection<any>("connections");
  const [res, setRes] = useState<Record<number, string>>({});
  const c = s.cfg;
  if (!c) return null;
  const upd = (i: number, p: object) => s.setCfg({ ...c, profiles: c.profiles.map((x: any, j: number) => (j === i ? { ...x, ...p } : x)) });
  const test = async (i: number) => {
    const r = await api.post<any>("/settings/connections/test", { base_url: c.profiles[i].base_url });
    setRes({ ...res, [i]: r.ok ? `Reachable (HTTP ${r.status})` : `Failed: ${r.error || "HTTP " + r.status}` });
  };
  return (
    <Shell s={s} title="Connection Profiles" help="Credentials for external systems (source control, trackers, chat)."
      extra={<Button startIcon={<AddIcon />} onClick={() => s.setCfg({ ...c, profiles: [...c.profiles, { name: `connection-${c.profiles.length + 1}`, type: "github", base_url: "", username: "", token: "", notes: "" }] })}>Add connection</Button>}>
      {c.profiles.length === 0 && <Typography color="text.secondary">No connections yet.</Typography>}
      {c.profiles.map((p: any, i: number) => (
        <Panel key={i}>
          <Stack direction="row" spacing={2}>
            <TextField label="Name" value={p.name} onChange={(e) => upd(i, { name: e.target.value })} />
            <TextField select label="Type" value={p.type} onChange={(e) => upd(i, { type: e.target.value })}>
              {CONN_TYPES.map((t) => <MenuItem key={t} value={t}>{t}</MenuItem>)}
            </TextField>
            <IconButton aria-label="remove connection" onClick={() => s.setCfg({ ...c, profiles: c.profiles.filter((_: any, j: number) => j !== i) })}><DeleteIcon /></IconButton>
          </Stack>
          <TextField label="Base URL" value={p.base_url} onChange={(e) => upd(i, { base_url: e.target.value })} />
          <Stack direction="row" spacing={2}>
            <TextField label="Username" value={p.username || ""} onChange={(e) => upd(i, { username: e.target.value })} />
            <TextField label="Token / password" type="password" value={p.token || ""} onChange={(e) => upd(i, { token: e.target.value })}
              placeholder={p.token_set ? "•••••••• (stored, leave blank to keep)" : ""} />
          </Stack>
          <Stack direction="row" spacing={2} alignItems="center">
            <Button size="small" disabled={!p.base_url} onClick={() => test(i)}>Test reachability</Button>
            {res[i] && <Chip size="small" label={res[i]} color={res[i].startsWith("Reach") ? "success" : "error"} />}
          </Stack>
        </Panel>
      ))}
    </Shell>
  );
}

// ---------------- Discovery templates ----------------
export function DiscoveryTemplates() {
  const s = useSection<any>("discovery_templates");
  const c = s.cfg;
  if (!c) return null;
  const upd = (i: number, p: object) => s.setCfg({ ...c, templates: c.templates.map((x: any, j: number) => (j === i ? { ...x, ...p } : x)) });
  return (
    <Shell s={s} title="Discovery Templates" help="Reusable scan profiles for legacy code discovery."
      extra={<Button startIcon={<AddIcon />} onClick={() => s.setCfg({ ...c, templates: [...c.templates, { name: `template-${c.templates.length + 1}`, description: "", include: [], exclude: ["node_modules", ".git"], prompt: "" }] })}>Add template</Button>}>
      {c.templates.length === 0 && <Typography color="text.secondary">No templates yet.</Typography>}
      {c.templates.map((t: any, i: number) => (
        <Panel key={i}>
          <Stack direction="row" spacing={2}>
            <TextField label="Name" value={t.name} onChange={(e) => upd(i, { name: e.target.value })} />
            <TextField label="Description" value={t.description} onChange={(e) => upd(i, { description: e.target.value })} />
            <IconButton aria-label="remove template" onClick={() => s.setCfg({ ...c, templates: c.templates.filter((_: any, j: number) => j !== i) })}><DeleteIcon /></IconButton>
          </Stack>
          <Stack direction="row" spacing={2}>
            <CsvField label="Include patterns" value={t.include} onChange={(v) => upd(i, { include: v })} helperText="e.g. *.java, *.sql" />
            <CsvField label="Exclude patterns" value={t.exclude} onChange={(v) => upd(i, { exclude: v })} />
          </Stack>
          <TextField multiline minRows={3} label="Analysis prompt" value={t.prompt} onChange={(e) => upd(i, { prompt: e.target.value })} />
        </Panel>
      ))}
    </Shell>
  );
}

// ---------------- Partner QA ----------------
export function PartnerQa() {
  const s = useSection<any>("partner_qa");
  const c = s.cfg;
  if (!c) return null;
  const set = (p: object) => s.setCfg({ ...c, ...p });
  return (
    <Shell s={s} title="Partner QA" help="External partner reviewers who must sign off on selected phases.">
      <Panel>
        <SwitchRow title="Enable partner QA" checked={c.enabled} onChange={(v) => set({ enabled: v })} />
        <SwitchRow title="Block approval until signed off" help="The internal approval is refused until a partner signs off."
          checked={c.block_until_signed_off} onChange={(v) => set({ block_until_signed_off: v })} />
        <CsvField label="Reviewers (names or emails, comma separated)" value={c.reviewers} onChange={(v) => set({ reviewers: v })} />
        <TextField select label="Phases requiring partner QA" value={c.phases}
          slotProps={{ select: { multiple: true } }} onChange={(e) => set({ phases: e.target.value })}>
          {PHASES.map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
        </TextField>
        <TextField multiline minRows={3} label="Instructions for reviewers" value={c.instructions} onChange={(e) => set({ instructions: e.target.value })} />
      </Panel>
    </Shell>
  );
}

// ---------------- Security ----------------
export function Security() {
  const s = useSection<any>("security");
  const c = s.cfg;
  if (!c) return null;
  const set = (p: object) => s.setCfg({ ...c, ...p });
  return (
    <Shell s={s} title="Security" help="Data protection applied to documents and prompts before they reach an LLM.">
      <Panel>
        <SwitchRow title="Redact secrets" help="API keys, passwords and tokens are replaced before prompts are sent."
          checked={c.redact_secrets} onChange={(v) => set({ redact_secrets: v })} />
        <SwitchRow title="Redact PII" help="Emails, SSN-like and card-like numbers are masked in prompts."
          checked={c.redact_pii} onChange={(v) => set({ redact_pii: v })} />
        <SwitchRow title="Mask API keys in the UI" checked={c.mask_api_keys} onChange={(v) => set({ mask_api_keys: v })} />
        <SwitchRow title="Require approval for deployment" checked={c.require_approval_for_deploy}
          onChange={(v) => set({ require_approval_for_deploy: v })} />
        <NumField label="Max upload size (MB)" value={c.max_upload_mb} onChange={(v) => set({ max_upload_mb: v })} />
        <CsvField label="Allowed upload extensions (blank = any)" value={c.allowed_extensions} onChange={(v) => set({ allowed_extensions: v })}
          helperText="e.g. pdf, docx, txt" />
      </Panel>
    </Shell>
  );
}

// ---------------- Server & IDE setup ----------------
export function ServerIde() {
  const s = useSection<any>("server_ide");
  const c = s.cfg;
  if (!c) return null;
  const set = (p: object) => s.setCfg({ ...c, ...p });
  return (
    <Shell s={s} title="Server & IDE Setup" help="Endpoints and installer for the VS Code plugin that runs the 8 phases in your IDE.">
      <Panel>
        <TextField label="Backend URL" value={c.backend_url} onChange={(e) => set({ backend_url: e.target.value })}
          helperText="Set the same value in the plugin setting aidlc.backendUrl" />
        <TextField label="Web URL" value={c.web_url} onChange={(e) => set({ web_url: e.target.value })} />
        <TextField label="Ollama URL" value={c.ollama_url} onChange={(e) => set({ ollama_url: e.target.value })} />
        <TextField select label="Default build target for new projects" value={c.default_build_target}
          onChange={(e) => set({ default_build_target: e.target.value })}>
          {BUILD_TARGETS.map((t) => <MenuItem key={t.value} value={t.value}>{t.label}</MenuItem>)}
        </TextField>
        <NumField label="Sync interval (seconds)" value={c.sync_interval_seconds} onChange={(v) => set({ sync_interval_seconds: v })} />
      </Panel>
      <Panel>
        <Typography fontWeight={600}>VS Code plugin installer</Typography>
        <Button variant="outlined" href="/api/ide/plugin" sx={{ alignSelf: "flex-start" }}>Download .vsix</Button>
        <Typography variant="body2" component="pre" sx={{ m: 0, whiteSpace: "pre-wrap" }}>
          {`code --install-extension aidlc-platform-0.1.0.vsix --force\nThen reload VS Code and set aidlc.backendUrl to ${c.backend_url}`}
        </Typography>
      </Panel>
    </Shell>
  );
}

// ---------------- Standards library ----------------
export function Standards() {
  const s = useSection<any>("standards");
  const c = s.cfg;
  if (!c) return null;
  const upd = (i: number, p: object) => s.setCfg({ ...c, standards: c.standards.map((x: any, j: number) => (j === i ? { ...x, ...p } : x)) });
  return (
    <Shell s={s} title="Standards Library" help="Coding, architecture and security standards injected into agent prompts for the selected phases."
      extra={<Button startIcon={<AddIcon />} onClick={() => s.setCfg({ ...c, standards: [...c.standards, { name: `standard-${c.standards.length + 1}`, category: "coding", content: "", phases: [], enabled: true }] })}>Add standard</Button>}>
      {c.standards.length === 0 && <Typography color="text.secondary">No standards yet.</Typography>}
      {c.standards.map((t: any, i: number) => (
        <Panel key={i}>
          <Stack direction="row" spacing={2} alignItems="center">
            <TextField label="Name" value={t.name} onChange={(e) => upd(i, { name: e.target.value })} />
            <TextField label="Category" value={t.category} onChange={(e) => upd(i, { category: e.target.value })} />
            <TextField select label="Phases (blank = all)" value={t.phases} slotProps={{ select: { multiple: true } }}
              onChange={(e) => upd(i, { phases: e.target.value })}>
              {PHASES.map(([k, l]) => <MenuItem key={k} value={k}>{l}</MenuItem>)}
            </TextField>
            <IconButton aria-label="remove standard" onClick={() => s.setCfg({ ...c, standards: c.standards.filter((_: any, j: number) => j !== i) })}><DeleteIcon /></IconButton>
          </Stack>
          <TextField multiline minRows={4} label="Standard (Markdown)" value={t.content} onChange={(e) => upd(i, { content: e.target.value })} />
          <SwitchRow title="Enabled" checked={t.enabled !== false} onChange={(v) => upd(i, { enabled: v })} />
        </Panel>
      ))}
    </Shell>
  );
}

// ---------------- Factory reset ----------------
export function FactoryReset() {
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState("settings");
  const [confirm, setConfirm] = useState("");
  const [msg, setMsg] = useState<{ sev: "success" | "error"; text: string } | null>(null);
  const go = async () => {
    try {
      await api.post("/settings/factory-reset", { scope, confirm });
      setOpen(false); setConfirm("");
      setMsg({ sev: "success", text: "Factory reset complete" });
    } catch (e) { setMsg({ sev: "error", text: (e as Error).message }); }
  };
  return (
    <Stack spacing={2} sx={{ maxWidth: 900 }}>
      <SectionHeader title="Factory Reset" help="Restore default settings and the 13 standard agents and their skills." />
      <Banner msg={msg} onClose={() => setMsg(null)} />
      <Panel>
        <TextField select label="What to reset" value={scope} onChange={(e) => setScope(e.target.value)}>
          <MenuItem value="settings">Settings only (keeps projects)</MenuItem>
          <MenuItem value="everything">Everything (projects, documents, agents, settings)</MenuItem>
        </TextField>
        <Button color="error" variant="contained" sx={{ alignSelf: "flex-start" }} onClick={() => setOpen(true)}>Factory reset</Button>
      </Panel>
      <Dialog open={open} onClose={() => setOpen(false)}>
        <DialogTitle>Confirm factory reset</DialogTitle>
        <DialogContent>
          <Typography sx={{ mb: 2 }}>This cannot be undone. Type RESET to continue.</Typography>
          <TextField autoFocus value={confirm} onChange={(e) => setConfirm(e.target.value)} />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setOpen(false)}>Cancel</Button>
          <Button color="error" disabled={confirm !== "RESET"} onClick={go}>Reset</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  );
}
