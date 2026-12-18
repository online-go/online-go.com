# Endless Puzzle point bonuses design

The server pays new bonuses for a rated solve, and two more after the result: for a correct retry and for the first stars. The page must send the solving time and the retry, and show each bonus. Rating, grading, practice, casual play and signed-out play stay as they are.

[Endless Puzzle points](../../endless-puzzle-points.md) gives the resulting behavior. The decisions behind it:

- The solving time belongs to the frozen answer, not to the send. Use the wall clock, because a monotonic clock can stop while the computer sleeps.
- Keep the retry on the attempt object, not in page state. A late reply then cannot reach the attempt of another puzzle.
- Do not send a retry after `already_finished`. The recorded answer can come from another tab, so a miss is not certain. The player can lose this bonus if the first reply was lost.
- Order totals by their content, not by the time of the request. The server can finish requests in another order than the page sent them.
- Give the points their own animation. A retry or stars must not play the rating change again.
- Show the bonuses outside the stats button, in a status region, so that screen readers announce them once and the button name stays short.
