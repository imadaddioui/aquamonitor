from dataclasses import dataclass
from typing import Optional


@dataclass
class Aquarium:
    id: str
    nom: str
    volume_litres: int
    espece_principale: str
    emplacement: str
    esp32_mac: str
    statut_esp32: str


@dataclass
class MeasurementPayload:
    aquarium_id: str
    temperature: Optional[float]
    ph: Optional[float]
    niveau: Optional[float]
    salinity: Optional[float]
    timestamp: str
