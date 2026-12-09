import DeployWorkspace from "../components/deploy-workspace";

export const metadata = { title: "Deploy" };

type DeployPageProps = {
  searchParams: Promise<{ provider?: string | string[] }>;
};

export default async function DeployPage({ searchParams }: DeployPageProps) {
  const params = await searchParams;
  const provider = typeof params.provider === "string" ? params.provider : null;

  return (
    <main id="main-content">
      <DeployWorkspace initialProvider={provider}/>
    </main>
  );
}
