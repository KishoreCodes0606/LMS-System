# SmartLearn in Docker

One command starts everything on Windows, Linux or a Mac. Only [Docker](https://www.docker.com/products/docker-desktop/) has to be installed:
no Node.js, no Python and no PostgreSQL.

```bash
docker compose up -d --build
```

The first time takes a few minutes. Then open http://localhost:8080. The database is empty, so choose one:

```bash
docker compose exec app node dist/createAdmin.js "Full Name" name@college.edu ADM-001   # a real college: the first administrator
docker compose exec app node dist/seed.js                                               # demo data, replaces everything in the database
```

## What runs

| Container | What it does | Who reaches it |
| --- | --- | --- |
| `app` | Web app and API | This computer, port 8080 |
| `database` | PostgreSQL 18 with pgvector | Only `app` and `ai`. It has no way to the internet |
| `ai` | Tutor, questions, summaries and comments | Only `app` |
| `model`, `search-model` | The language models, optional | Only `ai`. No way to the internet |

Settings go into a file `.env` next to `compose.yaml`. `.env.example` explains each. Set `DATABASE_PASSWORD`, `AI_SERVICE_KEY` and
`LOCAL_AI_KEY` before the first start with real data.

## The tutor's language model

Without it the tutor quotes the notes. With an NVIDIA card of 4 GB or more:

```bash
docker compose run --rm get-models     # once, about 3.1 GB into models/. Files that are there already are only checked
```

Put `COMPOSE_PROFILES=tutor` into `.env` and run `docker compose up -d`. The program for the models is another 2.7 GB. The tutor
changes over by itself as soon as the model is ready. `npm run dev` and Docker cannot both hold the model on a card with 6 GB.

## Phones on the Wi-Fi

Put `PUBLIC_ADDRESS=` with the address of this computer in the Wi-Fi into `.env` (Windows: `ipconfig`, IPv4 address), then:

```bash
docker compose -f compose.yaml -f compose.wifi.yaml up -d --build
```

Open `https://<that address>:4443` on the phone. The phone warns once, because this computer made its own certificate.

## Every day

```bash
docker compose ps                                   # what runs
docker compose logs -f app                          # what the app says
docker compose down                                 # stop. The data stays
docker compose up -d --build                        # after an update of the code. The database updates itself
docker compose exec app node dist/backup.js backup  # save database and files into backups/<date>
```

Put a backup back:

```bash
docker compose stop app
docker compose run --rm app node dist/backup.js restore <date> --yes
docker compose up -d
```

`docker compose down --volumes` **deletes the database and all files**. Make a backup first.

A backup made without Docker (`npm run backup`) can be restored here in the same way, and the other way round.

## Good to know

- The containers run without administrator rights, their own files cannot be changed, and no secret is in an image.
- With Docker Desktop the app sees every phone under one address. The limit for wrong passwords then counts all phones together, so
  somebody can block an account for 15 minutes. On a Linux server it sees the real addresses.
- For real data on the internet, put a reverse proxy with a real certificate in front.
