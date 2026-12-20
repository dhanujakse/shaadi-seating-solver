# VivahSthan — Wedding Seating Solver

> **Seat hundreds of guests without spreadsheet chaos.** Share one QR code, collect family RSVPs from any phone (no app or login required), design your hall in 2D & 3D, enforce strict comfort and accessibility rules with **Google OR-Tools CP-SAT**, and run the entire platform serverlessly on **AWS**.

<p align="center">
  <a href="https://main.d1ni8jtv6lq283.amplifyapp.com"><img src="https://img.shields.io/badge/Live%20Demo-AWS%20Amplify-FF9900?style=for-the-badge&logo=awsamplify&logoColor=white" alt="Live Demo on AWS Amplify" /></a>
  <img src="https://img.shields.io/badge/AWS-Lambda%20%7C%20Step%20Functions%20%7C%20DynamoDB%20%7C%20S3-232F3E?style=for-the-badge&logo=amazonaws&logoColor=white" alt="AWS Serverless" />
  <img src="https://img.shields.io/badge/Solver-Google%20OR--Tools%20CP--SAT-4285F4?style=for-the-badge&logo=google&logoColor=white" alt="OR-Tools CP-SAT" />
  <img src="https://img.shields.io/badge/Frontend-React%2018%20%7C%20TypeScript%20%7C%20Three.js-61DAFB?style=for-the-badge&logo=react&logoColor=black" alt="React 18 + Three.js" />
  <img src="https://img.shields.io/badge/Backend-FastAPI%20%7C%20Python%203.12-009688?style=for-the-badge&logo=fastapi&logoColor=white" alt="FastAPI" />
</p>

**Live Deployment (`ap-south-1`):** https://main.d1ni8jtv6lq283.amplifyapp.com *(open **Sign In → Try Demo** to explore a live wedding & trigger the AWS Step Functions solver immediately)*

---

## Cloud & Application Architecture

```mermaid
flowchart LR
    subgraph Users["Users & Devices"]
        ORG["Organizer Browser"]
        CPL["Couple Portal"]
        GST["Guest Phone via QR"]
    end

    subgraph Edge["Frontend — AWS Amplify Hosting"]
        AMP["React 18 + TypeScript + Vite<br/>Tailwind CSS v4 + Framer Motion<br/>Three.js 3D Hall + QRCode"]
    end

    subgraph Gateway["API Layer — Amazon API Gateway + Lambda"]
        APIGW["HTTP API Gateway"]
        APIFN["ApiFunction (Lambda · Python 3.12)<br/>FastAPI + Mangum + Pydantic<br/>Auth · Events · Guests · Rules · Assistant"]
    end

    subgraph Orchestration["Seating Pipeline — AWS Step Functions"]
        SFN["Planner State Machine (STANDARD)"]
        CHK["StepFunction Lambda<br/>1. Preflight & Chair Check"]
        SLV["SolveFunction Lambda (3008 MB)<br/>2. SolverLayer: OR-Tools CP-SAT<br/>NumPy · Pandas (4 Workers)"]
        FIN["StepFunction Lambda<br/>3. Re-verify & Atomic Apply"]
        EXP["Explain State<br/>Plain-English Failure Reason"]
    end

    subgraph Data["AWS Data, Security & Storage"]
        DDB[("Amazon DynamoDB<br/>Single Table + GSI1 + PITR + TTL")]
        S3[("Amazon S3<br/>Published CSV Plans + Deploy Artifacts")]
        SEC["AWS Secrets Manager<br/>64-char Token Signing Key"]
        CW["CloudWatch Logs"]
    end

    subgraph Optional["Optional External Integrations"]
        GOOG["Google OAuth 2.0"]
        SMTP["SMTP Password Reset"]
        LLM["Chatbot LLM (Groq / Ollama / OpenAI)"]
    end

    ORG & CPL & GST --> AMP
    AMP -->|HTTPS REST API| APIGW --> APIFN
    APIFN -->|Read & Write State| DDB
    APIFN -->|Signed Tokens| SEC
    APIFN -->|CSV Archive on Publish| S3
    APIFN -->|StartExecution jobId| SFN

    SFN --> CHK --> SLV --> FIN
    CHK -.->|Timeout / Error| EXP
    SLV -.->|Timeout / Error| EXP
    FIN -.->|Conflict / Error| EXP

    CHK & SLV & FIN <-->|Load Event & Save Plan| DDB
    APIFN & CHK & SLV --> CW
    APIFN -.-> GOOG & SMTP & LLM
```

---

## AWS Step Functions Seating Workflow

