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

## Points for a miss

The calibration bonus does not depend on the answer. The server pays 20 points for each graded rated attempt at a puzzle with a rating deviation above 150. A miss and a hint earn it too.

For a miss, all other parts of the result are 0 and the streak goes back to 0. Thus a miss can increase `stats.points`. The page shows "Calibration +20" for it, as for a solve. A retry that earns points after such a miss adds 10, for a total of 30. A hint can earn the calibration bonus, but no retry bonus.

## Retry

The page sends a retry when all of these are true:

- The server recorded the first answer as a rated miss, and it was not a hint.
- The player then reached a correct answer.
- The player saw no hint, move tree or AI analysis on this attempt, before or after the solve, up to the moment of sending.
- No retry was sent for this attempt.

The page keeps the line and its transform when the player solves the puzzle. If the result is not recorded yet, the retry waits for it, also when the player goes to another puzzle.

When the result request says `already_finished`, the page does not know the outcome, so it sends no retry.

A failed retry shows no error and blocks nothing. The player can solve the puzzle again to send another, unless the server said `not_missed`.

## Totals and changes on screen

Replies can come in any order. Points only go up, and only a miss changes the run without a change in the points. Thus the reply with more points is newer, and at equal points the one with the shorter run is newer. An older reply never replaces newer totals.

The base points ("Solution") and each bonus appear by name above the stats row, with the change in the points. The base points come first. A part of 0 does not appear. The retry and stars bonuses add to the change of the same puzzle: the points count up again, and the rating does not. The changes stay until the next puzzle. When a reply comes for a puzzle that is no longer shown, only the totals change.

With reduced motion, the new numbers and the bonuses show at once.

## Points breakdown

A click on the named points opens a popover next to them, with the total for the puzzle and every kind of award, also those of 0. It has the same amounts as the line, from the server, and points that come while it is open show in it. It closes on Escape, on a click outside, when the focus moves to the page, when the window changes size, and on the next puzzle. The stats row below keeps its own control to expand it.

The popover moves with the line when a late award makes the line taller.

Each kind has an explanation of what earns it and how the server calculates it. The explanation is the title of the row. The help button of the popover opens a modal with all the explanations, so that they are also there for touch and keyboard. The texts are in `bonusExplanation` in `src/lib/endless_puzzles.ts`. They state the rules of the server, so a change of the rules there must change them too.
