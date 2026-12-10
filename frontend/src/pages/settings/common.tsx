import Alert from "@mui/material/Alert";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { ReactNode, useCallback, useEffect, useState } from "react";
import { api } from "../../api";

export type Msg = { sev: "success" | "error"; text: string } | null;

export function useSection<T extends object>(name: string) {
  const [cfg, setCfg] = useState<T | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const load = useCallback(() => api.get<T>(`/settings/section/${name}`).then(setCfg)
    .catch((e) => setMsg({ sev: "error", text: (e as Error).message })), [name]);
  useEffect(() => { setCfg(null); load(); }, [load]);
  const save = async () => {
    try {
      setCfg(await api.put<T>(`/settings/section/${name}`, cfg));
      setMsg({ sev: "success", text: "Settings saved" });
    } catch (e) { setMsg({ sev: "error", text: (e as Error).message }); }
  };
  return { cfg, setCfg, msg, setMsg, save, load };
}

export function Banner({ msg, onClose }: { msg: Msg; onClose: () => void }) {
  return msg ? <Alert severity={msg.sev} onClose={onClose}>{msg.text}</Alert> : null;
}

export function SectionHeader({ title, help }: { title: string; help: string }) {
  return (
    <Box sx={{ mb: 2 }}>
      <Typography variant="h6">{title}</Typography>
      <Typography variant="body2" color="text.secondary">{help}</Typography>
    </Box>
  );
}

export function SwitchRow({ title, help, checked, onChange }:
  { title: string; help?: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={2}>
      <Box>
        <Typography fontWeight={600}>{title}</Typography>
        {help && <Typography variant="caption" color="text.secondary">{help}</Typography>}
      </Box>
      <Switch checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </Stack>
  );
}

export const Panel = ({ children }: { children: ReactNode }) => (
  <Card><CardContent><Stack spacing={2}>{children}</Stack></CardContent></Card>
);

export function NumField({ label, value, onChange, ...rest }:
  { label: string; value: number | string; onChange: (v: number) => void; helperText?: string }) {
  return (
    <TextField label={label.toUpperCase()} type="number" value={value} {...rest}
      slotProps={{ inputLabel: { shrink: true, sx: { letterSpacing: 1, fontSize: 12 } } }}
      onChange={(e) => onChange(Number(e.target.value))} />
  );
}

// Comma-separated editor for string lists.
export function CsvField({ label, value, onChange, helperText }:
  { label: string; value: string[]; onChange: (v: string[]) => void; helperText?: string }) {
  const [text, setText] = useState(value.join(", "));
  return (
    <TextField label={label} value={text} helperText={helperText}
      onChange={(e) => { setText(e.target.value); onChange(e.target.value.split(",").map((s) => s.trim()).filter(Boolean)); }} />
  );
}

export function SaveBar({ onSave, children }: { onSave: () => void; children?: ReactNode }) {
  return (
    <Stack direction="row" spacing={2}>
      {children}
      <Button variant="contained" onClick={onSave}>Save settings</Button>
    </Stack>
  );
}
