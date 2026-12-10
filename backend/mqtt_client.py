import json
import logging
import paho.mqtt.client as mqtt
from config import Config
from database import get_connection
from services.telemetry_service import broadcast_sse, ingest_measurement, validate_measurement_payload

logger = logging.getLogger("aquamonitor.mqtt")


class MqttManager:
    def __init__(self):
        self.connected = False
        self.last_error = None
        self.client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="aquamonitor-flask-backend")
        if Config.MQTT_USERNAME:
            self.client.username_pw_set(Config.MQTT_USERNAME, Config.MQTT_PASSWORD)
        self.client.on_connect = self._on_connect
        self.client.on_disconnect = self._on_disconnect
        self.client.on_message = self._on_message
        self.client.reconnect_delay_set(min_delay=2, max_delay=30)

    def _on_connect(self, client, userdata, flags, reason_code, properties=None):
        if reason_code == 0:
            self.connected = True
            self.last_error = None
            client.subscribe(Config.MQTT_TOPICS)
            broadcast_sse("system_status", {"mqtt_connected": True})
            logger.info("Connected to Mosquitto MQTT Broker at %s:%s", Config.MQTT_BROKER_HOST, Config.MQTT_BROKER_PORT)
        else:
            self.connected = False
            self.last_error = f"MQTT connection refused (code={reason_code})"

    def _on_disconnect(self, client, userdata, flags, reason_code, properties=None):
        self.connected = False
        broadcast_sse("system_status", {"mqtt_connected": False})
        logger.warning("Disconnected from Mosquitto MQTT Broker (code=%s)", reason_code)

    def _on_message(self, client, userdata, msg):
        try:
            payload = json.loads(msg.payload.decode("utf-8"))
        except Exception:
            logger.warning("Rejected non-JSON MQTT payload on %s", msg.topic)
            return

        if msg.topic.endswith("/mesures"):
            valid, err, normalized = validate_measurement_payload(payload)
            if not valid:
                logger.warning("Rejected invalid MQTT telemetry on %s: %s", msg.topic, err)
                return
            ingest_measurement(normalized, is_simulated=False)
        elif msg.topic.endswith("/statut"):
            aq_id = payload.get("aquarium_id") or msg.topic.split("/")[1]
            status = "offline" if payload.get("status") == "offline" else "online"
            conn = get_connection()
            try:
                cur = conn.cursor()
                cur.execute(
                    "UPDATE aquarium SET statut_esp32 = %s, derniere_connexion = NOW() WHERE id = %s",
                    (status, aq_id),
                )
                conn.commit()
            finally:
                conn.close()
            broadcast_sse("system_status", {"aquarium_id": aq_id, "statut_esp32": status})

    def start(self):
        try:
            self.client.connect_async(Config.MQTT_BROKER_HOST, Config.MQTT_BROKER_PORT, keepalive=60)
            self.client.loop_start()
        except Exception as exc:
            self.connected = False
            self.last_error = str(exc)
            logger.warning("MQTT async connect failed (%s); simulation fallback active.", exc)


mqtt_manager = MqttManager()
