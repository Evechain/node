import {
  SiDigitalocean,
  SiHetzner,
  SiVultr,
  SiAmazonaws,
  SiMicrosoftazure,
  SiGooglecloud,
  SiOracle
} from "@icons-pack/react-simple-icons";

const brands={
  digitalocean:{icon:SiDigitalocean,color:"#0080FF"},
  hetzner:{icon:SiHetzner,color:"#D50C2D"},
  vultr:{icon:SiVultr,color:"#007BFC"},
  aws:{icon:SiAmazonaws,color:"#FF9900"},
  azure:{icon:SiMicrosoftazure,color:"#0078D4"},
  "google-cloud":{icon:SiGooglecloud,color:"#4285F4"},
  "oracle-cloud":{icon:SiOracle,color:"#F80000"}
};

export default function ProviderLogo({id,name,size=30}){
  const brand=brands[id];
  if(!brand) return <span className="grid size-12 place-items-center rounded-xl bg-slate-100 text-slate-400" aria-hidden="true">☁</span>;
  const Icon=brand.icon;
  return <span className="grid size-12 shrink-0 place-items-center" role="img" aria-label={name+" logo"} title={name}><Icon size={size} color={brand.color}/></span>;
}
