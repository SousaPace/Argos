import { requirePage } from "@/auth/gate";
import { LayoutEditor } from "./layout-editor";

/**
 * TEMPORARY layout editor (one-off use): arrange the plant's pieces on a grid, draw forklift aisles,
 * walkways and zebra crossings, and save the official layout (data/plant-layout.json). Not in the
 * navigation: open /editor directly. Admin only (Atlas user).
 */
export const metadata = { title: "Editor de plano · Argos" };

export default async function EditorPage() {
  await requirePage("layout.edit", "/editor");
  return <LayoutEditor />;
}
