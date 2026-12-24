---
name: visual-cards
description: Turn an idea into a set of vertical social media cards (TikTok, Reels, Instagram) in one of five fixed styles. Use when the user asks for cards, a carousel or a post, or asks which style suits a topic.
---

# Visual Cards

The user brings an idea; you do the copy and the design.

## Steps

1. Recommend one style in one line, with the reason. If the user named a style, use it.
2. Make the cover only and show it. Go on when the user approves it.
3. Make the rest, look at every card as an image, then deliver them with a caption and
   five hashtags.

Write the cards in the language the user writes in.

Save the files in `Media/cards/<topic>/` if the workspace has a `Media/` folder, and
otherwise outside any repository, unless the user names another place.

## Choose the style

![The five styles: a sample cover, colours and typeface of each](styles.png)

| Style | Good for | Background, text, accent | Typeface | Shapes |
|---|---|---|---|---|
| **Workshop** (default) | Tech history and culture | `#E8E8E6` `#15171A` `#1557FF` | Archivo | Flat, geometric drawings |
| **Terminal** | Code, servers, networks | `#0B0F0D` `#E6F2EA` `#3DDC84` | JetBrains Mono | Thin lines, windows, cursors |
| **Notebook** | Explaining from scratch | `#F6EFDF` `#1F2540` `#C8321F` | Bricolage Grotesque | Hand-drawn lines and arrows |
| **Poster** | Opinion, a striking fact | `#FFC400` `#111111` `#FFFFFF` | Anton | Almost none: the words lead |
| **Museum** | People, books, reflection | `#F7F5EF` `#17392B` `#B9C2B4` | Fraunces | Engraving lines, white space |

- **Intent beats topic.** "What is DNS" for beginners is Notebook; "commands to debug
  DNS" is Terminal.
- The user can change one thing ("Terminal, but orange") or describe another look
  ("80s"): turn it into colours, a typeface and shapes.
- White on Poster yellow and the pale green in Museum are for shapes only, never text.
- All five typefaces are free on Google Fonts.

## Card rules

- 1080×1920. Keep text 120 px from the edges, and the bottom 400 px and right 180 px
  clear: the app's buttons cover them.
- Six to eight cards: hook, one idea per card, close. The close has one takeaway or one
  action, not both.
- Headline of seven words at most, body of about 25. Analogy first, technical term after.
- The same grid, margins and accent on every card. It must read at thumbnail size.
- Draw icons as simple SVG in the style's colours. For anything else, see
  [REFERENCES.md](https://github.com/David7ce/AgenticHub/blob/main/REFERENCES.md#icons-images-and-vectors).
- Check facts, dates and figures before they go on a card.
