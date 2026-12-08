const ENTRIES = [
  {
    key: "vps",
    aliases: ["vps", "virtual private server", "virtual private servers"],
    title: "Virtual Private Server (VPS)",
    body: "A virtual private server (VPS) is a virtual computer hosted on a physical server in a data centre. A software layer called a hypervisor divides the physical machine into separate virtual machines. Your VPS receives its own operating system, a share of CPU and memory, storage and network access. You can install software and administer it much like a computer you control, even though its hardware is shared with other customers.",
    sections: [
      {
        heading: "How a VPS works",
        body: "A hosting company runs powerful physical servers in a data centre. A hypervisor allocates portions of each host's resources to multiple isolated virtual machines. Your VPS runs its own operating system and applications, while the provider maintains the underlying hardware and virtualization platform. The CPU, RAM, storage and network limits depend on the plan you choose."
      },
      {
        heading: "What a VPS is used for",
        body: "A VPS can host websites, APIs, databases, business applications, automation jobs, development environments, game servers and blockchain nodes. It is useful when you need more control than shared hosting provides but do not need to rent an entire physical server."
      },
      {
        heading: "VPS compared with other hosting",
        body: "Shared hosting places many customers in a managed hosting environment with limited system-level control. A VPS gives you an isolated virtual machine and usually administrator or root access. A dedicated server gives you the full physical machine. A managed application platform may run your code for you but may not provide a general-purpose server or root access."
      },
      {
        heading: "What you manage",
        body: "You normally manage the guest operating system, user accounts, installed packages, applications, firewall rules, updates, backups and services. The hosting provider manages the physical server, data-centre facilities and virtualization layer. The exact division of responsibility depends on whether the VPS is managed or unmanaged."
      },
      {
        heading: "How this relates to Evechain",
        body: "A VPS can act as the computer that hosts an Evechain Node Agent or node software. The VPS provider supplies compute, storage and network connectivity; Evechain software runs on that infrastructure. Connecting a cloud account to Evechain is a separate action from ordering, paying for or creating a VPS."
      }
    ],
    details: [
      "A VPS is a virtual machine with server-level control, not a separate physical server.",
      "Your available CPU, RAM, storage and bandwidth depend on the hosting plan."
    ]
  },
  {
    key: "virtual machine",
    aliases: ["vm", "vms", "virtual machine", "virtual machines"],
    title: "Virtual Machine (VM)",
    body: "A virtual machine is a software-defined computer that runs on a physical host. A hypervisor allocates part of the host's CPU, memory, storage and network resources to it, allowing it to run its own operating system and applications separately from other virtual machines.",
    details: [
      "A VPS is a type of virtual machine commonly sold as a remotely managed server.",
      "You manage the guest operating system and applications; the infrastructure provider manages the physical host."
    ]
  },
  {
    key: "cloud computing",
    aliases: ["cloud", "cloud computing"],
    title: "Cloud Computing",
    body: "Cloud computing means using computing resources—such as servers, storage, databases and networking—over a network from a provider's data centres. Resources can usually be provisioned on demand and billed according to the provider's plans and usage rules.",
    details: [
      "Cloud services include virtual servers, managed databases, object storage, networking and application platforms.",
      "A cloud VPS is one way to rent virtual server capacity; not every cloud service gives you full operating-system access."
    ]
  },
  {
    key: "api",
    aliases: ["api", "apis", "application programming interface"],
    title: "Application Programming Interface (API)",
    body: "An API is a defined way for one software system to request data or actions from another. It specifies the available operations, the information a request must contain and the form of the response.",
    details: [
      "For example, a cloud provider API can let Evechain inspect your account's regions and existing server inventory.",
      "An API token is a credential that authorizes requests. It should be scoped to the minimum permissions required and kept secret."
    ]
  },
  {
    key: "ssh",
    aliases: ["ssh", "secure shell"],
    title: "SSH (Secure Shell)",
    body: "SSH is a network protocol used to securely connect to and operate another computer, commonly a Linux server, over an encrypted connection.",
    details: [
      "Administrators commonly use SSH to open a remote terminal, manage files, install software and inspect services.",
      "Access is usually protected with a password or, preferably, a cryptographic key. Never share a private SSH key."
    ]
  },
  {
    key: "container",
    aliases: ["container", "containers", "containerization"],
    title: "Software Container",
    body: "A container packages an application with the libraries and configuration it needs to run. It uses the host operating system's kernel while keeping the application's processes and resources isolated from other workloads.",
    details: [
      "Containers are generally lighter to start and move than full virtual machines, but they do not provide a separate guest operating-system kernel.",
      "Docker is a widely used tool for building and running containers."
    ]
  },
  {
    key: "docker",
    aliases: ["docker"],
    title: "Docker",
    body: "Docker is a platform and toolset for building, distributing and running applications in containers. It helps keep an application's runtime environment consistent between development and deployment.",
    details: [
      "A Docker image is the packaged template; a container is a running instance of that image.",
      "Docker containers run on a host machine, which may itself be a VPS or virtual machine."
    ]
  },
  {
    key: "kubernetes",
    aliases: ["kubernetes", "k8s"],
    title: "Kubernetes",
    body: "Kubernetes is an open-source system for deploying and operating containerized applications across a cluster of computers. It schedules workloads, monitors their state and can restart or scale them according to declared configuration.",
    details: [
      "Kubernetes is usually useful when an application spans multiple services or machines; it can be unnecessary overhead for a single small VPS."
    ]
  },
  {
    key: "dns",
    aliases: ["dns", "domain name system"],
    title: "Domain Name System (DNS)",
    body: "DNS is the system that translates human-readable domain names into information computers use to find services, most commonly IP addresses. It also supports records for mail delivery, aliases and other service discovery.",
    details: [
      "For example, an A or AAAA record points a hostname to an IPv4 or IPv6 address. A CNAME record points one hostname to another."
    ]
  },
  {
    key: "ram",
    aliases: ["ram", "random access memory"],
    title: "RAM (Random Access Memory)",
    body: "RAM is a computer's fast, temporary working memory. The operating system and running applications use it to hold the data they need quickly. RAM contents are generally lost when the machine powers off.",
    details: [
      "More RAM lets a server keep more processes and working data in memory, but the amount required depends on the applications you run."
    ]
  },
  {
    key: "cpu",
    aliases: ["cpu", "central processing unit", "processor"],
    title: "CPU (Central Processing Unit)",
    body: "The CPU is the processor that executes instructions and performs calculations for a computer. Server plans commonly describe CPU capacity using cores or virtual CPUs (vCPUs).",
    details: [
      "A vCPU is a virtual allocation of processing capacity; it is not necessarily the same as one dedicated physical CPU core."
    ]
  },
  {
    key: "firewall",
    aliases: ["firewall", "network firewall"],
    title: "Firewall",
    body: "A firewall controls which network traffic is allowed to enter or leave a device or network. It applies rules based on factors such as source, destination, protocol and port.",
    details: [
      "For a VPS, firewall rules should expose only the ports the services actually need. Remote administration ports should be restricted to trusted access where practical."
    ]
  },
  {
    key: "blockchain node",
    aliases: ["blockchain node", "crypto node", "network node"],
    title: "Blockchain Node",
    body: "A blockchain node is software that participates in a blockchain network. Depending on the protocol and node role, it may connect to peers, receive and relay transactions or blocks, verify data and maintain a local view of the network state.",
    details: [
      "Not every node is a validator or signer. Validation and block-production responsibilities depend on the network's consensus rules and membership."
    ]
  },
  {
    key: "validator",
    aliases: ["validator", "blockchain validator"],
    title: "Blockchain Validator",
    body: "A blockchain validator is a network participant that performs validation duties defined by a blockchain's consensus protocol. Depending on the design, validators may check proposed blocks, participate in agreement and help secure the network.",
    details: [
      "A validator is not simply any server running node software. Eligibility, keys, responsibilities and rewards are determined by the specific network."
    ]
  },
  {
    key: "bandwidth",
    aliases: ["bandwidth", "network bandwidth"],
    title: "Network Bandwidth",
    body: "Network bandwidth describes how much data a network connection can carry over time, usually measured in bits per second. Hosting plans may also define a separate monthly data-transfer allowance.",
    details: [
      "Connection speed and monthly transfer quota are different limits; check both when choosing a server plan."
    ]
  }
];

