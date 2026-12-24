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

# How good the drafted questions are

Measured on 24 December 2026 by reading every question. The rules were written while looking at the four demo notes. The note
`eval/notes/networks.txt` was used once, after the rules were fixed. Repeat it with `python ai-service/eval/questions.py networks`.

| Unseen note, 3 questions wanted for each of 6 topics | |
|---|---|
| Written by the model | 50 |
| Thrown away by the checks | 36 |
| Shown to the teacher | 14 of 18 wanted |
| Marked answer is right | 14 of 14 |
| Usable without a change | 12 of 14 |

The other two are right but worded awkwardly, and one of them asks nearly the same as another. An earlier version, on two demo notes,
let through a question with two right options ("incorrect" and "wrong"). The checks cannot rule that out, which is why a teacher
decides about every question.

# How good the suggested comments are

Measured on 24 December 2026 on invented student answers with planted mistakes, two to five sentences each. The final set, seven
answers about the networks note, was used once after the rules were fixed. Repeat it with `python ai-service/eval/feedback.py final`.

| Unseen answers | |
|---|---|
| Planted mistakes found | 5 of 5 |
| Right sentences called wrong | 0 |
| Left-out topics named | 1 of 2 |

On the first unseen try, before a second opinion was asked for every correction, it found 4 of 6 mistakes and called one right sentence
wrong. After the change the same answers gave 5 of 6 and none. The answers are short and written by the same person who wrote the
rules, so real work will be harder: expect missed mistakes and now and then a wrong correction.
