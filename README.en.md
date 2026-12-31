# Visant Midas

[Português](README.md)

[![Visant Midas: edit your site right on the page](docs/visant-midas.png)](https://ui.visantlabs.com/midas)

**[Try it on its own page, nothing to install](https://ui.visantlabs.com/midas)**

Edit your site the way you work in Figma, right on the page. Adjust by hand what you already know, and ask the agent for the rest.

![Select the title, adjust its size, ask for a change and see the before](docs/demo.gif)

[![Watch Visant Midas at work, 43 seconds](docs/video.jpg)](https://ui.visantlabs.com/midas/video-completo.mp4)

It runs only on your computer, while you develop. None of it ships with your published site.

## Try it in a minute

You need Node 20 or newer.

```
git clone https://github.com/pedrojaques99/visant-midas
cd visant-midas
npm install
npm run exemplo
```

Open the address shown in the terminal, click a text, type and press Enter. Then look at `exemplo/copy.json`.

## How to use it

The gestures are the ones from Figma.

| Gesture | What it does |
|---|---|
| Click | Selects and opens the properties |
| Click again, or Enter | Edits the text. Enter saves, Esc cancels |
| Drag a field's name | Changes the number. Math works too: `16*2`, `+8` |
| Double-click the name | Goes back to the original value |
| Alt while dragging a space | Changes both sides. Alt+Shift changes all four |
| Hold Alt | Measures the distance to whatever is under the pointer |
| Tab | Goes to the next text |
| Shift+Enter | Selects the parent block |
| ⌘Z or Ctrl+Z | Undoes |

Style changes are a preview until you press **Apply**. Hold a button to see the before.

**The panel.** Text, color (your project's first, plus eyedropper and opacity), size, margin and padding on all four sides, corners, border, shadow and the layout of the items in a block. Everything moves on the page while you drag.

**Your design system.** If your project already has tokens, the panel reads all of them: color, text size, spacing, corners, line height, letter spacing and shadow. Each number shows the name of the token it uses. Click the number and your project's list opens next to it, with the value of each one. You can also type the token's name.

When a value matches no token, the panel shows the closest one. When you apply a token, your code gets the token instead of a loose number. It works with CSS variables and Tailwind 4.

**Apply to similar.** Adjusted a title? The panel shows how many similar ones are on the page and repeats the change on all of them.

**Ask the agent.** Write what you want to change in the selected element. The agent works right there, tells you what it did, and you choose: keep it, undo it or ask for one more adjustment.

While it works, the numbers in the panel change in front of you. The element stays locked until it finishes, and the rest of the page is still yours. Undo removes only what the agent did.

More keys: C comments, R draws on the page, F opens the comments, K lists every text, M shows the page on a phone, E pauses the editor.

## The agent

It is [Claude Code](https://claude.com/claude-code) or [Codex](https://developers.openai.com/codex/cli), whichever is installed on your computer, signed in to your account. It runs only when you press the button, and each request counts toward your plan. If you have both, press ⌘K and choose "Use Codex as the agent".

| | Claude Code | Codex |
|---|---|---|
| Edits your project's files | Yes | Yes |
| Uses the terminal | No | Yes, inside Codex's own sandbox |
| Opens `.env` | No, it is blocked | Visant Midas asks it not to, but can't block it |

With neither installed, everything else works the same, and your requests are saved to `docs/COMENTARIOS-IA.md` for another agent to read.

To turn it off, set `agente: false` in the config's `opcoes`.

## Use it in your project

At the root of your project:

```
npx github:pedrojaques99/visant-midas
```

It finds out how your project stores its texts and writes a `midas.config.mjs`.

| Your project | Does it work? |
|---|---|
| Next.js with next-intl | Yes, with [three changes in the app](docs/REFERENCIA.md#ligar-num-app-next-intl) |
| i18next or your own language files | Yes, with `visant-midas ligar` |
| HTML with `data-copy` and a `copy.json` | Yes |
| Next.js with the text written in the code | Run `visant-midas migrar --dry` first. It shows the change without writing anything |
| Any other app | Comments and drawing only |

## Good to know

- The editor speaks English and Portuguese. It follows your computer's language, and you can switch with ⌘K.
- The server only accepts connections from your own computer (127.0.0.1).
- It writes files but never commits. Check the `git diff`.
- If a text changed in the file after the page opened, it tells you instead of overwriting.
- In a sentence with a variable, like `Hi, {name}`, it opens the original text so the variable doesn't get lost.

Configuration, migration and the details of each format are in [docs/REFERENCIA.md](docs/REFERENCIA.md), in Portuguese for now. So are the config names and a few commands.

## The name

In the story, everything King Midas touches turns to gold. AI hands you a site fast, and it looks a lot like everyone else's. The part you touch is the part that becomes yours.

Made by [Visant](https://visant.co). MIT license.
