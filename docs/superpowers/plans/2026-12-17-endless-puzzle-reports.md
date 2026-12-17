# Endless Puzzle report plan

1. Check the host transform order, Goban node colors and incident JSON transport.
2. Copy and validate the current path and viewer metadata at dialog opening.
3. Check the accessible description and JSON for the puzzle code and note alone, added version and orientation without moves, the starting position (`[]`), and the displayed moves.
4. Verify that missing nodes, a root with a parent, a partial pass and an overlong line omit `viewed_moves`. Check snapshot isolation, retry, transforms and ordinary reports.
5. Run formatting, type check, lint and the focused suites.
