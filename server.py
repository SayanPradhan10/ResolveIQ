#!/usr/bin/env python3
"""ResolveIQ local server.

It intentionally uses only the Python standard library so the demo is easy to
run anywhere: ``python3 server.py``.  The browser client consumes the JSON API
below rather than relying on mock data in the UI.
"""

from __future__ import annotations

import csv
import json
import mimetypes
import re
from collections import Counter
from datetime import datetime
from http import HTTPStatus
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse

ROOT = Path(__file__).resolve().parent
PUBLIC_DIR = ROOT / "public"
SAMPLE_DATA = ROOT / "data" / "sample_feedback.csv"

THEMES = {
    "Billing": ["refund", "charge", "charged", "payment", "invoice", "billing", "price", "subscription"],
    "Account access": ["login", "log in", "sign in", "password", "otp", "account", "access", "verify"],
    "Delivery": ["delivery", "shipment", "shipping", "track", "arrive", "courier", "order"],
    "Product quality": ["broken", "defect", "quality", "damaged", "crash", "bug", "feature", "app"],
}
NEGATIVE_TERMS = {"angry", "awful", "bad", "broken", "cancel", "crash", "disappointed", "frustrated", "hate", "issue", "late", "missing", "never", "poor", "refund", "slow", "terrible", "unhappy", "wrong"}
POSITIVE_TERMS = {"amazing", "easy", "excellent", "fast", "good", "great", "helpful", "love", "perfect", "quick", "thanks", "thank"}
HIGH_URGENCY = {"urgent", "angry", "cancel", "fraud", "charged twice", "never arrived", "immediately", "escalate"}

KNOWLEDGE_BASE = {
    "refund": {
        "title": "Refund & billing policy",
        "section": "§ 2.1",
        "excerpt": "Eligible duplicate charges are refunded to the original payment method within 5–7 business days after verification.",
    },
    "delivery": {
        "title": "Delivery promise guide",
        "section": "§ 3.2",
        "excerpt": "When an order misses its estimated delivery date, confirm the tracking status before offering a replacement or delivery credit.",
    },
    "access": {
        "title": "Account recovery playbook",
        "section": "§ 1.4",
        "excerpt": "Never request a password. Offer the verified password-reset flow and escalate repeated OTP failures to Account Support.",
    },
    "quality": {
        "title": "Product quality playbook",
        "section": "§ 4.1",
        "excerpt": "Capture the order identifier, product issue, and photo evidence before approving a replacement or inspection.",
    },
}


def clean_text(value: object) -> str:
    return re.sub(r"\s+", " ", str(value or "").strip())


def score_sentiment(text: str) -> str:
    words = set(re.findall(r"[a-z']+", text.lower()))
    negative = len(words & NEGATIVE_TERMS)
    positive = len(words & POSITIVE_TERMS)
    if negative > positive:
        return "Negative"
    if positive > negative:
        return "Positive"
    return "Neutral"


def classify_theme(text: str) -> tuple[str, float]:
    lowered = text.lower()
    scores = {theme: sum(word in lowered for word in words) for theme, words in THEMES.items()}
    theme, score = max(scores.items(), key=lambda item: item[1])
    if not score:
        return "Other", 0.58
    return theme, round(min(0.94, 0.66 + (score * 0.1)), 2)


def classify_urgency(text: str, sentiment: str) -> str:
    lowered = text.lower()
    if any(term in lowered for term in HIGH_URGENCY):
        return "High"
    if sentiment == "Negative" or "not working" in lowered:
        return "Medium"
    return "Low"


def source_for_theme(theme: str) -> dict:
    key = {
        "Billing": "refund",
        "Delivery": "delivery",
        "Account access": "access",
        "Product quality": "quality",
    }.get(theme, "quality")
    return KNOWLEDGE_BASE[key]


def normalise_ticket(row: dict, position: int) -> tuple[dict | None, str | None]:
    lower = {str(key).strip().lower(): clean_text(value) for key, value in row.items()}
    message = next((lower.get(key, "") for key in ("message", "text", "feedback", "comment", "complaint", "description")), "")
    if not message:
        return None, "A row is missing a message/text/feedback field."
    if len(message) < 8:
        return None, "A message must be at least 8 characters."
    ticket_id = next((lower.get(key, "") for key in ("id", "ticket_id", "ticket", "reference")), "") or f"FB-{position:03d}"
    customer = next((lower.get(key, "") for key in ("customer", "name", "customer_name", "email")), "") or "Customer"
    date = next((lower.get(key, "") for key in ("date", "created_at", "created", "timestamp")), "") or datetime.now().date().isoformat()
    channel = lower.get("channel", "Web") or "Web"
    product = lower.get("product", "Core plan") or "Core plan"
    theme, confidence = classify_theme(message)
    sentiment = score_sentiment(message)
    urgency = classify_urgency(message, sentiment)
    return {
        "id": ticket_id,
        "customer": customer,
        "message": message,
        "date": date,
        "channel": channel,
        "product": product,
        "theme": theme,
        "confidence": confidence,
        "sentiment": sentiment,
        "urgency": urgency,
        "status": "Needs review" if urgency in {"High", "Medium"} else "Triaged",
    }, None


