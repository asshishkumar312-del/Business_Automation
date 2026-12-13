# Nodus — Simple Guide (No Tech Jargon)

**Nodus** lets you connect everyday tasks, your own documents, and AI assistants on a simple visual board—so repetitive work runs automatically while you stay in control.

Instead of copying and pasting between websites, notes, and AI chat windows, you build a step-by-step workflow once and click **Run**.

---

## Why People & Businesses Use Nodus

- **Everyday Users & Creators:** Upload guides or notes once, ask questions in plain English, summarize messy meeting notes into action items, or turn one rough idea into a LinkedIn post and email.
- **Small Businesses & Support Teams:** Automatically sort incoming customer messages (Billing, Bug Report, How-To), draft replies using your real company handbook, and **pause for a human "Approve" click** before anything is sent.
- **Builders & Teams:** Get a reliable system with built-in AI backup, background task queuing, activity trace IDs, and automatic 1–5 quality report cards.

---

## How It Works in 4 Simple Steps

1. **Choose What Starts It:** Start with a button click, on a daily timer, or when another app sends a message.
2. **Give It Your Knowledge:** Upload `.txt` or `.md` files in the **Knowledge** tab. Nodus remembers them and pulls only the matching paragraphs when needed.
3. **Let the AI Do the Work:** The AI reads your context, checks public websites if asked, sorts topics, or drafts a clear summary.
4. **Stay in Control & Check Quality:** Approve or reject paused actions in **Runs**, and test workflows with automatic 1–5 scoring in **Evals**.

---

## 6 Ready-to-Try Workflows Built Right In

1. **AI Research & Digest Agent** — Checks the latest software release, searches your docs, and writes a short summary.
2. **Support Ticket Triage + Human Approval** — Sorts an incoming ticket, drafts a reply, and waits for your **Approve / Reject** click in **Runs**.
3. **Scheduled Changelog Monitor** — Checks a release page on a timer and saves what it saw into long-term memory.
4. **Meeting Notes to Action Plan** — Turns messy meeting notes into **Key Decisions** and **Action Items (Owner + Deadline)**.
5. **Social Post & Newsletter Writer** — Turns one rough topic into a LinkedIn post and a short newsletter blurb.
6. **Ask Your Uploaded Docs** — Searches your uploaded files and answers questions in plain English.

*(Built-in default templates stay protected so you always have working examples, while any custom workflow you create with **+ New** can be edited and deleted anytime.)*

---

## Run It Locally (3 Steps)

1. Make sure `.env` (backend) and `apps/web/.env.local` (frontend) have your free Gemini, Supabase, and Upstash Redis keys.
2. Open two terminals in this folder:
   - Terminal 1: `npm.cmd run dev:api`
   - Terminal 2: `npm.cmd run dev:web`
3. Open **`http://localhost:3000`** in your browser (or **`http://localhost:3000/guide`** for the interactive How It Works page).

---

## Free Production Hosting (`$0/month`)

- **Website UI:** Vercel (Free Hobby tier)
- **Backend & Queue Worker:** Render (Free Web Service)
- **Database & Document Search:** Supabase (Free tier)
- **Background Queue & Rate Limiter:** Upstash Redis (Free tier)
- **AI Models:** Google Gemini + Groq (Free tiers)
