"""
Local development Telegram Bot polling runner (for environments without a public HTTPS webhook).
Run with: python -m app.telegram.polling
"""
import logging
import signal
import time
from app.core.config import get_settings
from app.core.logging import configure_logging
from app.db.session import SessionLocal
from app.telegram.client import TelegramBotClient
from app.telegram.handlers import process_telegram_update

logger = logging.getLogger("navicane.telegram.polling")
_running = True


def _handle_stop(signum, frame):
    global _running
    _running = False


def run_polling() -> None:
    configure_logging()
    settings = get_settings()
    if not settings.telegram_enabled or not settings.telegram_bot_token:
        raise RuntimeError("TELEGRAM_ENABLED=true and TELEGRAM_BOT_TOKEN are required for polling.")

    signal.signal(signal.SIGINT, _handle_stop)
    signal.signal(signal.SIGTERM, _handle_stop)

    client = TelegramBotClient(bot_token=settings.telegram_bot_token, timeout_seconds=30.0)
    offset: int | None = None
    logger.info("Starting NAVICANE Telegram polling")

    while _running:
        res = client.get_updates(offset=offset, timeout=20)
        if not res.get("ok"):
            logger.warning("Polling error", extra={"outcome": res.get("error_category")})
            time.sleep(3)
            continue
        for upd in res.get("result") or []:
            uid = upd.get("update_id")
            if isinstance(uid, int):
                offset = uid + 1
            with SessionLocal() as db:
                process_telegram_update(db, update=upd, bot_client=client)


if __name__ == "__main__":
    run_polling()
