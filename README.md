# Idea Machine 🎬🎵

**Type in a song or short-film idea, and get YouTube-ready titles, a description and hashtags in seconds.**

🔗 **Live demo:** [idea-machine-woad.vercel.app](https://idea-machine-woad.vercel.app) · 💻 **Code:** [github.com/swetajha3/idea-machine](https://github.com/swetajha3/idea-machine)

Pick the type (Song or Short film) and a tone (Emotional, Dreamy, Dark, Hype or Funny). You can add an artist or studio name if you like. Idea Machine then writes:

- **5 YouTube titles.** Each shows its character count, with a warning above 70 characters, because YouTube cuts off longer titles.
- **A full description** with a hook first line, short paragraphs, a credits section and a call to action.
- **12–15 hashtags**, a mix of broad and specific.

Every part has its own copy button and its own **Regenerate** button. **Copy everything** puts all of it on your clipboard in one neat block, ready to paste into YouTube Studio.

## Why I built this

A studio that releases songs and films uploads often, and every upload needs a title, description and hashtags. Writing those from scratch takes time and is easy to rush. **Idea Machine saves the studio time on every upload**: you get a strong first draft in seconds, pick the best title, make small edits and publish.

## Screenshots

> _Add screenshots here (desktop and phone)._
>
> `![Idea Machine on desktop](docs/screenshot-desktop.png)`
> `![Idea Machine on a phone](docs/screenshot-mobile.png)`

## Features

- Clean dark theme, plus a light theme (your choice is remembered)
- Works on phones (stacked layout) and desktops (inputs left, results right)
- `Ctrl + Enter` (or `⌘ + Enter` on Mac) to generate
- Skeleton loading cards, friendly error messages and a **Try again** button
- **Recent**: your last 5 generations are saved in your browser, and you can click one to reopen it
- **Demo mode**: works with sample results even without an API key
- Accessible: labelled inputs, visible keyboard focus, good contrast, reduced-motion support

## Tech

| Part | What it uses |
|---|---|
| Frontend | Plain HTML, CSS and JavaScript (no frameworks, no build step) |
| Backend | One Vercel serverless function: `api/generate.js` (Node.js) |
| AI | Google Gemini API (`gemini-3.1-flash-lite`, free tier: fast and stable) |

```
index.html        the page
style.css         the design
script.js         what happens when you click things
api/generate.js   the serverless function that talks to Gemini
.env.example      a template for your secret key
```

## 1. Get a free Gemini API key

1. Go to **[Google AI Studio → API keys](https://aistudio.google.com/apikey)** and sign in with a Google account.
2. Click **Create API key** and copy it.
3. Treat it like a password: never paste it into code, chat or GitHub.

## 2. Run it on your computer

You need **[Node.js](https://nodejs.org)** (version 18 or newer).

```bash
# 1. Install the Vercel command-line tool (one time only)
npm install -g vercel

# 2. Log in to Vercel (opens your browser, one time only)
vercel login

# 3. Create your secret file from the template
#    (Windows PowerShell: Copy-Item .env.example .env)
cp .env.example .env
```

Open `.env` in your editor and replace `your-gemini-api-key-here` with your real key:

```
GEMINI_API_KEY=AIza...your-real-key...
```

Then start the app:

```bash
vercel dev
```

The first time, Vercel asks a few setup questions. The defaults are fine. Then open **http://localhost:3000**.

## 3. Put it online (Vercel)

1. Push this project to GitHub (`.env` is in `.gitignore`, so your key is **not** uploaded).
2. On **[vercel.com](https://vercel.com)**, click **Add New → Project** and import the GitHub repository.
3. Before deploying, open **Environment Variables** and add:
   - Name: `GEMINI_API_KEY`, Value: _your key_
   - (optional) Name: `GEMINI_MODEL`, Value: `gemini-3.1-flash-lite`
4. Click **Deploy**. If you add or change the key later, redeploy so the change takes effect.

## Demo mode

If no `GEMINI_API_KEY` is set (or it's still the placeholder), the server doesn't call Gemini. It returns realistic **sample results** instead, and the app shows a small **Demo mode** badge. Anyone reviewing the project can try every feature without a key.

## How the key stays secret

The browser **never** talks to Gemini directly. It works like this:

```
Your browser  ──(your idea)──▶  /api/generate  ──(idea + secret key)──▶  Gemini
              ◀──(clean JSON)──  (runs on Vercel) ◀──────(answer)──────
```

`/api/generate` is a **serverless function**: a small piece of code that runs on Vercel's servers, not in the visitor's browser. Only that function can read the `GEMINI_API_KEY` environment variable. It adds the key, asks Gemini, checks the answer and sends back only the titles, description and hashtags. The key never appears in the page, the JavaScript, the network responses or GitHub.

The function also:

- **validates input**: the idea is required (max 500 characters), and the type and tone must be one of the allowed options
- **asks Gemini for strict JSON** using a schema, then **checks it**. If it's broken, it retries once, then shows a friendly error
- **hides technical errors**: details go to the server logs, and the visitor sees a friendly message

## What I'd add next

- **Thumbnail text ideas**: 3–5 short, bold lines to put on the thumbnail
- **Multiple languages**: generate packaging in Hindi, Spanish and more for global audiences
- **Save favourites**: star the best titles and build a swipe file
- **YouTube Shorts mode**: shorter titles and Shorts-specific tags
- **A/B title scoring**: rate each title for clarity, curiosity and search keywords
- **Tags field**: comma-separated YouTube tags (separate from hashtags)

---

Made with Google Gemini. Always review AI-written text before you publish.
