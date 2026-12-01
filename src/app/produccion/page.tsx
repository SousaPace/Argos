import { getMachineStatus } from "@/symphony/client";
import { Header } from "@/ui/header";
import { ProductionView } from "./production-view";

// Always read at request time: the monitoring service updates every few seconds.
export const dynamic = "force-dynamic";

const TIME_ZONE = process.env.PLANT_TIME_ZONE ?? "America/Mexico_City";

export const metadata = { title: "Producción · Argos" };

export default async function ProductionPage() {
  const feed = await getMachineStatus();
  // When this server read happened: the client marks the board stale if no newer one arrives.
  const readAt = new Date().toISOString();
  return (
    <>
      <Header active="/produccion" />
      <main className="p-2">
        <ProductionView feed={feed} timeZone={TIME_ZONE} readAt={readAt} />
      </main>
    </>
  );
}
