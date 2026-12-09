import { useState } from "react";
import { Cloud } from "lucide-react";
import { SiDigitalocean, SiHetzner, SiVultr } from "@icons-pack/react-simple-icons";

const brands = {
  digitalocean: { icon: SiDigitalocean, color: "#0080FF" },
  hetzner: { icon: SiHetzner, color: "#D50C2D" },
  vultr: { icon: SiVultr, color: "#007BFC" }
};

const officialDomains: Record<string, string> = {
  "simafri": "simafri.com",
  "freevps": "freevps.org",
  "railway": "railway.com",
  "aws": "aws.amazon.com",
  "kaggle": "kaggle.com",
  "daytona": "daytona.com",
  "google-cloud": "cloud.google.com",
  "oracle": "oracle.com",
  "azure": "azure.microsoft.com",
  "linode": "akamai.com",
  "vultr": "vultr.com",
  "digitalocean": "digitalocean.com",
  "hetzner": "hetzner.com",
  "upcloud": "upcloud.com",
  "scaleway": "scaleway.com",
  "kamatera": "kamatera.com",
  "fly": "fly.io",
  "render": "render.com",
  "koyeb": "koyeb.com",
  "northflank": "northflank.com",
  "github": "github.com",
  "github-codespaces": "github.com",
  "alibaba": "alibabacloud.com",
  "tencent": "tencentcloud.com",
  "ibm": "ibm.com",
  "ovhcloud": "ovhcloud.com",
  "contabo": "contabo.com",
  "ionos": "ionos.com",
  "hostinger": "hostinger.com",
  "leaseweb": "leaseweb.com",
  "netcup": "netcup.com",
  "cherry": "cherryservers.com",
  "atlantic": "atlantic.net",
  "gcore": "gcore.com",
  "clouding": "clouding.io",
  "exoscale": "exoscale.com",
  "hostwinds": "hostwinds.com",
  "time4vps": "time4vps.com"
};

type ProviderLogoProps = { id: string; name: string; size?: number };

export default function ProviderLogo({ id, name, size = 30 }: ProviderLogoProps) {
  const [failed, setFailed] = useState(false);
  const brand = brands[id as keyof typeof brands];
  if (brand) {
    const Icon = brand.icon;
    return <span className="grid size-12 shrink-0 place-items-center" role="img" aria-label={name + " official logo"} title={name}>
      <Icon size={size} color={brand.color}/>
    </span>;
  }
  const domain = officialDomains[id];
  if (!domain || failed) return <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500 dark:bg-slate-800" role="img" aria-label={name + " cloud provider"} title={name}><Cloud size={size}/></span>;
  const favicon = "https://www.google.com/s2/favicons?domain=" + encodeURIComponent(domain) + "&sz=128";
  return <span className="grid size-12 shrink-0 place-items-center" role="img" aria-label={name + " official website logo"} title={name}>
    <img src={favicon} alt="" width={size} height={size} loading="lazy" referrerPolicy="no-referrer" className="max-h-9 max-w-9 object-contain" onError={() => setFailed(true)}/>
  </span>;
}