const ALIAS_LOOKUP = new Map();
for (const entry of ENTRIES) {
  for (const alias of entry.aliases) ALIAS_LOOKUP.set(alias, entry);
}

function normalize(value) {
  return String(value || "").toLocaleLowerCase().normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9?]+/g, " ")
    .trim();
}

function extractDefinitionSubject(query) {
  const clean = normalize(query).replace(/\?+$/g, "").trim();
  const patterns = [
    /^(?:what is|what are|define|explain|meaning of|tell me about)\s+(?:(?:a|an|the)\s+)?(.+)$/,
    /^what does\s+(.+?)\s+(?:mean|stand for)$/,
    /^can you explain\s+(?:what\s+(?:is\s+)?|is\s+)?(?:(?:a|an|the)\s+)?(.+?)(?:\s+is)?$/
  ];
  for (const pattern of patterns) {
    const match = clean.match(pattern);
    if (match?.[1]) return match[1].replace(/\s+(?:mean|stand for)$/, "").trim();
  }
  return null;
}

/**
 * Return a grounded, plain-language answer for common infrastructure terms.
 * The function deliberately matches definition-style questions only, so a
 * provider search such as "VPS providers" remains a provider search.
 *
 * @param {string} query
 * @returns {{title: string, body: string, details: string[], sections: Array<{heading: string, body: string}>, key: string} | null}
 */
export function getKnowledgeAnswer(query) {
  const subject = extractDefinitionSubject(query);
  if (!subject) return null;
  const entry = ALIAS_LOOKUP.get(subject);
  if (!entry) return null;
  return {
    title: entry.title,
    body: entry.body,
    details: [...entry.details],
    sections: (entry.sections || [{ heading: "More information", body: entry.details.join(" ") }]).map(section => ({ ...section })),
    key: entry.key
  };
}

/**
 * Check whether a query is asking for a definition or explanation, including
 * subjects that are not yet in the local glossary.
 *
 * @param {string} query
 * @returns {boolean}
 */
export function isDefinitionQuestion(query) {
  return extractDefinitionSubject(query) !== null;
}
