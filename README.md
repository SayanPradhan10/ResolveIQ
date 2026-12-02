# ResolveIQ — Customer Complaint Insight & Response Copilot

ResolveIQ is an interview-ready GenAI product prototype that turns raw customer feedback into product intelligence and safer, policy-grounded response drafts.

It intentionally has **no package installation step**. The app runs with Python's standard library and has a browser-based responsive interface.

## Run locally

```bash
cd /Users/sayan45/Documents/Pro
python3 server.py
```

Open [http://127.0.0.1:8000](http://127.0.0.1:8000).

## What you can demonstrate

- **Data ingestion and quality:** Import a CSV. Invalid rows are rejected with a validation message before analysis.
- **NLP-style analysis:** Each message receives a transparent theme, sentiment, urgency, and confidence signal.
- **Insight dashboard:** Review feedback volume, customer mood, themes, and high-priority workload.
- **REST APIs:** The client calls endpoints for summary data, triage queue, CSV ingestion, chat, response drafts, reviewer feedback, and reset.
- **Source-grounded generation:** The Copilot and response drafts cite the policy source that supports their guidance.
- **Human feedback loop:** Rate a drafted response to update the visible response-quality metric.

## CSV format

Use `data/sample_feedback.csv` as a reference. The only required field is one of `message`, `text`, `feedback`, `comment`, `complaint`, or `description`.

Optional fields: `id`, `customer`, `date`, `channel`, and `product`.

## Architecture

```text
CSV import → validation + enrichment → JSON API → dashboard / triage / copilot
                                     ↘ policy knowledge sources → cited response drafts
```

## Good interview explanation

> “I built ResolveIQ to connect unstructured customer feedback to operational action. The data ingestion flow validates records before enrichment, the analysis layer produces explainable theme and urgency signals, and the retrieval layer grounds customer responses in approved policy. I added review feedback as a lightweight quality loop so the system is observable rather than a black-box chatbot.”

## Important production next steps

For a production version, replace the explainable rules in `server.py` with an embedding model for semantic clustering and a hosted LLM for generation; store customer data and vector embeddings in managed databases; add authentication, PII redaction, telemetry, automated evaluations, and human approval before external messages are sent.
