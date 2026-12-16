import { redirect } from "next/navigation";
import { getFamilies } from "@/lib/data";

export const dynamic = "force-dynamic";

/** The representative family dashboard (one family view is enough, per the brief). Each family has its own private link. */
export default async function FamilyIndex() {
  const f = await getFamilies();
  if (!f.length) return <div className="p-10 text-mute">No families configured.</div>;
  redirect(`/family/${f[0].slug}`);
}
