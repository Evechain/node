const providerDetails = {
  digitalocean: ["DigitalOcean", "Droplets", "D"],
  hetzner: ["Hetzner Cloud", "Cloud servers", "H"],
  vultr: ["Vultr", "Cloud compute", "V"],
  aws: ["Amazon Web Services", "EC2", "A"],
  azure: ["Microsoft Azure", "Virtual Machines", "A"],
  "google-cloud": ["Google Cloud", "Compute Engine", "G"],
  "oracle-cloud": ["Oracle Cloud", "Compute instances", "O"]
};

export function providerCard(provider, onSelect) {
  const [name, product, mark] = providerDetails[provider.id] || [provider.name, "Cloud provider", "•"];
  const card = document.createElement("button");
  card.type = "button";
  card.className = "provider-card";
  card.disabled = !provider.enabled;
  card.setAttribute("aria-label", provider.enabled ? `Verify ${name} account` : `${name} integration unavailable`);
  const emblem = document.createElement("span");
  emblem.className = "provider-emblem";
  emblem.textContent = mark;
  const copy = document.createElement("span");
  copy.className = "provider-card-copy";
  const title = document.createElement("strong");
  title.textContent = name;
  const sub = document.createElement("small");
  sub.textContent = product;
  copy.append(title, sub);
  const state = document.createElement("span");
  state.className = "provider-card-state";
  state.textContent = provider.enabled ? "Account check" : "Unavailable";
  card.append(emblem, copy, state);
  card.addEventListener("click", () => onSelect(provider));
  return card;
}
