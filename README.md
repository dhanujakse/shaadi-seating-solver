# VivahSthan: wedding seating made simple

Share one QR code, let families reply from their phones, and give every guest the right seat.

## Start it on your computer

You need Python 3.11 or newer and Node.js 20 or newer. In PowerShell, in this folder:

```powershell
.\start.ps1
```

Open http://localhost:5173 and choose **Try it with a sample wedding**. The first start takes a few minutes; later ones take seconds.

To scan the QR code with a real phone on the same Wi-Fi, use `.\start.ps1 -Phone`.

If Windows blocks the script, run `powershell -ExecutionPolicy Bypass -File .\start.ps1`.

## How it is used

| Who | What they do |
|---|---|
| Organizer | Creates an account, adds events and a venue, shares the invitation, makes the seating plan, and publishes it |
| Couple | Signs in with the login the organizer makes in Settings. Shares the invitation, sees replies, and sees the plan once it is published |
| Guest | Scans the QR code and fills in one form for the whole family. No app and no login |

## What the seating plan promises

These rules are never broken. If they cannot all be met, the website says why and no plan is saved:

- every guest who is coming gets exactly one chair
- people who need a wheelchair-friendly chair get one
- people who must not share a table do not
- reserved chairs are kept

These are met as well as possible, and the organizer can change how much each one matters: families together, children with their adults, warm seats and short walks for seniors, and not moving people who already have a seat.

## Where things are

```
backend/app/routes/    the API, by screen
backend/app/solver/    the seating planner (Google OR-Tools)
backend/app/repo.py    everything that is saved; SQLite here, DynamoDB on AWS
frontend/src/pages/    one file per screen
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
4. In Amplify, under **Rewrites and redirects**, add this rule so that invitation links open:

   | Source | Target | Type |
   |---|---|---|
   | `</^[^.]+$\|\.(?!(css\|gif\|ico\|jpg\|js\|png\|txt\|svg\|woff\|woff2\|ttf\|map\|json\|webp)$)([^.]+$)/>` | `/index.html` | 200 (Rewrite) |

The database, the archive and the signing secret are kept if you delete the stack, so no wedding is lost by accident. Remove them by hand when you no longer need them.
