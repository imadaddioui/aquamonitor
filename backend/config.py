import os
from dotenv import load_dotenv

load_dotenv()


class Config:
    SECRET_KEY = os.getenv("SECRET_KEY", "aquamonitor-dev-secret-change-in-production")
    MYSQL_HOST = os.getenv("MYSQL_HOST", "localhost")
    MYSQL_PORT = int(os.getenv("MYSQL_PORT", "3306"))
    MYSQL_USER = os.getenv("MYSQL_USER", "aquamonitor")
    MYSQL_PASSWORD = os.getenv("MYSQL_PASSWORD", "CHANGE_ME")
    MYSQL_DATABASE = os.getenv("MYSQL_DATABASE", "aquamonitor_db")

    MQTT_BROKER_HOST = os.getenv("MQTT_BROKER_HOST", "mosquitto")
    MQTT_BROKER_PORT = int(os.getenv("MQTT_BROKER_PORT", "1883"))
    MQTT_USERNAME = os.getenv("MQTT_USERNAME", "")
    MQTT_PASSWORD = os.getenv("MQTT_PASSWORD", "")
    MQTT_TOPICS = [("aquarium/+/mesures", 1), ("aquarium/+/statut", 1)]

    SIMULATION_MODE = os.getenv("SIMULATION_MODE", "auto").lower()
    SIMULATION_INTERVAL_SECONDS = int(os.getenv("SIMULATION_INTERVAL_SECONDS", "5"))
    STALE_DATA_SECONDS = int(os.getenv("STALE_DATA_SECONDS", "25"))
