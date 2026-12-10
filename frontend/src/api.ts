const base = "/api";

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(base + path, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  if (!res.ok) {
    let msg = res.statusText;
    try {
      const j = await res.json();
      msg = typeof j.detail === "string" ? j.detail : JSON.stringify(j.detail);
    } catch {}
    throw new Error(msg);
  }
  return res.status === 204 ? (undefined as T) : res.json();
}

export const api = {
  get: <T,>(p: string) => req<T>(p),
  post: <T,>(p: string, body?: unknown) =>
    req<T>(p, { method: "POST", body: body === undefined ? undefined : JSON.stringify(body) }),
  put: <T,>(p: string, body: unknown) => req<T>(p, { method: "PUT", body: JSON.stringify(body) }),
  del: (p: string) => req<void>(p, { method: "DELETE" }),
};

export interface Project {
  id: number; name: string; description: string; mode: string; source_path: string;
  build_target: BuildTarget; origin: string; workspace_path: string; updated_at?: string;
  pipeline?: PhaseInfo[];
}
export type BuildTarget = "hybrid" | "web" | "ide";
export const BUILD_TARGETS: { value: BuildTarget; label: string; help: string; short: string }[] = [
  { value: "hybrid", label: "Plan here, build in your IDE (Recommended)", short: "Plan: web · Build: IDE",
    help: "Intake to Planning run in the web. Development to DevOps & Reporting run in VS Code." },
  { value: "web", label: "Plan and build here (web)", short: "Web only", help: "All 8 phases run in the web UI." },
  { value: "ide", label: "Do everything in your IDE", short: "IDE only",
    help: "All 8 phases run in VS Code. The web UI shows progress and lets you approve." },
];
export const IDE_LINK = (id: number) => `vscode://aidlc.aidlc-platform/project/${id}`;
export interface PhaseInfo { phase: string; name: string; description: string; where: "web" | "ide"; status: string; run_id: number | null }
export interface Run { id: number; phase: string; status: string; output: string; feedback: string; model_used: string; agent_key: string; meta?: any }
export interface Agent {
  id: number; key: string; name: string; phase: string; role: string; system_prompt: string;
  model: string; temperature: number; skills: string[]; hitl_gate: boolean; enabled: boolean; version: number;
}
export interface Skill { id: number; key: string; name: string; description: string; category: string; prompt_template: string; tools: string[] }
export interface Artifact { id: number; kind: string; content: string }
export interface Doc { id: number; filename: string; size: number; chars: number; preview: string }

export function readBase64(f: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve((r.result as string).split(",")[1] ?? "");
    r.onerror = () => reject(new Error(`Could not read ${f.name}`));
    r.readAsDataURL(f);
  });
}

export async function uploadDocs(pid: number, files: File[]) {
  for (const f of files) {
    await api.post(`/projects/${pid}/documents`, { filename: f.name, content_base64: await readBase64(f) });
  }
}
export interface LlmProfile {
  name: string; provider: string; model: string; api_base: string; api_key?: string; api_key_set?: boolean;
}
export interface LlmSettings {
  profiles: LlmProfile[]; default_profile: string; fallback_profile: string; max_tokens: number; providers?: string[];
}
