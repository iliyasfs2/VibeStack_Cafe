import { CafeMenuExperience } from "@/features/cafe/components/cafe-menu-experience";

export default async function MainMenuPage({
  searchParams,
}: {
  searchParams: Promise<{ mode?: string }>;
}) {
  const params = await searchParams;
  if (params.mode === "catalog") {
    return <CafeMenuExperience catalogMode />;
  }
  return <CafeMenuExperience tableRef="1" showBioLink />;
}
