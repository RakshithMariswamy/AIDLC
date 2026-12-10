import AddIcon from "@mui/icons-material/Add";
import DownloadIcon from "@mui/icons-material/Download";
import EditIcon from "@mui/icons-material/Edit";
import UploadIcon from "@mui/icons-material/Upload";
import Alert from "@mui/material/Alert";
import Autocomplete from "@mui/material/Autocomplete";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import FormControlLabel from "@mui/material/FormControlLabel";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useEffect, useRef, useState } from "react";
import { Agent, api, LlmProfile, LlmSettings, Skill } from "../api";

const PHASES = ["discovery", "orchestration", "intake", "requirements", "architecture", "planning", "development", "review_security", "qa", "devops"];
const blank: Omit<Agent, "id" | "version"> = {
  key: "", name: "", phase: "intake", role: "", system_prompt: "", model: "", temperature: 0.2,
  skills: [], hitl_gate: true, enabled: true,
};

export default function Agents() {
  const [agents, setAgents] = useState<Agent[]>([]);
  const [skills, setSkills] = useState<Skill[]>([]);
  const [profiles, setProfiles] = useState<LlmProfile[]>([]);
  const [edit, setEdit] = useState<(Omit<Agent, "id" | "version"> & { id?: number }) | null>(null);
  const [msg, setMsg] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const load = () => {
    api.get<Agent[]>("/agents").then(setAgents).catch((e) => setMsg("Failed to load agents: " + e.message));
    api.get<Skill[]>("/skills").then(setSkills);
    api.get<LlmSettings>("/settings/llm").then((s) => setProfiles(s.profiles));
  };
  useEffect(load, []);

  const save = async () => {
    if (!edit) return;
    try {
      edit.id ? await api.put(`/agents/${edit.id}`, edit) : await api.post("/agents", edit);
      setEdit(null); load();
    } catch (e) { setMsg((e as Error).message); }
  };
  const exportPack = async () => {
    const pack = await api.get("/export");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(pack, null, 2)], { type: "application/json" }));
    a.download = "aidlc-agent-pack.json"; a.click();
  };
  const importPack = async (f?: File) => {
    if (!f) return;
    try {
      const r: any = await api.post("/import", JSON.parse(await f.text()));
      setMsg(`Imported ${r.agents} agents and ${r.skills} skills`); load();
    } catch (e) { setMsg("Import failed: " + (e as Error).message); }
  };

  return (
    <>
      <Stack direction="row" justifyContent="space-between" sx={{ mb: 3 }}>
        <Typography variant="h4">Agents</Typography>
        <Stack direction="row" spacing={1}>
          <input ref={file} type="file" accept=".json" hidden onChange={(e) => importPack(e.target.files?.[0])} />
          <Button startIcon={<UploadIcon />} onClick={() => file.current?.click()}>Import pack</Button>
          <Button startIcon={<DownloadIcon />} onClick={exportPack}>Export pack</Button>
          <Button variant="contained" startIcon={<AddIcon />} onClick={async () => {
            const d = await api.get<{ default_temperature: number; default_hitl_gate: boolean }>("/settings/section/agent_config").catch(() => null);
            setEdit({ ...blank, ...(d ? { temperature: d.default_temperature, hitl_gate: d.default_hitl_gate } : {}) });
          }}>New agent</Button>
        </Stack>
      </Stack>
      {msg && <Alert sx={{ mb: 2 }} onClose={() => setMsg("")}>{msg}</Alert>}
      <Card><Table>
        <TableHead><TableRow>
          <TableCell>Agent</TableCell><TableCell>Phase</TableCell><TableCell>Skills</TableCell>
          <TableCell>Model</TableCell><TableCell>Gate</TableCell><TableCell>Status</TableCell><TableCell />
        </TableRow></TableHead>
        <TableBody>
          {agents.map((a) => (
            <TableRow key={a.id} hover>
              <TableCell><b>{a.name}</b><br /><Typography variant="caption" color="text.secondary">{a.key} · v{a.version}</Typography></TableCell>
              <TableCell><Chip size="small" label={a.phase} /></TableCell>
              <TableCell>{a.skills.map((s) => <Chip key={s} size="small" variant="outlined" label={s} sx={{ mr: 0.5, mb: 0.5 }} />)}</TableCell>
              <TableCell>{a.model || "default"}</TableCell>
              <TableCell>{a.hitl_gate ? "Human approval" : "Auto"}</TableCell>
              <TableCell><Chip size="small" color={a.enabled ? "success" : "default"} label={a.enabled ? "enabled" : "disabled"} /></TableCell>
              <TableCell><IconButton onClick={() => setEdit(a)}><EditIcon /></IconButton></TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table></Card>
      <Dialog open={!!edit} onClose={() => setEdit(null)} fullWidth maxWidth="md">
        <DialogTitle>{edit?.id ? "Edit agent" : "New agent"}</DialogTitle>
        {edit && <DialogContent><Stack spacing={2} sx={{ mt: 1 }}>
          <Stack direction="row" spacing={2}>
            <TextField label="Key" value={edit.key} disabled={!!edit.id} onChange={(e) => setEdit({ ...edit, key: e.target.value })} />
            <TextField label="Name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          </Stack>
          <Stack direction="row" spacing={2}>
            <TextField select label="Phase" value={edit.phase} onChange={(e) => setEdit({ ...edit, phase: e.target.value })}>
              {PHASES.map((p) => <MenuItem key={p} value={p}>{p}</MenuItem>)}
            </TextField>
            <TextField label="Role" value={edit.role} onChange={(e) => setEdit({ ...edit, role: e.target.value })} />
          </Stack>
          <Stack direction="row" spacing={2}>
            <TextField select label="LLM profile" value={edit.model} sx={{ minWidth: 240 }}
              onChange={(e) => setEdit({ ...edit, model: e.target.value })}>
              <MenuItem value="">Platform default</MenuItem>
              {profiles.map((p) => <MenuItem key={p.name} value={p.name}>{p.name} ({p.model})</MenuItem>)}
              {edit.model && !profiles.some((p) => p.name === edit.model) &&
                <MenuItem value={edit.model}>{edit.model}</MenuItem>}
            </TextField>
            <TextField label="Temperature" type="number" value={edit.temperature} inputProps={{ step: 0.1, min: 0, max: 2 }}
              onChange={(e) => setEdit({ ...edit, temperature: parseFloat(e.target.value) || 0 })} />
          </Stack>
          <Autocomplete multiple options={skills.map((s) => s.key)} value={edit.skills}
            onChange={(_, v) => setEdit({ ...edit, skills: v })}
            renderInput={(p) => <TextField {...p} label="Skills" />} />
          <TextField label="System prompt" multiline minRows={4} value={edit.system_prompt}
            onChange={(e) => setEdit({ ...edit, system_prompt: e.target.value })} />
          <Stack direction="row">
            <FormControlLabel control={<Switch checked={edit.hitl_gate} onChange={(_, v) => setEdit({ ...edit, hitl_gate: v })} />} label="Require human approval" />
            <FormControlLabel control={<Switch checked={edit.enabled} onChange={(_, v) => setEdit({ ...edit, enabled: v })} />} label="Enabled" />
          </Stack>
        </Stack></DialogContent>}
        <DialogActions>
          <Button onClick={() => setEdit(null)}>Cancel</Button>
          <Button variant="contained" disabled={!edit?.key || !edit?.name} onClick={save}>Save</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
