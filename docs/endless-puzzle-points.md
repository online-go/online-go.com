# Endless Puzzle points

The server decides every award and every total. The page sends the facts that the server needs, and shows the amounts in the replies. It calculates no awards. The one number that the page derives is the streak multiplier: `run_bonus` divided by `stats.run` of the same result, shown only when it is a whole number above 1.

## Requests

All paths are below `endless_puzzles/`.

| Request                     | Points data                                                                              |
| --------------------------- | ---------------------------------------------------------------------------------------- |
| `GET next`                  | A rated attempt has `elapsed_ms`, the time since it was first served.                    |
| `POST attempts/<id>/result` | A rated attempt sends `elapsed_ms`. The reply has `points` with each bonus, and `stats`. |
| `POST attempts/<id>/retry`  | Sends `moves`, the whole correct line. The reply has `points.retry_bonus` and `stats`.   |
| `POST attempts/<id>/rate`   | Sends `stars`. For a rated attempt the reply has `points.stars_bonus` and `stats`.       |

Moves are always in the orientation that the server sent the puzzle in.

## Solving time

The time sent is the `elapsed_ms` that came with the puzzle, plus the wall time from when the page showed it to the first answer. Time in a hidden tab counts. A reset, a flip or a retry does not start it again. A hint is an answer too. The time is part of the frozen answer, so Send again sends the same request. When `next` has no `elapsed_ms`, the result has none.

## Retry

The page sends a retry when all of these are true:

- The server recorded the first answer as a rated miss, and it was not a hint.
- The player then reached a correct answer.
- The player saw no hint, move tree or AI analysis on this attempt, before or after the solve, up to the moment of sending.
- No retry was sent for this attempt.

The page keeps the line and its transform when the player solves the puzzle. If the result is not recorded yet, the retry waits for it, also when the player goes to another puzzle.

When the result request says `already_finished`, the page does not know the outcome, so it sends no retry.

A failed retry shows no error and blocks nothing. The player can solve the puzzle again to send another, unless the server said `not_missed`.

After a miss, the page says that a retry can earn points only while one can, and only when the server pays the bonuses.

## Totals and changes on screen

Replies can come in any order. Points only go up, and only a miss changes the run without a change in the points. Thus the reply with more points is newer, and at equal points the one with the shorter run is newer. An older reply never replaces newer totals.

A bonus appears by name above the stats row, with the change in the points. A bonus of 0 does not appear. The base points are only in the total change. The retry and stars bonuses add to the change of the same puzzle: the points count up again, and the rating does not. The changes stay until the next puzzle. When a reply comes for a puzzle that is no longer shown, only the totals change.

With reduced motion, the new numbers and the bonuses show at once.
