# VivahSthan: wedding seating made simple

Share one QR code, let families reply from their phones, and give every guest the right seat.

## Start it on your computer

You need Python 3.11 or newer and Node.js 20 or newer. In PowerShell, in this folder:

```powershell
.\start.ps1
```

Open http://localhost:5173, choose **Sign In**, then **Open a sample wedding**. The first start takes a few minutes; later ones take seconds.

To scan the QR code with a real phone on the same Wi-Fi, use `.\start.ps1 -Phone`.

If Windows blocks the script, run `powershell -ExecutionPolicy Bypass -File .\start.ps1`.

### Optional: Google sign-in and forgotten passwords

Copy `.env.example` to `.env` (in this folder, not in `backend/`) and fill in what you need. Everything else works without it.

### Optional: an AI model for the chatbot

The chatbot (the robot in the corner) counts guests (also in Tamil and Hindi), explains every step and prepares simple changes by itself, for free. For unusual questions it can ask an AI model. `.env.example` lists the choices: Qwen on Groq (free), Qwen on your own computer (free), or OpenAI (paid).

## How it is used

| Who | What they do |
|---|---|
| Organizer | Creates an account with an email or Google, adds events and a venue, shares the invitation **or** uploads a finished guest list, says who the guests are, makes the seating plan, and publishes it |
| Couple | Signs in with the login the organizer makes in Settings. Shares the invitation, sees replies, and sees the plan once it is published |
| Guest | Scans the QR code and fills in one form for the whole family. No app and no login |

The guest list file has three columns: Name, Family name, and Who (Adult, Senior citizen or Child). Download it under Guests, "Add a list". Files in another format are refused with the reason.

Home shows how many adults and children to cook for at each event.

## What the seating plan promises

These rules are never broken. If they cannot all be met, the website says why and no plan is saved:

- every guest who is coming gets exactly one chair
- people who need a wheelchair-friendly chair get one
- people who must not share a table do not
- reserved chairs are kept
- groups you keep apart never share a table, and a table you keep for somebody is only for them

These are met as well as possible, and the organizer can change how much each one matters: families together, children with their adults, warm seats and short walks for seniors, and not moving people who already have a seat. You can add your own rules for each event.

## Where things are

```
backend/app/routes/    the API, by screen
backend/app/solver/    the seating planner (Google OR-Tools), following docs/hall-seating-rules.pdf
backend/app/assistant/ the chatbot: answers.py is what it knows by itself, orders.py the changes it can prepare
backend/app/repo.py    everything that is saved; SQLite here, DynamoDB on AWS
frontend/src/pages/    one file per screen
frontend/src/components/homepage/   the scenes of the home page
frontend/src/components/ui.tsx      buttons and cards of the home page and sign-in pages
frontend/src/components/kit.tsx     buttons and cards of every other screen
infra/template.yaml    the AWS setup
docs/architecture.md   how it fits together, and why
```

Local data is kept in `.data/`. Delete that folder to start from nothing.

## Tests

```powershell
cd backend;  ..\.venv\Scripts\python -m pytest -q
cd frontend; npm run build
```

## Putting it on AWS

You need an AWS account, the AWS CLI signed in, and the [SAM CLI](https://docs.aws.amazon.com/serverless-application-model/latest/developerguide/install-sam-cli.html) with Python 3.12 (or Docker, with `sam build --use-container`). This creates paid resources, though a wedding-sized workload is small.

1. Connect the repository to AWS Amplify Hosting. Note the website address it gives you.
2. Create the backend, giving that address as `WebsiteUrl`:
   ```
   sam build --template infra/template.yaml
   sam deploy --guided
   ```
3. In Amplify, set the environment variable `VITE_API_URL` to the `ApiUrl` that step 2 printed, and deploy the website again.
   For Google sign-in, also give `GoogleClientId` and `GoogleClientSecret`, and add `<website address>/auth/google/callback` as a redirect address in the Google console. For forgotten passwords, give the `Smtp…` settings. For the chatbot's AI helper, give `GroqApiKey`.
4. In Amplify, under **Rewrites and redirects**, add this rule so that invitation links open:

   | Source | Target | Type |
   |---|---|---|
   | `</^[^.]+$\|\.(?!(css\|gif\|ico\|jpg\|jpeg\|js\|png\|txt\|svg\|woff\|woff2\|ttf\|map\|json\|webp)$)([^.]+$)/>` | `/index.html` | 200 (Rewrite) |

The database, the archive and the signing secret are kept if you delete the stack, so no wedding is lost by accident. Remove them by hand when you no longer need them.
