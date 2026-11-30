import { CafeBioLanding } from "@/features/cafe/components/cafe-bio-landing";
import { CafeMenuExperience } from "@/features/cafe/components/cafe-menu-experience";

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ table?: string; view?: string }>;
}) {
  const params = await searchParams;
  if (params.table && params.table.trim()) {
    return <CafeMenuExperience tableRef={params.table.trim()} />;
  }
  if (params.view === "menu") {
    return <CafeMenuExperience tableRef="1" showBioLink />;
  }
  return <CafeBioLanding />;
}
