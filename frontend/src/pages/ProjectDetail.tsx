import CheckIcon from "@mui/icons-material/Check";
import CloseIcon from "@mui/icons-material/Close";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import SearchIcon from "@mui/icons-material/Search";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Stack from "@mui/material/Stack";
import Step from "@mui/material/Step";
import StepButton from "@mui/material/StepButton";
import Stepper from "@mui/material/Stepper";
import Tab from "@mui/material/Tab";
import Tabs from "@mui/material/Tabs";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ForceGraph2D from "react-force-graph-2d";
import ReactMarkdown from "react-markdown";
import { useParams } from "react-router-dom";
import { api, Artifact, BUILD_TARGETS, Doc, IDE_LINK, PhaseInfo, Project, Run, uploadDocs } from "../api";
import { modeColor } from "./Projects";

const statusColor: Record<string, "default" | "warning" | "success" | "error" | "info"> = {
  pending: "default", running: "info", awaiting_approval: "warning", approved: "success", rejected: "error", failed: "error",
};
const kindColor: Record<string, string> = {
  File: "#64748b", Class: "#4f46e5", Function: "#0ea5e9", Table: "#16a34a", Module: "#a3a3a3", BusinessRule: "#f59e0b",
};

function Md({ text }: { text: string }) {
  return <Box sx={{ "& table": { borderCollapse: "collapse" }, "& td, & th": { border: 1, borderColor: "divider", px: 1, py: 0.5 }, "& pre": { overflow: "auto" } }}>
    <ReactMarkdown>{text}</ReactMarkdown></Box>;
}

function Discovery({ project }: { project: Project }) {
  const [tab, setTab] = useState(0);
  const [arts, setArts] = useState<Artifact[]>([]);
  const [graph, setGraph] = useState<{ nodes: any[]; links: any[] }>({ nodes: [], links: [] });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ sev: "success" | "error"; text: string } | null>(null);
  const load = useCallback(async () => {
    setArts(await api.get<Artifact[]>(`/projects/${project.id}/artifacts`));
    setGraph(await api.get(`/projects/${project.id}/graph`));
  }, [project.id]);
  useEffect(() => { load(); }, [load]);
  const scan = async () => {
    setBusy(true); setMsg(null);
    try {
      const r: any = await api.post(`/projects/${project.id}/discovery/scan`);
      setMsg({ sev: "success", text: `Scanned ${r.stats.files_scanned} files, ${r.stats.edges} relationships.` });
      await load();
    } catch (e) { setMsg({ sev: "error", text: (e as Error).message }); }
    setBusy(false);
  };
  const tabs = ["brd", "tech_requirements", "data_dictionary"];
  const labels: Record<string, string> = { brd: "Business Requirements", tech_requirements: "Technical Requirements", data_dictionary: "Data Dictionary" };
  const counts = useMemo(() => graph.nodes.reduce((a: Record<string, number>, n) => ({ ...a, [n.kind]: (a[n.kind] || 0) + 1 }), {}), [graph]);
  return (
    <>
      <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 2 }}>
        <Button variant="contained" startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <SearchIcon />}
          disabled={busy} onClick={scan}>Scan legacy code</Button>
        <Typography color="text.secondary" variant="body2">{project.source_path || "No source path set"}</Typography>
      </Stack>
      {msg && <Alert severity={msg.sev} sx={{ mb: 2 }}>{msg.text}</Alert>}
      <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2 }}>
        <Tab label="Knowledge Graph" />
        {tabs.map((t) => <Tab key={t} label={labels[t]} />)}
      </Tabs>
      {tab === 0 ? (
        <Card><CardContent>
          <Stack direction="row" spacing={1} sx={{ mb: 1, flexWrap: "wrap" }}>
            {Object.entries(counts).map(([k, v]) => (
              <Chip key={k} size="small" label={`${k}: ${v}`} sx={{ bgcolor: kindColor[k], color: "#fff" }} />
            ))}
          </Stack>
          {graph.nodes.length === 0 ? <Alert severity="info">Run a scan to build the graph.</Alert> :
            <Box sx={{ height: 520, border: 1, borderColor: "divider", borderRadius: 2, overflow: "hidden" }}>
              <ForceGraph2D graphData={graph} height={520} nodeLabel={(n: any) => `${n.kind}: ${n.name}`}
                nodeColor={(n: any) => kindColor[n.kind] || "#999"} linkDirectionalArrowLength={3}
                linkLabel={(l: any) => l.kind} nodeRelSize={5} />
            </Box>}
        </CardContent></Card>
      ) : (
        <Card><CardContent>
          {(() => { const a = arts.find((x) => x.kind === tabs[tab - 1]);
            return a ? <Md text={a.content} /> : <Alert severity="info">Not generated yet. Run a scan.</Alert>; })()}
        </CardContent></Card>
      )}
    </>
  );
}

