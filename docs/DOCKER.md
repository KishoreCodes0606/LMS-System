# SmartLearn in Docker

How to install, start, tune and repair it is in the [README](../README.md#4-setup-a-with-docker). This page says what the containers are, how they
are protected, and why it is built this way.

## What runs

| Container | What it does | Who reaches it |
| --- | --- | --- |
| `app` | Web app and API | This computer, port 8080 |
| `database` | PostgreSQL 18 with pgvector | Only `app` and `ai` |
| `ai` | Tutor, questions, summaries and comments | Only `app` |
| `model` | The language model, optional | Only `ai` |
| `search-model` | Finds the passages that fit a question, optional | Only `ai` |
| `get-models` | Downloads the two model files and ends | Nobody |

`database`, `model` and `search-model` have no way to the internet. `app` and `ai` have one: `app` for its port, `ai` for a hosted model.

## The files

| File | For |
| --- | --- |
| `compose.yaml` | Everything, with the model on an NVIDIA card |
| `compose.cpu.yaml` | On top of it: the model on the processor, one seat, longer waiting times |
| `compose.wifi.yaml` | On top of it: HTTPS for phones |
| `docker/app.Dockerfile`, `docker/ai.Dockerfile` | The two images of the project |
| `docker/database.sql` | Turns pgvector on when the database is made |
| `.env` | Your settings, made from `.env.example`. Never committed |

Which files belong together is said once, with `COMPOSE_FILE` in `.env`, or each time with `-f`. When `-f` is used, `COMPOSE_FILE` does not count:

```bash
docker compose -f compose.yaml -f compose.cpu.yaml -f compose.wifi.yaml up -d --build
```

## Where the data is

| Data | Place | Survives `down` | Survives `down --volumes` |
| --- | --- | --- | --- |
| Database | Volume `smartlearn_database` | yes | **no** |
| Uploads, secret for logins, certificate | Volume `smartlearn_files` | yes | **no** |
| Backups | Folder `backups/` | yes | yes |
| Model files | Folder `models/` | yes | yes |

## Protection

- No container has more rights than it needs: `app` and `ai` run as an ordinary user, without extra system rights, and cannot change their own files.
- No secret is in an image. The keys between the containers have known defaults, which is fine for a try and not for real data: set
  `DATABASE_PASSWORD`, `AI_SERVICE_KEY` and `LOCAL_AI_KEY`.
- The engine for the models is fixed to one exact version by its checksum. The model files are checked as well.
- With Docker Desktop the app sees every phone under one address. The limit for wrong passwords then counts all phones together, so
  somebody can block an account for 15 minutes. On a Linux server it sees the real addresses.
- For real data on the internet, put a reverse proxy with a real certificate in front.

## Sizes

| | |
| --- | --- |
| Images of the project | app 427 MB, AI service 254 MB |
| Database image | about 690 MB |
| Engine for the model | NVIDIA 2.7 GB to download, processor 0.3 GB |
| Model files | 3.1 GB |

`npm run dev` and Docker cannot both hold the model on a card with 6 GB.

What was tried, and what was not, is in [TESTING.md](TESTING.md#docker).
