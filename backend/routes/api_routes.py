import csv
import io
from flask import Blueprint, Response, jsonify, request, session
from database import get_connection
from mqtt_client import mqtt_manager
from services.auth_service import login_required, role_required
from services.simulator_service import SimulationState
from services.telemetry_service import subscribe_sse, unsubscribe_sse

api_bp = Blueprint("api", __name__, url_prefix="/api")


@api_bp.get("/stream")
def stream():
    def event_gen():
        q = subscribe_sse()
        try:
            yield 'event: connected\ndata: {"status":"ok"}\n\n'
            while True:
                msg = q.get()
                yield msg
        finally:
            unsubscribe_sse(q)

    return Response(event_gen(), mimetype="text/event-stream")


@api_bp.get("/dashboard")
@login_required
def dashboard():
    aquarium_id = request.args.get("aquariumId", "A01")
    range_key = request.args.get("range", "24h")
    interval_map = {"1h": "1 HOUR", "24h": "24 HOUR", "7d": "7 DAY", "30d": "30 DAY"}
    sql_interval = interval_map.get(range_key, "24 HOUR")

    conn = get_connection()
    try:
        cur = conn.cursor(dictionary=True)
        cur.execute("SELECT * FROM aquarium ORDER BY id ASC")
        aquariums = cur.fetchall()
        selected = next((a for a in aquariums if a["id"] == aquarium_id), aquariums[0] if aquariums else None)
        target_id = selected["id"] if selected else aquarium_id

        cur.execute(
            "SELECT id, aquarium_id, temperature, ph, niveau, salinity, is_simulated, measured_at FROM mesure WHERE aquarium_id = %s ORDER BY measured_at DESC LIMIT 1",
            (target_id,),
        )
        latest = cur.fetchone()

        cur.execute("SELECT * FROM seuil WHERE aquarium_id = %s ORDER BY parametre ASC", (target_id,))
        thresholds = cur.fetchall()

        cur.execute("SELECT COUNT(*) AS cnt FROM alerte WHERE statut = 'active'")
        active_alerts = cur.fetchone()["cnt"]

        cur.execute(
            f"""
            SELECT id, aquarium_id, temperature, ph, niveau, salinity, is_simulated, measured_at AS timestamp
            FROM mesure
            WHERE aquarium_id = %s AND measured_at >= DATE_SUB(NOW(), INTERVAL {sql_interval})
            ORDER BY measured_at ASC
            """,
            (target_id,),
        )
        series = cur.fetchall()

        return jsonify(
            {
                "aquariums": aquariums,
                "selectedAquarium": selected,
                "latestMeasurement": latest,
                "thresholds": thresholds,
                "activeAlertsCount": active_alerts,
                "series": series,
                "runtime": {
                    "mqttConnected": mqtt_manager.connected,
                    "simulationMode": not mqtt_manager.connected and SimulationState.enabled,
                },
            }
        )
    finally:
        conn.close()


@api_bp.get("/history")
@login_required
def history():
    aquarium_id = request.args.get("aquariumId", "all")
    page = max(1, int(request.args.get("page", 1)))
    limit = min(100, max(10, int(request.args.get("limit", 20))))
    offset = (page - 1) * limit

    where = []
    params = []
    if aquarium_id != "all":
        where.append("m.aquarium_id = %s")
        params.append(aquarium_id)

    where_sql = f"WHERE {' AND '.join(where)}" if where else ""
    conn = get_connection()
    try:
        cur = conn.cursor(dictionary=True)
        cur.execute(f"SELECT COUNT(*) AS cnt FROM mesure m {where_sql}", tuple(params))
        total = cur.fetchone()["cnt"]
        cur.execute(
            f"""
            SELECT m.id, m.aquarium_id, m.temperature, m.ph, m.niveau, m.salinity,
                   m.is_simulated, m.measured_at, a.nom AS aquarium_nom
            FROM mesure m JOIN aquarium a ON a.id = m.aquarium_id
            {where_sql}
            ORDER BY m.measured_at DESC
            LIMIT %s OFFSET %s
            """,
            tuple(params + [limit, offset]),
        )
        rows = cur.fetchall()
        return jsonify({"rows": rows, "total": total, "page": page, "limit": limit})
    finally:
        conn.close()


@api_bp.get("/history/export")
@login_required
def export_csv():
    conn = get_connection()
    try:
        cur = conn.cursor(dictionary=True)
        cur.execute(
            "SELECT id, aquarium_id, temperature, ph, niveau, salinity, is_simulated, measured_at FROM mesure ORDER BY measured_at DESC LIMIT 5000"
        )
        rows = cur.fetchall()
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(["ID", "Aquarium_ID", "Temperature_C", "pH", "Water_Level_Pct", "Salinity_µS/cm", "Source", "Timestamp"])
        for r in rows:
            writer.writerow([
                r["id"],
                r["aquarium_id"],
                r["temperature"] if r["temperature"] is not None else "N/A",
                r["ph"] if r["ph"] is not None else "N/A",
                r["niveau"] if r["niveau"] is not None else "N/A",
                r["salinity"] if r["salinity"] is not None else "N/A",
                "DEMO" if r["is_simulated"] else "MQTT",
                r["measured_at"],
            ])
        return Response(
            buf.getvalue(),
            mimetype="text/csv",
            headers={"Content-Disposition": "attachment; filename=aquamonitor_history.csv"},
        )
    finally:
        conn.close()


@api_bp.get("/alerts")
@login_required
def list_alerts():
    conn = get_connection()
    try:
        cur = conn.cursor(dictionary=True)
        cur.execute(
            """
            SELECT al.*, a.nom AS aquarium_nom
            FROM alerte al JOIN aquarium a ON a.id = al.aquarium_id
            ORDER BY al.created_at DESC LIMIT 200
            """
        )
        return jsonify({"alerts": cur.fetchall()})
    finally:
        conn.close()


@api_bp.post("/alerts/<int:alert_id>/acknowledge")
@role_required("technical_manager", "administrator")
def ack_alert(alert_id: int):
    user = session["user"]
    conn = get_connection()
    try:
        cur = conn.cursor()
        cur.execute(
            "UPDATE alerte SET statut = 'acknowledged', acquittee_par = %s, acquittee_at = NOW() WHERE id = %s",
            (user["id"], alert_id),
        )
        conn.commit()
        return jsonify({"ok": True})
    finally:
        conn.close()


@api_bp.put("/thresholds/<aquarium_id>")
@role_required("technical_manager", "administrator")
def update_thresholds(aquarium_id: str):
    data = request.get_json(silent=True) or {}
    items = data.get("thresholds", [])
    user = session["user"]
    conn = get_connection()
    try:
        cur = conn.cursor()
        for item in items:
            if float(item["valeur_min"]) >= float(item["valeur_max"]):
                return jsonify({"error": f"Min must be less than Max for {item['parametre']}"}), 400
            cur.execute(
                """
                UPDATE seuil SET valeur_min = %s, valeur_max = %s, updated_by = %s
                WHERE aquarium_id = %s AND parametre = %s
                """,
                (item["valeur_min"], item["valeur_max"], user["username"], aquarium_id, item["parametre"]),
            )
        conn.commit()
        return jsonify({"ok": True})
    finally:
        conn.close()
