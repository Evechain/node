export const FREE_COMPUTE_CATALOG = [
  {
    id: "simafri-free-vps", name: "Simafri Free VPS", providerId: "simafri", group: "no-card",
    kind: "Persistent Linux VPS", tags: ["Recommended", "Free", "No card"],
    summary: "A real Linux server with root and SSH access, Docker, and a public IPv6 address.",
    specs: "0.5 vCPU · 512 MB RAM · 1 GB swap · 5 GB NVMe",
    terms: "No payment card. Requires a domain you own, DNS verification, a short project description and a place on the waiting list. One VPS per domain. The home page must display Simafri's hosting credit and a complimentary project-page link.",
    caveat: "Recommended as the most straightforward persistent no-card VPS found, for Linux learning and very small projects only. 512 MB RAM is not a verified fit for a full Evechain node. Invitations expire after 7 days and places are limited.",
    officialUrl: "https://www.simafri.com/en/free-vps/"
  },
  {
    id: "freevps-community", name: "FreeVPS.org community KVM", providerId: "freevps", group: "no-card",
    kind: "KVM VPS (NAT networking)", tags: ["Free", "No card"],
    summary: "A community-funded KVM virtual machine for established contributors.",
    specs: "1 fair-share core · 1 GB RAM · 20 GB disk · 250 GB bandwidth · NAT IPv4 ports · dedicated IPv6 subnet",
    terms: "No card or payment. Applicants need an active LowEndTalk or LowEndSpirit account at least 3 months old, 50 substantive posts and 25 received thanks. Allocation depends on donated capacity.",
    caveat: "Not an instant signup. NAT IPv4 and forwarded ports may affect inbound peer connectivity.",
    officialUrl: "https://www.freevps.org/"
  },
  {
    id: "railway-anonymous-vm", name: "Railway temporary Linux VM", providerId: "railway", group: "no-card",
    kind: "Temporary development VM — not persistent VPS hosting", tags: ["Free", "No card"],
    summary: "Try a Linux VM from a terminal without an account or payment card.",
    specs: "2 vCPU · 2 GB RAM · 60 minutes of build time · 24-hour claim window",
    terms: "Run ssh railway.new. Limit of 3 boxes per IP address per day. Claim the VM within 24 hours to move it into a Railway account; an unclaimed box and its files are deleted.",
    caveat: "Temporary development environment only. It is not an always-on node server.",
    officialUrl: "https://docs.railway.com/pricing/free-trial"
  },
  {
    id: "railway-free-plan", name: "Railway Free plan", providerId: "railway", group: "no-card",
    kind: "Managed app compute — not a root VPS", tags: ["Free", "No card"],
    summary: "A no-card allowance for small applications and single-node databases.",
    specs: "$1 monthly usage credit · up to 3 services · each up to 1 vCPU and 0.5 GB RAM · 0.5 GB volume",
    terms: "The Free plan costs $0 and needs no card. New users also get a separate one-time $5 trial grant for 30 days. Services sleep after 5–10 minutes without outbound traffic. The $1 monthly credit resets each cycle and unused credit does not roll over.",
    caveat: "Managed serverless services, not a general-purpose Linux VPS. Services stop when the allowance runs out; polling workers and persistent outbound traffic can consume credit faster.",
    officialUrl: "https://docs.railway.com/pricing/free-plan",
    termsUrl: "https://docs.railway.com/pricing/free-trial"
  },
  {
    id: "aws-ec2-free-plan", name: "Amazon EC2 — AWS Free plan", providerId: "aws", group: "trial",
    kind: "Cloud virtual machine", tags: ["Trial", "Usually no card"],
    summary: "A new-customer AWS Free plan that can be used for eligible EC2 workloads.",
    specs: "Up to $200 credits · up to 6 months · $100 at signup and up to another $100 through qualifying activities",
    terms: "AWS says most new customers do not need a payment method at signup, but it may request one for additional identity verification. Available only to eligible new AWS customers.",
    caveat: "The Free plan is limited to eligible services and instance types. Credits expire after 6 months or when exhausted; the account closes unless upgraded.",
    officialUrl: "https://aws.amazon.com/free/",
    termsUrl: "https://aws.amazon.com/free/free-tier-faqs/"
  },
  {
    id: "google-compute-engine", name: "Google Cloud Compute Engine", providerId: "google-cloud", group: "trial",
    kind: "Cloud virtual machine", tags: ["Trial", "Payment method required"],
    summary: "Compute Engine VMs backed by Google's new-customer Free Trial and separate Free Tier.",
    specs: "$300 welcome credit · 90 days · eligible e2-micro Free Tier usage in selected US regions",
    terms: "Google requires a valid credit card or another supported payment method for Free Trial signup and creates a billing account. A temporary verification hold may appear.",
    caveat: "The e2-micro allowance has strict region, disk and outbound-transfer limits. Unconverted trial resources are stopped and later deleted after the grace period.",
    officialUrl: "https://cloud.google.com/products/compute",
    termsUrl: "https://docs.cloud.google.com/free/docs/free-cloud-features"
  },
  {
    id: "oracle-cloud-free", name: "Oracle Cloud Infrastructure", providerId: "oracle", group: "trial",
    kind: "Cloud virtual machine", tags: ["Always Free tier", "Payment card required"],
    summary: "OCI combines a promotional trial with a set of Always Free compute resources.",
    specs: "Always Free compute subject to published shapes, capacity and usage limits",
    terms: "Oracle's signup requires a credit-card verification method. Major-network debit cards may be accepted if they do not require a PIN; a temporary verification hold may appear.",
    caveat: "Not a no-card offer. Signup eligibility and regional capacity vary, and Always Free use is subject to current service limits.",
    officialUrl: "https://www.oracle.com/cloud/free/",
    termsUrl: "https://docs.oracle.com/en-us/iaas/Content/GSG/Tasks/signingup_topic-Sign_Up_for_Free_Oracle_Cloud_Promotion.htm"
  },
  {
    id: "azure-virtual-machines", name: "Microsoft Azure Virtual Machines", providerId: "azure", group: "trial",
    kind: "Cloud virtual machine", tags: ["Trial", "Payment method required"],
    summary: "Azure's new-account credit can be used to try eligible virtual-machine configurations.",
    specs: "$200 credit for the first 30 days · selected free services for up to 12 months",
    terms: "Microsoft requires a phone number and credit or non-prepaid debit card for identity verification. A temporary authorization hold may appear.",
    caveat: "The credit is time-limited. At expiry or exhaustion, services are disabled unless you upgrade. Offers vary by country and eligibility.",
    officialUrl: "https://azure.microsoft.com/en-us/products/virtual-machines/",
    termsUrl: "https://azure.microsoft.com/en-us/pricing/purchase-options/azure-account"
  },
  {
    id: "akamai-cloud-trial", name: "Akamai Cloud (Linode) promotional credit", providerId: "linode", group: "trial",
    kind: "Cloud virtual machine", tags: ["Trial", "Payment method required"],
    summary: "Akamai advertises promotional cloud credits for eligible new customers.",
    specs: "Up to $100 promotional credit on the advertised new-customer offer",
    terms: "A valid payment method is required for identity verification. New-customer eligibility and credit expiry follow the offer terms.",
    caveat: "Credits cover eligible usage only. Standard rates can apply after credits expire or are exhausted.",
    officialUrl: "https://www.akamai.com/lp/free-credit-100",
    integrated: true
  },
  {
    id: "kamatera-trial", name: "Kamatera Cloud Servers", providerId: "kamatera", group: "trial",
    kind: "Cloud virtual machine", tags: ["Trial", "Card required"],
    summary: "A 30-day trial for one configurable cloud server.",
    specs: "One server configuration up to $100 · 1 TB traffic",
    terms: "A valid credit card is required. It is not charged if you stay within the trial limits, but overages can be charged.",
    caveat: "Terminate the server before the trial ends unless you intend to pay for it.",
    officialUrl: "https://www.kamatera.com/free-trial/",
    termsUrl: "https://www.kamatera.com/faq/answer/what-are-the-terms-of-the-free-trial/"
  },
  {
    id: "vultr-trial", name: "Vultr Cloud Compute promotional credit", providerId: "vultr", group: "trial",
    kind: "Cloud virtual machine", tags: ["Trial", "Payment method required"],
    summary: "Vultr offers promotional credits to eligible new customers through its introductory programme.",
    specs: "The live offer amount and validity are shown during registration",
    terms: "Vultr requires a verified payment method before resources can be deployed. Supported methods and deposits can vary by country.",
    caveat: "Check eligibility and expiry before creating billable instances. Remove servers before any credit period ends.",
    officialUrl: "https://www.vultr.com/promo/try250/",
    termsUrl: "https://docs.vultr.com/platform/create-an-account",
    integrated: true
  },
  {
    id: "digitalocean-trial", name: "DigitalOcean Droplets promotional credit", providerId: "digitalocean", group: "trial",
    kind: "Cloud virtual machine", tags: ["Trial", "Payment method required"],
    summary: "New accounts may receive introductory credit to test Droplets and other DigitalOcean services.",
    specs: "Promotional amount and expiry depend on the current offer shown to the account",
    terms: "DigitalOcean accepts card-based payment methods and PayPal for account verification. Introductory credit is applied before normal charges but expires under its offer terms.",
    caveat: "A small credit may cover only a short VPS test. Check the current amount and expiry before launching a server.",
    officialUrl: "https://www.digitalocean.com/pricing",
    termsUrl: "https://www.digitalocean.com/community/questions/any-discounts-or-trials-going",
    integrated: true
  },
  {
    id: "fly-machines", name: "Fly.io Machines", providerId: "fly", group: "managed",
    kind: "Managed microVM compute — not traditional VPS hosting", tags: ["Free usage allowance", "Card required"],
    summary: "Run small Linux Machines and Sprites on a microVM platform.",
    specs: "$5 monthly usage allowance · up to 3 Machines and 3 Sprites",
    terms: "Fly.io's Free plan currently requires a credit card. The $5 usage allowance covers compute, storage, bandwidth and networking; usage at the limit continues on Pay As You Go.",
    caveat: "Not a no-card option. Machines are billed by usage and storage/network charges also apply.",
    officialUrl: "https://fly.io/pricing/",
    termsUrl: "https://fly.io/changelog/introducing-the-free-plan/"
  },
  {
    id: "render-free", name: "Render Free services", providerId: "render", group: "managed",
    kind: "Managed app hosting — not a VPS", tags: ["Free"],
    summary: "Free web services, static sites and limited managed datastores for testing and hobby projects.",
    specs: "750 free web-service instance hours per workspace per calendar month",
    terms: "Free web services spin down after 15 minutes without inbound traffic. Free instances have usage limits; monthly instance hours reset and do not roll over.",
    caveat: "Not a root VPS. Free web services have ephemeral filesystems and no SSH access; free Postgres expires after 30 days. No no-card badge is shown.",
    officialUrl: "https://render.com/docs/free"
  },
  {
    id: "koyeb-free", name: "Koyeb Free Instance", providerId: "koyeb", group: "managed",
    kind: "Managed web service — not a VPS", tags: ["Free", "Card required"],
    summary: "One small free instance for testing a web service on Koyeb.",
    specs: "0.1 vCPU · 512 MB RAM · 2 GB SSD · one instance per organization",
    terms: "Koyeb requires a credit card for fraud prevention and places a $29 pre-authorisation hold, then cancels it. Depending on the bank, the hold can take 7–21 days to disappear. Free instances scale to zero after one hour without traffic.",
    caveat: "Not a general-purpose VPS: no attached volumes and no worker services on the free instance. This is not suitable for signup without a bank card.",
    officialUrl: "https://www.koyeb.com/docs/reference/instances",
    termsUrl: "https://www.koyeb.com/docs/faqs/pricing"
  },
  {
    id: "northflank-sandbox", name: "Northflank Sandbox", providerId: "northflank", group: "managed",
    kind: "Managed app compute — not a VPS", tags: ["Free", "Payment method required"],
    summary: "A free developer sandbox for a small number of services, jobs and databases.",
    specs: "2 services · 2 jobs · 1 database · up to $20/month of included Northflank Cloud resources",
    terms: "Northflank states that a valid payment method is required for the free Sandbox plan. The plan itself has a $0 monthly price, but it is not a no-card option.",
    caveat: "Managed platform compute, not a root VPS. Bring-your-own-cloud deployments may incur charges from the underlying provider.",
    officialUrl: "https://northflank.com/pricing"
  },
  {
    id: "github-codespaces", name: "GitHub Codespaces", providerId: "github", group: "managed",
    kind: "Development environment — not a VPS", tags: ["Free personal allowance"],
    summary: "Personal GitHub accounts include a limited monthly Codespaces compute and storage allowance.",
    specs: "120 core hours · 15 GB-months storage per month for GitHub Free personal accounts",
    terms: "Included monthly usage applies to personal GitHub Free accounts. Paid usage beyond the allowance requires billing setup and spending limits; Codespaces stop after an idle timeout.",
    caveat: "A browser-based development workstation, not a continuously running node host.",
    officialUrl: "https://github.com/features/codespaces",
    termsUrl: "https://docs.github.com/en/billing/reference/product-usage-included"
  },
  {
    id: "digitalocean", name: "DigitalOcean Droplets", providerId: "digitalocean", group: "providers", kind: "Cloud virtual machine", tags: ["Trial", "Payment method required"],
    summary: "Developer-focused Linux virtual machines with regions and Droplet sizes available through Evechain account inspection.",
    specs: "Droplets · managed Kubernetes · block storage",
    terms: "Paid compute. Confirm account-specific promotions and billing requirements directly with DigitalOcean.",
    caveat: "Evechain can inspect account plans and regions; VM creation is not enabled.",
    officialUrl: "https://www.digitalocean.com/products/droplets", integrated: true
  },
  {
    id: "hetzner-cloud", name: "Hetzner Cloud", providerId: "hetzner", group: "providers", kind: "Cloud virtual machine", tags: [],
    summary: "Cloud servers with published server types and European and US locations.",
    specs: "Shared and dedicated vCPU server types",
    terms: "Paid infrastructure. Availability and billing depend on account verification and selected location.",
    caveat: "Evechain can inspect account plans and regions; VM creation is not enabled.",
    officialUrl: "https://www.hetzner.com/cloud/", integrated: true
  },
  {
    id: "vultr", name: "Vultr Cloud Compute", providerId: "vultr", group: "providers", kind: "Cloud virtual machine", tags: ["Trial", "Payment method required"],
    summary: "Cloud compute with global regions and several server families.",
    specs: "Cloud Compute and High Frequency instances",
    terms: "Paid after eligible promotional credits. Check account verification and billing terms.",
    caveat: "Evechain can inspect account plans and regions; VM creation is not enabled.",
    officialUrl: "https://www.vultr.com/products/cloud-compute/", integrated: true
  },
  {
    id: "akamai-linode", name: "Akamai Cloud (Linode)", providerId: "linode", group: "providers", kind: "Cloud virtual machine", tags: ["Trial", "Payment method required"],
    summary: "General-purpose Linux cloud instances with account inspection available in Evechain.",
    specs: "Shared and dedicated CPU instance families",
    terms: "Paid cloud compute. Promotional credits, where available, are listed separately above.",
    caveat: "Evechain can inspect account plans and regions; VM creation is not enabled.",
    officialUrl: "https://www.linode.com/", integrated: true
  },
  {
    id: "upcloud", name: "UpCloud", providerId: "upcloud", group: "providers", kind: "Cloud virtual machine", tags: [],
    summary: "Cloud servers with public zones and configurable compute plans.",
    specs: "Linux and Windows cloud servers",
    terms: "Paid infrastructure; check current plan pricing and region availability.",
    caveat: "Evechain can inspect account plans and regions; VM creation is not enabled.",
    officialUrl: "https://upcloud.com/", integrated: true
  },
  {
    id: "scaleway", name: "Scaleway Instances", providerId: "scaleway", group: "providers", kind: "Cloud virtual machine", tags: [],
    summary: "Cloud instances across European availability zones.",
    specs: "General-purpose and ARM instance families",
    terms: "Paid infrastructure; availability and rates vary by zone and instance family.",
    caveat: "Evechain can inspect account plans and regions; VM creation is not enabled.",
    officialUrl: "https://www.scaleway.com/en/virtual-instances/", integrated: true
  },
  {
    id: "gcore-cloud", name: "Gcore Cloud VMs", providerId: "gcore", group: "providers", kind: "Cloud virtual machines", tags: [],
    summary: "Connect a Gcore account to inspect available cloud regions and flavour profiles.",
    specs: "Regional compute flavours and cloud VM catalogue",
    terms: "Paid cloud services. Review account-specific pricing, billing and regional availability before launch.",
    caveat: "Evechain reads available flavour and region catalogues; server creation is not enabled.",
    officialUrl: "https://gcore.com/cloud", integrated: true
  },
  {
    id: "cherry-servers-cloud", name: "Cherry Servers Cloud", providerId: "cherry", group: "providers", kind: "Cloud and VPS infrastructure", tags: [],
    summary: "Connect a Cherry Servers team to inspect virtual plans, pricing metadata and regions.",
    specs: "Virtual cloud plans and dedicated infrastructure",
    terms: "Paid infrastructure. Prices and availability depend on selected region and account.",
    caveat: "Only virtual plans are listed in this connection; bare-metal products are not treated as VPS plans.",
    officialUrl: "https://www.cherryservers.com/", integrated: true
  },
  {
    id: "leaseweb-cloud", name: "Leaseweb Public Cloud", providerId: "leaseweb", group: "providers", kind: "Cloud virtual machines", tags: [],
    summary: "Connect a Leaseweb Public Cloud API key to retrieve regions and instance types.",
    specs: "Public Cloud regions and instance type profiles",
    terms: "Paid service. Regional pricing and account permissions are confirmed by Leaseweb.",
    caveat: "The catalogue reflects instance types returned for your account and selected regions.",
    officialUrl: "https://www.leaseweb.com/", integrated: true
  },
  {
    id: "hostinger-vps-connected", name: "Hostinger VPS", providerId: "hostinger", group: "providers", kind: "Existing VPS inventory", tags: [],
    summary: "Connect Hostinger hPanel to inspect VPS instances already in your account.",
    specs: "Existing server inventory and available instance details",
    terms: "Paid hosting. Promotions and renewal prices vary by billing period.",
    caveat: "Evechain reads existing VPS inventory; it does not yet retrieve public plan options or create a new Hostinger VPS.",
    officialUrl: "https://www.hostinger.com/vps-hosting", integrated: true, catalogMode: "inventory"
  },
  {
    id: "kamatera-cloud", name: "Kamatera Cloud", providerId: "kamatera", group: "providers", kind: "Configurable cloud servers", tags: ["Trial", "Card required"],
    summary: "Connect Kamatera API credentials to inspect server configuration options and datacentres.",
    specs: "Configurable CPU, RAM and datacentre options",
    terms: "A 30-day trial is advertised for eligible new customers. A valid credit card is required and overages can be billed.",
    caveat: "Trial eligibility and remaining credit are checked with Kamatera, not inferred by Evechain.",
    officialUrl: "https://www.kamatera.com/free-trial/", integrated: true
  },
  {
    id: "contabo-cloud", name: "Contabo Cloud VPS", providerId: "contabo", group: "providers", kind: "Existing VPS inventory", tags: [],
    summary: "Connect Contabo API credentials to inspect VPS instances already in your account.",
    specs: "Existing compute instances and product details",
    terms: "Paid hosting. Check VAT, setup fees, renewal prices and traffic terms.",
    caveat: "Evechain reads existing instance inventory; new server catalogue selection and provisioning are not enabled.",
    officialUrl: "https://contabo.com/en/vps/", integrated: true, catalogMode: "inventory"
  },
  {
    id: "exoscale-compute", name: "Exoscale Compute", providerId: "exoscale", group: "providers", kind: "Cloud virtual machines", tags: [],
    summary: "Connect an Exoscale API key to inspect zones and instance type profiles.",
    specs: "Zone catalogue and available instance types",
    terms: "Paid cloud service. Review region-specific pricing and signup requirements.",
    caveat: "Evechain reads instance type information; server creation is not enabled.",
    officialUrl: "https://www.exoscale.com/compute/", integrated: true
  },
  {
    id: "atlantic-cloud", name: "Atlantic.Net Cloud", providerId: "atlantic", group: "providers", kind: "Existing cloud server inventory", tags: [],
    summary: "Connect Atlantic.Net API credentials to inspect servers already in your account.",
    specs: "Existing cloud server inventory",
    terms: "Paid cloud services. Confirm current pricing and account requirements on the provider site.",
    caveat: "This adapter currently returns existing server inventory, not public available plan options.",
    officialUrl: "https://www.atlantic.net/vps-hosting/", integrated: true, catalogMode: "inventory"
  },
  {
    id: "ovhcloud-vps-connected", name: "OVHcloud VPS", providerId: "ovhcloud", group: "providers", kind: "Existing VPS inventory", tags: [],
    summary: "Connect OVHcloud API credentials to inspect your existing VPS services.",
    specs: "Existing VPS service details and datacentre locations",
    terms: "Paid hosting. Pricing, setup fees and availability vary by product and region.",
    caveat: "The current adapter reads existing VPS services; it does not yet provide a public plan catalogue or create a server.",
    officialUrl: "https://www.ovhcloud.com/en/vps/", integrated: true, catalogMode: "inventory"
  },
  {
    id: "ionos-cloud", name: "IONOS Cloud", providerId: "ionos", group: "providers", kind: "Existing cloud server inventory", tags: [],
    summary: "Connect an IONOS Cloud API account to inspect datacentres and existing servers.",
    specs: "Cloud datacentres and existing server resource details",
    terms: "Paid cloud services. Introductory prices and renewal terms vary.",
    caveat: "Evechain reads existing server inventory; public VPS plan selection and provisioning are not enabled.",
    officialUrl: "https://cloud.ionos.com/", integrated: true, catalogMode: "inventory"
  },
  {
    id: "aws-ec2", name: "Amazon Web Services EC2", providerId: "aws", group: "providers", kind: "Cloud virtual machines", tags: ["Recommended", "Trial", "Usually no card"],
    summary: "Connect an AWS account to inspect EC2 regions and instance types.",
    specs: "Eligible new accounts may receive up to $200 in AWS Free Plan credits for up to six months.",
    terms: "AWS says most new customers can start without a payment method, but may request one for additional identity verification. Credits are eligibility- and expiry-limited.",
    caveat: "AWS credits are not a guaranteed free VPS; EC2 usage may incur charges after credits or included allowances are exhausted.",
    officialUrl: "https://aws.amazon.com/free/", termsUrl: "https://aws.amazon.com/free/free-tier-faqs/", integrated: true
  },
  {
    id: "google-cloud-compute-connected", name: "Google Cloud Compute Engine", providerId: "google-cloud", group: "providers", kind: "Cloud virtual machines", tags: ["Free", "Payment card required"],
    summary: "Connect a Google Cloud project to inspect Compute Engine zones and machine types.",
    specs: "Eligible customers can use the e2-micro Free Tier allowance in selected US regions; new accounts may also receive trial credits.",
    terms: "Google Cloud Free Trial signup requires a valid payment method. The e2-micro Free Tier is limited by region, disk and network-transfer conditions.",
    caveat: "Not a no-card offer. Other VM shapes and usage outside the Free Tier are billed normally.",
    officialUrl: "https://cloud.google.com/free", termsUrl: "https://docs.cloud.google.com/free/docs/free-cloud-features", integrated: true
  },
  {
    id: "oracle-cloud-connected", name: "Oracle Cloud Infrastructure", providerId: "oracle", group: "providers", kind: "Cloud virtual machines", tags: ["Free", "Payment card required"],
    summary: "Connect Oracle Cloud to inspect availability domains and compute shapes.",
    specs: "OCI Always Free compute includes eligible Ampere A1 and AMD micro compute within published limits.",
    terms: "Oracle signup uses card verification. Always Free eligibility, regional capacity and usage limits apply.",
    caveat: "Always Free capacity is not guaranteed in every region; paid shapes and excess usage can incur charges.",
    officialUrl: "https://www.oracle.com/cloud/free/", termsUrl: "https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm", integrated: true
  },
  {
    id: "azure-vms-connected", name: "Microsoft Azure Virtual Machines", providerId: "azure", group: "providers", kind: "Cloud virtual machines", tags: ["Trial", "Payment method required"],
    summary: "Connect an Azure subscription to inspect VM regions and available sizes.",
    specs: "Eligible new accounts may receive $200 credit for the first 30 days, alongside selected free-service allowances.",
    terms: "Microsoft requires a phone number and eligible credit or non-prepaid debit card for signup verification.",
    caveat: "Trial credits are time-limited. VM charges begin if the subscription is upgraded or eligible allowances are exceeded.",
    officialUrl: "https://azure.microsoft.com/en-us/free/", termsUrl: "https://azure.microsoft.com/en-us/pricing/purchase-options/azure-account", integrated: true
  },
  {
    id: "amazon-lightsail", name: "Amazon Lightsail", providerId: "aws", group: "providers", kind: "VPS", tags: [],
    summary: "A simplified VPS-style product built on AWS infrastructure.",
    specs: "Bundled virtual servers, storage and transfer allowances",
    terms: "Paid after any eligible introductory offer. Check current Lightsail pricing and account eligibility before ordering.",
    caveat: "Lightsail is separate from the EC2 Free plan above.",
    officialUrl: "https://aws.amazon.com/lightsail/"
  },
  {
    id: "alibaba-ecs", name: "Alibaba Cloud Elastic Compute Service", providerId: "alibaba", group: "providers", kind: "Cloud virtual machine", tags: [],
    summary: "Elastic Compute Service virtual machines with general-purpose, compute-optimized and memory-optimized families.",
    specs: "Multiple regions and instance families",
    terms: "Paid cloud compute; trial and payment verification depend on account and region.",
    caveat: "No free or no-card tag is applied because account-specific eligibility has not been verified.",
    officialUrl: "https://www.alibabacloud.com/product/ecs"
  },
  {
    id: "tencent-cvm", name: "Tencent Cloud CVM", providerId: "tencent", group: "providers", kind: "Cloud virtual machine", tags: [],
    summary: "Cloud Virtual Machines for general workloads with multiple CPU, memory and network options.",
    specs: "Linux and Windows virtual machines",
    terms: "Paid cloud compute; promotions and payment verification vary by location and account.",
    caveat: "No free or no-card tag is applied without a verified current offer.",
    officialUrl: "https://www.tencentcloud.com/products/cvm"
  },
  {
    id: "ibm-vpc", name: "IBM Cloud VPC Virtual Servers", providerId: "ibm", group: "providers", kind: "Cloud virtual machine", tags: [],
    summary: "Virtual server instances on IBM Cloud Virtual Private Cloud.",
    specs: "General-purpose, compute and memory profiles",
    terms: "Paid cloud compute; confirm trial eligibility and payment verification for your account.",
    caveat: "IBM Cloud Lite services are not a general-purpose root VPS.",
    officialUrl: "https://www.ibm.com/products/virtual-servers"
  },
  {
    id: "ovhcloud-vps", name: "OVHcloud VPS", providerId: "ovhcloud", group: "providers", kind: "VPS", tags: [],
    summary: "Standalone virtual private servers with Linux and Windows options.",
    specs: "Multiple VPS product tiers and locations",
    terms: "Paid hosting; pricing, setup fees and available locations vary by plan.",
    caveat: "Check renewal pricing and included backup or traffic terms before ordering.",
    officialUrl: "https://www.ovhcloud.com/en/vps/"
  },
  {
    id: "contabo-vps", name: "Contabo Cloud VPS", providerId: "contabo", group: "providers", kind: "VPS", tags: [],
    summary: "Budget-oriented virtual servers with several CPU and memory configurations.",
    specs: "Cloud VPS and performance VPS families",
    terms: "Paid hosting. Check VAT, setup fees, renewal prices and traffic terms for the selected configuration.",
    caveat: "Do not treat a headline monthly price as the full bill without checking tax and setup fees.",
    officialUrl: "https://contabo.com/en/vps/"
  },
  {
    id: "ionos-vps", name: "IONOS VPS", providerId: "ionos", group: "providers", kind: "VPS", tags: [],
    summary: "Linux and Windows VPS plans with selectable compute and NVMe storage.",
    specs: "Virtual servers with selectable CPU, RAM and NVMe storage",
    terms: "Paid hosting; introductory prices, contract length and renewal prices vary.",
    caveat: "Check the post-promotion renewal rate before ordering.",
    officialUrl: "https://www.ionos.com/servers/vps"
  },
  {
    id: "hostinger-vps", name: "Hostinger VPS", providerId: "hostinger", group: "providers", kind: "VPS", tags: [],
    summary: "Self-managed Linux VPS options with root access.",
    specs: "Linux VPS plans with selectable resources",
    terms: "Paid hosting; promotional rates and renewal terms vary by billing period.",
    caveat: "Review the renewal price and optional backup add-ons before checkout.",
    officialUrl: "https://www.hostinger.com/vps-hosting"
  },
  {
    id: "leaseweb", name: "Leaseweb", providerId: "leaseweb", group: "providers", kind: "Cloud and VPS infrastructure", tags: [],
    summary: "Cloud and virtual-server infrastructure for business workloads.",
    specs: "Cloud, VPS and dedicated infrastructure options",
    terms: "Paid services; contact or select a product to confirm current regional pricing.",
    caveat: "Offers vary by region and service family.",
    officialUrl: "https://www.leaseweb.com/"
  },
  {
    id: "netcup", name: "netcup", providerId: "netcup", group: "providers", kind: "VPS and root servers", tags: [],
    summary: "Virtual and root-server hosting with several European locations.",
    specs: "VPS and root-server product families",
    terms: "Paid hosting; product availability and order verification vary.",
    caveat: "Check whether a product is virtualized VPS or a dedicated-root-server class before comparing specs.",
    officialUrl: "https://www.netcup.com/en/"
  },
  {
    id: "cherry-servers", name: "Cherry Servers", providerId: "cherry", group: "providers", kind: "Cloud and dedicated compute", tags: [],
    summary: "Cloud and bare-metal infrastructure with configurable compute.",
    specs: "Cloud VPS and dedicated servers",
    terms: "Paid compute; current rates and payment options are shown during checkout.",
    caveat: "Compare cloud instances rather than treating bare metal and VPS plans as equivalent.",
    officialUrl: "https://www.cherryservers.com/"
  },
  {
    id: "atlantic-net", name: "Atlantic.Net", providerId: "atlantic", group: "providers", kind: "Cloud VPS", tags: [],
    summary: "Linux cloud servers and VPS hosting for application workloads.",
    specs: "Cloud servers with several size profiles",
    terms: "Paid cloud services; confirm current pricing and account requirements on the provider site.",
    caveat: "No current no-card offer is listed here.",
    officialUrl: "https://www.atlantic.net/vps-hosting/"
  },
  {
    id: "gcore", name: "Gcore Cloud", providerId: "gcore", group: "providers", kind: "Cloud virtual machine", tags: [],
    summary: "Cloud compute and infrastructure services across multiple regions.",
    specs: "Virtual machines and supporting cloud services",
    terms: "Paid cloud services; pricing and account requirements vary by region.",
    caveat: "No free or no-card tag is applied without a verified current offer.",
    officialUrl: "https://gcore.com/cloud"
  },
  {
    id: "clouding", name: "Clouding.io", providerId: "clouding", group: "providers", kind: "Cloud virtual machine", tags: [],
    summary: "Configurable cloud servers billed by allocated resources.",
    specs: "Linux cloud servers with adjustable CPU, RAM and SSD",
    terms: "Paid cloud service; verify current billing and minimum charges on the provider site.",
    caveat: "No free or no-card tag is applied without a verified current offer.",
    officialUrl: "https://clouding.io/en"
  },
  {
    id: "exoscale", name: "Exoscale", providerId: "exoscale", group: "providers", kind: "Cloud virtual machine", tags: [],
    summary: "European cloud infrastructure with compute instances and supporting services.",
    specs: "General-purpose and optimized instance types",
    terms: "Paid cloud service; review region-specific pricing and signup verification.",
    caveat: "No free or no-card tag is applied without a verified current offer.",
    officialUrl: "https://www.exoscale.com/compute/"
  },
  {
    id: "hostwinds", name: "Hostwinds VPS", providerId: "hostwinds", group: "providers", kind: "VPS", tags: [],
    summary: "Managed and unmanaged Linux and Windows VPS options.",
    specs: "Multiple VPS configurations and management levels",
    terms: "Paid hosting; compare renewal, management and backup costs before ordering.",
    caveat: "No verified free or no-card offer is listed here.",
    officialUrl: "https://www.hostwinds.com/vps"
  },
  {
    id: "time4vps", name: "Time4VPS", providerId: "time4vps", group: "providers", kind: "VPS", tags: [],
    summary: "Linux VPS and storage-oriented server plans.",
    specs: "Linux VPS product families with selectable resources",
    terms: "Paid hosting; confirm billing period, setup fees and renewal prices.",
    caveat: "No verified free or no-card offer is listed here.",
    officialUrl: "https://www.time4vps.com/"
  },
  {
    id: "kaggle-compute", name: "Kaggle Notebooks", providerId: "kaggle", group: "providers", catalogMode: "notebooks",
    kind: "Hosted notebook compute — not a VPS", tags: ["Free"],
    summary: "Connect your Kaggle account, browse notebooks you own, and start or monitor interactive notebook sessions from Evechain.",
    specs: "CPU: 4 cores and 30 GB RAM · CPU/GPU sessions up to 12 hours · TPU sessions up to 9 hours, subject to availability",
    terms: "Kaggle compute is subject to account eligibility, session limits, concurrency and accelerator quotas. GPU and TPU availability is not guaranteed.",
    caveat: "A hosted notebook runtime, not a persistent VPS: no guaranteed 24/7 uptime, root/SSH host access, fixed public IP or always-on background service. Sessions can end at their time or usage limits.",
    officialUrl: "https://www.kaggle.com/code",
    termsUrl: "https://www.kaggle.com/docs/notebooks",
    integrated: true
  },
  {
    id: "github-codespaces", name: "GitHub Codespaces", providerId: "github-codespaces", group: "providers", catalogMode: "sandboxes",
    kind: "Temporary cloud development environment — not a persistent VPS", tags: [],
    summary: "Connect GitHub, create Codespaces from repositories you can access, and manage their lifecycle inside Evechain.",
    specs: "Up to 12 hours per active Codespace · configurable idle timeout · opens in GitHub",
    terms: "GitHub bills Codespaces usage to your account according to the machine type, included usage allowance, account plan and current pricing. You must approve the lifecycle and billing acknowledgement before Evechain creates a Codespace.",
    caveat: "Not a persistent VPS. GitHub enforces a 12-hour maximum active lifetime and stops idle Codespaces. Public port forwarding does not guarantee inbound P2P reachability. Use it for development and time-limited experiments, not an always-on production node.",
    officialUrl: "https://github.com/features/codespaces",
    termsUrl: "https://docs.github.com/en/codespaces/about-codespaces/understanding-the-codespace-lifecycle",
    integrated: true
  },
  {
    id: "daytona-sandboxes", name: "Daytona Linux VMs", providerId: "daytona", group: "providers", catalogMode: "sandboxes",
    kind: "Persistent Linux VM compute — not a guaranteed 24/7 VPS", tags: ["Free", "Trial", "No card"],
    summary: "Create Linux VMs from Daytona's published small, medium and large VM snapshots. Manage the actual VM lifecycle, pause and resume state, and persistent disk from Evechain.",
    specs: "$200 one-time free-compute credit · Daytona small/medium/large Linux VM snapshots · 60-minute inactivity auto-pause",
    terms: "Daytona advertises $200 in free compute for new accounts and a no-card-required free trial. This is a one-time credit, not a recurring monthly allowance. Running VM sandboxes are billed for vCPU, RAM and disk; paused or stopped VMs are not billed for vCPU/RAM, but reserved disk remains billable. Attached volumes may be billed separately. Usage after available credits may be charged per second.",
    caveat: "Evechain configures a 60-minute inactivity auto-pause. Pausing preserves Linux VM memory and filesystem state; stopping preserves disk but clears memory. Paused/stopped VMs still incur reserved-disk charges. Resume or start the VM when needed. This is not guaranteed 24/7 free hosting; monitor the remaining credit and Daytona organization usage.",
    officialUrl: "https://www.daytona.com",
    termsUrl: "https://www.daytona.com/pricing",
    integrated: true
  }
];

export function getFreeComputeCatalog() {
  return FREE_COMPUTE_CATALOG.map(item => ({ ...item, tags: [...item.tags] }));
}
