import "server-only";

/** The app's entry to the monitoring service; the reading itself lives in ./fetch. */
export { getMachineStatus } from "./fetch";
