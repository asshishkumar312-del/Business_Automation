# Acme Cloud & Nodus Handbook (Sample Knowledge Document)

Use this sample document to test **Knowledge RAG** upload, semantic search, and the **Ask Your Uploaded Docs** / **Support Ticket Triage** workflows.

---

## 1. Billing & Refund Policy
- **Free Trial & Starter Plan:** Every new workspace starts with a 14-day free trial. No credit card is required to prototype workflows.
- **Refund Policy:** Customers on monthly or annual plans are eligible for a **full 30-day money-back refund** if requested within 30 days of payment by emailing `billing@acmecloud.example`.
- **Plan Upgrades:** Upgrading from Starter to Pro takes effect immediately and prorates unused days automatically.

---

## 2. Troubleshooting Common Errors
- **Checkout 500 Error (`ERR_CHECKOUT_500`):** If checkout fails with a 500 status code, ask the user to sign out and back in to refresh their session token, and verify the workspace webhook secret in Settings -> API Keys. Escalate persistent 500 errors to On-Call Engineering within 15 minutes.
- **Slow First Request (Cold Start):** On free-tier hosting, inactive backend instances sleep after 15 minutes and take 30–50 seconds to wake up on the first request. Subsequent requests respond in under 1 second.

---

## 3. How Workflow Checkpointing & Recovery Work
- **Checkpointing:** Nodus saves workflow progress at every completed step. If an external API temporarily fails or a workflow pauses at a **Human Approval Gate**, the exact state is preserved in the database so it can resume safely without restarting from scratch.
- **Human-in-the-Loop Safety:** High-impact actions (like sending customer refund emails or posting public updates) pause in the **Runs** queue until a team member clicks **Approve** or **Reject**.
- **Long-Term Memory:** Workflows can save key facts across runs so scheduled monitors remember what they saw yesterday and only alert on meaningful new changes.
