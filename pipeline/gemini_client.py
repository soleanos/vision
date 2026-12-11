"""Lightweight stdlib client for the Gemini API with strict token accounting."""

from __future__ import annotations

import json
import os
import re
import time
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Any

OPENAI_COMPAT_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions"

# Indicative USD pricing per 1M tokens (used for transparent cost estimation on the site)
MODEL_PRICING_PER_M: dict[str, tuple[float, float]] = {
    "flash-lite": (0.10, 0.40),
    "flash": (0.30, 2.50),
    "pro": (1.25, 10.00),
}


def _estimate_cost_usd(model: str, prompt_tokens: int, completion_tokens: int) -> float:
    lower = model.lower()
    if "lite" in lower:
        in_rate, out_rate = MODEL_PRICING_PER_M["flash-lite"]
    elif "pro" in lower:
        in_rate, out_rate = MODEL_PRICING_PER_M["pro"]
    else:
        in_rate, out_rate = MODEL_PRICING_PER_M["flash"]
    return (prompt_tokens * in_rate + completion_tokens * out_rate) / 1_000_000.0


def _extract_json_payload(raw_text: str) -> Any:
    """Parse JSON safely even if wrapped in markdown fences or extra whitespace."""
    text = raw_text.strip()
    if text.startswith("```"):
        text = re.sub(r"^```(?:json)?\s*", "", text)
        text = re.sub(r"\s*```$", "", text)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        start = min(
            [i for i in (text.find("{"), text.find("[")) if i != -1],
            default=-1,
        )
        end = max(text.rfind("}"), text.rfind("]"))
        if start != -1 and end > start:
            return json.loads(text[start : end + 1])
        raise


@dataclass
class StageUsage:
    stage: str
    role: str
    model: str
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    duration_ms: int = 0
    estimated_cost_usd: float = 0.0

    def to_dict(self) -> dict[str, Any]:
        return {
            "stage": self.stage,
            "role": self.role,
            "model": self.model,
            "prompt_tokens": self.prompt_tokens,
            "completion_tokens": self.completion_tokens,
            "total_tokens": self.total_tokens,
            "duration_ms": self.duration_ms,
            "estimated_cost_usd": round(self.estimated_cost_usd, 6),
        }


@dataclass
class GeminiClient:
    api_key: str = field(default_factory=lambda: os.environ.get("GEMINI_API_KEY", ""))
    timeout_sec: int = 90
    ledger: list[StageUsage] = field(default_factory=list)

    def __post_init__(self) -> None:
        if not self.api_key:
            raise RuntimeError("GEMINI_API_KEY est absente de l'environnement.")

    def call_json(
        self,
        *,
        stage: str,
        role: str,
        model: str,
        system_prompt: str,
        user_prompt: str,
        temperature: float = 0.25,
        max_tokens: int = 4096,
        fallback_models: list[str] | None = None,
    ) -> Any:
        """Execute a structured JSON completion with retry and model fallback."""
        models_to_try = [model] + [m for m in (fallback_models or []) if m != model]
        last_error: Exception | None = None

        for active_model in models_to_try:
            for attempt in range(3):
                t0 = time.monotonic()
                payload = {
                    "model": active_model,
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    "temperature": temperature,
                    "max_tokens": max_tokens,
                    "response_format": {"type": "json_object"},
                }
                req = urllib.request.Request(
                    OPENAI_COMPAT_URL,
                    data=json.dumps(payload).encode("utf-8"),
                    headers={
                        "Authorization": f"Bearer {self.api_key}",
                        "Content-Type": "application/json",
                    },
                    method="POST",
                )
                try:
                    with urllib.request.urlopen(req, timeout=self.timeout_sec) as resp:
                        raw = resp.read().decode("utf-8")
                    elapsed_ms = int((time.monotonic() - t0) * 1000)
                    body = json.loads(raw)
                    if isinstance(body, list):
                        err_msg = body[0].get("error", {}).get("message", str(body))
                        raise RuntimeError(f"Gemini error: {err_msg}")
                    if "error" in body:
                        raise RuntimeError(f"Gemini error: {body['error']}")

                    content = body["choices"][0]["message"]["content"]
                    usage = body.get("usage", {})
                    prompt_tokens = int(usage.get("prompt_tokens", 0))
                    completion_tokens = int(usage.get("completion_tokens", 0))
                    total_tokens = int(
                        usage.get("total_tokens", prompt_tokens + completion_tokens)
                    )
                    cost = _estimate_cost_usd(
                        active_model, prompt_tokens, completion_tokens
                    )
                    self.ledger.append(
                        StageUsage(
                            stage=stage,
                            role=role,
                            model=active_model,
                            prompt_tokens=prompt_tokens,
                            completion_tokens=completion_tokens,
                            total_tokens=total_tokens,
                            duration_ms=elapsed_ms,
                            estimated_cost_usd=cost,
                        )
                    )
                    return _extract_json_payload(content)

                except urllib.error.HTTPError as exc:
                    err_body = exc.read().decode("utf-8", errors="ignore")[:300]
                    last_error = RuntimeError(
                        f"HTTP {exc.code} on {active_model}: {err_body}"
                    )
                    if exc.code == 404:
                        break  # Try next fallback model immediately
                    if exc.code in (429, 500, 502, 503, 504):
                        time.sleep(2.0 * (attempt + 1))
                        continue
                    raise last_error from exc
                except (urllib.error.URLError, json.JSONDecodeError, KeyError) as exc:
                    last_error = exc
                    time.sleep(1.5 * (attempt + 1))

        raise RuntimeError(f"Échec appel Gemini ({stage}): {last_error}")

    def summary(self) -> dict[str, Any]:
        prompt = sum(s.prompt_tokens for s in self.ledger)
        completion = sum(s.completion_tokens for s in self.ledger)
        total = sum(s.total_tokens for s in self.ledger)
        cost = sum(s.estimated_cost_usd for s in self.ledger)
        return {
            "prompt_tokens": prompt,
            "completion_tokens": completion,
            "total_tokens": total,
            "estimated_cost_usd": round(cost, 5),
            "stages": [s.to_dict() for s in self.ledger],
        }
