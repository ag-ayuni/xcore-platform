# Performance

Target: up to 250 people. Measured on 26 December 2026 with version 3.20.0, production settings (gunicorn, PostgreSQL 16),
250 signed-in people active **at the same time**: each opens a page (overview, index, process with its model, approvals, search),
reads, and opens the next; 2 % generate an SOP, some save changes. The load generator and the database ran on the same machine as
the application, so a separate database server gives somewhat better figures.

| Server | Library | A new page every | Calls / s | Median | 95 % within | Errors |
|---|---|---|---|---|---|---|
| 2 CPU | today (10 processes) | 15 s | 50 | 25 ms | 0.07 s | 0 |
| 1 CPU | today (10 processes) | 15 s | 48 | 75 ms | 0.8 s | 0 |
| 2 CPU | 1,000 modelled processes | 15 s | 47 | 77 ms | 1.4 s | 0 |
| 1 CPU | 1,000 modelled processes | 30 s | 22 | 39 ms | 0.35 s | 0 |
| 1 CPU | 1,000 modelled processes | 15 s | 36 | 3.2 s | 6.0 s | 0 (too small) |

Processes × threads was 3 × 4; memory 450–680 MB.

**Version 3.22.0, 28 December 2026, the delivered library (1,212 processes, 10 of them modelled)**, 2 CPU shared with the load
generator and the database, 250 people, a new page every 15 s: 30 calls / s, median 78 ms, 95 % within 0.5 s, no errors.

What the browser receives for the whole library, now compressed:

| List | Before | After |
|---|---|---|
| Process Index | 1,659 KB | 53 KB |
| Repository tree | 310 KB | 39 KB |
| Organization structure | 288 KB | 31 KB |

The repository tree draws only open branches, long pick lists show the first 100 matches, and the organization chart draws only the
cards near the visible part: about 60 frames a second with every process open.

What changed in 3.20, with 1,000 processes (one call, without load):

| Page | Before | After |
|---|---|---|
| Overview | 6.0 s, 8,106 queries | 0.15 s, 27 queries |
| Process Index | 6.0 s, 7,083 queries | 0.14 s, 11 queries |
| Repository tree | 0.30 s | 0.04 s |

The first call after a restart works out the figures of the whole library once in each server process (about 2 s for 1,000
processes); after that only what changed.

## Sizing

| | Application | Database |
|---|---|---|
| Up to 250 people, up to a few hundred **modelled** processes (the delivered library) | 1 CPU, 2 GB, `WEB_CONCURRENCY=3`, `GUNICORN_THREADS=4` | 0.5 CPU, 1 GB |
| 250 people, 1,000 modelled processes and more | 2 CPU, 4 GB, `WEB_CONCURRENCY=3`, `GUNICORN_THREADS=4` | 1 CPU, 2 GB |

Keep processes × threads below the connection limit of the database (100 on the smaller Render plans).
Not measured: the network between Riyadh and the hosting region.
