import { Cloud } from "lucide-react";
import { SiDigitalocean, SiHetzner, SiVultr } from "@icons-pack/react-simple-icons";

const brands = {
  digitalocean: { icon: SiDigitalocean, color: "#0080FF" },
  hetzner: { icon: SiHetzner, color: "#D50C2D" },
  vultr: { icon: SiVultr, color: "#007BFC" }
};

type ProviderLogoProps = { id: string; name: string; size?: number };

export default function ProviderLogo({ id, name, size=30 }: ProviderLogoProps) {
  const brand = brands[id as keyof typeof brands];
  if (!brand) return <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500" role="img" aria-label={name + " cloud provider"} title={name}><Cloud size={size}/></span>;
  const Icon = brand.icon;
  return <span className="grid size-12 shrink-0 place-items-center" role="img" aria-label={name + " logo"} title={name}>
    <Icon size={size} color={brand.color}/>
  </span>;
}
