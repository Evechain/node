import DeployWizard from "../components/deploy-wizard";
export const metadata={title:"Deploy a node"};
export default function DeployPage(){
  return <main id="main-content" className="page-wrap">
    <header className="page-heading"><p className="eyebrow">NODE DEPLOYMENT</p><h1>Choose where your node will run.</h1>
      <p>Connect a cloud account you control and see its current server options. Your cloud provider bills you directly. Evechain handles the node installation when shared Beta deployment is ready.</p>
    </header>
    <DeployWizard />
  </main>;
}
