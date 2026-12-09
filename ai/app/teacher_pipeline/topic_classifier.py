from __future__ import annotations

import re
from dataclasses import dataclass, field

from ..curriculum import TOPIC_IDS, Topic

TOPIC_KEYWORDS: dict[str, tuple[str, ...]] = {
    Topic.waste.value: (
        "waste", "recycle", "recycling", "recyclable", "bin", "compost", "composting",
        "paper", "cardboard", "contamination", "sorting", "sort", "reuse", "landfill",
        "litter", "disposal", "dispose", "trash", "garbage", "carton", "food waste",
    ),
    Topic.water.value: (
        "water", "tap", "leak", "drip", "rinse", "rinsing", "sink", "litre", "liter",
        "gallon", "irrigation", "greywater", "graywater", "rainwater", "flush", "faucet",
        "water use", "water saving", "water waste",
    ),
    Topic.energy.value: (
        "energy", "electricity", "electric", "light", "lights", "lamp", "led", "hvac",
        "heater", "heating", "cooling", "air conditioning", "fan", "power", "plug",
        "standby", "solar", "thermostat", "appliance", "kwh", "kilowatt",
    ),
    Topic.ewaste.value: (
        "e-waste", "ewaste", "electronic", "electronics", "battery", "batteries", "laptop",
        "phone", "charger", "cable", "device", "monitor", "printer", "cartridge", "data",
        "hard drive", "circuit", "recycling program", "take-back",
    ),
    Topic.plastics.value: (
        "plastic", "plastics", "single-use", "single use", "reusable", "refill", "bottle",
        "cup", "packaging", "straw", "bag", "container", "cutlery", "disposable",
        "serviceware", "overpackaging",
    ),
}


@dataclass
class TopicClassification:
    topic: str | None
    confidence: float
    scores: dict[str, float] = field(default_factory=dict)
    matched_terms: list[str] = field(default_factory=list)
    needs_confirmation: bool = True
    off_topic: bool = False


def _count_term(text: str, term: str) -> int:
    pattern = r"\b" + re.escape(term.lower()) + r"\b"
    return len(re.findall(pattern, text))


def classify_topic(text: str) -> TopicClassification:
    lowered = (text or "").lower()
    scores: dict[str, float] = {}
    matches: dict[str, list[str]] = {}
    for topic in TOPIC_IDS:
        topic_matches: list[str] = []
        score = 0.0
        for term in TOPIC_KEYWORDS.get(topic, ()):
            count = _count_term(lowered, term)
            if count:
                topic_matches.append(term)
                score += count * (1.5 if " " in term else 1.0)
        scores[topic] = round(score, 3)
        matches[topic] = topic_matches

    total = sum(scores.values())
    if total <= 0:
        return TopicClassification(
            topic=None,
            confidence=0.0,
            scores=scores,
            matched_terms=[],
            needs_confirmation=True,
            off_topic=True,
        )

    top_topic = max(TOPIC_IDS, key=lambda item: (scores[item], -TOPIC_IDS.index(item)))
    top_score = scores[top_topic]
    confidence = round(top_score / total, 4)
    needs_confirmation = confidence < 0.35 or top_score < 2
    return TopicClassification(
        topic=top_topic,
        confidence=confidence,
        scores=scores,
        matched_terms=matches[top_topic][:12],
        needs_confirmation=needs_confirmation,
        off_topic=confidence < 0.15,
    )
