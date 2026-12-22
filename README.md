# Coursechart

Coursechart is an interactive learning map for infrastructure topics such as Kubernetes, networking and distributed systems. Each subject is a **space**, split into **chapters** like an FTB Quests book: each chapter is a 2D map of connected topics, with core paths and optional branches, over an animated parallax starfield. Every topic is open to everyone. The connections show what each topic builds on and what it relates to, so learners can see what might help first, mark what they already know, and still start anywhere. Jumping between spaces plays a warp transition, and lessons can link to terms in other spaces.

The course menu (`#/`) shows every space as a card with its progress and next topic. The sidebar on the left lists the current space's chapters: it starts as a rail of chapter icons with progress rings, and expands into the chapter list, with chapter groups that fold. It lists chapters only; a chapter's topics are on its map. The space's name and All courses go back to the menu. Moving between chapters pans the map sideways; jumping to another space plays the warp. Both are built from the content, so they grow as you add spaces and chapters.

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
      space.yaml           # title, tagline, accent colour, order, chapter groups
      workloads/           # one folder per chapter
        chapter.yaml       # title, icon, group, order, map groups, links
        pods.mdx           # one file per topic
        deployments.mdx
    networking/
      space.yaml
      dns.mdx              # a space without chapter folders is one chapter
```

Each topic is an MDX file. Its id is `<space>/<file name>`, such as `kubernetes/pods`, whichever chapter it sits in, so moving a topic between chapters keeps its links and saved progress. File names are unique across a space's chapters, and no chapter shares a name with a topic, since `#/kubernetes/workloads` opens a chapter and `#/kubernetes/pods` opens a topic in its own chapter.

```mdx
---
title: Pods
summary: The smallest unit Kubernetes schedules.
builds_on: [cluster]     # topics that help to know first: a file name in this space, or an id like networking/dns
related: [services]      # topics it relates to, with neither building on the other
kind: landmark           # landmark, topic (the default) or detail
icon: box                # a Lucide icon name, or a path to an .svg file next to the lesson
group: pods              # a group from chapter.yaml
optional: false          # optional topics get a dashed outline
position: [340, -60]     # where the node sits on its chapter's map, in pixels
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

**Chapters** split a space into pages, so each map stays small enough to read on a phone. `space.yaml` names the chapter groups the sidebar folds them under, in order; chapters without a group sit above the groups.

```yaml
# space.yaml
chapter_groups:
  foundations: { title: Foundations }
  running: { title: Running apps }
```

```yaml
# workloads/chapter.yaml
title: Workloads
icon: activity           # a Lucide icon name or an .svg file
group: foundations
order: 3                 # place in the chapter list
groups:                  # map groups, see below
  pods: { title: Pods, icon: box, color: "#8fb8ff" }
links:                   # topics from other chapters or spaces to show on this map
  - { topic: persistent-volumes, position: [460, 700] }
  - { topic: networking/dns, position: [-150, 620] }
```

A **link** puts a topic that lives elsewhere on this chapter's map as a dashed node labelled with its home chapter or space, like a linked quest in FTB Quests. Lines from `builds_on` and `related` connect it to the topics around it, and tapping it jumps to where it lives, warping when that is another space. A lesson lists what it builds on and relates to with the home chapter in brackets when it lives elsewhere.

A chapter with `route: true` is a numbered path through its links, in order, such as a Getting started tour that visits topics from several chapters. Give each link a `label` to name the step. Steps open over the route, and each lesson on it ends with a Next step button. The sidebar counts a route's steps as its progress.

Each topic has a **kind** that sets how much it stands out. Landmarks are the big concepts a section hangs from, such as Pods or Services, drawn as large hexagons whose names stay readable when zoomed out. Topics are ordinary lessons, drawn as circles. Details are narrow or offshoot topics, drawn as small diamonds that fade to a mark when zoomed out. Every node shows an icon: any name from [Lucide](https://lucide.dev/icons), or your own SVG. Only the icons the course uses end up in the site.

**Groups** outline related topics on a chapter's map with a faint dashed line and a name tab. Define them in `chapter.yaml`, or in `space.yaml` for a space without chapters, and add `group:` to each topic. A group can sit inside another with `parent`, and takes its parent's colour and icon unless it sets its own. Topics take their group's colour, and a topic without an icon shows its group's.

```yaml
groups:
  workloads: { title: Workloads, icon: activity }
  pods: { title: Pods, icon: box, parent: workloads, color: "#8fb8ff" }
```

`builds_on` and `related` are guidance, not gates. They can name topics in any chapter or space. On the map, `builds_on` draws an arrow from the foundation to the topic, and `related` draws an undirected dotted line, when both are on that chapter's map; listing a relation on either side is enough. Every topic opens, and its lesson lists what it builds on, each with an "I know this" button, and what it relates to.

The map shows each topic in one of three states. **Finished** topics fill in. **Up next** topics pulse: starting points that build on nothing, and anything connected to a finished topic. **Further out** topics rest dimmer until hovered, and still open with one click.

`<Term to="space/topic">` links to any topic, and warps to it when it's in another space. Lessons can also use any React component the site passes in, like `<PodAnatomy />` above. Wrap diagrams and animations in `<Figure title caption>` to give them a numbered frame.

Fenced code blocks are highlighted when the site builds, so no highlighter ships to the browser. Name the language after the fence, such as ` ```yaml ` or ` ```sh `: YAML, JSON, shell, Go, TOML, INI, Dockerfile, HCL, Nginx, SQL and diffs load up front, and any other language [Shiki](https://shiki.style/languages) knows loads when a lesson uses it. Each block shows its language and a copy button. Its colours are the `--cc-code-*` CSS variables, and passing your own `pre` in `components` replaces the block, or wraps the exported `CodeBlock`.

Lessons can be a paragraph or a long read. A lesson with two or more `##` sections, or about three minutes of reading, opens as a wide reading view with a section rail that follows the reader and a progress bar; shorter ones stay a compact card. Every lesson ends with its `sources`, so learners can check the official docs. Record a source for each page you drew facts from.

The build checks every file and lists all problems at once: unknown fields, missing `builds_on` and `related` targets, `builds_on` cycles, `<Term>` links to topics that don't exist, sources that aren't http(s) URLs or are listed twice, unknown icons and groups, group parent loops and groups with no topics, chapters missing a `chapter.yaml`, unknown chapter groups, links to missing topics, file names used twice in one space, and chapters that share a name with a topic.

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
