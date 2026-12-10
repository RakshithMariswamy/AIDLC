# AIDLC Platform for VS Code

Run all 8 AIDLC phases from the IDE, with the same projects, agents, skills, LLM settings and approval gates as the web UI. The plugin is a client of the AIDLC backend.

## Phases
Intake → Requirements & Discovery → Architecture → Planning → Development → Code Review & Security → QA & Testing → DevOps & Reporting

## Setup
1. Start the backend: `cd backend; uvicorn app.main:app --port 8001`
2. Install the plugin: `code --install-extension aidlc-platform-0.1.0.vsix`
   (build it with `npx @vscode/vsce package --allow-missing-repository --skip-license --no-dependencies`),
   or press F5 in this folder to launch an Extension Development Host.
3. Open the **AIDLC** activity bar icon. Set `aidlc.backendUrl` if the backend is not on `http://127.0.0.1:8001`.

## Usage
- **Create project** (+ in the view title): greenfield asks for business requirement documents (any format); brownfield and discovery ask for the code path (must be readable by the backend).
- **Run all phases**: runs each phase in order, pausing at a modal approval gate (Approve / Review output / Request changes). Requested changes re-run the same agent with your feedback.
- **Per phase** (right-click or inline icons): Run, Approve, Reject, Re-run with feedback. Click a phase to open its output.
- **Discovery scan**: builds the code graph and shows the generated BRD, technical requirements and data dictionary.
- Approved outputs are saved to `<workspace>/aidlc/<project>/<phase>.md` (`aidlc.saveOutputsToWorkspace`), so they stay in the IDE context.
- Set `aidlc.autoRefreshSeconds` to keep the tree in sync with runs started from the web UI.

## Test
`node test/smoke.js http://127.0.0.1:8001` runs all 8 phases through the plugin's API client against a live backend.

## Build target and web/IDE sync

When creating a project you choose where it is built: **Plan here, build in your IDE (Recommended)** (Intake-Planning in web, Development-DevOps in IDE), **Plan and build in the web**, or **Do everything in your IDE**. The backend enforces this per phase. Approved outputs and a `_context.md` are synced into `aidlc/<project>/` in your workspace (command **AIDLC: Sync Project with Web**), and the web UI's *Open in VS Code* button opens the project here via a `vscode://` link. The web UI polls for changes made from the IDE.