When an organizer clicks **Make the seating plan**, `ApiFunction` acquires a DynamoDB lock so duplicate clicks cannot collide, then triggers the **`Planner`** Step Functions state machine asynchronously (keeping heavy CP-SAT optimization decoupled from API Gateway's short request timeout). Only `jobId` travels between states; guest records stay encrypted inside DynamoDB.

```mermaid
stateDiagram-v2
    [*] --> Check : StartExecution (jobId)
    Check --> CanBeSolved : Preflight rules & capacity check
    CanBeSolved --> Solve : ready == true
    CanBeSolved --> Done : ready == false (preflight explanation saved)
    Solve --> Finish : OR-Tools CP-SAT candidate saved
    Finish --> Done : Re-check live constraints & atomic apply
    Check --> Explain : Error after 3x exponential retries
    Solve --> Explain : Error after 3x exponential retries
    Finish --> Explain : Conflict / Error after 3x retries
    Explain --> Done : Save clear message for organizer
    Done --> [*]
```

---

## Full Tech Stack Breakdown

| Layer | Technologies Used | Purpose in VivahSthan |
|---|---|---|
| **Frontend UI** | **React 18**, **TypeScript 5.7**, **Vite 6**, **Tailwind CSS v4**, **React Router v7** | Multi-role SPA for Organizers, Couples, and QR-code Guests |
| **Visuals & 3D** | **Three.js**, **@react-three/fiber**, **@react-three/drei**, **Framer Motion**, **Lucide React**, **qrcode.react** | Interactive 2D drag-and-drop floor plan with snap guides, 3D venue preview, animated landing scenes, scannable QR invites |
| **Backend API** | **Python 3.12**, **FastAPI**, **Pydantic v2**, **Mangum**, **OpenPyXL**, **DefusedXML** | REST API, safe `.xlsx` guest template export & import, deterministic assistant, CSV export |
| **Optimization Engine** | **Google OR-Tools (CP-SAT)**, **NumPy**, **Pandas** (`SolverLayer` Lambda Layer) | Exact constraint solver respecting hard safety rules + weighted priority wishes |
| **Compute & Workflow** | **AWS Lambda** (`ApiFunction`, `StepFunction`, `SolveFunction`), **AWS Step Functions**, **Amazon API Gateway** | Serverless API + decoupled 3 GB / 4-worker optimization pipeline orchestrated with retries |
| **Storage & Security** | **Amazon DynamoDB** (`PAY_PER_REQUEST`, `gsi1`, PITR, TTL), **Amazon S3**, **AWS Secrets Manager**, **CloudWatch** | Cloud persistence (SQLite locally), CSV archive of published plans, signing keys, observability |
| **IaC & Deployment** | **AWS SAM / CloudFormation** (`infra/template.yaml`), **AWS CLI v2**, `infra/deploy.py` | Single-command packaging of Linux wheels, CloudFormation deployment, and Amplify zip upload |

---

## Algorithms, Performance & Security

| Component | How It Works |
|---|---|
| **Constraint Optimization (Google OR-Tools CP-SAT)** | Searches for a provably optimal seating plan across tables, comfort zones, accessibility rules, and conflicts |
| **Lexicographic Priority Steps** | Optimizes `High` wishes first, then `Medium`, then `Low` — many small preferences can never outweigh one higher-priority rule |
| **Grouping Similar Guests** | Groups guests sharing family and constraint profiles before solving (eliminating the initial 160,000 boolean variables for 400 guests x 400 chairs that could not finish in 20s) |
| **Greedy Warm-Start** | Builds a fast initial complete assignment, then feeds it into CP-SAT to refine toward optimality |
| **Conflict Finder** | When constraints are impossible together, finds the fewest rules that must change and explains them in plain English |
| **Shortest Path (Dijkstra)** | Computes each guest's walking distance from the hall entrance around tables for senior and accessibility placement |
| **Independent Post-Solve Verification** | Separate validation re-checks every rule before seats are saved; passwords are hashed with **scrypt** and QR/invite tokens are **HMAC-SHA256** signed with no guest names inside the QR code |

> **Solver Speed (laptop benchmark):** **122 guests** solve to proven optimum in **~1 second**, and **355 guests** in **~3–6 seconds** (AWS Lambda runtime varies by cold start).

---

## How Everyone Uses VivahSthan

| Role | Experience |
|---|---|
| **Organizer** | Signs in with Email or Google, creates venues first then events, shares one QR invitation **or** uploads a 3-column Excel guest list, configures explicit family groups & global/custom rules, designs the hall, runs the solver, and publishes |
| **Couple** | Signs in using organizer-created credentials, shares invitations, tracks live RSVP headcounts (adults vs. children for catering), and views/prints the published seating plan |
| **Guest** | Scans the event QR code (or opens a WhatsApp personal link) and submits the whole family's RSVP & seating wishes in one mobile form — no app install and no login |

### Guest Spreadsheet Format & Catering Counts
- Download the matching `.xlsx` template under **Guests → Add a list** with columns: `Name`, `Family name`, and `Who` (`Adult`, `Senior citizen`, or `Child`). Invalid formats are rejected with specific row/header feedback.
- The wedding dashboard summarizes confirmed **Adults** vs. **Children** per event for catering estimates.

---

## What the Seating Solver Guarantees

VivahSthan separates **Hard Rules** (never broken) from **Ranked Wishes** (served highest priority first):

- **Hard Rules (strictly enforced — if impossible, current seating stays preserved and conflicts are explained):**
  - Every attending guest gets exactly one chair.
  - Guests requiring wheelchair access receive an organizer-designated accessible seat (wheelchair spots are never auto-placed silently).
  - Guests with separation / conflict constraints never share a table.
  - Reserved chairs and table-specific reservations are strictly honoured.
  - Separate groups stay apart; explicit family groups are never assumed merely from surnames unless registered or selected together.
- **Ranked Soft Wishes (`High` → `Medium` → `Low`):**
  - Explicit family groups seated together, children with their adults, warm seats & short walks to facilities for senior citizens, custom stage/VIP/avoid rules, and minimal seat churn when rearranging existing plans (with preview-before-apply diff).

---

## Repository Map

```text
backend/app/routes/        FastAPI route handlers by screen (accounts, weddings, guests, seating, constraints, assistant)
backend/app/solver/        Google OR-Tools CP-SAT model, constraint parser, conflict explainer, and diff report
backend/app/assistant/     Deterministic bilingual chatbot (English, Tamil, Hindi) + optional LLM fallback
backend/app/workflow.py    4-step orchestrator (Step Functions on AWS, background thread locally)
backend/app/registry.py    Unified constraint & priority registry evaluated during planning
backend/app/repo.py        Storage abstraction: SQLite locally (.data/), DynamoDB on AWS
frontend/src/pages/        Screen-level views (Home, Weddings, Events, Invitation, Guests, Seating, Plan, Parking, Reply)
frontend/src/components/   Interactive RoomMap canvas, 3D venue viewer, homepage scenes, shared UI kit
infra/template.yaml        AWS SAM / CloudFormation template (Amplify backend, API Gateway, Lambdas, Step Functions, DynamoDB, S3, Secrets)
infra/deploy.py            End-to-end automated deployer (builds Linux wheels, deploys SAM stack, publishes Amplify zip)
docs/architecture.md       Detailed architecture notes and design rationale
```

---

## Start Locally (Windows / PowerShell)

Requirements: **Python 3.11+** and **Node.js 20+**. In PowerShell from the repository root:

```powershell
.\start.ps1
```

Open **http://localhost:5173** (or the port printed by Vite), choose **Sign In → Try Demo** (or create an organizer account). The first launch installs dependencies; subsequent starts take seconds.

- Test QR codes from a phone on the same Wi-Fi: `.\start.ps1 -Phone`
- If PowerShell blocks script execution: `powershell -ExecutionPolicy Bypass -File .\start.ps1`
- Local SQLite data lives in `.data/` (delete that folder to reset local state).

### Optional Configuration (`.env`)

Copy `.env.example` to `.env` in the repository root (or `backend/.env` for local runs):
- **Google OAuth & Password Reset Emails:** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `SMTP_*` variables.
- **Chatbot AI Fallback:** The corner assistant answers counts (including Tamil and Hindi), walkthroughs, and seating edits deterministically for free. For open-ended phrasing, configure `GROQ_API_KEY` (free tier), local Ollama/Qwen, or `OPENAI_API_KEY`.

---

## Tests & Verification

```powershell
cd backend;  ..\.venv\Scripts\python -m pytest -q
cd frontend; npm run build
```

---

## Deploy to AWS (`infra/deploy.py`)

Requires **Python**, **Node.js**, and **AWS CLI v2** (2.32+) — no Docker or SAM CLI binary required. `infra/deploy.py` automatically downloads Linux (`manylinux`) wheels for Lambda, checks the 250 MB unpacked Lambda + Layer limit, packages via CloudFormation/SAM, builds the frontend with the live `ApiUrl`, and uploads `website.zip` directly to **AWS Amplify Hosting**.

```powershell
aws login --profile vivahsthan
python infra/deploy.py --profile vivahsthan --demo
```

- **Dry-run build check (`--check`):** Builds the server bundle, OR-Tools layer, and website zip locally without uploading:
  ```powershell
  python infra/deploy.py --check
  ```
- **Idempotent updates:** Re-running `python infra/deploy.py --profile vivahsthan --demo` updates code and infrastructure while retaining existing DynamoDB weddings and S3 archives.
- **Optional AWS stack parameters:** In **CloudFormation → `vivahsthan` → Update → Use existing template**, set `GoogleClientId`, `GoogleClientSecret`, `SmtpHost`/`SmtpUser`/`SmtpPassword`, or `GroqApiKey`. For Google sign-in, register `<AmplifyUrl>/auth/google/callback` in Google Cloud Console.
- **Teardown:** Delete the `vivahsthan` stack in CloudFormation and the app in Amplify. DynamoDB (`Table`), S3 (`Archive`), and Secrets Manager (`Secret`) use `Retain` policies by default so wedding data is never lost accidentally; delete them (and `vivahsthan-deploy-...`) manually when cleaning up completely.
