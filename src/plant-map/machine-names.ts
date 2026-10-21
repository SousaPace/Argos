/**
 * Real names of the machines on the map, by slot (M01… = left→right, top→bottom on the render).
 * `ser` is the serial the die cast monitoring screen matches machines by. It is NOT always the
 * name: DCM 3 is DA6009, DCM 4 is DA6007, DCM 25 DA056R, DCM 35 DA057R, DCM 39 DB4004,
 * DCM 54 D97004, and "DCM 51" appears twice (DA6005 and DCM51) — confirm which one when naming it.
 * Only the slots named by the plant are here; the rest show no name or status yet.
 */
export const MACHINE_NAMES: Record<string, { name: string; ser: string }> = {
  // top row, left → right (given by the plant 2026-10-21)
  M01: { name: "DCM 1", ser: "DCM1" },
  M02: { name: "DCM 3", ser: "DA6009" },
  M03: { name: "DCM 4", ser: "DA6007" },
  M04: { name: "DCM 8", ser: "DCM8" },
  M05: { name: "DCM 9", ser: "DCM9" },
  M06: { name: "DCM 11", ser: "DCM11" },
  M07: { name: "DCM 12", ser: "DCM12" },
};
