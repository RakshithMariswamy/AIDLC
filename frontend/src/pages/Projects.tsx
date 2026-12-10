import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import UploadFileIcon from "@mui/icons-material/UploadFile";
import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardActionArea from "@mui/material/CardActionArea";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import FormControl from "@mui/material/FormControl";
import FormControlLabel from "@mui/material/FormControlLabel";
import FormLabel from "@mui/material/FormLabel";
import Radio from "@mui/material/Radio";
import RadioGroup from "@mui/material/RadioGroup";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Grid from "@mui/material/Grid2";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api, BUILD_TARGETS, Project, uploadDocs } from "../api";

export const modeColor: Record<string, "info" | "success" | "warning"> = {
  discovery: "info", greenfield: "success", brownfield: "warning",
};

export default function Projects() {
  const [items, setItems] = useState<Project[]>([]);
  const [params, setParams] = useSearchParams();
  const [form, setForm] = useState({ name: "", description: "", mode: "greenfield", source_path: "", build_target: "hybrid" });
  const [err, setErr] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const nav = useNavigate();
  const open = params.has("new");
  const load = () => api.get<Project[]>("/projects").then(setItems).catch((e) => setErr("Cannot reach backend: " + e.message));
  useEffect(() => { load(); }, []);
  useEffect(() => {
    const m = params.get("new");
    if (m) setForm((f) => ({ ...f, mode: m }));
  }, [params]);

  const greenfield = form.mode === "greenfield";
  const canCreate = !!form.name && !busy && (!greenfield || files.length > 0 || !!form.description.trim());
  const create = async () => {
    setBusy(true); setErr("");
    try {
      const p = await api.post<Project>("/projects", { ...form, origin: "web" });
      let started = false;
      if (greenfield) {
        try {
          await uploadDocs(p.id, files);
          // the business requirement agent kicks off the pipeline when the first phase runs in the web
          if (form.build_target !== "ide") await api.post(`/projects/${p.id}/phases/intake/run`, { client: "web" });
        } catch (e) {
          setErr(`Project created, but: ${(e as Error).message}`);
        }
      }
      setParams({}); setFiles([]);
      nav(`/projects/${p.id}`);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };

  return (
    <>
      <Stack direction="row" justifyContent="space-between" sx={{ mb: 3 }}>
        <Typography variant="h4">Projects</Typography>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setParams({ new: "greenfield" })}>
          New project
        </Button>
      </Stack>
      {err && !open && <Alert severity="error" sx={{ mb: 2 }} onClose={() => setErr("")}>{err}</Alert>}
      {items.length === 0 && <Alert severity="info">No projects yet. Create one to get started.</Alert>}
      <Grid container spacing={2}>
        {items.map((p) => (
          <Grid key={p.id} size={{ xs: 12, md: 6, lg: 4 }}>
            <Card><CardActionArea component={Link} to={`/projects/${p.id}`}><CardContent>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Typography variant="h6">{p.name}</Typography>
                <Chip size="small" label={p.mode} color={modeColor[p.mode]} />
              </Stack>
              {p.mode !== "discovery" && (
                <Chip size="small" variant="outlined" sx={{ mt: 1 }}
                  label={BUILD_TARGETS.find((t) => t.value === p.build_target)?.short ?? p.build_target} />
              )}
              <Typography color="text.secondary" sx={{ mt: 1 }} noWrap>{p.description || "No description"}</Typography>
            </CardContent></CardActionArea>
              <Box sx={{ px: 1, pb: 1, textAlign: "right" }}>
                <IconButton size="small" aria-label="delete"
                  onClick={async () => { await api.del(`/projects/${p.id}`); load(); }}>
                  <DeleteIcon fontSize="small" />
                </IconButton>
              </Box>
            </Card>
          </Grid>
        ))}
      </Grid>
      <Dialog open={open} onClose={() => setParams({})} fullWidth maxWidth="sm">
        <DialogTitle>New project</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            {err && <Alert severity="error">{err}</Alert>}
            <TextField select label="Pillar" value={form.mode} onChange={(e) => setForm({ ...form, mode: e.target.value })}>
              <MenuItem value="discovery">Discovery (analyze legacy code)</MenuItem>
              <MenuItem value="greenfield">Greenfield (new application)</MenuItem>
              <MenuItem value="brownfield">Brownfield (modify existing system)</MenuItem>
            </TextField>
            <TextField label="Name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            {form.mode !== "discovery" && (
              <FormControl>
                <FormLabel>Where should this project be built?</FormLabel>
                <RadioGroup value={form.build_target} onChange={(e) => setForm({ ...form, build_target: e.target.value })}>
                  {BUILD_TARGETS.map((t) => (
                    <FormControlLabel key={t.value} value={t.value} control={<Radio />}
                      label={<><b>{t.label}</b><Typography variant="caption" display="block" color="text.secondary">{t.help}</Typography></>} />
                  ))}
                </RadioGroup>
              </FormControl>
            )}
            {greenfield && (
              <Box sx={{ border: 1, borderColor: "divider", borderRadius: 1, p: 2 }}>
                <Typography variant="subtitle2">Business requirement documents</Typography>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                  Upload any format (docx, pdf, txt, md, csv, xlsx, pptx, html...). The agents will read them and
                  the pipeline starts with the Intake agent.
                </Typography>
                <input ref={picker} type="file" multiple hidden
                  onChange={(e) => { setFiles((cur) => [...cur, ...Array.from(e.target.files ?? [])]); e.target.value = ""; }} />
                <Button size="small" startIcon={<UploadFileIcon />} onClick={() => picker.current?.click()}>Choose files</Button>
                <Stack direction="row" spacing={1} sx={{ mt: 1, flexWrap: "wrap", rowGap: 1 }}>
                  {files.map((f, i) => (
                    <Chip key={i} size="small" label={f.name} onDelete={() => setFiles(files.filter((_, j) => j !== i))} />
                  ))}
                </Stack>
              </Box>
            )}
            <TextField label={greenfield ? "Additional notes (optional if documents are attached)" : "Description"}
              multiline minRows={3} value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })} />
            {!greenfield && (
              <TextField label="Source code path (server-side)" value={form.source_path}
                helperText="Absolute path to the legacy repository"
                onChange={(e) => setForm({ ...form, source_path: e.target.value })} />
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setParams({})}>Cancel</Button>
          <Button variant="contained" disabled={!canCreate} onClick={create}>{busy ? "Creating..." : "Create"}</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
