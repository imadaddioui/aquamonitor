from database import get_connection


PARAM_META = {
    "temperature": ("Water Temperature", "°C"),
    "ph": ("pH Level", ""),
    "niveau": ("Water Level", "%"),
    "salinity": ("Water Salinity", "µS/cm"),
}


def upsert_deduplicated_alert(
    cur,
    aquarium_id: str,
    parametre: str,
    type_alerte: str,
    severite: str,
    valeur_mesuree,
    seuil_concerne: str,
    message: str,
    is_simulated: bool,
):
    cur.execute(
        """
        SELECT id FROM alerte
        WHERE aquarium_id = %s AND parametre = %s AND type_alerte = %s AND statut IN ('active', 'acknowledged')
        ORDER BY id DESC LIMIT 1
        """,
        (aquarium_id, parametre, type_alerte),
    )
    existing = cur.fetchone()
    if existing:
        cur.execute(
            """
            UPDATE alerte
            SET valeur_mesuree = %s, severite = %s, message = %s, updated_at = NOW()
            WHERE id = %s
            """,
            (valeur_mesuree, severite, message, existing["id"]),
        )
        return existing["id"]

    cur.execute(
        """
        INSERT INTO alerte
          (aquarium_id, parametre, type_alerte, severite, valeur_mesuree, seuil_concerne, message, statut, is_simulated)
        VALUES (%s, %s, %s, %s, %s, %s, %s, 'active', %s)
        """,
        (aquarium_id, parametre, type_alerte, severite, valeur_mesuree, seuil_concerne, message, 1 if is_simulated else 0),
    )
    return cur.lastrowid


def resolve_alerts(cur, aquarium_id: str, parametre: str, alert_types: list[str]):
    placeholders = ", ".join(["%s"] * len(alert_types))
    cur.execute(
        f"""
        UPDATE alerte
        SET statut = 'resolved', updated_at = NOW()
        WHERE aquarium_id = %s AND parametre = %s AND type_alerte IN ({placeholders})
          AND statut IN ('active', 'acknowledged')
        """,
        tuple([aquarium_id, parametre] + alert_types),
    )


def evaluate_thresholds_for_measurement(cur, aquarium_id: str, payload: dict, is_simulated: bool) -> bool:
    cur.execute(
        "SELECT parametre, valeur_min, valeur_max FROM seuil WHERE aquarium_id = %s",
        (aquarium_id,),
    )
    thresholds = cur.fetchall()
    has_issue = False

    for t in thresholds:
        param = t["parametre"]
        vmin = float(t["valeur_min"])
        vmax = float(t["valeur_max"])
        val = payload.get(param)
        label, unit = PARAM_META.get(param, (param, ""))
        range_str = f"{vmin}-{vmax}{' ' + unit if unit else ''}"

        if val is None:
            has_issue = True
            upsert_deduplicated_alert(
                cur,
                aquarium_id,
                param,
                "SENSOR_UNAVAILABLE",
                "warning",
                None,
                range_str,
                f"{label} probe returned null (N/A) on {aquarium_id}. Check sensor wiring.",
                is_simulated,
            )
            continue

        resolve_alerts(cur, aquarium_id, param, ["SENSOR_UNAVAILABLE"])
        span = max(0.1, vmax - vmin)
        warn_buf = span * 0.08

        if val < vmin:
            has_issue = True
            upsert_deduplicated_alert(
                cur,
                aquarium_id,
                param,
                "LOW_THRESHOLD",
                "critical",
                val,
                f"Min {vmin}",
                f"{label} below minimum threshold ({val}{unit} < {vmin}{unit}) in {aquarium_id}.",
                is_simulated,
            )
            resolve_alerts(cur, aquarium_id, param, ["HIGH_THRESHOLD", "WARNING_NEAR_LIMIT"])
        elif val > vmax:
            has_issue = True
            upsert_deduplicated_alert(
                cur,
                aquarium_id,
                param,
                "HIGH_THRESHOLD",
                "critical",
                val,
                f"Max {vmax}",
                f"{label} exceeded maximum threshold ({val}{unit} > {vmax}{unit}) in {aquarium_id}.",
                is_simulated,
            )
            resolve_alerts(cur, aquarium_id, param, ["LOW_THRESHOLD", "WARNING_NEAR_LIMIT"])
        elif val <= vmin + warn_buf or val >= vmax - warn_buf:
            has_issue = True
            upsert_deduplicated_alert(
                cur,
                aquarium_id,
                param,
                "WARNING_NEAR_LIMIT",
                "warning",
                val,
                range_str,
                f"{label} approaching configured boundary ({val}{unit}) in {aquarium_id}.",
                is_simulated,
            )
            resolve_alerts(cur, aquarium_id, param, ["LOW_THRESHOLD", "HIGH_THRESHOLD"])
        else:
            resolve_alerts(cur, aquarium_id, param, ["LOW_THRESHOLD", "HIGH_THRESHOLD", "WARNING_NEAR_LIMIT"])

    return has_issue


def check_stale_nodes(stale_seconds: int = 25):
    conn = get_connection()
    try:
        cur = conn.cursor(dictionary=True)
        cur.execute(
            """
            SELECT id, nom, statut_esp32,
                   TIMESTAMPDIFF(SECOND, derniere_connexion, NOW()) AS age_sec
            FROM aquarium
            """
        )
        for aq in cur.fetchall():
            if aq["age_sec"] is None or aq["age_sec"] > stale_seconds:
                if aq["statut_esp32"] != "offline":
                    cur.execute("UPDATE aquarium SET statut_esp32 = 'offline' WHERE id = %s", (aq["id"],))
                upsert_deduplicated_alert(
                    cur,
                    aq["id"],
                    "esp32",
                    "CONNECTION_LOST",
                    "offline",
                    None,
                    f"Heartbeat < {stale_seconds}s",
                    f"ESP32 controller for {aq['nom']} ({aq['id']}) is offline or unresponsive.",
                    False,
                )
        conn.commit()
    finally:
        conn.close()