function Documents({ project }: { project: Project }) {
  const [docs, setDocs] = useState<Doc[]>([]);
  const [err, setErr] = useState("");
  const picker = useRef<HTMLInputElement>(null);
  const load = useCallback(() => api.get<Doc[]>(`/projects/${project.id}/documents`).then(setDocs), [project.id]);
  useEffect(() => { load(); }, [load, project.updated_at]);
  const add = async (files: File[]) => {
    setErr("");
    try { await uploadDocs(project.id, files); await load(); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <Card sx={{ mb: 2 }}><CardContent>
      <Stack direction="row" justifyContent="space-between" alignItems="center">
        <Typography variant="h6">Business requirement documents</Typography>
        <>
          <input ref={picker} type="file" multiple hidden
            onChange={(e) => { add(Array.from(e.target.files ?? [])); e.target.value = ""; }} />
          <Button size="small" startIcon={<UploadFileIcon />} onClick={() => picker.current?.click()}>Upload</Button>
        </>
      </Stack>
      {err && <Alert severity="error" sx={{ mt: 1 }}>{err}</Alert>}
      {docs.length === 0 ? <Typography variant="body2" color="text.secondary">No documents uploaded.</Typography> :
        <Stack direction="row" spacing={1} sx={{ mt: 1, flexWrap: "wrap", rowGap: 1 }}>
          {docs.map((d) => (
            <Chip key={d.id} label={`${d.filename} (${Math.max(1, Math.round(d.size / 1024))} KB)`}
              title={d.preview} onDelete={async () => { await api.del(`/projects/${project.id}/documents/${d.id}`); load(); }} />
          ))}
        </Stack>}
      <Typography variant="caption" color="text.secondary">Agents read these when a phase runs; re-run a phase after changing them.</Typography>
    </CardContent></Card>
  );
}

function Pipeline({ project, reload }: { project: Project; reload: () => void }) {
  const phases = project.pipeline || [];
  const [sel, setSel] = useState(0);
  const [runs, setRuns] = useState<Run[]>([]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [err, setErr] = useState("");
  const loadRuns = useCallback(() => api.get<Run[]>(`/projects/${project.id}/runs`).then(setRuns), [project.id]);
  useEffect(() => { loadRuns(); }, [loadRuns, project.pipeline]);
  const cur: PhaseInfo | undefined = phases[sel];
  const run = runs.find((r) => r.phase === cur?.phase);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr("");
    try { await fn(); setFeedback(""); await loadRuns(); reload(); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  if (!cur) return null;
  return (
    <>
      <Documents project={project} />
      <Card sx={{ mb: 2 }}><CardContent sx={{ overflowX: "auto" }}>
        <Stepper nonLinear activeStep={sel} alternativeLabel sx={{ minWidth: 900 }}>
          {phases.map((p, i) => (
            <Step key={p.phase} completed={p.status === "approved"}>
              <StepButton onClick={() => setSel(i)} optional={<Stack direction="row" spacing={0.5} justifyContent="center">
                <Chip size="small" label={p.status.replace("_", " ")} color={statusColor[p.status]} />
                <Chip size="small" variant="outlined" label={p.where.toUpperCase()} />
              </Stack>}>
                {p.name}
              </StepButton>
            </Step>
          ))}
        </Stepper>
      </CardContent></Card>
      <Card><CardContent>
        <Typography variant="h6">{cur.name}</Typography>
        <Typography color="text.secondary" sx={{ mb: 2 }}>{cur.description}</Typography>
        {err && <Alert severity="error" sx={{ mb: 2 }}>{err}</Alert>}
        {cur.where !== "web" && (
          <Alert severity="info" sx={{ mb: 2 }}
            action={<Button color="inherit" size="small" href={IDE_LINK(project.id)}>Open in VS Code</Button>}>
            This phase is built in your IDE ({project.build_target === "ide" ? "IDE-only project" : "plan in web, build in IDE"}).
            Run it from the AIDLC plugin; progress and outputs sync back here automatically. You can still approve or reject here.
          </Alert>
        )}
        <Stack direction="row" spacing={1} sx={{ mb: 2 }}>
          <Button variant="contained" disabled={busy || cur.where !== "web"}
            startIcon={busy ? <CircularProgress size={16} color="inherit" /> : <PlayArrowIcon />}
            onClick={() => act(() => api.post(`/projects/${project.id}/phases/${cur.phase}/run`, { feedback, client: "web" }))}>
            {run ? "Re-run phase" : "Run phase"}
          </Button>
          {run?.status === "awaiting_approval" && <>
            <Button color="success" variant="outlined" startIcon={<CheckIcon />} disabled={busy}
              onClick={() => act(() => api.post(`/runs/${run.id}/decision`, { approve: true, feedback }))}>Approve</Button>
            <Button color="error" variant="outlined" startIcon={<CloseIcon />} disabled={busy}
              onClick={() => act(() => api.post(`/runs/${run.id}/decision`, { approve: false, feedback }))}>Reject</Button>
          </>}
        </Stack>
        <TextField label="Feedback for the agent (used on re-run)" value={feedback} multiline minRows={2}
          onChange={(e) => setFeedback(e.target.value)} sx={{ mb: 2 }} />
        {run ? <>
          <Stack direction="row" spacing={1} sx={{ mb: 1 }}>
            <Chip size="small" label={run.status.replace("_", " ")} color={statusColor[run.status]} />
            <Chip size="small" variant="outlined" label={`agent: ${run.agent_key}`} />
            <Chip size="small" variant="outlined" label={`model: ${run.model_used}`} />
            {run.meta?.benchmark?.score != null && (
              <Chip size="small" color={run.meta.benchmark.passed ? "success" : "warning"}
                label={`benchmark ${run.meta.benchmark.score}/${run.meta.benchmark.target} (${run.meta.benchmark.attempts} repairs)`} />
            )}
            {run.meta?.partner_qa && (
              <Chip size="small" color={run.meta.partner_qa.signed_off ? "success" : "warning"}
                label={run.meta.partner_qa.signed_off ? `partner QA: ${run.meta.partner_qa.by}` : "partner QA pending"} />
            )}
          </Stack>
          {run.meta?.validation?.length > 0 && (
            <Alert severity="warning" sx={{ mb: 1 }}>Validation: {run.meta.validation.join("; ")}</Alert>
          )}
          {run.meta?.human_review && <Alert severity="warning" sx={{ mb: 1 }}>{run.meta.human_review}</Alert>}
          {run.meta?.partner_qa && !run.meta.partner_qa.signed_off && (
            <Button size="small" sx={{ mb: 1 }} onClick={async () => {
              const who = window.prompt("Partner reviewer name");
              if (who) { await api.post(`/runs/${run.id}/partner-signoff`, { reviewer: who }); reload(); }
            }}>Record partner QA sign-off</Button>
          )}
          <Md text={run.output} />
        </> : <Alert severity="info">Not run yet. Previous phase must be approved first.</Alert>}
      </CardContent></Card>
    </>
  );
}

export default function ProjectDetail() {
  const { id } = useParams();
  const [p, setP] = useState<Project | null>(null);
  const [tab, setTab] = useState(0);
  const rev = useRef("");
  const load = useCallback(() => api.get<Project>(`/projects/${id}`).then(setP), [id]);
  useEffect(() => { load(); }, [load]);
  // Live sync: pick up changes made from the IDE plugin (runs, approvals, documents).
  useEffect(() => {
    const t = setInterval(async () => {
      try {
        const s = await api.get<{ revision: string }>(`/projects/${id}/sync?since=${encodeURIComponent(rev.current)}`);
        const first = !rev.current;
        if (s.revision !== rev.current) { rev.current = s.revision; if (!first) load(); }
      } catch { /* backend temporarily unreachable */ }
    }, 4000);
    return () => clearInterval(t);
  }, [id, load]);
  if (!p) return <CircularProgress />;
  const showDisc = p.mode !== "greenfield";
  const target = BUILD_TARGETS.find((t) => t.value === p.build_target);
  return (
    <>
      <Stack direction="row" spacing={2} alignItems="center" sx={{ mb: 1 }}>
        <Typography variant="h4">{p.name}</Typography>
        <Chip label={p.mode} color={modeColor[p.mode]} />
        {p.mode !== "discovery" && target && <Chip variant="outlined" label={target.short} />}
        {p.mode !== "discovery" && p.build_target !== "web" &&
          <Button size="small" href={IDE_LINK(p.id)}>Open in VS Code</Button>}
      </Stack>
      <Typography color="text.secondary" sx={{ mb: 2 }}>{p.description}</Typography>
      {p.mode === "brownfield" ? (
        <>
          <Tabs value={tab} onChange={(_, v) => setTab(v)} sx={{ mb: 2 }}>
            <Tab label="SDLC pipeline" /><Tab label="Discovery" />
          </Tabs>
          {tab === 0 ? <Pipeline project={p} reload={load} /> : <Discovery project={p} />}
        </>
      ) : showDisc ? <Discovery project={p} /> : <Pipeline project={p} reload={load} />}
    </>
  );
}
