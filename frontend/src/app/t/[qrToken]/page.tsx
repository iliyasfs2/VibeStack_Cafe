import { CafeMenuExperience } from "@/features/cafe/components/cafe-menu-experience";

export default async function TableQrMenuPage({
  params,
}: {
  params: Promise<{ qrToken: string }>;
}) {
  const { qrToken } = await params;
  return <CafeMenuExperience qrToken={qrToken} />;
}
