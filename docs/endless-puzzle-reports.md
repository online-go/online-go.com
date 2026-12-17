# Endless Puzzle reports

When a player opens Report, the host copies the path from the Goban root to the current node. A pending reply enters the path only if it has already appeared on the board. Later play, navigation and submission retries keep the original snapshot.

The host sends JSON to `POST /api/v1/moderation/incident` with `report_type` set to `endless_puzzle`, the puzzle code in `reported_endless_puzzle_code`, and the player's `note`.

The optional `endless_puzzle_context` contains the viewer's `attempt_id` and puzzle `revision` from the response, including for shared links. Both must be positive integers. Its `transform` contains four booleans. To display the puzzle, apply `transpose`, then mirror x for `flip_x` and y for `flip_y`, then exchange colors for `swap_colors`. If either identifier or any flag is unavailable, the host omits the context.

Each entry in `viewed_moves` has canonical `x`, `y` and `color` (`black` or `white`). Coordinates start at zero in the upper left and increase right and down. A pass uses -1 for both. The host omits this field for an invalid or incomplete path or more than 361 moves. It never sends the solution tree or substitutes the graded answer.

The note field's accessible description tells the player what the report includes. Tests check the description and the submitted JSON for each case.

| Report data                    | What the player sees                                                                             |
| ------------------------------ | ------------------------------------------------------------------------------------------------ |
| No context                     | Only the puzzle code and note are included.                                                      |
| Context without `viewed_moves` | The puzzle version and board orientation are included. The player can describe the missing line. |
| `viewed_moves: []`             | The starting position is included. Only the board's root with no parent qualifies.               |
| Nonempty `viewed_moves`        | The report includes the moves visible when the dialog opened.                                    |
