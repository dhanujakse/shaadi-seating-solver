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
| `backend/app/outside.py` | Google sign-in and the mail server, both optional |
| `backend/app/workflow.py` | The steps of making a plan |
| `backend/app/solver/` | `places` (measures the hall), `reasons` (why each guest sits where they do, and the rule check), `rules` (the checks), `problem` (a small model and a first plan), `model` (OR-Tools), `engine` (ties them together) |
| `backend/app/guest_file.py` | The guest list file: the empty one, and the strict check of a filled-in one |
| `backend/app/same.py` | Finds people who are listed twice, and joins them |
| `backend/app/assistant/` | The chatbot |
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

- Organizers have an account with their email address. Couples get a username and passcode from the organizer. A couple's username cannot contain @, so it can never take the place of an email account.
- A login is a signed token valid for 12 hours, or 30 days with "Remember me". The user is looked up on every request, so a new password or passcode signs out old sessions at once.
- Anybody can type any email address when signing up, so an address counts as proved only after Google sign-in or a code sent to it. When the owner first signs in with Google, a password set before that stops working.
- Google sign-in must finish in the browser where it began, and Google may only send people back to our own website.
- A code for a forgotten password works once, for ten minutes and five tries. The answer is the same whether or not the email has an account.
- Every ID starts with the ID of its wedding. `access.py` checks all IDs in the address, and someone else's wedding answers 404, the same as one that does not exist.
- Ten wrong passwords lock an account for five minutes.
- The website also hides screens by role, but only for tidiness. The server decides.

### Links

Invitation, change-my-reply and personal links are the record's ID plus a signature made with the server's secret. They hold no names. Each kind of link works for its own purpose only. An invitation link also carries a round number, so "Make a new QR code" stops all older ones.

Changing the secret makes every link and login stop working.

## The life of a reply

The form creates a random submission ID once and reuses it for every retry. The family's record ID is derived from it and is written only if it does not exist yet, so a double tap or a lost connection never counts a family twice. Replies that look alike but have different submission IDs are marked "Maybe sent twice" for the organizer to decide.

A request to sit apart from someone is only a note: it has no name we could check, so it becomes a rule when the organizer sets it. The other wishes (near the stage, the entrance or a restroom, a quiet or a warm table, the family together) are followed at once, with the importance the guest chose. A guest can call one of them a must. It is then mandatory like any other, and stands under "only you can decide these" until the organizer confirms it or makes it a wish.

## Two ways to a guest list

`guestSource` on a wedding says how the organizer gets to know who is coming. It can be changed in Settings at any time.

| | `ask` | `list` |
|---|---|---|
| Who fills in the list | Families, through the invitation | The organizer, with our file |
| The steps on Home | Events, venue, tables, **invite**, who they are, plan, publish | Events, venue, **upload**, who they are, tables, **check the rules**, plan, publish |
| Invitation in the menu | Yes | No |
| Before the first plan | The rules can be opened from Seating | The rules are shown once, with "Make the seating plan" below them |

**The file** has exactly three columns: Name, Family name, Who (Adult, Senior citizen or Child), as Excel or CSV. `check-file` reads it and saves nothing. It refuses other headings, old or password-protected Excel files, macros, files over 2 MB (or 40 MB unpacked) and more than 1,000 people. Each mistake is listed with its row, and a file with one mistake adds nobody. The file is read in memory and never stored.

**Who they are** is asked after that, on one screen, per family: close family or one of the wedding's groups, and who should sit near a restroom, the entrance or the stage. `category` "Family" means "not said yet".

**The same person twice.** Names are compared without capitals, dots and extra spaces, and with the family name ("Meera" of the Iyers is "Meera Iyer"). Vowel signs in Indian scripts count as letters. The server checks every way in: a file, typed names, and one guest by hand. A reply from the invitation is never refused or joined on its own, because that page is public; the organizer sees "may be on your list twice" and decides. Joining keeps the reply, the chair, reserved chairs, wishes and rules of both, and two replies are never joined.

## The life of a seating plan

There are two plans for each event: the **working plan**, which the organizer edits, and the **published plan**, a numbered copy that never changes.

