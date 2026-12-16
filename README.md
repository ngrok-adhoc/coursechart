# Coursechart

Coursechart is an interactive learning map for infrastructure topics such as Kubernetes, networking and distributed systems. Each subject is a **space**: a 2D map of connected topics, with core paths and optional branches, over an animated parallax starfield. Every topic is open to everyone. The connections show what each topic builds on and what it relates to, so learners can see what might help first, mark what they already know, and still start anywhere. Jumping between spaces plays a warp transition, and lessons can link to terms in other spaces.

The course menu (`#/`) shows every space as a card with its progress and next topic. A sidebar on the left starts as a rail of space icons and expands into chapters, listing the current space's topics in learning order. Both are built from the content, so they grow as you add spaces.

The core is a reusable package, so anyone can build their own course with it and bring their own lessons, components, styling, background or node design.

## Run it

```sh
pnpm install
pnpm dev        # the demo site at http://localhost:5173
pnpm test       # content validation tests
pnpm typecheck
pnpm build
```

## Layout

| Path | What it is |
|---|---|
| `packages/coursechart` | The reusable core: the `<Coursechart>` app, the map, the WebGL background, the lesson panel, progress, and the Vite plugin that loads content |
| `apps/site` | The demo course, and the first consumer of the core |
| `apps/site/content` | The demo course's lessons |

## Writing content

A course is a folder:

```
content/
  course.yaml              # title: My Course
  spaces/
    kubernetes/
      space.yaml           # title, tagline, accent colour, order
      cluster.mdx          # one file per topic
      pods.mdx
```

Each topic is an MDX file. Its id is `<space>/<file name>`, such as `kubernetes/pods`.

```mdx
---
title: Pods
summary: The smallest unit Kubernetes schedules.
builds_on: [cluster]     # topics in this space that help to know first, by file name
related: [services]      # topics in this space it relates to, with neither building on the other
kind: landmark           # landmark, topic (the default) or detail
icon: box                # a Lucide icon name, or a path to an .svg file next to the lesson
group: pods              # a group from space.yaml
optional: false          # optional topics get a dashed outline
position: [340, -60]     # where the node sits on the map, in pixels
sources:                 # where the facts come from, shown to learners as links
  - title: Pods
    url: https://kubernetes.io/docs/concepts/workloads/pods/
---

Containers in a pod share one <Term to="networking/ip-addresses">IP address</Term>.

## What a pod shares

<Figure title="Inside a pod" caption="Switch between what the containers share.">
  <PodAnatomy />
</Figure>
```

Each topic has a **kind** that sets how much it stands out. Landmarks are the big concepts a section hangs from, such as Pods or Services, drawn as large hexagons whose names stay readable when zoomed out. Topics are ordinary lessons, drawn as circles. Details are narrow or offshoot topics, drawn as small diamonds that fade to a mark when zoomed out. Every node shows an icon: any name from [Lucide](https://lucide.dev/icons), or your own SVG. Only the icons the course uses end up in the site.

**Groups** outline related topics on the map with a faint dashed line and a name tab. Define them in `space.yaml` and add `group:` to each topic. A group can sit inside another with `parent`, and takes its parent's colour and icon unless it sets its own. Topics take their group's colour, and a topic without an icon shows its group's.

```yaml
groups:
  workloads: { title: Workloads, icon: activity }
  pods: { title: Pods, icon: box, parent: workloads, color: "#8fb8ff" }
```

`builds_on` and `related` are guidance, not gates. On the map, `builds_on` draws an arrow from the foundation to the topic, and `related` draws an undirected dotted line; listing a relation on either side is enough. Every topic opens, and its lesson lists what it builds on, each with an "I know this" button, and what it relates to.

The map shows each topic in one of three states. **Finished** topics fill in. **Up next** topics pulse: starting points that build on nothing, and anything connected to a finished topic. **Further out** topics rest dimmer until hovered, and still open with one click.

`<Term to="space/topic">` links to any topic, and warps to it when it's in another space. Lessons can also use any React component the site passes in, like `<PodAnatomy />` above. Wrap diagrams and animations in `<Figure title caption>` to give them a numbered frame.

Fenced code blocks are highlighted when the site builds, so no highlighter ships to the browser. Name the language after the fence, such as ` ```yaml ` or ` ```sh `: YAML, JSON, shell, Go, TOML, INI, Dockerfile, HCL, Nginx, SQL and diffs load up front, and any other language [Shiki](https://shiki.style/languages) knows loads when a lesson uses it. Each block shows its language and a copy button. Its colours are the `--cc-code-*` CSS variables, and passing your own `pre` in `components` replaces the block, or wraps the exported `CodeBlock`.

Lessons can be a paragraph or a long read. A lesson with two or more `##` sections, or about three minutes of reading, opens as a wide reading view with a section rail that follows the reader and a progress bar; shorter ones stay a compact card. Every lesson ends with its `sources`, so learners can check the official docs. Record a source for each page you drew facts from.

The build checks every file and lists all problems at once: unknown fields, missing `builds_on` and `related` targets, `builds_on` cycles, `<Term>` links to topics that don't exist, sources that aren't http(s) URLs or are listed twice, unknown icons and groups, group parent loops and groups with no topics.

## Building your own course

```tsx
// vite.config.ts
import { coursechart } from 'coursechart/vite'
export default defineConfig({ plugins: [coursechart({ content: 'content' })] })

// main.tsx
import { Coursechart } from 'coursechart'
import 'coursechart/styles.css'
import course from 'virtual:coursechart/course'

<Coursechart
  course={course}
  components={{ PodAnatomy }}   // components lessons can use
  background={MyBackground}     // optional: replaces the starfield, or null for none
  node={MyNode}                 // optional: replaces how topics are drawn
  storageKey="my-course"        // where progress is saved in localStorage
/>
```

To restyle, override the `--cc-*` CSS variables on `.cc-root` or the `cc-*` classes. A custom background receives the map camera, the warp progress and which half of the jump is playing as Motion values, so it can follow panning and play its own jump effect.

## CI and deploying

`.github/workflows/ci.yml` runs typecheck, tests and the build on every push to `main` and on pull requests.

`pnpm build` writes the demo site to `dist/` at the repo root as static files. ngrok ship builds the repo with Railpack, which sees the root `vite build` script, builds `dist/` and serves it with Caddy. It needs no start command or extra settings, so keep the root build script running `vite build` and the output in `dist/`.
