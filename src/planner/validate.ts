/**
 * Checks an order as typed on /planeador (the API checks it again). Only part number, quantity and
 * urgency are required: mold, due date and machine can be decided later. Pure: client-safe.
 */
import { PLANNER_MACHINES } from "./machines";
import { URGENCIES, type PlannerOrder, type Urgency } from "./schedule";

export type OrderInput = {
  partNumber: string;
  dieId: string;
  quantity: string;
  urgency: string;
  dueDate: string;
  machine: string;
  startOn: string;
  /** "07:00" or "" */
  startTime: string;
  note: string;
};

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const validDay = (s: string) => DAY.test(s) && !Number.isNaN(Date.parse(s));

export function validateOrder(
  input: OrderInput,
  today: string,
): { value: Omit<PlannerOrder, "id" | "seq" | "splitGroup" | "shopOrder"> } | { errors: string[] } {
  const errors: string[] = [];
  const partNumber = input.partNumber.trim();
  if (!partNumber) errors.push("Falta el número de pieza.");
  const quantity = Number(input.quantity);
  if (!Number.isInteger(quantity) || quantity <= 0)
    errors.push("La cantidad de piezas debe ser un número entero mayor que 0.");
  if (!URGENCIES.includes(input.urgency as Urgency)) errors.push("Elige la urgencia.");
  const dueDate = input.dueDate.trim();
  if (dueDate && !validDay(dueDate)) errors.push("La fecha requerida no es válida.");
  const machine = input.machine.trim();
  if (machine && !PLANNER_MACHINES.includes(machine))
    errors.push(`No existe la máquina ${machine}.`);
  const startOn = input.startOn.trim();
  if (startOn && !validDay(startOn)) errors.push("La fecha de inicio no es válida.");
  const startTime = (input.startTime ?? "").trim();
  if (startTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime))
    errors.push("La hora de inicio no es válida (HH:MM).");
  if (errors.length) return { errors };
  return {
    value: {
      partNumber,
      dieId: input.dieId.trim() || null,
      quantity,
      urgency: input.urgency as Urgency,
      dueDate: dueDate || null,
      machine: machine || null,
      // an order put on a machine without a day starts as soon as possible from today
      startOn: machine ? startOn || today : startOn || null,
      startTime: startTime || null,
      note: input.note.trim() || null,
    },
  };
}
