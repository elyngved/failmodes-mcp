const BASE_URL = "https://www.failmodes.com";

export type FailureModeDetail = {
  why: string[];
  examples: Array<{
    kind: string;
    label: string;
    text: string;
    quote?: string;
  }>;
  detection: Array<{ icon: string; heading: string; body: string }>;
  mitigation: Array<{ icon: string; heading: string; body: string }>;
  related: Array<{
    id: string;
    kind?: string;
    name?: string;
    gloss?: string;
    url?: string;
    jsonUrl?: string;
  }>;
};

export type FailureMode = {
  id: string;
  name: string;
  description: string;
  shortDefinition: string;
  status: string;
  url: string;
  jsonUrl: string;
  markdownUrl: string;
  searchPhrases: string[];
  category: {
    id: string;
    name: string;
    blurb: string;
    url: string;
  };
  detail: FailureModeDetail;
};

export type TaxonomyCategory = {
  id: string;
  name: string;
  blurb: string;
  description: string;
  url: string;
  modeCount: number;
  modeIds: string[];
};

export type Data = {
  taxonomyVersion: string;
  updatedAt: string;
  categories: TaxonomyCategory[];
  categoryIds: Set<string>;
  failureModes: FailureMode[];
  modeById: Record<string, FailureMode>;
};

let inflight: Promise<Data> | null = null;

async function fetchData(): Promise<Data> {
  const [taxonomyRes, modesRes] = await Promise.all([
    fetch(`${BASE_URL}/taxonomy.json`),
    fetch(`${BASE_URL}/failure-modes.json`),
  ]);

  if (!taxonomyRes.ok) {
    throw new Error(`Failed to fetch taxonomy data: HTTP ${taxonomyRes.status}`);
  }
  if (!modesRes.ok) {
    throw new Error(`Failed to fetch failure modes data: HTTP ${modesRes.status}`);
  }

  const [taxonomy, modesExport] = (await Promise.all([
    taxonomyRes.json(),
    modesRes.json(),
  ])) as [
    { taxonomyVersion: string; updatedAt: string; categories: TaxonomyCategory[] },
    { taxonomyVersion: string; updatedAt: string; failureModes: FailureMode[] },
  ];

  const { failureModes } = modesExport;

  return {
    taxonomyVersion: taxonomy.taxonomyVersion,
    updatedAt: taxonomy.updatedAt,
    categories: taxonomy.categories,
    categoryIds: new Set(taxonomy.categories.map((c) => c.id)),
    failureModes,
    modeById: Object.fromEntries(failureModes.map((m) => [m.id, m])) as Record<string, FailureMode>,
  };
}

export function loadData(): Promise<Data> {
  if (!inflight) {
    inflight = fetchData().catch((error) => {
      inflight = null;
      throw error;
    });
  }
  return inflight;
}
