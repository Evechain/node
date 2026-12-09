import Link from "next/link";
import SearchPanel from "../../components/search-panel";

export const metadata = { title: "Workspace search" };

export default function WorkspaceSearchPage() {
  return (
    <>
      <div className="mx-auto max-w-5xl px-4 pt-4 sm:px-6 lg:px-8">
        <Link href="/search" className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-white">← Back to Ask Eve</Link>
      </div>
      <SearchPanel />
    </>
  );
}
