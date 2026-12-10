from datetime import datetime, timezone
import json
import queue
from database import get_connection
from services.alert_service import evaluate_thresholds_for_measurement, resolve_alerts

_sse_subscribers: list[queue.Queue] = []


def subscribe_sse() -> queue.Queue:
    q: queue.Queue = queue.Queue(maxsize=50)
    _sse_subscribers.append(q)
    return q


def unsubscribe_sse(q: queue.Queue):
    if q in _sse_subscribers:
        _sse_subscribers.remove(q)


def broadcast_sse(event_name: str, data: dict):
    payload = f"event: {event_name}\ndata: {json.dumps(data, default=str)}\n\n"
    for q in list(_sse_subscribers):
        try:
            q.put_nowait(payload)
        except queue.Full:
            pass


def _valid_float_or_none(val, low: float, high: float):
    if val is None:
        return True, None
    if isinstance(val, bool) or not isinstance(val, (int, float)):
        return False, None
    f = float(val)
    if f < low or f > high:
        return False, None
    return True, round(f, 2)


def validate_measurement_payload(raw: dict):
    if not isinstance(raw, dict):
        return False, "Payload must be a JSON object", None

    aq_id = str(raw.get("aquarium_id", "")).strip()
    if not aq_id:
        return False, "Missing aquarium_id", None

    ok_t, temp = _valid_float_or_none(raw.get("temperature"), -5.0, 60.0)
    ok_p, ph = _valid_float_or_none(raw.get("ph"), 0.0, 14.0)
    ok_l, lvl = _valid_float_or_none(raw.get("niveau"), 0.0, 100.0)
    ok_s, salinity = _valid_float_or_none(raw.get("salinity"), 0.0, 100000.0)

    if not (ok_t and ok_p and ok_l and ok_s):
        return False, "One or more sensor values are out of physical range", None

    if temp is None and ph is None and lvl is None and salinity is None:
        return False, "At least one sensor reading must be non-null", None

    ts_raw = raw.get("timestamp")
    if ts_raw:
        try:
            dt = datetime.fromisoformat(str(ts_raw).replace("Z", "+00:00"))
        except ValueError:
            return False, "Invalid ISO-8601 timestamp", None
    else:
        dt = datetime.now(timezone.utc)

    return True, None, {
        "aquarium_id": aq_id,
        "temperature": temp,
        "ph": ph,
        "niveau": lvl,
        "salinity": salinity,
        "measured_at": dt.strftime("%Y-%m-%d %H:%M:%S"),
        "timestamp": dt.isoformat(),
    }


def ingest_measurement(validated: dict, is_simulated: bool = False):
    conn = get_connection()
    try:
        cur = conn.cursor(dictionary=True)
        cur.execute("SELECT id FROM aquarium WHERE id = %s", (validated["aquarium_id"],))
        if not cur.fetchone():
            raise ValueError(f"Unknown aquarium_id: {validated['aquarium_id']}")

        cur.execute(
            """
            INSERT INTO mesure (aquarium_id, temperature, ph, niveau, salinity, is_simulated, measured_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s)
            """,
            (
                validated["aquarium_id"],
                validated["temperature"],
                validated["ph"],
                validated["niveau"],
                validated["salinity"],
                1 if is_simulated else 0,
                validated["measured_at"],
            ),
        )
        new_id = cur.lastrowid

        has_issue = evaluate_thresholds_for_measurement(
            cur, validated["aquarium_id"], validated, is_simulated
        )
        new_status = "warning" if has_issue else "online"
        cur.execute(
            "UPDATE aquarium SET statut_esp32 = %s, derniere_connexion = NOW() WHERE id = %s",
            (new_status, validated["aquarium_id"]),
        )
        resolve_alerts(cur, validated["aquarium_id"], "esp32", ["CONNECTION_LOST", "DATA_OUTDATED"])
        conn.commit()

        event_payload = {
            "id": new_id,
            **validated,
            "is_simulated": 1 if is_simulated else 0,
        }
        broadcast_sse("measurement", event_payload)
        return event_payload
    finally:
        conn.close()