class ResolveIQState:
    def __init__(self) -> None:
        self.tickets: list[dict] = []
        self.ratings: list[dict] = []
        self.load_sample_data()

    def load_sample_data(self) -> None:
        with SAMPLE_DATA.open(newline="", encoding="utf-8") as handle:
            reader = csv.DictReader(handle)
            tickets = []
            for position, row in enumerate(reader, 1):
                ticket, error = normalise_ticket(row, position)
                if ticket and not error:
                    tickets.append(ticket)
            self.tickets = tickets

    def replace_tickets(self, records: list[dict]) -> tuple[int, list[str]]:
        accepted, errors = [], []
        for position, row in enumerate(records, 1):
            ticket, error = normalise_ticket(row, position)
            if error:
                errors.append(f"Row {position}: {error}")
            elif ticket:
                accepted.append(ticket)
        if accepted:
            self.tickets = accepted
        return len(accepted), errors

    def summary(self) -> dict:
        tickets = self.tickets
        themes = Counter(ticket["theme"] for ticket in tickets)
        sentiments = Counter(ticket["sentiment"] for ticket in tickets)
        urgency = Counter(ticket["urgency"] for ticket in tickets)
        total = max(len(tickets), 1)
        positive_share = round((sentiments["Positive"] / total) * 100)
        resolution = 88 if not self.ratings else min(98, 84 + round(sum(r["score"] for r in self.ratings) / len(self.ratings) * 4))
        dates = sorted({ticket["date"][:10] for ticket in tickets})[-7:]
        trend = []
        for date in dates:
            trend.append({"label": date[5:], "value": sum(ticket["date"].startswith(date) for ticket in tickets)})
        return {
            "metrics": {
                "tickets": len(tickets),
                "highPriority": urgency["High"],
                "positiveShare": positive_share,
                "qualityScore": resolution,
            },
            "themes": [{"name": name, "count": count, "share": round(count / total * 100)} for name, count in themes.most_common()],
            "sentiment": {"positive": sentiments["Positive"], "neutral": sentiments["Neutral"], "negative": sentiments["Negative"]},
            "trend": trend,
        }

    def tickets_for_client(self) -> list[dict]:
        order = {"High": 0, "Medium": 1, "Low": 2}
        return sorted(self.tickets, key=lambda ticket: (order[ticket["urgency"]], ticket["date"]), reverse=False)

    def answer(self, question: str) -> dict:
        query = clean_text(question)
        lowered = query.lower()
        themes = Counter(ticket["theme"] for ticket in self.tickets)
        source_key = "quality"
        if any(word in lowered for word in ("refund", "charge", "bill", "payment")):
            source_key = "refund"
            answer = "Billing is the highest-risk area when duplicate charges or refund delays are mentioned. Verify the transaction first, then set the correct refund expectation."
            suggested = "Review the newest Billing tickets and flag duplicate-charge language for manual verification."
        elif any(word in lowered for word in ("delivery", "shipment", "shipping", "order", "arrive")):
            source_key = "delivery"
            answer = "For delivery concerns, start with the tracking status and compare it with the promised date. This keeps response offers consistent and avoids prematurely promising refunds."
            suggested = "Filter the queue to Delivery and inspect tickets that are both negative and high priority."
        elif any(word in lowered for word in ("login", "password", "account", "access", "otp")):
            source_key = "access"
            answer = "Account access issues should use the verified reset flow. Do not ask customers to share passwords or one-time codes in chat."
            suggested = "Escalate repeated OTP failures; otherwise send the standard recovery steps."
        else:
            top = themes.most_common(1)[0][0] if themes else "Other"
            answer = f"The current dataset has {len(self.tickets)} feedback records. The largest theme is {top} ({themes[top]} records). I can help prioritise a theme, draft a reply, or explain a policy-backed next step."
            suggested = "Ask about a theme such as refunds, delivery, account access, or product quality."
        source = KNOWLEDGE_BASE[source_key]
        return {"answer": answer, "suggestedAction": suggested, "sources": [source]}

    def draft(self, ticket_id: str) -> dict | None:
        ticket = next((entry for entry in self.tickets if entry["id"] == ticket_id), None)
        if not ticket:
            return None
        source = source_for_theme(ticket["theme"])
        openings = {
            "Billing": "I’m sorry for the confusion with your payment.",
            "Delivery": "I’m sorry that your order has not arrived as expected.",
            "Account access": "I’m sorry you are having trouble accessing your account.",
            "Product quality": "I’m sorry the product has not met expectations.",
            "Other": "I’m sorry you had this experience.",
        }
        next_steps = {
            "Billing": "I’ll review the transaction details and confirm the refund status with you.",
            "Delivery": "I’ll check the latest tracking update and confirm the best next step.",
            "Account access": "Please use the password-reset link on the sign-in page; I can escalate this if the issue continues.",
            "Product quality": "Please share your order reference and, if possible, a photo of the issue so we can assess a replacement.",
            "Other": "I’ll review the details and come back to you with the right next step.",
        }
        return {
            "ticket": ticket,
            "draft": f"Hi {ticket['customer']},\n\n{openings[ticket['theme']]} {next_steps[ticket['theme']]}\n\nThank you for bringing this to our attention,\nResolveIQ Support",
            "source": source,
        }


