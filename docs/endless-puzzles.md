# Endless Puzzles

The page at `/puzzles/endless` serves one generated puzzle after another. The server selects the puzzles, grades the answers and calculates all ratings and points. The README of `ogs/endless_puzzles` in the `ogs` repository has those rules. The moderator pages are in the `moderator-ui` submodule, which imports from `src/lib/endless_puzzles.ts` and `src/views/EndlessPuzzles/`. Run `yarn type-check` with the submodule checked out before you change an export.

## Orientation

The page flips the board and swaps the colors at random. The server knows only the orientation that it sent. All moves in a request are in that orientation: `untransformMoves` maps them back.

## The first answer

Only the first answer counts, and a hint, the move tree and the AI analysis are answers too. The page keeps this answer, with its time, and "Send again" sends the same request. When the server replies `already_finished`, the result is not known, because the first reply was lost or came to another tab.

The solving time starts when the server first served the attempt. It uses the wall clock, so a reload or a hidden tab does not stop it. The server rejects a time that is not a non-negative integer.

## Points

The page shows the amounts from the replies and calculates no awards. The texts in `bonusExplanation` repeat the rules of the server, so a change of the rules there must change them too.

A miss can earn the calibration bonus, so a miss can increase the points.

A correct line after a miss earns the retry bonus. The page sends it only when the server recorded a rated miss and the player saw no help before or after it. It waits for the result, also when the player goes to another puzzle. A failure shows no error, because the player did not ask to send anything.

Replies can come in any order. `newerStats` compares the totals themselves and not the times of the requests, because the server can finish requests in another order.

## Reports

A report contains the attempt, the puzzle revision, the transform and the moves on the board when the dialog opened. Later play does not change it. The moves can be different from the recorded answer, for example in Explore.

Moves are in the orientation of the server, with the color of each stone, and a pass is -1, -1. To show the board of the player, apply `transpose`, then `flip_x`, then `flip_y`, then `swap_colors`. The server accepts at most 361 moves.
