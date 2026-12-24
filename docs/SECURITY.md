# Security review

24 December 2026. The code was read for ways in, and each idea was tried on a throwaway copy with demo data. The attacks that worked are
fixed and are tests now (`server/src/__tests__/security.test.ts`). This was a review from inside the project, so it does not replace one by
somebody else.

## What held

- All 177 routes were called without a login: only the sign-in and the health check answer.
- 84 routes that change something were called as a student who may not: none changed anything.
- Reading records by number, 1 to 25, as a student and as a teacher of another subject opened only their own.
- A login with a removed signature is refused. No library has a known advisory (`npm audit`, 24 December 2026).

## What was found and fixed

| Severity | What worked | Now |
| --- | --- | --- |
| High | Guesses sent at the same moment were all checked, 60 in place of 8 | Every attempt counts before the password is checked |
| High | A 31 KB PDF stopped the whole server for 2.4 seconds when the teacher opened it. A larger one would have done so for minutes | PDFs are read in a process of their own, one at a time, with limits for time, memory and pages. The first repair used a thread, which itself could end the server |
| Medium | One phone could lock a classmate out for 15 minutes with 8 wrong passwords | The limit is 8 for each device and account, 40 for an account, and 200 wrong ones for an address |
| Medium | In a quiz with several attempts, the student saw which answers were right before the next attempt | Shown after the last attempt or the end of the quiz |
| Medium | Refused and replaced uploads stayed on the disk, so anybody could fill it | They are deleted |
| Medium | One person could keep the AI busy for everybody | Two requests at once and 40 in ten minutes for each person |
| Low | The time of the answer told whether an account exists | Always the same work |
| Low | The present password could be guessed without limit in an open session | Same limits as signing in |
| Low | A name that starts with `=` became a formula in an exported table | It stays a text |
| Low | Very large numbers and invalid characters gave a server error | They are refused as invalid |

Failed sign-ins of existing accounts are in the audit log now.

## Known and accepted

- The login is kept in the browser's storage. The security headers forbid foreign scripts, but on a shared computer people must sign out.
- A student can send the QR code to a friend. It changes every 90 seconds, which makes it harder and not impossible.
- Any teacher can write a notice to everybody.
- There is no second factor and no list of forbidden passwords, only a minimum of 8 characters.
- With Docker Desktop all phones share one address, so the limit for wrong passwords counts them together. On a Linux server it does not.
- In Docker the keys between the containers have known defaults until they are set in `.env`. Only the containers reach each other.
- The counters live in one server process and start again with it. That fits one server, not several.
- Whoever can use the server computer can read the database, the files and the backups.
