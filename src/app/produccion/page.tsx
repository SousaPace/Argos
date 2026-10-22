import { getMachineStatus } from "@/symphony/client";
import { Header } from "@/ui/header";
import { ProductionView } from "./production-view";

// Always read at request time: the monitoring service updates every few seconds.
export const dynamic = "force-dynamic";

const TIME_ZONE = process.env.PLANT_TIME_ZONE ?? "America/Mexico_City";

export const metadata = { title: "Producción · IRL Tracking" };

export default async function ProductionPage() {
  const feed = await getMachineStatus();
  return (
    <>
      <Header active="/produccion" />
      <main className="p-2">
        <ProductionView feed={feed} timeZone={TIME_ZONE} />
      </main>
    </>
  );
}
