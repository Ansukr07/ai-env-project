from __future__ import annotations

from enum import Enum


class Topic(str, Enum):
    waste = "waste"
    water = "water"
    energy = "energy"
    ewaste = "ewaste"
    plastics = "plastics"


TOPIC_IDS: tuple[str, ...] = tuple(topic.value for topic in Topic)
TOPIC_LABELS: dict[str, str] = {
    Topic.waste.value: "Waste & recycling",
    Topic.water.value: "Water care",
    Topic.energy.value: "Energy use",
    Topic.ewaste.value: "E-waste",
    Topic.plastics.value: "Single-use plastics",
}

# Mirrors server/src/data/curriculum.js. Keeping the tags identical lets the
# Python service and the Express session store speak the same diagnostic language.
MISCONCEPTIONS: dict[str, dict[str, dict[str, str]]] = {
    Topic.waste.value: {
        "all-paper-items-are-recyclable": {"label": "Every paper-like item belongs in paper recycling", "concept": "Preventing contamination"},
        "residue-does-not-affect-recycling": {"label": "Food or liquid residue never affects collection", "concept": "Preventing contamination"},
        "rinsing-into-drain-is-safe": {"label": "Any rinse water can go into any nearby drain", "concept": "Preventing contamination"},
        "largest-material-decides-bin": {"label": "The largest material always determines the correct bin", "concept": "Sorting and local rules"},
        "nearest-bin-is-correct": {"label": "The nearest bin is suitable for any item", "concept": "Sorting and local rules"},
        "flattening-makes-recyclable-everywhere": {"label": "Flattening makes cardboard recyclable everywhere", "concept": "Sorting and local rules"},
        "flattening-removes-sorting-needs": {"label": "Flattening removes the need to sort other materials", "concept": "Sorting and local rules"},
        "all-carton-parts-go-in-paper": {"label": "Every part of a mixed-material carton belongs in paper recycling", "concept": "Sorting and local rules"},
        "one-nonpaper-part-means-general-waste": {"label": "One non-paper part makes the whole item general waste", "concept": "Sorting and local rules"},
        "recycle-before-reuse": {"label": "Recycling is preferable to continuing to use a working item", "concept": "Reuse before disposal"},
        "discarding-working-items": {"label": "A usable item should be replaced when it is no longer new", "concept": "Reuse before disposal"},
        "store-is-reuse": {"label": "Storing an item indefinitely counts as reuse", "concept": "Reuse before disposal"},
    },
    Topic.water.value: {
        "leaks-can-wait-for-inspection": {"label": "A continuing leak can wait for a scheduled inspection", "concept": "Leaks and reporting"},
        "catching-water-is-a-complete-fix": {"label": "Catching leaked water resolves the underlying problem", "concept": "Leaks and reporting"},
        "leak-stops-on-its-own": {"label": "A running fixture will stop without being reported", "concept": "Leaks and reporting"},
        "another-sink-solves-leak": {"label": "Using another sink addresses a faulty running fixture", "concept": "Leaks and reporting"},
        "running-water-does-not-matter": {"label": "Leaving a tap running during pauses does not waste water", "concept": "Everyday water use"},
        "full-stream-is-always-needed": {"label": "A full stream is necessary for every rinse", "concept": "Everyday water use"},
        "water-saved-only-after-use": {"label": "Turning off a tap matters only after the task is finished", "concept": "Everyday water use"},
        "repeated-rinsing-is-required": {"label": "Every item needs repeated full-stream rinsing", "concept": "Everyday water use"},
        "memory-estimates-measure-use": {"label": "Personal recollection is a reliable measure of campus water use", "concept": "Measuring water change"},
        "poster-count-measures-savings": {"label": "The number of campaign posters measures water saved", "concept": "Measuring water change"},
        "tools-measure-saved-water": {"label": "Repair tool counts estimate the volume of water saved", "concept": "Measuring water change"},
        "quiet-sound-measures-savings": {"label": "A quieter fixture proves how much water was saved", "concept": "Measuring water change"},
    },
    Topic.energy.value: {
        "unused-equipment-should-stay-on": {"label": "Unused equipment should stay on for the next person", "concept": "Unneeded lights and equipment"},
        "extra-lights-save-energy": {"label": "Turning on extra lights reduces energy use", "concept": "Unneeded lights and equipment"},
        "open-window-with-climate-control": {"label": "Open windows have no effect while climate control is running", "concept": "Unneeded lights and equipment"},
        "keep-lights-on-overnight": {"label": "Lights should stay on in empty rooms overnight", "concept": "Unneeded lights and equipment"},
        "open-windows-fix-building-control": {"label": "Leaving windows open is the best response to a control problem", "concept": "Heating and cooling controls"},
        "portable-heater-is-first-step": {"label": "Adding a portable heater is the first response to discomfort", "concept": "Heating and cooling controls"},
        "heating-and-cooling-can-compete": {"label": "Heating and cooling can run against each other without a cost", "concept": "Heating and cooling controls"},
        "appearance-proves-energy-savings": {"label": "A brighter-looking room proves that energy use fell", "concept": "Evidence for energy savings"},
        "fixture-count-proves-savings": {"label": "The number of fixtures installed proves energy savings", "concept": "Evidence for energy savings"},
        "unadjusted-totals-are-fair": {"label": "Raw room totals are comparable without context", "concept": "Evidence for energy savings"},
        "notices-prove-energy-change": {"label": "The number of schedule notices proves energy savings", "concept": "Evidence for energy savings"},
    },
    Topic.ewaste.value: {
        "small-electronics-belong-in-mixed-recycling": {"label": "Small electronics belong in ordinary mixed recycling", "concept": "Electronics collection"},
        "electronics-fit-paper-bin": {"label": "An electronic item belongs in a paper bin if it fits", "concept": "Electronics collection"},
        "electronics-go-in-general-waste": {"label": "Electronics can go in general waste without checking", "concept": "Electronics collection"},
        "deleting-icons-erases-data": {"label": "Removing icons or wallpaper erases personal data", "concept": "Data before device handoff"},
        "recycling-clears-data": {"label": "A reuse or recycling program automatically erases device data", "concept": "Data before device handoff"},
        "broken-screen-hides-data": {"label": "A damaged screen makes stored information inaccessible", "concept": "Data before device handoff"},
        "working-electronics-cannot-be-reused": {"label": "Working electronics have no reuse option", "concept": "Device reuse"},
        "mixed-recycling-for-devices": {"label": "Working devices belong in mixed-material recycling", "concept": "Device reuse"},
        "storage-is-device-reuse": {"label": "Keeping unused devices in storage is the same as reuse", "concept": "Device reuse"},
    },
    Topic.plastics.value: {
        "reuse-without-repeated-use": {"label": "Using an item once makes it a reusable alternative", "concept": "Repeated use of reusables"},
        "disposables-every-time": {"label": "A new disposable item is preferable for each use", "concept": "Repeated use of reusables"},
        "reusable-and-disposable-together": {"label": "Carrying a reusable item helps even when disposables are still used each time", "concept": "Repeated use of reusables"},
        "reusable-needs-no-cleaning": {"label": "Reusable cups and containers do not need cleaning between uses", "concept": "Refill and cleaning routines"},
        "all-venues-accept-reusables": {"label": "Every venue accepts every reusable item", "concept": "Refill and cleaning routines"},
        "disposable-alongside-reusable": {"label": "Using a reusable container alongside a disposable each time reduces packaging", "concept": "Refill and cleaning routines"},
        "fresh-cup-each-time": {"label": "A new disposable cup is needed at every visit", "concept": "Refill and cleaning routines"},
        "extra-disposables-prevent-shortage": {"label": "Ordering several disposable sets per attendee is always necessary", "concept": "Event purchasing and serviceware"},
        "extra-packaging-is-always-better": {"label": "Adding packaging without checking need is always safer", "concept": "Event purchasing and serviceware"},
        "overordering-is-harmless": {"label": "Ordering well beyond expected attendance has no waste impact", "concept": "Event purchasing and serviceware"},
    },
}


def topic_label(topic: str) -> str:
    return TOPIC_LABELS.get(topic, topic)


def misconception_info(topic: str, tag: str | None) -> dict[str, str] | None:
    if not tag:
        return None
    return MISCONCEPTIONS.get(topic, {}).get(tag)


def misconception_tags(topic: str) -> list[str]:
    return list(MISCONCEPTIONS.get(topic, {}).keys())
