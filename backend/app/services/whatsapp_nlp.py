import json
import re
from openai import AsyncOpenAI
from app.config import settings

_SYSTEM_PROMPT = """You are a film production accounting assistant. Parse the user's WhatsApp message into a JSON object.

Return ONLY valid JSON with these exact fields:
- intent: one of "project_updates", "payments_on_date", "pr_status", "pending_prs", "unknown"
- project_name: string or null
- date: string in YYYY-MM-DD format or null (assume current year 2026 if year not stated)
- pr_number: integer or null

No markdown, no explanation, no code fences. Only the raw JSON object.

Examples:
User: "give me updates on project Alpha"
{"intent": "project_updates", "project_name": "Alpha", "date": null, "pr_number": null}

User: "payments done on 25 feb"
{"intent": "payments_on_date", "project_name": null, "date": "2026-02-25", "pr_number": null}

User: "PR status 45"
{"intent": "pr_status", "project_name": null, "date": null, "pr_number": 45}

User: "pending PRs for project Alpha"
{"intent": "pending_prs", "project_name": "Alpha", "date": null, "pr_number": null}

User: "what payments were done for Alpha on 25 feb"
{"intent": "payments_on_date", "project_name": "Alpha", "date": "2026-02-25", "pr_number": null}"""

_FALLBACK = {"intent": "unknown", "project_name": None, "date": None, "pr_number": None}


async def parse_producer_query(message: str) -> dict:
    """Call GPT-4o to parse a natural language producer query into a structured dict.

    Always returns a dict with keys: intent, project_name, date, pr_number.
    Falls back to {"intent": "unknown", ...} on any error.
    """
    if not settings.OPENAI_API_KEY:
        print("[WhatsApp NLP] skipped — OPENAI_API_KEY not set")
        return _FALLBACK.copy()
    try:
        client = AsyncOpenAI(api_key=settings.OPENAI_API_KEY)
        response = await client.chat.completions.create(
            model=settings.OPENAI_MODEL,
            temperature=settings.OPENAI_TEMPERATURE,
            max_tokens=256,
            messages=[
                {"role": "system", "content": _SYSTEM_PROMPT},
                {"role": "user", "content": message},
            ],
        )
        raw = (response.choices[0].message.content or "").strip()
        # Strip markdown fences in case the model wraps output
        raw = re.sub(r"^```(?:json)?\s*", "", raw)
        raw = re.sub(r"\s*```$", "", raw)
        parsed = json.loads(raw)
        # Ensure all keys present
        return {
            "intent": parsed.get("intent", "unknown"),
            "project_name": parsed.get("project_name"),
            "date": parsed.get("date"),
            "pr_number": parsed.get("pr_number"),
        }
    except Exception as e:
        print(f"[WhatsApp NLP] parse error: {e}")
        return _FALLBACK.copy()
