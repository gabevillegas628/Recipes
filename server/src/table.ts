import { createHash } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod';
import { z } from 'zod';
import { prisma } from './db.js';
import { env } from './env.js';

/**
 * A recipe as a tree, for the tabular "Cooking for Engineers" view: ingredients
 * are the leaves, each action combines ingredients and the results of earlier
 * actions, and the last action is the finished dish. Steps with no ingredients
 * (preheat the oven, grease the pan) go in setup. Inputs point at ingredient
 * lines by index so amounts stay exact and scale in the browser; the browser
 * also does the layout. Built by Claude on first request and cached until the
 * recipe's ingredients or steps change.
 */

const client = env.anthropicApiKey ? new Anthropic({ apiKey: env.anthropicApiKey }) : null;

const input = z.object({
  kind: z.enum(['ingredient', 'action']),
  index: z.number().int().describe('Number of the ingredient line, or of an earlier action'),
  note: z
    .string()
    .nullable()
    .describe('Only for an ingredient line split across actions, e.g. "half" or "the rest"; otherwise null'),
});

const table = z.object({
  setup: z
    .array(z.string())
    .describe('Steps that use no ingredients, e.g. "Preheat oven to 350°F" or "Grease a 9x13 pan"'),
  actions: z
    .array(
      z.object({
        label: z.string().describe('Two to five words, e.g. "melt", "whisk", "simmer 20 min", "bake 350°F 30–40 min"'),
        detail: z
          .string()
          .nullable()
          .describe('A short doneness cue or tip worth keeping, e.g. "until golden"; otherwise null'),
        step: z.number().int().describe('Number of the step this action comes from'),
        inputs: z.array(input).describe('What goes into this action, in the order the cook adds it'),
      }),
    )
    .describe('In cooking order. Numbered from 0. The last one is the finished dish'),
});

export type RecipeTable = z.infer<typeof table>;

const SYSTEM = `You turn a recipe into a tree for a tabular recipe card, the "Cooking for Engineers" style: ingredients down the left, and each action as a cell to the right spanning the ingredients (and earlier results) it combines.

You get the recipe's ingredient lines and steps, each numbered. Return:

setup: steps that involve no ingredient at all, such as preheating the oven, greasing or lining a pan, or bringing water to a boil. Short, as written in the recipe.

actions: every action that changes or combines food, in cooking order, numbered from 0. Each action's inputs are ingredient lines and/or the results of earlier actions. Rules:
- The result of every action except the last is used as an input by exactly one later action. The last action is the finished dish; nothing comes after it.
- Every ingredient line is an input somewhere. Usually each line is used once. When a line is genuinely divided across actions ("salt, divided", "half the butter"), use it in each with a note saying how much, as a share of the line ("half", "the rest") where you can.
- An action with a single input is fine ("melt" butter; "dice" onion). Put knife work and other prep as its own action only when it matters to the dish; otherwise leave it to the ingredient line.
- Consecutive steps on the same thing with nothing added become separate actions only when each is worth seeing ("simmer 20 min" then "blend"); merge trivial ones ("stir" then "cook 2 min" can be "cook 2 min").
- Labels are short: a verb plus the key number, like "mix", "fold in", "simmer 20 min", "bake 350°F 30–40 min". No ingredient names in labels unless needed to make sense.
- Within an action, list inputs in the order they go in. Put the main thing being added to first (e.g. the result of the previous action), then what joins it.
- Ingredients for serving or garnish join the last action, or a final "serve" / "garnish" action.

Refer to ingredients, steps and actions only by their numbers.`;

type Section = { title: string | null; items: string[] };

function numbered(sections: Section[]): string {
  let n = 0;
  return sections
    .map((s) => [s.title ? `[${s.title}]` : null, ...s.items.map((item) => `${n++}. ${item}`)].filter(Boolean).join('\n'))
    .join('\n');
}

const count = (sections: Section[]) => sections.reduce((sum, s) => sum + s.items.length, 0);

export class TableError extends Error {}

