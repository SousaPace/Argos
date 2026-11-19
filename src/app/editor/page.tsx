import { LayoutEditor } from "./layout-editor";

/**
 * TEMPORARY layout editor (one-off use): arrange the plant's pieces on a grid, draw forklift aisles,
 * walkways and zebra crossings, and save the official layout (data/plant-layout.json). Not in the
 * navigation: open /editor directly.
 */
export const metadata = { title: "Editor de plano · IRL Tracking" };

export default function EditorPage() {
  return <LayoutEditor />;
}
