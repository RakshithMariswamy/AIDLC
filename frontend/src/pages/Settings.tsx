import AssignmentTurnedInIcon from "@mui/icons-material/AssignmentTurnedIn";
import BookIcon from "@mui/icons-material/MenuBook";
import CableIcon from "@mui/icons-material/Cable";
import FactCheckIcon from "@mui/icons-material/FactCheck";
import LockIcon from "@mui/icons-material/Lock";
import ManageSearchIcon from "@mui/icons-material/ManageSearch";
import MemoryIcon from "@mui/icons-material/Memory";
import RestartAltIcon from "@mui/icons-material/RestartAlt";
import SpeedIcon from "@mui/icons-material/Speed";
import TuneIcon from "@mui/icons-material/Tune";
import DnsIcon from "@mui/icons-material/Dns";
import ListIcon from "@mui/icons-material/List";
import Box from "@mui/material/Box";
import Card from "@mui/material/Card";
import List from "@mui/material/List";
import ListItemButton from "@mui/material/ListItemButton";
import ListItemIcon from "@mui/material/ListItemIcon";
import ListItemText from "@mui/material/ListItemText";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import LlmSection from "./settings/LlmSection";
import {
  AgentConfig, Benchmarks, Connections, DiscoveryTemplates, FactoryReset, PartnerQa, Security, ServerIde, Standards, Validation,
} from "./settings/Sections";

const SECTIONS: { id: string; label: string; icon: ReactNode; view: ReactNode; danger?: boolean }[] = [
  { id: "llm", label: "LLM Configuration", icon: <MemoryIcon fontSize="small" />, view: <LlmSection /> },
  { id: "validation", label: "Agent Validation", icon: <FactCheckIcon fontSize="small" />, view: <Validation /> },
  { id: "benchmarks", label: "Benchmarks", icon: <SpeedIcon fontSize="small" />, view: <Benchmarks /> },
  { id: "agent-config", label: "Agent Configuration", icon: <TuneIcon fontSize="small" />, view: <AgentConfig /> },
  { id: "connections", label: "Connection Profiles", icon: <CableIcon fontSize="small" />, view: <Connections /> },
  { id: "discovery", label: "Discovery Templates", icon: <ManageSearchIcon fontSize="small" />, view: <DiscoveryTemplates /> },
  { id: "partner-qa", label: "Partner QA", icon: <AssignmentTurnedInIcon fontSize="small" />, view: <PartnerQa /> },
  { id: "security", label: "Security", icon: <LockIcon fontSize="small" />, view: <Security /> },
  { id: "server-ide", label: "Server & IDE Setup", icon: <DnsIcon fontSize="small" />, view: <ServerIde /> },
  { id: "standards", label: "Standards Library", icon: <BookIcon fontSize="small" />, view: <Standards /> },
  { id: "reset", label: "Factory Reset", icon: <RestartAltIcon fontSize="small" />, view: <FactoryReset />, danger: true },
];

export default function Settings() {
  const [params, setParams] = useSearchParams();
  const active = SECTIONS.find((s) => s.id === params.get("section")) ?? SECTIONS[0];
  return (
    <>
      <Typography variant="overline" color="text.secondary" sx={{ letterSpacing: 1.5 }}>Administration</Typography>
      <Typography variant="h4">Settings</Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>Workspace configuration for models, agents, security, and installers.</Typography>
      <Stack direction={{ xs: "column", md: "row" }} spacing={3} alignItems="flex-start">
        <Card sx={{ width: 260, flexShrink: 0, p: 1 }}>
          <Stack direction="row" spacing={1} alignItems="center" sx={{ px: 1.5, py: 1 }}>
            <ListIcon fontSize="small" color="action" />
            <Typography variant="overline" color="text.secondary" sx={{ letterSpacing: 1.5 }}>Settings</Typography>
          </Stack>
          <List dense disablePadding>
            {SECTIONS.map((s) => (
              <ListItemButton key={s.id} selected={s.id === active.id} onClick={() => setParams({ section: s.id })}
                sx={{ borderRadius: 2, mb: 0.5, color: s.danger ? "error.main" : undefined }}>
                <ListItemIcon sx={{ minWidth: 34, color: "inherit" }}>{s.icon}</ListItemIcon>
                <ListItemText primary={s.label} primaryTypographyProps={{ fontWeight: s.id === active.id ? 600 : 500 }} />
              </ListItemButton>
            ))}
          </List>
        </Card>
        <Box sx={{ flex: 1, minWidth: 0 }}>{active.view}</Box>
      </Stack>
    </>
  );
}