1. **Check.** Simple counting finds impossible cases at once: too few chairs, or too few wheelchair-friendly ones.
2. **Solve.** The result is stored apart from the room.
3. **Finish.** Every rule is checked again by code that does not use OR-Tools, against the guest list as it is at that moment. If the room changed meanwhile, nothing is overwritten. The new seats, the event, a copy of the old seats and the result are saved in one transaction, so a failure halfway leaves the old seats.
   When people have seats already, the website asks for a **proposal** (`previewOnly`): it is kept apart, and only "Confirm & Apply" uses it, after the same check. A proposal for a room or a guest list that has changed since is refused.
4. **Publish.** Refused while anyone lacks a chair or any rule is broken.

Only one plan can be made per event at a time. A lock that expires after three minutes makes sure of that.

| Solver status | What people read |
|---|---|
| `OPTIMAL` | "No better one exists" (only when every step below is proven). When seated guests were kept in place and a wish stayed open, it says "without moving more people" |
| `FEASIBLE` | "It is the best one found in the time allowed" |
| `INFEASIBLE` | The reason, the names, and "Fix it for me" where we can |
| `UNKNOWN` | "Time ran out" |

### When something changes later

`solver/changes.py` compares the guest list with the seats and lists each person whose seat no longer fits:

| Code | Meaning |
|---|---|
| `NO_CHAIR` | Coming, but has no chair |
| `NOT_COMING`, `NO_REPLY` | Has a chair, but said no or has not replied |
| `RULE` | A fixed rule is now broken, such as two people who must be kept apart |
| `NEW_NEEDS` | Family, age or wishes were changed after the seats were given, a restroom was added or moved, or the organizer changed their own rules, and the chair is no longer a good one |

Home, Guests, Invitation and Seating show this list with a blinking "Rearrange the seats" button. The page asks again every minute and whenever it comes back into view, so replies from phones appear too. Rearranging moves the people on the list, and their family only if that brings them together. Everyone else is expensive to move, and the result names whoever did. "Leave them where they are" closes `NEW_NEEDS` only, because the other cases must be solved.

A published plan counts as out of date when anything the couple sees in it has changed: a chair, a name, a table, the date or the venue.

## The planner

The first version asked one yes/no question for every guest and every chair: 160,000 of them for 400 guests and 400 chairs. After 20 seconds it had seated nobody.

The new one:

- counts guests who are identical to the rules (same family, same needs) as a group, and asks how many of each group sit at each table
- starts from a complete plan built in a moment by simple rules, so there is always something to improve
- picks exact chairs at the end

### What decides where people sit

Every requirement is one entry in a list, the registry (`registry.py`, rows `RULE#…` of the event). An entry has an ID that never changes, where it came from (the organizer, an uploaded list, the QR form, a personal link, an own rule, a general preference, the room), whether it is mandatory or a wish, HIGH, MEDIUM or LOW, whether it is active, whether the organizer has to look at it, and when it was made and changed.

The requirement itself stays where it belongs, with the guest, the family or the event. `solver/constraints.py` collects all of them, the registry saves the result after every change and before every plan, and changing an entry of the list changes the record it came from. So there are never two versions of one wish, and sending the same reply twice cannot make two of it. What no longer applies stays in the list as inactive. When nobody said how important a wish is, the event's usual importance counts (medium, unless the organizer changes it) and the entry says so.

**Families** are people who registered together, or whom the organizer put together, also by answering "yes" for a whole list. The same family name alone never groups anybody.

### The order of the optimisation

Mandatory requirements are limits of the model: no plan can break them, and none is ever relaxed by itself. Before solving, `review` looks for mandatory requirements that exclude each other. If the solver proves that no plan exists, a second, smaller model finds the fewest requirements that would have to give way, and the organizer is told which ones, for whom. The seats stay as they were.

Wishes are optimised one step after the other, and what a step reaches becomes a limit for all later ones (`Problem.stages`, `model.improve`):

1. a chair for everyone, and children and wheelchair users with somebody to help
2. HIGH wishes
3. people who have a seat keep it (the "keep seats" setting moves this before HIGH, after LOW, or switches it off)
4. MEDIUM wishes, then LOW ones
5. the fine differences between plans that are equally good so far

So no number of low wishes can outweigh one high wish. Two wishes of the same importance that exclude each other are decided by counting people, or guests before the organizer's rules, or the other way round (`tieBreak`). When people already have seats, the planner first looks for a plan in which nobody moves, and starts from that. Time that is left over goes back to the first step without a proof. A plan is only called the best when the solver proved every step. `solver/report.py` explains the finished plan: what was kept, each wish that was not and why, each person who moved and why, and what is not marked in the room yet. Places nobody marked are never guessed.

