import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import EditIcon from "@mui/icons-material/Edit";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Chip from "@mui/material/Chip";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Grid from "@mui/material/Grid2";
import IconButton from "@mui/material/IconButton";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useEffect, useState } from "react";
import { api, Skill } from "../api";

const blank = { key: "", name: "", description: "", category: "general", prompt_template: "", tools: [] as string[] };

export default function Skills() {
  const [items, setItems] = useState<Skill[]>([]);
  const [edit, setEdit] = useState<(typeof blank & { id?: number }) | null>(null);
  const load = () => api.get<Skill[]>("/skills").then(setItems);
  useEffect(() => { load(); }, []);
  const save = async () => {
    if (!edit) return;
    edit.id ? await api.put(`/skills/${edit.id}`, edit) : await api.post("/skills", edit);
    setEdit(null); load();
  };
  return (
    <>
      <Stack direction="row" justifyContent="space-between" sx={{ mb: 3 }}>
        <Typography variant="h4">Skill library</Typography>
        <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEdit({ ...blank })}>New skill</Button>
      </Stack>
      <Grid container spacing={2}>
        {items.map((s) => (
          <Grid key={s.id} size={{ xs: 12, md: 6, lg: 4 }}>
            <Card sx={{ height: "100%" }}><CardContent>
              <Stack direction="row" justifyContent="space-between">
                <Typography variant="h6">{s.name}</Typography>
                <Chip size="small" label={s.category} />
              </Stack>
              <Typography variant="caption" color="text.secondary">{s.key}</Typography>
              <Typography sx={{ my: 1 }}>{s.description}</Typography>
              <Stack direction="row" justifyContent="flex-end">
                <IconButton onClick={() => setEdit(s)}><EditIcon fontSize="small" /></IconButton>
                <IconButton onClick={async () => { await api.del(`/skills/${s.id}`); load(); }}><DeleteIcon fontSize="small" /></IconButton>
              </Stack>
            </CardContent></Card>
          </Grid>
        ))}
      </Grid>
      <Dialog open={!!edit} onClose={() => setEdit(null)} fullWidth maxWidth="sm">
        <DialogTitle>{edit?.id ? "Edit skill" : "New skill"}</DialogTitle>
        {edit && <DialogContent><Stack spacing={2} sx={{ mt: 1 }}>
          <TextField label="Key" value={edit.key} disabled={!!edit.id} onChange={(e) => setEdit({ ...edit, key: e.target.value })} />
          <TextField label="Name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
          <TextField label="Category" value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })} />
          <TextField label="Description" value={edit.description} onChange={(e) => setEdit({ ...edit, description: e.target.value })} />
          <TextField label="Prompt template" multiline minRows={4} value={edit.prompt_template}
            onChange={(e) => setEdit({ ...edit, prompt_template: e.target.value })} />
        </Stack></DialogContent>}
        <DialogActions>
          <Button onClick={() => setEdit(null)}>Cancel</Button>
          <Button variant="contained" disabled={!edit?.key || !edit?.name} onClick={save}>Save</Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