STATE = ResolveIQState()


class ResolveIQHandler(SimpleHTTPRequestHandler):
    server_version = "ResolveIQ/1.0"

    def log_message(self, format: str, *args: object) -> None:
        print(f"[{self.log_date_time_string()}] {format % args}")

    def send_json(self, payload: dict, status: HTTPStatus = HTTPStatus.OK) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def read_json(self) -> dict | None:
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if size > 2_000_000:
                raise ValueError("Payload is too large")
            return json.loads(self.rfile.read(size).decode("utf-8"))
        except (ValueError, UnicodeDecodeError, json.JSONDecodeError):
            self.send_json({"error": "Invalid JSON request."}, HTTPStatus.BAD_REQUEST)
            return None

    def do_GET(self) -> None:
        path = urlparse(self.path).path
        if path == "/api/health":
            self.send_json({"status": "ok", "service": "ResolveIQ"})
            return
        if path == "/api/summary":
            self.send_json(STATE.summary())
            return
        if path == "/api/tickets":
            self.send_json({"tickets": STATE.tickets_for_client()})
            return
        self.serve_static(path)

    def do_POST(self) -> None:
        path = urlparse(self.path).path
        data = self.read_json()
        if data is None:
            return
        if path == "/api/feedback":
            records = data.get("records")
            if not isinstance(records, list):
                self.send_json({"error": "Expected a records array."}, HTTPStatus.BAD_REQUEST)
                return
            accepted, errors = STATE.replace_tickets(records)
            self.send_json({"accepted": accepted, "errors": errors, "summary": STATE.summary()})
            return
        if path == "/api/chat":
            question = clean_text(data.get("question"))
            if not question:
                self.send_json({"error": "A question is required."}, HTTPStatus.BAD_REQUEST)
                return
            self.send_json(STATE.answer(question))
            return
        if path == "/api/drafts":
            draft = STATE.draft(clean_text(data.get("ticketId")))
            if not draft:
                self.send_json({"error": "Ticket was not found."}, HTTPStatus.NOT_FOUND)
                return
            self.send_json(draft)
            return
        if path == "/api/feedback-score":
            try:
                score = int(data.get("score"))
                if score not in (-1, 1):
                    raise ValueError
            except (TypeError, ValueError):
                self.send_json({"error": "score must be -1 or 1."}, HTTPStatus.BAD_REQUEST)
                return
            STATE.ratings.append({"score": score, "ticketId": clean_text(data.get("ticketId"))})
            self.send_json({"saved": True, "qualityScore": STATE.summary()["metrics"]["qualityScore"]})
            return
        if path == "/api/reset":
            STATE.ratings = []
            STATE.load_sample_data()
            self.send_json({"restored": True, "summary": STATE.summary()})
            return
        self.send_json({"error": "Not found."}, HTTPStatus.NOT_FOUND)

    def serve_static(self, url_path: str) -> None:
        relative = "index.html" if url_path in {"", "/"} else unquote(url_path).lstrip("/")
        target = (PUBLIC_DIR / relative).resolve()
        if PUBLIC_DIR not in target.parents and target != PUBLIC_DIR:
            self.send_error(HTTPStatus.FORBIDDEN)
            return
        if not target.is_file():
            self.send_error(HTTPStatus.NOT_FOUND)
            return
        body = target.read_bytes()
        mime = mimetypes.guess_type(str(target))[0] or "application/octet-stream"
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", f"{mime}; charset=utf-8" if mime.startswith("text/") or mime in {"application/javascript", "application/json"} else mime)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)


if __name__ == "__main__":
    address = ("127.0.0.1", 8000)
    print("ResolveIQ running at http://127.0.0.1:8000")
    ThreadingHTTPServer(address, ResolveIQHandler).serve_forever()
