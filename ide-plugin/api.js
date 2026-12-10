"use strict";
// Thin HTTP client for the AIDLC backend. No timeout on purpose: local LLM phases can run for minutes.
const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");

class AidlcApi {
  constructor(getBaseUrl) {
    this.getBaseUrl = getBaseUrl;
  }

  request(method, apiPath, body) {
    return new Promise((resolve, reject) => {
      let url;
      try {
        url = new URL("/api" + apiPath, this.getBaseUrl());
      } catch {
        return reject(new Error(`Invalid aidlc.backendUrl: ${this.getBaseUrl()}`));
      }
      const payload = body === undefined ? undefined : JSON.stringify(body);
      const lib = url.protocol === "https:" ? https : http;
      const req = lib.request(
        url,
        { method, headers: { "Content-Type": "application/json", ...(payload ? { "Content-Length": Buffer.byteLength(payload) } : {}) } },
        (res) => {
          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            let data;
            try { data = text ? JSON.parse(text) : undefined; } catch { data = text; }
            if (res.statusCode >= 200 && res.statusCode < 300) return resolve(data);
            const detail = data && data.detail !== undefined ? data.detail : text;
            reject(new Error(typeof detail === "string" ? detail : JSON.stringify(detail)));
          });
        }
      );
      req.on("error", (e) =>
        reject(new Error(e.code === "ECONNREFUSED"
          ? `Cannot reach the AIDLC backend at ${this.getBaseUrl()}. Start it with: uvicorn app.main:app --port 8001`
          : e.message)));
      if (payload) req.write(payload);
      req.end();
    });
  }

  get(p) { return this.request("GET", p); }
  post(p, b) { return this.request("POST", p, b === undefined ? {} : b); }
  del(p) { return this.request("DELETE", p); }

  listProjects() { return this.get("/projects"); }
  getProject(id) { return this.get(`/projects/${id}`); }
  createProject(body) { return this.post("/projects", body); }
  deleteProject(id) { return this.del(`/projects/${id}`); }
  listRuns(id) { return this.get(`/projects/${id}/runs`); }
  runPhase(id, phase, feedback = "") { return this.post(`/projects/${id}/phases/${phase}/run`, { feedback, client: "ide" }); }
  decide(runId, approve, feedback = "") { return this.post(`/runs/${runId}/decision`, { approve, feedback }); }
  sync(id, since = "") { return this.get(`/projects/${id}/sync?since=${encodeURIComponent(since)}`); }
  bindWorkspace(id, folder) { return this.post(`/projects/${id}/workspace`, { path: folder }); }
  scan(id) { return this.post(`/projects/${id}/discovery/scan`); }
  artifacts(id) { return this.get(`/projects/${id}/artifacts`); }
  documents(id) { return this.get(`/projects/${id}/documents`); }

  uploadDocument(id, filePath) {
    const raw = fs.readFileSync(filePath);
    return this.post(`/projects/${id}/documents`, {
      filename: path.basename(filePath),
      content_base64: raw.toString("base64"),
    });
  }
}

module.exports = { AidlcApi };
