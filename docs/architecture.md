# How VivahSthan works

For developers. To run it, see the [README](../README.md).

## The parts

```mermaid
flowchart LR
  G[Guest phone] & C[Couple] & O[Organizer] --> W[Website<br/>React on Amplify]
  W --> GW[API Gateway] --> API[API Lambda<br/>FastAPI]
  API --> DB[(DynamoDB)]
  API -->|start| SF
  API -->|published plans| S3[(S3)]
  subgraph SF[Step Functions]
    K[Check] --> S[Solve<br/>OR-Tools] --> F[Finish]
    K & S & F -.problem.-> X[Explain]
  end
  SF --> DB
```

On your own computer the same code runs with SQLite instead of DynamoDB and a background thread instead of Step Functions. Nothing else differs, and the API tests run against both databases (DynamoDB is simulated with moto).

| File | Job |
|---|---|
| `backend/app/access.py` | Who is asking, and may they open this wedding? |
| `backend/app/routes/` | The API: `accounts`, `weddings`, `guests`, `seating` |
| `backend/app/repo.py`, `db.py` | What is saved, and the two databases underneath |
| `backend/app/security.py` | Passwords, logins and signed links |
| `backend/app/workflow.py` | The steps of making a plan |
| `backend/app/solver/` | `rules` (the checks), `problem` (a small model and a first plan), `model` (OR-Tools), `engine` (ties them together) |
| `backend/app/templates.py` | Ready-made rooms, and "Fix it for me" |
| `frontend/src/api.ts` | Every call to the server |

## Who may do what

| | Organizer | Couple | Guest |
|---|---|---|---|
| Change events, guests, rooms | Own weddings | No | No |
| Share the invitation, see replies | Yes | Own wedding | No |
| See phone numbers and "keep us apart" notes | Yes | No | No |
| See a seating plan | Always | Once published | No |
| Register or change a family | Yes | No | With their link |

- A login is a signed token valid for 12 hours. The user is looked up on every request, so a new passcode signs out old sessions at once.
- Every ID starts with the ID of its wedding. `access.py` checks all IDs in the address, and someone else's wedding answers 404, the same as one that does not exist.
- Ten wrong passwords lock an account for five minutes.
- The website also hides screens by role, but only for tidiness. The server decides.

### Links

Invitation, change-my-reply and personal links are the record's ID plus a signature made with the server's secret. They hold no names. Each kind of link works for its own purpose only. An invitation link also carries a round number, so "Make a new QR code" stops all older ones.

Changing the secret makes every link and login stop working.

## The life of a reply

The form creates a random submission ID once and reuses it for every retry. The family's record ID is derived from it and is written only if it does not exist yet, so a double tap or a lost connection never counts a family twice. Replies that look alike but have different submission IDs are marked "Maybe sent twice" for the organizer to decide.

A request to sit apart from someone is only a note. It becomes a rule when the organizer sets it, so a public form cannot control the seating.

## The life of a seating plan

There are two plans for each event: the **working plan**, which the organizer edits, and the **published plan**, a numbered copy that never changes.

1. **Check.** Simple counting finds impossible cases at once: too few chairs, or too few wheelchair-friendly ones.
2. **Solve.** The result is stored apart from the room.
3. **Finish.** Every rule is checked again by code that does not use OR-Tools, against the guest list as it is at that moment. If the room changed meanwhile, nothing is overwritten.
4. **Publish.** Refused while anyone lacks a chair or any rule is broken.

Only one plan can be made per event at a time. A lock that expires after three minutes makes sure of that.

| Solver status | What people read |
|---|---|
| `OPTIMAL` | "This is the best possible plan" (only when proven) |
| `FEASIBLE` | "Every rule is met. This is the best plan we found in the time allowed" |
| `INFEASIBLE` | The reason, the names, and "Fix it for me" where we can |
| `UNKNOWN` | "Time ran out" |

## The planner

The first version asked one yes/no question for every guest and every chair: 160,000 of them for 400 guests and 400 chairs. After 20 seconds it had seated nobody.

The new one:

- counts guests who are identical to the rules (same family, same needs) as a group, and asks how many of each group sit at each table
- starts from a complete plan built in a moment by simple rules, so there is always something to improve
- picks exact chairs at the end

Costs, from strongest to weakest: leaving a child or a wheelchair user without their family (400), moving someone who already has a seat (150), splitting a family across tables (60), companions apart (40), a cold seat for someone who asked for warmth (12), then crowding and walking distance (1 to 2). The organizer's priorities scale these by 0, 0.4, 1 or 2.5.

Measured on an 8-core laptop with the sample wedding:

| Event | Result | Time |
|---|---|---|
| 120 guests, 130 chairs | Best possible, proven | about 1 second |
| 357 guests, 420 chairs | All 94 families together; within about 1.2% of the best score possible | about 7 seconds, where it is told to stop |

Lambda has fewer processors. It will still seat everyone, but the last improvements may be missed within the same time.

## Data

One table, with the content of each record stored as JSON.

| `pk` | `sk` | What |
|---|---|---|
| `USER#…` | `META` | Account |
| `W#…` | `META`, `EVENT#…`, `VENUE#…`, `GUEST#…`, `PARTY#…`, `INVITE`, `COUPLE`, `AUDIT#…` | Everything about a wedding |
| `E#…` | `LAYOUT`, `SNAP#…`, `LOCK`, `JOB#…`, `CANDIDATE#…`, `RESULT`, `PLAN#…`, `PARKING` | Everything about one event's seating |

`gsi1` (`g1`, `g2`) lists an organizer's weddings. `ttl` removes old jobs. Every record has a revision that changes on each save. A save based on an old revision is refused and tried again, so two people editing at once do not erase each other's work.

## Known limits

- 1,500 chairs per room and 1,000 guests per import.
- No password reset by email. An organizer who forgets a password needs help from whoever runs the database.
- Two weddings cannot share a username for their couples.
- Parking at a shared venue counts events of the same wedding only.
