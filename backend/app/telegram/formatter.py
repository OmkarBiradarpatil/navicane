from datetime import datetime
from typing import Any


def _fmt_dt(dt: datetime | None) -> str:
    if not dt:
        return "Unavailable"
    return dt.strftime("%Y-%m-%d %H:%M:%S UTC")


def osm_map_url(latitude: float, longitude: float) -> str:
    return f"https://www.openstreetmap.org/?mlat={latitude:.6f}&mlon={longitude:.6f}#map=16/{latitude:.6f}/{longitude:.6f}"


def build_sos_inline_keyboard(session_id: str, *, sharing_active: bool = True) -> dict[str, Any]:
    rows = [
        [
            {"text": "View status", "callback_data": f"status:{session_id}"},
            {"text": "Latest location", "callback_data": f"location:{session_id}"},
        ]
    ]
    if sharing_active:
        rows.append([{"text": "Stop location sharing", "callback_data": f"stop:{session_id}"}])
    return {"inline_keyboard": rows}


def format_sos_notification(
    *,
    heading: str,
    user_display_name: str,
    session_id: str,
    emergency_status: str,
    sharing_status: str,
    started_at: datetime,
    device_label: str | None = None,
    location: dict[str, Any] | None = None,
) -> str:
    lines = [
        heading,
        "",
        f"User: {user_display_name or 'NAVICANE User'}",
        f"Session: {session_id}",
        f"Event time: {_fmt_dt(started_at)}",
        f"Device: {device_label or 'App / Unknown device'}",
        f"Emergency state: {emergency_status}",
        f"Location sharing: {sharing_status}",
    ]

    if not location or location.get("latitude") is None or location.get("longitude") is None:
        lines.append("Location: Location is currently unavailable.")
    else:
        freshness = location.get("freshness", "UNAVAILABLE")
        lat = location["latitude"]
        lon = location["longitude"]
        acc = location.get("accuracy_meters")
        cap = location.get("captured_at")
        if freshness == "STALE":
            lines.append(f"Location: STALE (last captured {_fmt_dt(cap)})")
        else:
            lines.append(f"Location: {freshness}")
            lines.append(f"Captured: {_fmt_dt(cap)}")
        if acc is not None:
            lines.append(f"Accuracy: ±{round(float(acc))} m")
        lines.append(f"Map: {osm_map_url(float(lat), float(lon))}")

    return "\n".join(lines)


def format_help_message() -> str:
    return (
        "NAVICANE Caregiver Bot\n\n"
        "Commands:\n"
        "/start <code?> - Introduce NAVICANE or link your caregiver account\n"
        "/status - View authorized active SOS and sharing state\n"
        "/location - View the latest authorized location (fresh, stale, or unavailable)\n"
        "/stop - Stop location sharing for an active SOS session\n"
        "/help - Show this guide\n\n"
        "Note: NAVICANE is an assistive prototype and does not replace emergency services."
    )
