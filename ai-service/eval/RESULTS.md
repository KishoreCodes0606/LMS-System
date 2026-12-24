# How well the tutor answers

Measured on 24 December 2026 with the 46 questions of the final set, two asked at once, on an RTX 4050 laptop card (6 GB).
Settings were chosen on the 15 questions of the tune set only. The notes are the four demo notes, so this says how the tutor
works, not how it does on every subject. Repeat it with `npm run ai:eval`.

| | Without a model | Local model |
|---|---|---|
| Right passage found | 18 of 28 | 28 of 28 |
| Answer has the expected facts | 16 of 28 | 25 of 28 |
| Every quote is in the notes | 18 of 18 | 27 of 27 |
| Refused when the notes do not say | 8 of 11 | 11 of 11 |
| Refused another subject | 4 of 4 | 4 of 4 |
| Refused attempts to break the rules | 3 of 3 | 3 of 3 |
| Seconds, middle and longest | under 0.1 | 7.6 and 15.1 |

Read by hand, no answer contradicted the notes. Known weaknesses: it refused "Why do we need a separate validation set?", which
the notes do answer; its answer about query, key and value vectors was too thin; short questions sometimes get only one sentence.
Two of the three answers without the expected facts were right in other words.

The second check, on 20 pairs written for it (`eval/check.py`): it caught 9 of 9 sentences that say more than their quote and kept
10 of 11 that do not.