The last step uses these costs, from strongest to weakest: leaving a child or a wheelchair user without their family (400), moving someone who already has a seat (150), splitting a family across tables (100), someone who needs a restroom far from one (90), two families who should share a table (80), someone far from the entrance or stage they were meant to be near (45), companions apart (40), away from the table kept for them (15), a cold seat for someone who asked for warmth (12), then crowding and walking distance (1 to 2). The organizer's priorities scale these by 0, 0.4, 1 or 2.5.

**The organizer's own rules** are put together from choices and stored on the event, because a planner cannot follow free text and should not pretend to. "Never share a table" and "a table to themselves" hold always, and "near the stage, entrance or a restroom" and "share a table" are wishes, unless the organizer gives a rule another importance. Whatever is mandatory is checked again by `rules.py` before a plan is saved or published. Two groups are kept apart with one yes/no question per table, not one per pair of guests, so it stays fast with 400 guests.

Measured on an 8-core laptop with the sample wedding:

| Event | Result | Time |
|---|---|---|
| 122 guests | Best possible, proven | about 1 second |
| 355 guests | Best possible, proven | about 3 to 6 seconds |
| 355 guests, a third of them with extra wishes | Everything mandatory kept; not proven to be the best | about 6 seconds, where it is told to stop |
| 400 guests seated, 6 late ones added | Nobody moved | 2 to 4.5 seconds |

Lambda has fewer processors. It will still seat everyone, but the last improvements may be missed within the same time.

## The chatbot

A question goes through these steps, and stops at the first one that answers it:

1. **A change in one sentence** (`orders.py`), such as "Add guest Priya from the Iyer family", "Create event Haldi on 18 January" or "Arjun & Meera, 27 December 2027". It is only prepared: nothing is saved until the organizer chooses "Yes, do it". If any part of the sentence is unclear, the steps are shown instead.
2. **Our own answers** (`answers.py`). Counts come from the database, and steps name the buttons on the screen. Free, at once, and no outside service sees the question. A count is only given if every word was understood, so "how many guests are from Chennai" never gets the number of all guests. A test checks that every button it names is on the website. "How do I use this page?" explains the page the person is on. Numbers come back in Tamil or Hindi when the question is in that language; steps are in English, like the buttons.
3. **An AI model**, if one is set up.
   - *Qwen on Groq* (`helper.py`) only says which of our answers fits. It is sent the question, with guest names, phone numbers and email addresses hidden, and the names of the events.
   - *Ollama or OpenAI* can look things up with the tools in `tools.py`, which check who is asking, and can prepare a change. Nothing is saved until the organizer chooses "Yes, do it". They are sent guest names, but never phone numbers.
4. **A few questions to choose from**, when nothing fits or the service does not answer.

Each person can ask the AI model 60 questions a day (`ASSISTANT_DAILY_LIMIT`), so nobody can use up the credit. Conversations are deleted after a week, or with the wedding. The couple gets counts, but no lists of names and nothing from an unpublished plan.

## Data

One table, with the content of each record stored as JSON.

| `pk` | `sk` | What |
|---|---|---|
| `USER#…` | `META` | Account |
| `W#…` | `META`, `EVENT#…`, `VENUE#…`, `GUEST#…`, `PARTY#…`, `INVITE`, `COUPLE`, `AUDIT#…` | Everything about a wedding |
| `E#…` | `LAYOUT`, `SNAP#…`, `LOCK`, `JOB#…`, `CANDIDATE#…`, `RESULT`, `PLAN#…`, `PARKING`, `RULE#…` | Everything about one event's seating |

`gsi1` (`g1`, `g2`) lists an organizer's weddings. `ttl` removes old jobs. Every record has a revision that changes on each save. A save based on an old revision is refused and tried again, so two people editing at once do not erase each other's work.

## Known limits

- 1,500 chairs per room, 1,000 guests per file and 30 own rules per event.
- If the organizer says that families in a file sit together, two households with the same family name become one family. The file check points this out when a family is larger than 12.
- Password reset by email works only when a mail server is set up. Couples get a new passcode from their organizer.
- Two weddings cannot share a username for their couples.
- Parking at a shared venue counts events of the same wedding only.
