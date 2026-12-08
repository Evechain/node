import ServiceStatus from "../components/service-status";
export const metadata={title:"Service status"};
export default function StatusPage(){
 return <main id="main-content" className="page-wrap">
  <header className="page-heading"><p className="eyebrow">SERVICE STATUS</p><h1>Deployment service readiness</h1><p>This page reads the deployment controller directly. It separates provider account checks, database connectivity, Beta network configuration and actual VM provisioning.</p></header>
  <ServiceStatus />
 </main>;
}
