import os
from flask import Flask, render_template
from flask_cors import CORS
from config import Config
from database import seed_default_users
from mqtt_client import mqtt_manager
from routes.api_routes import api_bp
from routes.auth_routes import auth_bp
from services.simulator_service import start_background_simulator


def create_app():
    template_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "frontend", "templates"))
    static_dir = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "frontend", "static"))

    app = Flask(__name__, template_folder=template_dir, static_folder=static_dir)
    app.config.from_object(Config)
    CORS(app, supports_credentials=True)

    app.register_blueprint(auth_bp)
    app.register_blueprint(api_bp)

    @app.get("/")
    def index():
        return render_template("index.html")

    @app.get("/health")
    def health():
        return {"status": "ok", "mqtt_connected": mqtt_manager.connected}

    try:
        seed_default_users()
    except Exception as exc:
        print(f"[Startup] MySQL seed deferred: {exc}")

    mqtt_manager.start()
    start_background_simulator(lambda: mqtt_manager.connected)
    return app


app = create_app()

if __name__ == "__main__":
    app.run(host="0.0.0.0", port=5000, debug=False)
