/**
 * Real names of the machines on the map, by slot (M01… = left→right, top→bottom on the render),
 * given by the plant row by row (2026-10-22). `ser` is the serial the die cast monitoring screen
 * matches machines by. It is NOT always the name: DCM 3 is DA6009, DCM 4 DA6007, DCM 25 DA056R,
 * DCM 35 DA057R, DCM 39 DB4004, DCM 54 D97004; "DCM 51" appears twice on that screen (DA6005,
 * offline with no data, and DCM51, the one running), so it is DCM51. `ser: null` = the screen
 * does not report that machine (DCM 32, 33, 36).
 */
export const MACHINE_NAMES: Record<string, { name: string; ser: string | null }> = {
  // row 1 (top): 43, 38, 37, 41, 8, 9, 39
  M01: { name: "DCM 43", ser: "DCM43" },
  M02: { name: "DCM 38", ser: "DCM38" },
  M03: { name: "DCM 37", ser: "DCM37" },
  M04: { name: "DCM 41", ser: "DCM41" },
  M05: { name: "DCM 8", ser: "DCM8" },
  M06: { name: "DCM 9", ser: "DCM9" },
  M07: { name: "DCM 39", ser: "DB4004" },
  // row 2: 28, 27, 14, 42, 16 (then the vibrator)
  M08: { name: "DCM 28", ser: "DCM28" },
  M09: { name: "DCM 27", ser: "DCM27" },
  M10: { name: "DCM 14", ser: "DCM14" },
  M11: { name: "DCM 42", ser: "DCM42" },
  M12: { name: "DCM 16", ser: "DCM16" },
  // row 3: 17, 18, 19, 20, 21, 12, 22
  M13: { name: "DCM 17", ser: "DCM17" },
  M14: { name: "DCM 18", ser: "DCM18" },
  M15: { name: "DCM 19", ser: "DCM19" },
  M16: { name: "DCM 20", ser: "DCM20" },
  M17: { name: "DCM 21", ser: "DCM21" },
  M18: { name: "DCM 12", ser: "DCM12" },
  M19: { name: "DCM 22", ser: "DCM22" },
  // row 4: 23, 3, 4, 25, (quarantine) 1
  M20: { name: "DCM 23", ser: "DCM23" },
  M21: { name: "DCM 3", ser: "DA6009" },
  M22: { name: "DCM 4", ser: "DA6007" },
  M23: { name: "DCM 25", ser: "DA056R" },
  M24: { name: "DCM 1", ser: "DCM1" },
  // row 5: 54, 48, 32, 33, 35, 36
  M25: { name: "DCM 54", ser: "D97004" },
  M26: { name: "DCM 48", ser: "DCM48" },
  M27: { name: "DCM 32", ser: null },
  M28: { name: "DCM 33", ser: null },
  M29: { name: "DCM 35", ser: "DA057R" },
  M30: { name: "DCM 36", ser: null },
  // row 6 (bottom): 50, 53, 49, 46, 11, 51
  M31: { name: "DCM 50", ser: "DCM50" },
  M32: { name: "DCM 53", ser: "DCM53" },
  M33: { name: "DCM 49", ser: "DCM49" },
  M34: { name: "DCM 46", ser: "DCM46" },
  M35: { name: "DCM 11", ser: "DCM11" },
  M36: { name: "DCM 51", ser: "DCM51" },
};
