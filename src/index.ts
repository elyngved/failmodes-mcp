#!/usr/bin/env node

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { loadData, type FailureMode } from "./data.js";

function ok(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }] };
}

function err(data: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }], isError: true };
}

function searchModesRanked(
  modes: FailureMode[],
  query: string,
): Array<{ mode: FailureMode; score: number; matchedPhrase: string | null }> {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [];

  const words = normalized.split(/\s+/).filter((w) => w.length >= 3);

  return modes
    .map((mode) => {
      const nameLower = mode.name.toLowerCase();
      const phrases = mode.searchPhrases.map((p) => p.toLowerCase());
      const haystack =
        `${mode.name} ${mode.description} ${mode.category.name} ${phrases.join(" ")}`.toLowerCase();
      let score = 0;
      let matchedPhrase: string | null = null;

      if (nameLower.startsWith(normalized)) {
        score += 6;
      } else if (nameLower.includes(normalized)) {
        score += 4;
      }

      for (const word of words) {
        if (nameLower.includes(word)) {
          score += 3;
        } else if (haystack.includes(word)) {
          score += 1;
        }
      }

      for (const [i, phrase] of phrases.entries()) {
        if (normalized.includes(phrase) || (normalized.length >= 4 && phrase.includes(normalized))) {
          score += 5;
          if (!matchedPhrase) {
            matchedPhrase = mode.searchPhrases[i]!;
          }
        }
      }

      return { mode, score, matchedPhrase };
    })
    .filter((e) => e.score > 0)
    .sort((a, b) => b.score - a.score || a.mode.name.localeCompare(b.mode.name));
}

const server = new McpServer({
  name: "failmodes",
  version: "1.0.0",
});

server.tool(
  "search_failure_modes",
  "Search the Fail Modes taxonomy by symptom text or keyword phrase. Returns ranked matches with id, name, category, and matched context.",
  {
    symptom: z
      .string()
      .min(1)
      .describe(
        "Symptom phrase or keyword to search for, e.g. 'made up a citation' or 'refused to help after pushback'",
      ),
  },
  async ({ symptom }) => {
    const { failureModes } = await loadData();
    const ranked = searchModesRanked(failureModes, symptom).slice(0, 10);

    return ok({
      query: symptom,
      results: ranked.map(({ mode, score, matchedPhrase }) => ({
        id: mode.id,
        name: mode.name,
        category: { id: mode.category.id, name: mode.category.name },
        score,
        matchedPhrase,
        shortDefinition: mode.shortDefinition,
        jsonUrl: mode.jsonUrl,
      })),
    });
  },
);

server.tool(
  "get_failure_mode",
  "Retrieve the full structured record for a single failure mode by its ID slug (e.g. 'citation-hallucination', 'sycophancy').",
  {
    id: z
      .string()
      .min(1)
      .describe("The failure mode ID slug, e.g. 'citation-hallucination'"),
  },
  async ({ id }) => {
    const { modeById, taxonomyVersion, updatedAt } = await loadData();
    const mode = modeById[id];

    if (!mode) {
      return err({ error: "Not found", id });
    }

    return ok({ taxonomyVersion, updatedAt, failureMode: mode });
  },
);

server.tool(
  "list_categories",
  "List all taxonomy categories with their IDs, names, descriptions, and mode counts.",
  {},
  async () => {
    const { categories } = await loadData();

    return ok({
      categories: categories.map(({ id, name, blurb, description, url, modeCount }) => ({
        id,
        name,
        blurb,
        description,
        modeCount,
        browseUrl: url,
      })),
    });
  },
);

server.tool(
  "list_modes",
  "List failure modes, optionally filtered to a single category by category ID.",
  {
    category: z
      .string()
      .optional()
      .describe("Optional category ID to filter by, e.g. 'factuality'. Omit to list all modes."),
  },
  async ({ category }) => {
    const { failureModes, categoryIds } = await loadData();

    if (category !== undefined && !categoryIds.has(category)) {
      return err({ error: "Category not found", category });
    }

    const modes = failureModes
      .filter((mode) => category === undefined || mode.category.id === category)
      .map((mode) => ({
        id: mode.id,
        name: mode.name,
        category: { id: mode.category.id, name: mode.category.name },
        shortDefinition: mode.shortDefinition,
        status: mode.status,
        jsonUrl: mode.jsonUrl,
      }));

    return ok({ total: modes.length, modes });
  },
);

loadData().catch(() => {
  // Non-fatal — tools will retry
});

const transport = new StdioServerTransport();
await server.connect(transport);
