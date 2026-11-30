import logging
from typing import Any
import httpx

logger = logging.getLogger("navicane.telegram.client")


class TelegramBotClient:
    """Official Telegram Bot API HTTP client (₹0; never logs or exposes bot token)."""

    def __init__(self, bot_token: str = "", timeout_seconds: float = 10.0) -> None:
        self._bot_token = (bot_token or "").strip()
        self._timeout = timeout_seconds

    def is_configured(self) -> bool:
        return bool(self._bot_token)

    def _call(self, method: str, payload: dict[str, Any] | None = None) -> dict[str, Any]:
        if not self._bot_token:
            return {"ok": False, "error_category": "not_configured", "description": "Telegram bot token not configured."}
        url = f"https://api.telegram.org/bot{self._bot_token}/{method}"
        try:
            with httpx.Client(timeout=self._timeout) as client:
                resp = client.post(url, json=payload or {})
            data = resp.json() if resp.content else {}
            if resp.status_code == 429:
                retry_after = (data.get("parameters") or {}).get("retry_after", 30)
                return {
                    "ok": False,
                    "error_category": "rate_limited",
                    "retry_after": retry_after,
                    "description": "Telegram rate limit exceeded.",
                }
            if not resp.is_success or not data.get("ok"):
                return {
                    "ok": False,
                    "error_category": f"telegram_http_{resp.status_code}",
                    "description": str(data.get("description") or f"Telegram error ({resp.status_code})")[:200],
                }
            return {"ok": True, "result": data.get("result")}
        except httpx.TimeoutException:
            return {"ok": False, "error_category": "timeout", "description": "Telegram API request timed out."}
        except httpx.RequestError:
            return {"ok": False, "error_category": "network_error", "description": "Unable to reach Telegram API."}
        except Exception:
            logger.warning("Unexpected Telegram client failure", extra={"outcome": "error"})
            return {"ok": False, "error_category": "client_error", "description": "Telegram client failure."}

    def send_message(
        self,
        *,
        chat_id: str,
        text: str,
        reply_markup: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        body: dict[str, Any] = {"chat_id": chat_id, "text": text}
        if reply_markup:
            body["reply_markup"] = reply_markup
        return self._call("sendMessage", body)

    def answer_callback_query(self, *, callback_query_id: str, text: str = "") -> dict[str, Any]:
        body: dict[str, Any] = {"callback_query_id": callback_query_id}
        if text:
            body["text"] = text[:180]
        return self._call("answerCallbackQuery", body)

    def get_updates(self, *, offset: int | None = None, timeout: int = 20) -> dict[str, Any]:
        body: dict[str, Any] = {"timeout": timeout, "allowed_updates": ["message", "callback_query"]}
        if offset is not None:
            body["offset"] = offset
        return self._call("getUpdates", body)
