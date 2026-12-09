# Stylesheet loading

The page links one stylesheet: `ogs.min.css`, the entry chunk's CSS. Vite emits
every other chunk's CSS to `modules/`, where only the preload helper for a
**dynamic** import fetches it.

> **Invariant: the entry chunk must not statically import a chunk that carries
> CSS.** Such CSS is in neither place, so it never loads for the first paint
> and the components it styles render unstyled, with no error and no warning.

The `codeSplitting` group in `vite.config.ts` holds this by keeping every
statically reachable module in the entry chunk, and the `ogs:check-entry-css`
plugin beside it fails the build if that stops working. To re-verify the guard,
remove the group and build: it must fail naming the orphaned stylesheet.

Two things that are not visible from either file alone:

- The group and the `sed` rules in `Makefile.production` are one mechanism.
  Because every chunk now statically imports the entry, chunks carry
  `"../ogs.js"` and `"../ogs.min.css"` in their preload lists, and the deploy
  renames both targets. A rename without its rewrite 404s only in the release,
  where no test looks, and `src/lib/sentry_filters.ts` drops the resulting
  "Unable to preload CSS" error. Splitting the initial graph in future would
  create new references needing the same treatment.
- The chunk layout differs with and without the private `moderator-ui`
  submodule, which CI does not have. Build both when changing anything about
  chunking.
