# SmartLearn

**A learning management system for a whole college, with a tutor that answers only from the teachers' own notes.**

Final-year project, Computer Science and Engineering, Bengal College of Engineering and Technology, Durgapur, session 2026–27.

![The first page of a student: what to do first, attendance and work](docs/screenshots/student-today.jpg)

A college runs on many small tools: a register on paper, marks in a spreadsheet, notes in a chat group, notices on a board. Nobody sees the
whole picture, and the same data is typed again and again. SmartLearn puts all of it into one website with four workspaces, for students,
teachers, heads of department (HODs) and administrators, on one database with clear rules about who may see and change what.

On top of that sits a tutor. It answers questions from the notes of the student's own subjects, shows the sentence every statement rests on,
and says so when the notes do not cover a question. It runs on your own computer: no account, no key, no cost, and no question leaves the
building. It never gives a mark and never changes a record.

Everything except the tutor's explanations works on any ordinary computer. For the explanations you choose between a graphics card, the
processor alone, or a hosted model.

---

## Contents

1. [What it can do](#1-what-it-can-do)
2. [How it works](#2-how-it-works)
3. [Choose your setup](#3-choose-your-setup)
4. [Setup A: with Docker](#4-setup-a-with-docker)
5. [Setup B: without Docker](#5-setup-b-without-docker)
6. [First sign-in](#6-first-sign-in)
7. [The AI: what it does and how to check it](#7-the-ai-what-it-does-and-how-to-check-it)
8. [Tuning the AI](#8-tuning-the-ai)
9. [Tuning the server and the database](#9-tuning-the-server-and-the-database)
10. [From an empty college to a running class](#10-from-an-empty-college-to-a-running-class)
11. [Phones on the Wi-Fi](#11-phones-on-the-wi-fi)
12. [Backups and updates](#12-backups-and-updates)
13. [When something does not work](#13-when-something-does-not-work)
14. [Working on the code](#14-working-on-the-code)
15. [Limits](#15-limits)
16. [All documents](#16-all-documents)

---

## 1. What it can do

| Who | What |
| --- | --- |
| **Student** | Today's work in the order to do it, subjects with notes and past papers, search inside the notes, a map of each subject, spaced practice, focus sessions, assignments, quizzes that survive a lost connection, QR check-in, an attendance and marks planner, result sheet, correction requests, calendar and the tutor |
| **Teacher** | Today's jobs, attendance by keyboard or phone, QR check-in, class questions on the projector, assignments, quizzes and examinations, suggested comments while marking, question drafts, the subject map, and answers to correction requests |
| **HOD** | Subjects, teachers, students and timetable of every section of the department, attendance, results and reports, and teaching like any teacher |
| **Administrator** | People, departments, branches, batches, semesters and sections, the end of a semester with undo, reopening for corrections, settings and the audit log |

`Ctrl+K` finds pages, subjects, assignments and words in the notes, `?` shows the keyboard shortcuts. Every page has a light and a dark theme and works on a phone.
Administrators and HODs choose branch, year and section once, and the lists follow.

| | |
| --- | --- |
| ![Subject map with the student's own state of each concept](docs/screenshots/subject-map.jpg) | ![Tutor answer with the note it rests on](docs/screenshots/tutor.jpg) |
| A map of the subject with the student's own progress | The tutor shows where each statement comes from |

**The words of the app**

| Word | Meaning | Example |
| --- | --- | --- |
| Department | Employs teachers and has a HOD | Computer Science and Engineering |
| Branch | What a student is admitted to | B.Tech CSE |
| Batch | Students of a branch who started in the same year | 2023-2027 |
| Section | A class group of a batch in one semester | Section B |
| Subject | What is taught | CS701 Artificial Intelligence |

## 2. How it works

```mermaid
flowchart LR
  B[Browser<br/>React] -->|HTTPS, JSON| A[App and API<br/>Node.js, Express]
  A -->|SQL| D[(PostgreSQL<br/>with pgvector)]
  A -->|allowed notes only| I[AI service<br/>Python, FastAPI]
  I --> D
  I --> M[Language model<br/>Qwen3.5 4B]
  I --> S[Search model<br/>bge-small]
```

| Part | Made with | Folder |
| --- | --- | --- |
| Web app | React 18, TypeScript, Vite, Tailwind CSS 4 | [`client/`](client) |
| API | Node.js, Express, TypeScript, zod | [`server/`](server) |
| Database | PostgreSQL 18 with pgvector | [`server/src/db/schema.sql`](server/src/db/schema.sql) |
| AI service | Python, FastAPI, llama.cpp | [`ai-service/`](ai-service) |
| Containers | Docker Compose | [`compose.yaml`](compose.yaml), [`docker/`](docker) |

The server decides for every request who may do what. Attendance, marks and notes work without the AI service: if it is off, only the AI
features say so. More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## 3. Choose your setup

There are two decisions: **how to run it**, and **what the tutor runs on**.

**How to run it**

| | Setup A: Docker | Setup B: without Docker |
| --- | --- | --- |
| Good for | Trying it, a server, teammates | Changing the code |
| Install first | Docker | Node.js, Python, PostgreSQL |
| Start | `docker compose up -d` | `npm run dev` |
| Address | http://localhost:8080 | http://127.0.0.1:5173 |
| Tested on | Windows 11 | Windows 11 |

Linux and Mac should work with Docker, but nobody has tried it yet.

**What the tutor runs on**

| | Quotes only | Processor only | Graphics card | Hosted model |
| --- | --- | --- | --- | --- |
| What the tutor does | Shows the fitting sentences of the notes | Explains, with quotes | Explains, with quotes | Explains, with quotes |
| Needs | Nothing | 16 GB of memory in the computer | An NVIDIA card with 4 GB. Without Docker also AMD and Intel | A key from a provider, internet, money |
| Download | Nothing | 3.1 GB model, and with Docker 0.3 GB engine | 3.1 GB model, and with Docker 2.7 GB engine | Nothing |
| One answer | At once | about 30 seconds | about 7 seconds | Depends on the provider |
| Summary of a note, first reader | At once, as quotes | about 3 minutes | about 16 seconds | Not measured |
| Comments on a piece of work | Not available | about 2 minutes | about 20 seconds | Never: student work stays here |
| Drafting two questions | Simple gap questions | about 2 minutes | about 16 seconds | Not measured |

Measured on one laptop with an i7-13700HX processor, 16 GB of memory and an RTX 4050 card with 6 GB. The processor numbers come from the engine
for graphics cards with the card switched off. The smaller engine for processors is set up but has not been run yet. **Start with quotes only.** Everything else works at
once, and you can add the model later without losing anything.

---

## 4. Setup A: with Docker

### 4.1 Install Docker and Git

| System | What to do |
| --- | --- |
| Windows 10 or 11 | Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and keep "Use WSL 2" ticked, then [Git](https://git-scm.com/downloads). Restart when asked, start Docker Desktop once and wait for "Engine running" |
| Mac | Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) and Git |
| Linux | Install [Docker Engine](https://docs.docker.com/engine/install/) with the Compose plugin, and Git. Add yourself to the group: `sudo usermod -aG docker $USER`, then sign in again |

Check it. Both commands have to answer with a version, Compose with 2.30 or newer:

```bash
docker --version
docker compose version
```

Leave 5 GB of disk space free, or 12 GB with the tutor's model.

### 4.2 Get the code and start it

```bash
git clone https://github.com/KishoreCodes0606/LMS-System.git
cd LMS-System
docker compose up -d --build
```

The first start downloads and builds for a few minutes. Later ones take seconds. Then:

```bash
docker compose ps
```

`app`, `database` and `ai` have to say `healthy`. Open **http://localhost:8080**. You see the sign-in page, but there is no account yet.

### 4.3 Put something in

Choose **one**:

```bash
# Demo data: 36 students, 5 staff, notes, marks. It REPLACES everything in the database.
docker compose exec app node dist/seed.js
```

```bash
# A real college: only the first administrator. The password is shown once.
docker compose exec app node dist/createAdmin.js "Full Name" name@college.edu ADM-001
```

Go on with [First sign-in](#6-first-sign-in). The tutor quotes the notes for now.

### 4.4 Settings

Settings live in a file named `.env` next to `compose.yaml`. Make it from the example:

```bash
cp .env.example .env
```

On Windows without Git Bash: `copy .env.example .env`. A line that starts with `#` is off. After every change:

```bash
docker compose up -d
```

**Before real data goes in**, set these four to long random values, before the very first start:

```ini
DATABASE_PASSWORD=
AI_SERVICE_KEY=
LOCAL_AI_KEY=
JWT_SECRET=
```

This command makes one: `docker compose exec app node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
`DATABASE_PASSWORD` counts only when the database is made. It may hold letters and digits, no `@`, `:` or `/`.

### 4.5 The tutor on a graphics card

Needs an NVIDIA card with 4 GB or more.

**1. Check that Docker sees the card.** Windows: a current NVIDIA driver is enough. Linux: install the
[NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html) first.

```bash
docker compose --profile tutor run --rm --no-deps --entrypoint nvidia-smi model
```

A table with the name of your card means yes. This downloads the engine (2.7 GB), which you need anyway.

**2. Get the model files**, about 3.1 GB, once. They land in `models/` and are checked against their published checksums. Run it again if the
download breaks off, it continues.

```bash
docker compose run --rm get-models
```

**3. Turn it on.** In `.env`:

```ini
COMPOSE_PROFILES=tutor
```

```bash
docker compose up -d
```

**4. Wait** one to two minutes while the model is read, then [check it](#72-is-the-model-running). The tutor changes over by itself.

### 4.6 The tutor on the processor only

For computers without a suitable card. Slower, the same answers.

**1. Give Docker enough memory.** It was measured with 8 GB for Docker, of which the model held 2.5 GB. Docker Desktop on Windows takes half of the
computer's memory by itself. For more, write this
into the file `.wslconfig` in your user folder, then run `wsl --shutdown` and start Docker Desktop again:

```ini
[wsl2]
memory=10GB
```

On a Mac: Docker Desktop, Settings, Resources.

**2. Get the model files**, as above:

```bash
docker compose run --rm get-models
```

**3. Turn it on.** In `.env`:

```ini
COMPOSE_PROFILES=tutor
COMPOSE_PATH_SEPARATOR=:
COMPOSE_FILE=compose.yaml:compose.cpu.yaml
```

```bash
docker compose up -d
```

`compose.cpu.yaml` brings an engine for processors (0.3 GB) and patient settings: one student at a time and longer waiting times. Set
`LOCAL_THREADS` to the number of **real** cores of your processor, 8 at most: more did not help in our measurement.

### 4.7 The tutor with a hosted model

Any service with the interface of OpenAI, with "structured outputs" (JSON schema). In `.env`:

```ini
OPENAI_API_KEY=your-key
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini
```

Questions and note passages then go to that company. **Student work never does**: comments while marking need a model of your own. If both are
there, your own model comes first. This way is covered by tests with a stand-in, but was not tried with a real provider.

### 4.8 Every day

| What | Command |
| --- | --- |
| Start, or apply changed settings | `docker compose up -d` |
| Stop, keep all data | `docker compose down` |
| What runs | `docker compose ps` |
| What the app says | `docker compose logs -f app` (also `ai`, `model`, `database`) |
| Restart one part | `docker compose restart app` |
| Look into the database | `docker compose exec database psql -U smartlearn` |
| **Delete all data for good** | `docker compose down --volumes` |

The containers start again with Docker, until you stop them with `down`.

---

## 5. Setup B: without Docker

This is how the project is developed. The scripts for the database and the model are for Windows, see [5.7](#57-linux-and-mac) for others.

### 5.1 Install

| Program | Version | Check |
| --- | --- | --- |
| [Git](https://git-scm.com/downloads) | any | `git --version` |
| [Node.js](https://nodejs.org) | 22 or newer, developed on 24 | `node --version` |
| [Python](https://www.python.org/downloads/) | 3.10 or newer, developed on 3.13. Tick "Add to PATH" | `python --version` |
| [PostgreSQL](https://www.postgresql.org/download/) | 18, or use 5.3 b | `psql --version` |

### 5.2 Get the code

```bash
git clone https://github.com/KishoreCodes0606/LMS-System.git
cd LMS-System
npm run install:all
```

`install:all` fetches the libraries of all parts. If `pip` complains, make an environment first and keep it active in every terminal you use:

```bash
python -m venv .venv
.venv\Scripts\activate
```

### 5.3 The database

**a) PostgreSQL installed on Windows.** pgvector does not come with it: download `vector.v...-pg18.zip` from
[pgvector for Windows](https://github.com/andreiramani/pgvector_pgsql_windows/releases) and copy its folders into
`C:\Program Files\PostgreSQL\18`. Then, in a terminal opened **as administrator**:

```bash
npm run db:setup
```

It makes the role and database `smartlearn` and turns pgvector on. For a moment it lets local programs in without a password, restarts
PostgreSQL, and puts your setting back.

**b) Only the database in Docker**, the shortest way:

```bash
docker run -d --name smartlearn-db -p 127.0.0.1:5432:5432 -e POSTGRES_USER=smartlearn -e POSTGRES_PASSWORD=smartlearn -v smartlearn-pgdata:/var/lib/postgresql pgvector/pgvector:pg18
docker exec smartlearn-db psql -U smartlearn -c "CREATE EXTENSION IF NOT EXISTS vector"
```

If port 5432 is taken, use for example `127.0.0.1:5433:5432` and set `DATABASE_URL` to port 5433 in **both** `server/.env` and
`ai-service/.env`, see [9](#9-tuning-the-server-and-the-database).

### 5.4 Start

```bash
npm run dev
```

This starts three programs in one terminal: the API on port 4000, the web app on 5173 and the AI service on 8000. In a second terminal, choose
one:

```bash
npm run db:seed                                                  # demo data. REPLACES everything in the database
npm run create-admin -- "Full Name" name@college.edu ADM-001     # or a real college: the first administrator
```

Open **http://127.0.0.1:5173**. `Ctrl+C` in the first terminal stops everything.

### 5.5 The tutor on a graphics card

```bash
npm run ai:models
```

Once, about 3.1 GB: the engine and both model files, checked against their published checksums, into `models/`. Start `npm run dev` again. The
engine uses Vulkan, so NVIDIA, AMD and Intel cards with 4 GB can work; it was tried on NVIDIA. It takes the separate card by itself, also in a
laptop with two.

If it takes the wrong one, list them and name yours:

```bash
models\llama\llama-server.exe --list-devices
```

```ini
# ai-service/.env
LOCAL_DEVICE=Vulkan1
```

### 5.6 The tutor on the processor only

Get the files with `npm run ai:models` as above. Then make `ai-service/.env`:

```ini
LOCAL_DEVICE=cpu
LOCAL_THREADS=8
LOCAL_SEATS=1
LOCAL_CONTEXT=6144
LOCAL_SLOWEST_SPEED=4
LOCAL_WAIT_SECONDS=60
```

and add this to `server/.env`:

```ini
AI_PATIENCE=2
```

Start `npm run dev` again. The patience settings matter: without them the app gives up before a slow computer has finished, and shows quotes.

### 5.7 Linux and Mac

Not tried yet. The parts are the same, only two scripts differ:

- In Docker on Linux the containers write as user 1000. If yours is another, make the two shared folders first:
  `mkdir -p models backups && sudo chown 1000:1000 models backups`.
- Database: use 5.3 b, or make the role, the database and `CREATE EXTENSION vector` by hand.
- Model: `cd ai-service && python -m app.get_models` fetches the two model files. Install [llama.cpp](https://github.com/ggml-org/llama.cpp)
  and set `LLAMA_SERVER` in `ai-service/.env` to the path of its `llama-server`.

### 5.8 The built version

`npm run dev` is for development. This is the fast version, app and API at one address:

```bash
npm run build
npm start          # http://127.0.0.1:4000
npm run ai         # in a second terminal: the AI service
```

---

## 6. First sign-in

**With demo data** the sign-in page offers the accounts. The password of all of them is `Passw0rd!`.

| Role | Email | Try this |
| --- | --- | --- |
| Student | `student@smartlearn.edu` | Ask the tutor "Why are positional encodings needed?" |
| Teacher | `teacher@smartlearn.edu` | Mark "Explain self-attention" with suggested comments, answer the two corrections |
| Teacher | `swarup.hazra@smartlearn.edu`, `rita.sen@smartlearn.edu` | Other subjects, to see what stays hidden |
| HOD | `hod.cse@smartlearn.edu` | Class setup |
| Administrator | `admin@smartlearn.edu` | Academic setup, audit log |

**Without demo data** sign in with the administrator you made. The app asks for a password of your own first. That happens to everybody whose
password somebody else chose.

> Never open an installation with demo accounts to others with real data in it: everybody knows this password.

---

## 7. The AI: what it does and how to check it

### 7.1 What it does

| Feature | Who | How it is kept honest |
| --- | --- | --- |
| **Tutor** | Student, teacher | Reads only notes this person may open. Each sentence needs an exact quote. Code looks the quote up and drops the sentence if it is not there. A second look drops sentences that say more than their quote |
| **Summary** of a note | Everybody who may read it | One part for each section, compared with that section. Where it says more, the note speaks for itself |
| **Question drafts** | Teacher | The model has to answer its own question without the key. Only questions with exactly one right option stay, and the teacher decides about each |
| **Comments while marking** | Teacher | Your own model only, no names. A correction needs two opinions. The teacher picks, edits and gives the mark, and the student sees that AI helped |

Two models do this. **Qwen3.5 4B** (3.0 GB, Q4_K_M) writes and checks. **bge-small-en-v1.5** (37 MB) finds the passages that fit a question. Both
run in [llama.cpp](https://github.com/ggml-org/llama.cpp). How often they are right, on small test sets, is in
[ai-service/eval/RESULTS.md](ai-service/eval/RESULTS.md).

The tutor does not read past papers, because a question is not a fact, and it does not know what is outside the notes.

### 7.2 Is the model running?

With Docker:

```bash
docker compose exec ai python -c "import urllib.request as u; print(u.urlopen('http://127.0.0.1:8000/health').read().decode())"
```

Without Docker open http://127.0.0.1:8000/health. Look at two values:

| Value | Meaning |
| --- | --- |
| `"tutor_provider": "local"` | Your own model answers |
| `"tutor_provider": "quotes"` | No model. With `"tutor_loading": true` it is still being read |
| `"tutor_provider": "openai"` | A hosted model answers |
| `"embedding_provider": "bge-small-en-v1.5"` | The good search |
| `"embedding_provider": "offline-hash"` | The simple search by words, without a search model |

Is it on the graphics card? `nvidia-smi` shows about 3.6 GB in use with the usual settings.

### 7.3 Notes for the tutor

A teacher opens a subject, **Materials**, **Add material**, and chooses a PDF, TXT, MD or CSV file of up to 10 MB. "Tutor can read it" appears
after some seconds. The tutor gets better with:

- **Real text.** A scan or a photo has none. If you cannot mark the words in a PDF viewer, the tutor cannot read them.
- **Headings with numbers**, such as `2. Flow control`. Each heading starts a new passage.
- **Full sentences.** Bullet words like "fast, reliable" cannot be quoted as an answer.
- **One topic in one file**, with a title that says it.

After a change of the search model the notes are prepared again by themselves. For a single one: "Prepare for the tutor again".

---

## 8. Tuning the AI

With Docker the settings go into `.env` and `docker compose up -d` applies them. Without Docker they go into `ai-service/.env`
([example](ai-service/.env.example)) and `npm run dev` has to be started again.

### 8.1 Ready-made settings

Numbers from the RTX 4050. "Together" is the speed when every seat is taken: more seats, more work done in total.

| Your card | Settings | Memory used | Speed |
| --- | --- | --- | --- |
| 4 GB | `LOCAL_SEATS=1` `LOCAL_CONTEXT=6144` | 3.3 GB | 44 tokens a second |
| 6 GB, **the default** | `LOCAL_SEATS=2` `LOCAL_CONTEXT=12288` | 3.6 GB | 72 together |
| 6 GB, more students | `LOCAL_SEATS=4` `LOCAL_CONTEXT=24576` | 4.1 GB | 106 together |
| 3 GB, or shared with other programs | `LOCAL_SEATS=1` `LOCAL_CONTEXT=6144` `LOCAL_GPU_LAYERS=24` | 2.6 GB | 19 |
| 2 GB | `LOCAL_SEATS=1` `LOCAL_CONTEXT=6144` `LOCAL_GPU_LAYERS=12` | 1.5 GB | 9, hardly faster than the processor |
| None | [4.6](#46-the-tutor-on-the-processor-only) or [5.6](#56-the-tutor-on-the-processor-only) | none | 9 |

A token is about three quarters of a word. For slow settings, from `LOCAL_GPU_LAYERS=24` down, also set `LOCAL_SLOWEST_SPEED` and `AI_PATIENCE`, as in 5.6.

### 8.2 Every setting

| Setting | Default | What it does |
| --- | --- | --- |
| `LOCAL_AI` | `on` | `off` starts no model. With Docker leave `COMPOSE_PROFILES` out instead |
| `LOCAL_DEVICE` | `auto` | `cpu`, or the name of a card. Only without Docker |
| `LOCAL_GPU_LAYERS` | `99` | How many of the model's layers are on the card. 99 is all. Lower it when the memory is not enough |
| `LOCAL_SEATS` | `2` | How many people are answered at the same time |
| `LOCAL_CONTEXT` | `12288` | Tokens the model holds, for **all seats together**. Keep 6144 for each seat. With less, long answers break off |
| `LOCAL_THREADS` | automatic, with `compose.cpu.yaml` 8 | Processor threads. Real cores, not twice as many |
| `LOCAL_WAIT_SECONDS` | `20` | How long somebody waits for a free seat before getting quotes |
| `LOCAL_SLOWEST_SPEED` | `18` | Tokens a second to expect in the worst case. The time limit of an answer is worked out from it. Too high: answers are given up. Too low: a broken model is noticed late |
| `LLM_TIMEOUT_SECONDS` | `40` | The shortest time limit, also for a hosted model |
| `LOCAL_CHAT_MODEL` | `Qwen3.5-4B-Q4_K_M.gguf` | Another model file in `models/` |
| `LOCAL_EXTRA_ARGS` | empty | More options for `llama-server`, for example `--flash-attn on`. Only without Docker |
| `AI_PATIENCE` | `1` | Multiplies all waiting times of the **server** for the AI, up to 4. No answer may take longer than 5 minutes. With Docker in `.env`, otherwise in `server/.env` |
| `AI_AT_ONCE` | `2` | Requests of one person that may run together. Server, as above |
| `AI_IN_TEN_MINUTES` | `40` | Requests of one person in ten minutes. Server, as above |
| `LOCAL_CHAT_URL`, `LOCAL_EMBED_URL`, `LOCAL_AI_KEY` | empty | Models that already run elsewhere, for example on a stronger computer, and their key. Compose sets the addresses itself |
| `MODELS_DIR`, `LLAMA_SERVER` | `models/` | Where the files and the engine are. Only without Docker |
| `LOCAL_CHAT_PORT`, `LOCAL_EMBED_PORT` | `8091`, `8092` | Ports of the two models. Only without Docker |
| `OPENAI_API_KEY`, `OPENAI_BASE_URL`, `OPENAI_MODEL`, `EMBEDDING_MODEL` | empty | A hosted model, see [4.7](#47-the-tutor-with-a-hosted-model) |

### 8.3 Another language model

1. Put a GGUF file into `models/`. It has to be a chat model. Bigger ones write better and need more memory: as a rule, the size of the file plus
   0.6 GB.
2. Set `LOCAL_CHAT_MODEL` to its name.
3. Start again, and **measure before anybody uses it**. The rules of the tutor were written for the present model.

### 8.4 Measuring

Without Docker, with the model running:

```bash
npm run ai:eval                                  # the tutor: 46 questions, right answers, quotes, refusals, seconds
python ai-service/eval/questions.py networks     # question drafts, to read by hand
python ai-service/eval/feedback.py final         # comments on work with planted mistakes
python ai-service/eval/summaries.py systems      # summaries, to read by hand
```

If the database is not at the usual address, set `DATABASE_URL` in the terminal first. Compare with
[RESULTS.md](ai-service/eval/RESULTS.md). Do not trust the numbers alone: once every check was passed, and a summary still stopped after the
first page. Read some answers.

### 8.5 Rules in the code

These decide how careful the tutor is. Change one only together with a measurement.

| Where | Value | Meaning |
| --- | --- | --- |
| `ai-service/app/service.py` | `CHUNK_SIZE` 900, `CHUNK_OVERLAP` 150 | Length of a passage in letters |
| `ai-service/app/store.py` | `MIN_SCORE` 0.5 | How near a passage has to be to count. Higher: more refusals. Lower: more wrong passages |
| `ai-service/app/tutor.py` | `MAX_POINTS` 6 | Sentences in one answer |
| `ai-service/app/summary.py` | `SECTIONS` 12 | Sections of a note that are summarised |
| `ai-service/app/feedback.py` | `SAME_SUBJECT` 0.72 | How alike two sentences have to be to be compared |

A new passage length counts for notes that are prepared afterwards, so choose "Prepare for the tutor again" or load the demo data again.

---

## 9. Tuning the server and the database

Nothing here is needed for a start. With 4,000 students at the same time the defaults answered nearly everything in less than 0.15 seconds, see
[docs/TESTING.md](docs/TESTING.md).

With Docker in `.env`, without Docker in `server/.env` ([example](server/.env.example)). A dash means that Docker sets it itself.

| Setting | Default | In Docker | What it does |
| --- | --- | --- | --- |
| `APP_PORT` | `8080` | yes | Address of the app: http://localhost:8080 |
| `PORT` | `4000` | – | Port of the API. Set `API_PORT` in `client/.env` to the same |
| `API_URL` | port of `API_PORT` on this computer | – | Only for `npm run dev`, when the API runs elsewhere. In `client/.env` |
| `HOST` | `127.0.0.1` | – | Who may connect. Leave it, and use [the Wi-Fi mode](#11-phones-on-the-wi-fi) |
| `PUBLIC_ADDRESS`, `WIFI_PORT` | empty, `4443` | yes | For [phones](#11-phones-on-the-wi-fi) |
| `DATABASE_URL` | `postgres://smartlearn:smartlearn@127.0.0.1:5432/smartlearn` | – | Also in `ai-service/.env` |
| `DATABASE_PASSWORD` | `smartlearn` | yes | Counts when the database is made |
| `DATABASE_POOL` | `20` | yes | Connections to the database |
| `DATABASE_MEMORY` | `512MB` | yes | Memory of PostgreSQL (`shared_buffers`). A quarter of the server's memory is usual |
| `DATABASE_CACHE` | `2GB` | yes | What PostgreSQL expects the system to cache. Half of the memory |
| `DATABASE_WORK_MEMORY` | `8MB` | yes | Memory for one sorting step |
| `PASSWORD_THREADS` | `4` | yes | Threads that check passwords. More let more people sign in at the same moment |
| `JWT_SECRET` | made by itself | yes | Signs the logins. A new one signs everybody out |
| `AI_SERVICE_KEY` | a fixed one | yes | Shared by the server and the AI service |
| `AI_SERVICE_URL` | `http://127.0.0.1:8000` | – | Where the AI service is |
| `UPLOAD_DIR`, `BACKUP_DIR`, `WEB_DIR` | `server/uploads`, `backups`, `client/dist` | – | Folders |
| `SECRET_FILE` | `server/.secret` | – | Where a secret made by the server is kept |
| `LAN_PORT`, `PUBLIC_PORT`, `CERT_DIR`, `TLS_CERT_FILE`, `TLS_KEY_FILE` | `4443`, own certificate | – | Wi-Fi mode |
| `PG_BIN` | found by itself | – | Folder with `pg_dump`, for backups |

The name of the college, the required attendance and the defaults for examinations are set inside the app: **Administrator, Settings**. The crest is
one file, `client/public/assets/bcet-logo.png`.

---

## 10. From an empty college to a running class

1. **Administrator, Academic setup**: departments, branches, batches, semesters and sections.
2. **Administrator, Users and roles**: HODs and teachers. Each gets a password that works once.
3. **HOD or administrator, Class setup**: subjects, and the branch plan with the subjects of each semester.
4. **Class setup, one section**: subjects from the plan, a teacher for each, students as a pasted list, and the timetable. The page says what is
   still missing.

| Who | May change |
| --- | --- |
| Administrator | Everything. Only they finish a semester or reopen a finished section |
| HOD of the students' branch | Subjects, teachers, timetable, placement and electives of its sections |
| HOD of the subject | The subject itself, its notes for all sections and its map |
| Teacher of the class, HODs included | Attendance, assignments, quizzes, class questions and marks |

- Students get the compulsory subjects of their section by themselves. Electives, repeated and dropped subjects are a person's decision, which the
  automatic enrolment never undoes.
- **Finish this semester** moves a batch on. The old records are locked by the database itself and stay readable. It can be undone until the
  new semester has records. One finished section can be opened for up to 14 days, with a written reason, to correct marks and attendance.
- **Corrections**: a student reports a wrong attendance record or mark. The class teacher changes it, or keeps it and says why.

---

## 11. Phones on the Wi-Fi

The camera of a phone needs HTTPS, so the QR check-in needs this mode.

**1. Find the address of your computer** in the Wi-Fi. Windows: `ipconfig`, "IPv4 Address". Linux: `hostname -I`. Mac: `ipconfig getifaddr en0`.

**2. Start it.** With Docker, in `.env`, with your address:

```ini
PUBLIC_ADDRESS=192.168.1.20
```

```bash
docker compose -f compose.yaml -f compose.wifi.yaml up -d --build
```

With the processor-only setup add `-f compose.cpu.yaml` before `up`. Without Docker:

```bash
npm run build
npm run start:wifi
```

**3. On the phone** open `https://192.168.1.20:4443`, with your address. It warns once, because the computer made its own certificate. Android:
Advanced, Proceed. iPhone: Show Details, visit this website.

If the phone finds nothing: both have to be in the same Wi-Fi, a firewall has to allow port 4443 (Windows asks at the first start), and some
college networks keep devices apart. Then use the hotspot of a phone.

Everybody in the network can reach the sign-in page. For real use put a proper certificate in front, or set `TLS_CERT_FILE` and `TLS_KEY_FILE`.

---

## 12. Backups and updates

A backup is a folder `backups/<date>` with the database and every uploaded file.

| | With Docker | Without Docker |
| --- | --- | --- |
| Make one | `docker compose exec app node dist/backup.js backup` | `npm run backup` |
| Put one back: stop | `docker compose stop app` | `Ctrl+C` |
| … restore | `docker compose run --rm app node dist/backup.js restore <date> --yes` | `npm run restore -- <date> --yes` |
| … start | `docker compose up -d` | `npm run dev` |

Restoring saves what is there now first. A backup from one setup can be restored in the other. **Try it once before you need it**, keep copies on
another disk, and protect them like the database: they hold personal data.

Every night at 2 on Linux, with `crontab -e`:

```cron
0 2 * * * cd /path/to/LMS-System && docker compose exec -T app node dist/backup.js backup
```

On Windows make a daily task in the Task Scheduler that runs the same `docker compose` command in the project folder.

**Update** to a new version. Make a backup first. The database gets new tables and columns by itself, and data stays.

```bash
git pull
docker compose up -d --build          # with Docker
npm run install:all && npm run dev    # without Docker
```

---

## 13. When something does not work

| What you see | Why, and what to do |
| --- | --- |
| `port is already allocated` | Another program uses it. Set `APP_PORT=8090` in `.env`. Without Docker: `PORT` in `server/.env` and the same `API_PORT` in `client/.env` |
| `Cannot connect to the Docker daemon` | Docker Desktop is not running |
| `container ... is unhealthy` | `docker compose logs app` or `ai`. The last lines say why |
| `password authentication failed` after a change of `DATABASE_PASSWORD` | The old database keeps its password. Set it back, or, if there is nothing to keep, `docker compose down --volumes` |
| `ECONNREFUSED 127.0.0.1:5432` | PostgreSQL is not running, or on another port. Check `DATABASE_URL` |
| `extension "vector" is not available` | pgvector is missing, see [5.3](#53-the-database) |
| The page is empty or old after an update | `Ctrl+F5` |
| Too many wrong passwords | Wait 15 minutes, or restart the app |
| Password forgotten | An administrator sets a new one under Users and roles. There is no email |
| **Tutor**: "Quoted from your notes" and no explanation | No model, see [7.2](#72-is-the-model-running). Without Docker the files have to be in `models/` |
| Tutor explains sometimes, and sometimes quotes | All seats are taken, or the computer is slower than expected. More `LOCAL_SEATS`, or lower `LOCAL_SLOWEST_SPEED` and higher `AI_PATIENCE` |
| Tutor says the notes do not cover it | Often true. Otherwise look at the note: text instead of a scan, full sentences |
| `Tutor cannot read it` on a note | No text in the file, or fewer than 40 letters in every passage |
| `permission denied` in `get-models` or a backup on Linux | The folder belongs to another user, see [5.7](#57-linux-and-mac) |
| `docker compose logs model`: out of memory | Another program uses the card, for example `npm run dev`. Stop it, or see [8.1](#81-ready-made-settings) |
| `could not select device driver "nvidia"` | Docker does not see the card, see [4.5](#45-the-tutor-on-a-graphics-card), or use [4.6](#46-the-tutor-on-the-processor-only) |
| Suggested comments: "The AI model is not running" | They need your own model. A hosted one is not used for student work |
| The camera does not start on a phone | The address has to begin with `https://`, see [11](#11-phones-on-the-wi-fi) |

---

## 14. Working on the code

```text
client/       web app: src/pages, src/components, src/lib
server/       API: src/routes (one file for each area), src/services, src/db/schema.sql
ai-service/   app/ (tutor, questions, feedback, summary, runner), eval/ (measurements), tests/
docker/       images, together with compose.yaml, compose.cpu.yaml and compose.wifi.yaml
scripts/      database setup, model download, load test
docs/         documents and screenshots
```

| Command | What it does |
| --- | --- |
| `npm run dev` | Everything, starts again on changes. The AI service has to be restarted by hand |
| `npm run build`, `npm start` | The built version at http://127.0.0.1:4000 |
| `npm run start:wifi` | The built version for phones |
| `npm run ai` | Only the AI service |
| `npm run ai:models`, `npm run ai:eval` | Download the model, measure the tutor |
| `npm test`, `npm run test:ai`, `npm run test:all` | The tests. They need PostgreSQL, make their own database and delete it |
| `npm run db:setup`, `npm run db:seed`, `npm run create-admin` | Database, demo data, first administrator |
| `npm run backup`, `npm run restore` | Backups |

The database changes only through `server/src/db/schema.sql`, which is applied at every start and only adds. The app says **subject** and
**branch**, while tables and API keep their first names, `courses` and `programmes`. A new route has to be in `docs/API.md`, or a test fails.

## 15. Limits

- **Size.** One college on one server. Measured with 5 branches, 4 years and 4,000 simulated students at the same time. Real students have not
  used it yet. Several colleges in one installation are not possible.
- **The tutor is the narrow place.** One card answers two to four people at a time. Others wait up to 20 seconds and get quotes.
- **AI can be wrong.** It gives advice. A teacher decides about every question and comment, and marks are given by people only.
- **Before real records go in**, the college has to approve the use of the data. Use a real certificate, daily backups, your own keys and no demo
  accounts, and let somebody from outside check the security.
- **Not part of it**: email, single sign-on, ERP, biometrics and fees.

## 16. All documents

| Document | What it says |
| --- | --- |
| [docs/DOCKER.md](docs/DOCKER.md) | What the containers are and how they are protected |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the parts work together, and the way of a tutor answer |
| [docs/DESIGN.md](docs/DESIGN.md) | Objectives, data flow diagrams and modules, as in the project presentation |
| [docs/DATABASE.md](docs/DATABASE.md) | Tables and rules |
| [docs/API.md](docs/API.md) | Every route and who may call it |
| [docs/TESTING.md](docs/TESTING.md) | What is tested, the load test, and what is not tested |
| [docs/SECURITY.md](docs/SECURITY.md) | What was attacked, fixed and accepted |
| [ai-service/eval/RESULTS.md](ai-service/eval/RESULTS.md) | How good the AI is |
| [docs/archive/](docs/archive) | Reports of earlier stages |
