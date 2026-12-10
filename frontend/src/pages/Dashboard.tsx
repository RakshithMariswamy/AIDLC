import Card from "@mui/material/Card";
import CardContent from "@mui/material/CardContent";
import Grid from "@mui/material/Grid2";
import Typography from "@mui/material/Typography";
import Button from "@mui/material/Button";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";

interface Stats {
  projects: number; by_mode: Record<string, number>; agents: number; skills: number;
  awaiting_approval: number; approved_phases: number;
}

const Stat = ({ label, value, color }: { label: string; value: number; color?: string }) => (
  <Card><CardContent>
    <Typography color="text.secondary" variant="body2">{label}</Typography>
    <Typography variant="h4" color={color}>{value}</Typography>
  </CardContent></Card>
);

export default function Dashboard() {
  const [s, setS] = useState<Stats | null>(null);
  useEffect(() => { api.get<Stats>("/dashboard").then(setS).catch(() => {}); }, []);
  const pillars = [
    ["Discovery", "Scan legacy code, build the knowledge graph, extract business & technical requirements and DB schema.", "discovery"],
    ["Greenfield", "Take a new idea through Intake → Requirements → Architecture → Planning → Development → Review & Security → QA → DevOps.", "greenfield"],
    ["Brownfield", "Run the same 8 phases on an existing system, grounded in discovered business rules and impact analysis.", "brownfield"],
  ];
  return (
    <>
      <Typography variant="h4" gutterBottom>Welcome</Typography>
      <Typography color="text.secondary" sx={{ mb: 3 }}>
        Agentic SDLC across three pillars. LLM-agnostic, configurable and shareable agents.
      </Typography>
      {s && (
        <Grid container spacing={2} sx={{ mb: 3 }}>
          <Grid size={{ xs: 6, md: 3 }}><Stat label="Projects" value={s.projects} /></Grid>
          <Grid size={{ xs: 6, md: 3 }}><Stat label="Awaiting approval" value={s.awaiting_approval} color="warning.main" /></Grid>
          <Grid size={{ xs: 6, md: 3 }}><Stat label="Agents" value={s.agents} /></Grid>
          <Grid size={{ xs: 6, md: 3 }}><Stat label="Skills" value={s.skills} /></Grid>
        </Grid>
      )}
      <Grid container spacing={2}>
        {pillars.map(([t, d, m]) => (
          <Grid key={m} size={{ xs: 12, md: 4 }}>
            <Card sx={{ height: "100%" }}><CardContent>
              <Typography variant="h6">{t}</Typography>
              <Typography color="text.secondary" sx={{ my: 1.5, minHeight: 90 }}>{d}</Typography>
              <Typography variant="caption">{s?.by_mode[m] ?? 0} project(s)</Typography><br />
              <Button component={Link} to={`/projects?new=${m}`} variant="contained" sx={{ mt: 1 }}>
                Start {t}
              </Button>
            </CardContent></Card>
          </Grid>
        ))}
      </Grid>
    </>
  );
}
