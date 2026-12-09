import { redirect } from "next/navigation";

export const metadata = { title: "EVE Intelligence" };

export default function WorkspaceSearchPage() {
  redirect("/search");
}