/** The cached table when the recipe hasn't changed since it was made; otherwise a fresh one. */
export async function getRecipeTable(recipeId: string): Promise<RecipeTable | null> {
  const recipe = await prisma.recipe.findUnique({
    where: { id: recipeId },
    select: { title: true, ingredients: true, instructions: true, table: true },
  });
  if (!recipe) return null;

  const ingredients = recipe.ingredients as Section[];
  const instructions = recipe.instructions as Section[];
  const hash = createHash('sha256').update(JSON.stringify([ingredients, instructions])).digest('hex');
  if (recipe.table && recipe.table.hash === hash) return recipe.table.table as RecipeTable;

  const fresh = await buildTable(recipe.title, ingredients, instructions);
  await prisma.recipeTable.upsert({
    where: { recipeId },
    create: { recipeId, hash, table: fresh },
    update: { hash, table: fresh },
  });
  return fresh;
}

async function buildTable(title: string, ingredients: Section[], instructions: Section[]): Promise<RecipeTable> {
  const ingredientCount = count(ingredients);
  const stepCount = count(instructions);
  if (ingredientCount === 0 || stepCount === 0) {
    throw new TableError('A table needs both ingredients and steps.');
  }
  if (!client) throw new TableError('The table view needs AI, which isn’t set up (no ANTHROPIC_API_KEY).');

  const messages: Anthropic.Beta.BetaMessageParam[] = [
    {
      role: 'user',
      content: `${title}\n\nIngredients:\n${numbered(ingredients)}\n\nSteps:\n${numbered(instructions)}`,
    },
  ];

  // One retry, telling the model what was wrong with its first try.
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await client.beta.messages.parse({
      model: env.anthropicModel,
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'low', format: zodOutputFormat(table) },
      system: SYSTEM,
      messages,
    });

    console.info(
      JSON.stringify({
        msg: 'ai recipe table',
        attempt,
        model: response.model,
        stopReason: response.stop_reason,
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
      }),
    );

    if (response.stop_reason === 'refusal') throw new TableError('The AI declined to lay out this recipe.');
    const result = response.parsed_output;
    if (!result) throw new TableError('Couldn’t lay this recipe out as a table.');

    const { table: cleaned, problems } = check(result, ingredientCount, stepCount);
    if (problems.length === 0) return cleaned;

    console.info(JSON.stringify({ msg: 'ai recipe table rejected', attempt, problems }));
    messages.push(
      { role: 'assistant', content: JSON.stringify(result) },
      {
        role: 'user',
        content: `That doesn't form a single tree:\n- ${problems.join('\n- ')}\nPlease fix it and return the whole table again.`,
      },
    );
  }
  throw new TableError('Couldn’t lay this recipe out as a table. It may not fit the format.');
}

/**
 * Drops references that point nowhere, attaches ingredient lines the model
 * forgot to the final action, and reports anything that keeps the actions from
 * forming one tree (an action whose result is unused or used twice).
 */
export function check(
  raw: RecipeTable,
  ingredientCount: number,
  stepCount: number,
): { table: RecipeTable; problems: string[] } {
  const problems: string[] = [];
  const actions = raw.actions.map((a, i) => ({
    label: a.label.trim(),
    detail: a.detail?.trim() || null,
    step: a.step >= 0 && a.step < stepCount ? a.step : 0,
    inputs: a.inputs
      .filter((input) =>
        input.kind === 'ingredient'
          ? input.index >= 0 && input.index < ingredientCount
          : input.index >= 0 && input.index < i,
      )
      .map((input) => ({ ...input, note: input.kind === 'ingredient' ? input.note?.trim() || null : null })),
  }));

  if (actions.length === 0) return { table: { setup: [], actions }, problems: ['There are no actions.'] };

  actions.forEach((a, i) => {
    if (a.inputs.length === 0) problems.push(`Action ${i} ("${a.label}") has no inputs.`);
  });

  const uses = actions.map(() => 0);
  const usedIngredients = new Set<number>();
  for (const a of actions) {
    for (const input of a.inputs) {
      if (input.kind === 'action') uses[input.index]++;
      else usedIngredients.add(input.index);
    }
  }
  uses.forEach((n, i) => {
    const last = i === actions.length - 1;
    if (!last && n === 0) problems.push(`The result of action ${i} ("${actions[i].label}") is never used.`);
    if (n > 1) problems.push(`The result of action ${i} ("${actions[i].label}") is used ${n} times; use it once.`);
  });

  // Forgotten lines are usually garnishes or optional extras: they go in at the end.
  const final = actions[actions.length - 1];
  for (let i = 0; i < ingredientCount; i++) {
    if (!usedIngredients.has(i)) final.inputs.push({ kind: 'ingredient', index: i, note: null });
  }

  return {
    table: { setup: raw.setup.map((s) => s.trim()).filter(Boolean), actions },
    problems,
  };
}
