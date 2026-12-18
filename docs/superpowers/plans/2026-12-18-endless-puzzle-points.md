# Endless Puzzle point bonuses plan

1. Add the new fields, the retry request, the bonus names and the order of totals to `src/lib/endless_puzzles.ts`.
2. Change `usePlayerStats` to a reducer, so that replies that cross apply in turn to the same state.
3. Keep the served time, the recorded miss and the pending retry on the attempt in `EndlessPuzzles.tsx`.
4. Show the bonuses in `EndlessPuzzleBonuses`, and the multiplier in the streak.
5. Say after a miss that a retry can earn points, only while it can.
6. Test the time, the frozen resend, the retry cases, crossing replies, older replies and reduced motion. Check the desktop and narrow layouts with synthetic replies.
7. Run formatting, type check, lint and the focused suites.
