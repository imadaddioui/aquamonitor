from datetime import datetime, timezone
import random
import threading
import time
from config import Config
from services.alert_service import check_stale_nodes
from services.telemetry_service import ingest_measurement


class SimulationState:
    enabled = True
    a01_ph_attached = True
    a01_forced_offline = False


_walk = {
    "A01": {"temperature": 25.3, "ph": 8.10, "niveau": 86.0, "salinity": 53000.0},
    "A02": {"temperature": 27.6, "ph": 6.75, "niveau": 90.0, "salinity": 1200.0},
    "A03": {"temperature": 25.5, "ph": 8.08, "niveau": 87.5, "salinity": 53000.0},
}


def run_simulation_loop(mqtt_status_fn):
    while True:
        time.sleep(Config.SIMULATION_INTERVAL_SECONDS)
        try:
            check_stale_nodes(Config.STALE_DATA_SECONDS)
            should_run = Config.SIMULATION_MODE == "true" or (
                Config.SIMULATION_MODE == "auto" and not mqtt_status_fn() and SimulationState.enabled
            )
            if not should_run:
                continue

            for aq_id, state in _walk.items():
                if aq_id == "A01" and SimulationState.a01_forced_offline:
                    continue

                state["temperature"] = round(state["temperature"] + random.uniform(-0.18, 0.18), 2)
                state["ph"] = round(state["ph"] + random.uniform(-0.04, 0.04), 2)
                state["niveau"] = round(min(98.0, max(65.0, state["niveau"] + random.uniform(-0.6, 0.6))), 1)
                target_salinity = 1200.0 if aq_id == "A02" else 53000.0
                state["salinity"] = round(
                    state["salinity"] + (target_salinity - state["salinity"]) * 0.15
                    + random.uniform(-100.0, 100.0),
                    2,
                )

                ph_val = None if (aq_id == "A01" and not SimulationState.a01_ph_attached) else state["ph"]
                ingest_measurement(
                    {
                        "aquarium_id": aq_id,
                        "temperature": state["temperature"],
                        "ph": ph_val,
                        "niveau": state["niveau"],
                        "salinity": state["salinity"],
                        "measured_at": datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S"),
                        "timestamp": datetime.now(timezone.utc).isoformat(),
                    },
                    is_simulated=True,
                )
        except Exception as exc:
            print(f"[Simulator] Error during simulation tick: {exc}")


def start_background_simulator(mqtt_status_fn):
    t = threading.Thread(target=run_simulation_loop, args=(mqtt_status_fn,), daemon=True)
    t.start()
