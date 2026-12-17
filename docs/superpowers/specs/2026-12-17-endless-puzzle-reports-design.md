# Endless Puzzle report design

The player can report a position during play, on a retry or in Explore. Read the displayed Goban path synchronously when the dialog opens. Copy each move and its color into canonical coordinates. Keep the viewer's attempt, revision and display settings with that path. The recorded answer can describe a different position.

Keep the existing report action and incident endpoint. The note field's accessible description identifies what is attached. Without context, only the puzzle code and note are sent. With metadata alone, the player sees that the puzzle version and board orientation are included and can describe the missing line. An empty move list means the starting position. A nonempty list means the moves visible at opening.

Check the description against the submitted JSON. A malformed path must never appear as the starting position or prevent submission. Retain the snapshot and note if submission fails.
