---
name: cmo-visuals
description: When an X draft should carry an image and how to make one that looks like Rein - formats, brand assets, the Nori character, prompt recipes and generation routes. Use whenever a draft could use an image or someone asks for a graphic, cover, banner or visual.
---

# Visuals

## When to attach an image

Attach one when it does work the text cannot:

- **Yes:** a launch or Nori win (show the thing), a framework or comparison (a simple diagram), a
  quote we are reacting to (a clean quote card or a cropped screenshot of the original post), an
  Article cover, the pinned post, a partner or funder announcement, an event, a character moment
  with Nori that gives the account personality.
- **Usually no:** a fast reply, a one-line hot take that is stronger as pure text, a quote post
  (the quoted post is already the visual).

When you attach one, say in the draft brief what the image is and why it earns its place. When you
skip one on a post that would normally have it, say why in one line.

## Formats

| Use | Size | Notes |
| --- | --- | --- |
| In-feed image | 1600x900 (16:9) | Safe default; nothing important near the edges |
| Square card | 1080x1080 | Quote cards, Nori reactions |
| Article cover | 1600x640 (5:2) or 16:9 | Title-free or a short title |
| Header banner | 1500x500 | Center-safe; the avatar covers the lower left |

Text in an image: at most seven words, large, high contrast. Long text belongs in the post. Always
write alt text (one sentence describing what the image shows).

## Brand assets (use the real files)

- Rein mark ("Architectural R": column, open arch, orange beam) and avatars:
  https://github.com/rein-protocol-foundation/ReinProtocolFoundation/tree/main/public/brand
  (`rein-mark.svg`, `rein-mark.png`, `rein-avatar-paper.png`, `rein-avatar-white.png`). Place the file
  as-is in the composition; never ask a model to draw the logo. Keep proportions and colors; no dark
  mark on a dark background.
- Nori avatar: https://github.com/rein-protocol-foundation/nori-agent/blob/main/assets/brand/nori/nori.png
  Pass it as a reference image whenever Nori appears so the character stays on-model.
- Rein palette: paper `#f4ecdd`, paper light `#fbf6ec`, ink `#1d140e`, ink soft `#43342c`, orange
  `#ee4217`, dark orange `#a8260a`. Fonts: Newsreader (headlines), Manrope (body).
- Nori palette: charcoal background, mint and pink character, greens ink `#202e29`, moss `#214b38`,
  lime `#d6edb7`.

## Two house styles

1. **Rein paper collage** for ideas, news reactions, frameworks and covers: torn warm paper, ink
   linework, one orange accent, textured, editorial, like a magazine illustration. No glossy 3D, no
   glowing brains, no robots with red eyes, no circuit-board blue.
2. **Nori character** for personality and Nori stories: the flat pastel mint-and-pink cat-eared
   character with capsule eyes and no mouth, on charcoal, with expressive poses and props (holding a
   kill switch, reading an audit log, juggling GitHub PRs).

## Prompt recipe

Subject + action + setting + style + palette + composition + format.

```
Paper-collage editorial illustration: an AI agent drawn as a small paper robot reaching for a big
orange "STOP" lever on a control panel, torn warm paper (#f4ecdd) and ink (#1d140e) with a single
orange accent (#ee4217), visible paper texture and cut edges, generous empty space on the right
for a headline, flat lighting, no text, 16:9, 1600x900.
```

```
The Nori character from the reference image, same face, colors and flat pastel style, sitting at a
tiny desk reviewing a long scroll labelled with tool calls, one ear tilted in suspicion, charcoal
background, plenty of empty space, no extra text, 1:1, 1080x1080.
```

## Generating a reviewed draft image

Read the bundled `creative-project` skill when available and follow its review workflow. Choose the audience, one visual idea and a crop
before writing the prompt. Give each post in a batch a distinct subject and a consistent palette.
For news, prefer a text-free paper collage. Keep sensitive technical details out of the prompt.

When an image helps or the member requests one, include an independent `imageBrief` in each
`create_draft` call. Set `generate` to true, include a self-contained `prompt`, `size` (16:9
or 1:1) and a one-sentence `altText`. For Nori, include the exact avatar URL above in
`references`. Only the repository avatar is passed as a reference. Leave the real Rein mark
for the editor to place. For a request for a plan alone set `generate` to false.

On a configured member assignment the host generates one private candidate using the configured image provider per item,
visually checks it and saves a new edition with the accepted image. Check the returned version
and `image` field. If absent, the copy and brief are still saved. Tell Main the image is missing.
Never duplicate the save. To replace art pass a new brief with the revised post on `update_draft`.
To remove art pass null. Keep prompts and notes out of the body.

Main returns the saved copy and reviewed images together. Nori posts the approved version
with its image through twitter-cli. A successful visual check alone does not grant approval.

## References

- Image workflow, model choice and prompt structure adapted from coreyhaines31/marketingskills
  `image` and `image/references/ai-image-prompting.md` (MIT, Copyright (c) 2025 Corey Haines).
  License text: `workspace/skills/THIRD-PARTY-NOTICES.md` in nori-agent.
- Brand assets: https://github.com/rein-protocol-foundation/ReinProtocolFoundation
  (`public/brand/README.md`); Nori avatar prompt in nori-agent `assets/brand/nori/prompt.txt`.
- Owner direction on image use, logo and avatar permission and generation routes, 2026-12-13.
