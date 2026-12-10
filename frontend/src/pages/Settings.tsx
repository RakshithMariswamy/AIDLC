import AddIcon from "@mui/icons-material/Add";
import DeleteIcon from "@mui/icons-material/Delete";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import IconButton from "@mui/material/IconButton";
import MenuItem from "@mui/material/MenuItem";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { useEffect, useState } from "react";
import { api, LlmProfile, LlmSettings } from "../api";

const PROVIDERS: Record<string, string> = {
  mock: "Mock (offline demo)", openai: "OpenAI", anthropic: "Anthropic", gemini: "Google Gemini",
  azure: "Azure OpenAI", bedrock: "AWS Bedrock", ollama: "Ollama (local)", custom: "Custom / OpenAI-compatible",
};
const HINT: Record<string, string> = {
  mock: "mock-model", openai: "gpt-4o", anthropic: "anthropic/claude-sonnet-4", gemini: "gemini/gemini-2.0-flash",
  azure: "azure/<deployment>", bedrock: "bedrock/anthropic.claude-3-sonnet", ollama: "ollama/llama3", custom: "openai/<model>",
};

export default function Settings() {
  const [c, setC] = useState<LlmSettings | null>(null);
  const [msg, setMsg] = useState<{ sev: "success" | "error"; text: string } | null>(null);
  useEffect(() => { api.get<LlmSettings>("/settings/llm").then(setC); }, []);
  if (!c) return null;

  const setProfile = (i: number, patch: Partial<LlmProfile>) =>
    setC({ ...c, profiles: c.profiles.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const addProfile = () => {
    let n = c.profiles.length + 1;
    while (c.profiles.some((p) => p.name === `profile-${n}`)) n++;
    setC({ ...c, profiles: [...c.profiles, { name: `profile-${n}`, provider: "openai", model: HINT.openai, api_base: "" }] });
  };
  const removeProfile = (i: number) => setC({ ...c, profiles: c.profiles.filter((_, j) => j !== i) });
  const save = async () => {
    try {
      setC(await api.put<LlmSettings>("/settings/llm", c));
      setMsg({ sev: "success", text: "Settings saved" });
    } catch (e) { setMsg({ sev: "error", text: (e as Error).message }); }
  };
  const detect = async () => {
    try {
      const { models } = await api.get<{ models: string[] }>("/settings/llm/ollama-models");
      const have = new Set(c.profiles.map((p) => p.name));
      const add = models.filter((m) => !have.has(m))
        .map((m) => ({ name: m, provider: "ollama", model: m, api_base: "" }));
      setC({ ...c, profiles: [...c.profiles, ...add] });
      setMsg({ sev: "success", text: `Found ${models.length} Ollama models, added ${add.length}. Click Save to apply.` });
    } catch (e) { setMsg({ sev: "error", text: (e as Error).message }); }
  };
  const names = c.profiles.map((p) => p.name);

  return (
    <>
      <Typography variant="h4" sx={{ mb: 3 }}>Settings</Typography>
      <Stack spacing={2} sx={{ maxWidth: 820 }}>
        {msg && <Alert severity={msg.sev} onClose={() => setMsg(null)}>{msg.text}</Alert>}
        <Card><CardContent>
          <Typography variant="h6" sx={{ mb: 2 }}>LLM routing</Typography>
          <Stack direction="row" spacing={2}>
            <TextField select fullWidth label="Default profile" value={c.default_profile}
              onChange={(e) => setC({ ...c, default_profile: e.target.value })}
              helperText="Used by agents that don't pick a profile">
              {names.map((n) => <MenuItem key={n} value={n}>{n}</MenuItem>)}
            </TextField>
            <TextField select fullWidth label="Fallback profile" value={c.fallback_profile}
              onChange={(e) => setC({ ...c, fallback_profile: e.target.value })}
              helperText="Tried when the primary call fails">
              <MenuItem value="">None</MenuItem>
              {names.map((n) => <MenuItem key={n} value={n}>{n}</MenuItem>)}
            </TextField>
            <TextField fullWidth label="Max tokens" type="number" value={c.max_tokens}
              onChange={(e) => setC({ ...c, max_tokens: parseInt(e.target.value) || 0 })} />
          </Stack>
        </CardContent></Card>

        {c.profiles.map((p, i) => (
          <Card key={i}><CardContent>
            <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 2 }}>
              <Typography variant="h6">LLM profile: {p.name}</Typography>
              <IconButton aria-label="remove profile" disabled={c.profiles.length === 1} onClick={() => removeProfile(i)}>
                <DeleteIcon />
              </IconButton>
            </Stack>
            <Stack spacing={2}>
              <Stack direction="row" spacing={2}>
                <TextField fullWidth label="Profile name" value={p.name} onChange={(e) => setProfile(i, { name: e.target.value })}
                  helperText="Pick this name on an agent to route it to this model" />
                <TextField select fullWidth label="Provider" value={p.provider}
                  onChange={(e) => setProfile(i, { provider: e.target.value, model: HINT[e.target.value] ?? p.model })}>
                  {(c.providers ?? Object.keys(PROVIDERS)).map((k) => <MenuItem key={k} value={k}>{PROVIDERS[k] ?? k}</MenuItem>)}
                </TextField>
              </Stack>
              <TextField label="Model" value={p.model} onChange={(e) => setProfile(i, { model: e.target.value })}
                helperText="LiteLLM model identifier" />
              <TextField label="API key" type="password" value={p.api_key || ""} onChange={(e) => setProfile(i, { api_key: e.target.value })}
                placeholder={p.api_key_set ? "•••••••• (stored, leave blank to keep)" : ""} />
              <TextField label="API base URL (optional)" value={p.api_base} onChange={(e) => setProfile(i, { api_base: e.target.value })} />
            </Stack>
          </CardContent></Card>
        ))}

        <Stack direction="row" spacing={2}>
          <Button startIcon={<AddIcon />} onClick={addProfile}>Add LLM profile</Button>
          <Button onClick={detect}>Detect Ollama models</Button>
          <Button variant="contained" onClick={save}>Save settings</Button>
        </Stack>
      </Stack>
    </>
  );
}
