# Coursechart

A pnpm monorepo. Read README.md for what the project is and how content works.

## Structure

- `packages/coursechart/src` is the reusable core. Keep it free of course-specific content: anything about Kubernetes or networking belongs in `apps/site`.
  - `Coursechart.tsx` owns routing (`#/<space>/<chapter or topic>[/<topic>]`), progress, the camera, the warp between spaces and the slide between chapters. `chapters.ts` resolves routes and what each chapter's map shows.
  - `map/` draws one chapter: pan and zoom, nodes as HTML buttons, edges as SVG.
  - `background/` is the default WebGL starfield. Backgrounds read the camera and warp Motion values each frame and must not re-render React per frame.
  - `lesson/` is the lesson view, which opens out of the selected node over the map, and `<Term>`.
  - `content/build.ts` validates content and resolves ids. It is pure, so test it directly; `vite.ts` only reads files and generates the virtual module.
  - `styles.css` is the default theme. Classes use the `cc-` prefix and theme values are `--cc-*` variables.
- `apps/site` is the demo course. Lesson components live in `apps/site/src/components` and are passed to `<Coursechart components>`.

## Conventions

- `vite.ts` runs in Node without a bundler, so its relative imports need the `.ts` extension.
- Every topic is open. `builds_on` and `related` are guidance: design and copy must not suggest a topic is off limits until its foundations are done, and never mention locks.
- Changing the content format means updating the Zod schemas in `content/build.ts`, its tests, and the README's content section together.
- Public API is whatever `packages/coursechart/src/index.ts`, `vite.ts` and `client.d.ts` export. Treat changes there as breaking for other courses.
- Deploys run through Railpack, which detects the site from the root `build` script (`vite build apps/site`) and serves `dist/` at the repo root. Changing either breaks the deploy.
- Animations use Motion and respect reduced motion through `MotionConfig reducedMotion="user"` and the CSS media query.

## Shipping

ngrok ship deploys `main`, so merging is shipping.

- When work is finished and checks pass, ship it without asking. Ask Lilith only when she has a real decision to make.
- Never push straight to `main`. Push a branch, open a PR, and merge it yourself once its checks pass.
- PRs get no preview deploy by default. Comment `/preview` on the PR when one is worth waiting for.
- The PR description is a TL;DR of at most 3 sentences saying what it does and why it's needed, in Lilith's style: casual, lowercase, short and direct, plain words, no headings, no bullet lists, no marketing words.
- Commits are authored as `Alice Lilith <22459179+Alice-Lilith@users.noreply.github.com>`, with no `Co-authored-by` trailers.

## Checks

Run `pnpm typecheck`, `pnpm test` and `pnpm build` from the root. For visual changes, run `pnpm dev` and look at the map, an open lesson and a space switch.
