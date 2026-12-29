const TARGET_DOMAINS = [
  "google.com",
  "facebook.com",
  "paypal.com",
  "amazon.com",
  "netflix.com",
  "instagram.com",
  "github.com",
  "microsoft.com",
  "bradesco.com.br",
  "itau.com.br",
  "caixa.gov.br",
  "nubank.com.br",
  "santander.com.br",
  "bb.com.br",
  "whatsapp.com",
  "linkedin.com",
];
// Domínios legítimos: nunca são tratados como imitação. Amplie quando precisar.
const SAFE_DOMAINS = [
  "google.com.br",
  "amazon.com.br",
  "gitlab.com",
];
// "bb" fica de fora: curto demais para procurar dentro de outros nomes
const BRANDS = TARGET_DOMAINS.map((d) => d.split(".")[0]).filter((n) => n.length > 2);
const SECOND_LEVEL = ["com.br", "gov.br", "org.br", "net.br"];

function getMainDomain(hostname) {
  const parts = hostname.split(".");
  const size = SECOND_LEVEL.includes(parts.slice(-2).join(".")) ? 3 : 2;
  return parts.slice(-size).join(".");
}

function isOfficial(hostname) {
  return [...TARGET_DOMAINS, ...SAFE_DOMAINS].some(
    (td) => hostname === td || hostname.endsWith(`.${td}`),
  );
}

function levenshteinDistance(a, b) {
  const matrix = Array.from({ length: a.length + 1 }, () =>
    new Array(b.length + 1).fill(0),
  );

  for (let i = 0; i <= a.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= b.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost,
      );
    }
  }
  return matrix[a.length][b.length];
}

// Desfaz trocas visuais comuns: paypa1 -> paypal, g00gle -> google
function normalize(domain) {
  return domain.replace(/0/g, "o").replace(/1/g, "l").replace(/rn/g, "m").replace(/vv/g, "w");
}

// Procura a marca no nome, inclusive em subdomínios e em domínios com acento (xn--)
function checkImpersonation(hostname) {
  const main = getMainDomain(hostname);

  const embedded = TARGET_DOMAINS.find((td) =>
    new RegExp(`(^|[.-])${td.replaceAll(".", "\\.")}[.-]`).test(hostname),
  );
  if (embedded) {
    return { score: 70, flag: `O endereço finge ser '${embedded}', mas pertence a '${main}'.` };
  }

  const lookalike = TARGET_DOMAINS.find((td) => main !== td && normalize(main) === td);
  if (lookalike) {
    return { score: 70, flag: `Troca de caracteres para imitar '${lookalike}'.` };
  }

  for (const label of hostname.split(".")) {
    if (!label.startsWith("xn--")) continue;
    const ascii = label.slice(4, label.lastIndexOf("-"));
    const brand = BRANDS.find((b) => b.length >= 5 && levenshteinDistance(ascii, b) <= 1);
    if (brand) {
      return { score: 70, flag: `Caracteres especiais imitando '${brand}'.` };
    }
  }

  const similar = TARGET_DOMAINS.find((td) => {
    const length = td.split(".")[0].length;
    if (length < 5) return false; // nomes curtos geram falsos alarmes
    const distance = levenshteinDistance(main, td);
    return distance > 0 && distance <= (length >= 8 ? 2 : 1);
  });
  if (similar) {
    return { score: 50, flag: `Possível imitação (Typosquatting) de '${similar}'.` };
  }

  const tokens = hostname.split(/[.-]/);
  const brand = BRANDS.find((b) => tokens.includes(b));
  if (brand) {
    return { score: 45, flag: `Nome da marca '${brand}' em um domínio não verificado.` };
  }
  return null;
}

function calculateEntropy(str) {
  const len = str.length;
  if (!len) return 0;
  const frequencies = {};
  for (const char of str) {
    frequencies[char] = (frequencies[char] || 0) + 1;
  }
  return Object.values(frequencies).reduce((sum, count) => {
    const p = count / len;
    return sum - p * Math.log2(p);
  }, 0);
}

export function evaluateURLHeuristics(urlString) {
  let riskScore = 0;
  const flags = [];

  try {
    const url = new URL(urlString);
    const hostname = url.hostname.toLowerCase().replace(/\.$/, "");

    // 1. Uso de IP direto em vez de nome de domínio
    const ipRegex = /^(\d{1,3}\.){3}\d{1,3}$/;
    if (ipRegex.test(hostname)) {
      riskScore += 45;
      flags.push("Uso de endereço IP bruto em vez de nome de domínio.");
    }

    // 2. Quantidade excessiva de subdomínios
    const domainParts = hostname.split(".");
    if (domainParts.length > 4) {
      riskScore += 20;
      flags.push("Quantidade anormalmente alta de subdomínios.");
    }

    // 3. Palavras de gatilho sensíveis em domínios não oficiais
    const keywords = [
      "login",
      "verify",
      "secure",
      "account",
      "update",
      "banking",
      "senha",
      "conta",
      "recuperar",
    ];
    const matchedKeywords = keywords.filter((kw) => hostname.includes(kw));
    const isTarget = isOfficial(hostname);

    if (matchedKeywords.length > 0 && !isTarget) {
      riskScore += 25;
      flags.push(
        `Termos de alta sensibilidade (${matchedKeywords.join(", ")}) em domínio não verificado.`,
      );
    }

    // 4. Imitação de marcas conhecidas
    const impersonation = isTarget ? null : checkImpersonation(hostname);
    if (impersonation) {
      riskScore += impersonation.score;
      flags.push(impersonation.flag);
    }

    // 5. Entropia do Hostname (Caracteres aleatórios)
    const entropy = calculateEntropy(hostname);
    if (entropy > 4.2) {
      riskScore += 15;
      flags.push(
        "Alta entropia no nome do host (caracteres aleatórios ou gerados por algoritmo).",
      );
    }

    // 6. Ausência de HTTPS em portas padrão
    if (url.protocol === "http:") {
      riskScore += 20;
      flags.push("Conexão sem criptografia SSL/TLS (HTTP).");
    }
  } catch (err) {
    flags.push("URL inválida ou malformada.");
  }

  return {
    score: Math.min(riskScore, 100),
    flags,
  };
}
