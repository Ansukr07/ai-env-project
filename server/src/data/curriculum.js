export const curriculum = {
  waste: {
    label: "Waste & recycling",
    concepts: [
      { id: "contamination", label: "Preventing contamination", objective: "Explain how residue and item condition affect recycling and identify when to check local collection instructions.", misconceptions: [
        { tag: "all-paper-items-are-recyclable", label: "Every paper-like item belongs in paper recycling" },
        { tag: "residue-does-not-affect-recycling", label: "Food or liquid residue never affects collection" },
        { tag: "rinsing-into-drain-is-safe", label: "Any rinse water can go into any nearby drain" },
      ] },
      { id: "sorting", label: "Sorting and local rules", objective: "Use current local collection guidance for mixed-material items instead of guessing from appearance or bin location.", misconceptions: [
        { tag: "largest-material-decides-bin", label: "The largest material always determines the correct bin" },
        { tag: "nearest-bin-is-correct", label: "The nearest bin is suitable for any item" },
        { tag: "flattening-makes-recyclable-everywhere", label: "Flattening makes cardboard recyclable everywhere" },
        { tag: "flattening-removes-sorting-needs", label: "Flattening removes the need to sort other materials" },
        { tag: "all-carton-parts-go-in-paper", label: "Every part of a mixed-material carton belongs in paper recycling" },
        { tag: "one-nonpaper-part-means-general-waste", label: "One non-paper part makes the whole item general waste" },
      ] },
      { id: "reuse", label: "Reuse before disposal", objective: "Apply reuse before recycling or replacement when an item remains safe and useful.", misconceptions: [
        { tag: "recycle-before-reuse", label: "Recycling is preferable to continuing to use a working item" },
        { tag: "discarding-working-items", label: "A usable item should be replaced when it is no longer new" },
        { tag: "store-is-reuse", label: "Storing an item indefinitely counts as reuse" },
      ] },
    ],
  },
  water: {
    label: "Water care",
    concepts: [
      { id: "leaks", label: "Leaks and reporting", objective: "Recognize continuous water loss and report faulty shared fixtures through an appropriate facilities route.", misconceptions: [
        { tag: "leaks-can-wait-for-inspection", label: "A continuing leak can wait for a scheduled inspection" },
        { tag: "catching-water-is-a-complete-fix", label: "Catching leaked water resolves the underlying problem" },
        { tag: "leak-stops-on-its-own", label: "A running fixture will stop without being reported" },
        { tag: "another-sink-solves-leak", label: "Using another sink addresses a faulty running fixture" },
      ] },
      { id: "daily-use", label: "Everyday water use", objective: "Identify moments when water can be turned off or used briefly without compromising hygiene or safety.", misconceptions: [
        { tag: "running-water-does-not-matter", label: "Leaving a tap running during pauses does not waste water" },
        { tag: "full-stream-is-always-needed", label: "A full stream is necessary for every rinse" },
        { tag: "water-saved-only-after-use", label: "Turning off a tap matters only after the task is finished" },
        { tag: "repeated-rinsing-is-required", label: "Every item needs repeated full-stream rinsing" },
      ] },
      { id: "measurement", label: "Measuring water change", objective: "Compare measured use across similar periods while considering occupancy, season, and other relevant conditions.", misconceptions: [
        { tag: "memory-estimates-measure-use", label: "Personal recollection is a reliable measure of campus water use" },
        { tag: "poster-count-measures-savings", label: "The number of campaign posters measures water saved" },
        { tag: "tools-measure-saved-water", label: "Repair tool counts estimate the volume of water saved" },
        { tag: "quiet-sound-measures-savings", label: "A quieter fixture proves how much water was saved" },
      ] },
    ],
  },
  energy: {
    label: "Energy use",
    concepts: [
      { id: "standby", label: "Unneeded lights and equipment", objective: "Reduce avoidable energy use in unoccupied spaces while following equipment and safety rules.", misconceptions: [
        { tag: "unused-equipment-should-stay-on", label: "Unused equipment should stay on for the next person" },
        { tag: "extra-lights-save-energy", label: "Turning on extra lights reduces energy use" },
        { tag: "open-window-with-climate-control", label: "Open windows have no effect while climate control is running" },
        { tag: "keep-lights-on-overnight", label: "Lights should stay on in empty rooms overnight" },
      ] },
      { id: "heating-cooling", label: "Heating and cooling controls", objective: "Choose approved building controls or reporting routes and avoid running heating and cooling against each other.", misconceptions: [
        { tag: "open-windows-fix-building-control", label: "Leaving windows open is the best response to a control problem" },
        { tag: "portable-heater-is-first-step", label: "Adding a portable heater is the first response to discomfort" },
        { tag: "heating-and-cooling-can-compete", label: "Heating and cooling can run against each other without a cost" },
      ] },
      { id: "evidence", label: "Evidence for energy savings", objective: "Use comparable metered energy data and account for room use and operating conditions before attributing change.", misconceptions: [
        { tag: "appearance-proves-energy-savings", label: "A brighter-looking room proves that energy use fell" },
        { tag: "fixture-count-proves-savings", label: "The number of fixtures installed proves energy savings" },
        { tag: "unadjusted-totals-are-fair", label: "Raw room totals are comparable without context" },
        { tag: "notices-prove-energy-change", label: "The number of schedule notices proves energy savings" },
      ] },
    ],
  },
  ewaste: {
    label: "E-waste",
    concepts: [
      { id: "collection", label: "Electronics collection", objective: "Find a designated local collection route for electronics and accessories instead of using mixed or general waste by guesswork.", misconceptions: [
        { tag: "small-electronics-belong-in-mixed-recycling", label: "Small electronics belong in ordinary mixed recycling" },
        { tag: "electronics-fit-paper-bin", label: "An electronic item belongs in a paper bin if it fits" },
        { tag: "electronics-go-in-general-waste", label: "Electronics can go in general waste without checking" },
      ] },
      { id: "data-security", label: "Data before device handoff", objective: "Back up needed files and follow trusted instructions to remove personal data before reuse or collection.", misconceptions: [
        { tag: "deleting-icons-erases-data", label: "Removing icons or wallpaper erases personal data" },
        { tag: "recycling-clears-data", label: "A reuse or recycling program automatically erases device data" },
        { tag: "broken-screen-hides-data", label: "A damaged screen makes stored information inaccessible" },
      ] },
      { id: "reuse", label: "Device reuse", objective: "Prefer approved transfer or reuse for functional equipment while following condition, safety, and data-handling requirements.", misconceptions: [
        { tag: "working-electronics-cannot-be-reused", label: "Working electronics have no reuse option" },
        { tag: "mixed-recycling-for-devices", label: "Working devices belong in mixed-material recycling" },
        { tag: "storage-is-device-reuse", label: "Keeping unused devices in storage is the same as reuse" },
      ] },
    ],
  },
  plastics: {
    label: "Single-use plastics",
    concepts: [
      { id: "reusables", label: "Repeated use of reusables", objective: "Choose practical reusable items and use them repeatedly when access, hygiene, and local rules allow.", misconceptions: [
        { tag: "reuse-without-repeated-use", label: "Using an item once makes it a reusable alternative" },
        { tag: "disposables-every-time", label: "A new disposable item is preferable for each use" },
        { tag: "reusable-and-disposable-together", label: "Carrying a reusable item helps even when disposables are still used each time" },
      ] },
      { id: "refill", label: "Refill and cleaning routines", objective: "Use refill and reusable options with suitable cleaning and confirm venue rules before relying on them.", misconceptions: [
        { tag: "reusable-needs-no-cleaning", label: "Reusable cups and containers do not need cleaning between uses" },
        { tag: "all-venues-accept-reusables", label: "Every venue accepts every reusable item" },
        { tag: "disposable-alongside-reusable", label: "Using a reusable container alongside a disposable each time reduces packaging" },
        { tag: "fresh-cup-each-time", label: "A new disposable cup is needed at every visit" },
      ] },
      { id: "procurement", label: "Event purchasing and serviceware", objective: "Estimate demand and select reusable or minimal serviceware while planning washing and end-of-use handling.", misconceptions: [
        { tag: "extra-disposables-prevent-shortage", label: "Ordering several disposable sets per attendee is always necessary" },
        { tag: "extra-packaging-is-always-better", label: "Adding packaging without checking need is always safer" },
        { tag: "overordering-is-harmless", label: "Ordering well beyond expected attendance has no waste impact" },
      ] },
    ],
  },
};

export function findConcept(categoryId, conceptId) {
  return curriculum[categoryId]?.concepts.find((concept) => concept.id === conceptId) ?? null;
}

export function findMisconception(categoryId, tag) {
  for (const concept of curriculum[categoryId]?.concepts ?? []) {
    const misconception = concept.misconceptions.find((item) => item.tag === tag);
    if (misconception) return { ...misconception, conceptId: concept.id, conceptLabel: concept.label };
  }
  return null;
}
