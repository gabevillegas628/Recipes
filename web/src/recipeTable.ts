import type { RecipeTable } from './types';

/**
 * Lays a recipe tree out as table cells, Cooking-for-Engineers style.
 *
 * Ingredients are column 0, one per row, in the order a walk of the tree meets
 * them, so everything that goes into an action sits in adjacent rows. An
 * action's column is its height (1 + its tallest input), so the finished dish
 * is the rightmost column, and it spans the rows of every ingredient under it.
 * Where an input joins an action several columns further right, the cells in
 * between are one empty block, shared by neighbouring inputs.
 */

export type Cell =
  | { kind: 'ingredient'; col: 0; rowSpan: 1; colSpan: 1; ingredient: number; note: string | null }
  | { kind: 'action'; col: number; rowSpan: number; colSpan: 1; action: number }
  | { kind: 'gap'; col: number; rowSpan: number; colSpan: number };

export interface TableLayout {
  /** Number of action columns (the table has one more, for ingredients). */
  columns: number;
  /** Cells starting in each row, left to right. */
  rows: Cell[][];
}

type Node =
  | { kind: 'ingredient'; ingredient: number; note: string | null; leaves: 1; height: 0 }
  | { kind: 'action'; action: number; children: Node[]; leaves: number; height: number };

function buildNode(table: RecipeTable, action: number): Node {
  const children: Node[] = table.actions[action].inputs.map((input) =>
    input.kind === 'action'
      ? buildNode(table, input.index)
      : { kind: 'ingredient', ingredient: input.index, note: input.note, leaves: 1, height: 0 },
  );
  return {
    kind: 'action',
    action,
    children,
    leaves: children.reduce((sum, c) => sum + c.leaves, 0),
    height: 1 + Math.max(0, ...children.map((c) => c.height)),
  };
}

export function layoutTable(table: RecipeTable): TableLayout | null {
  if (table.actions.length === 0) return null;
  const root = buildNode(table, table.actions.length - 1);
  if (root.leaves === 0) return null;

  const rows: Cell[][] = Array.from({ length: root.leaves }, () => []);

  function place(node: Node, row: number) {
    if (node.kind === 'ingredient') {
      rows[row].push({ kind: 'ingredient', col: 0, rowSpan: 1, colSpan: 1, ingredient: node.ingredient, note: node.note });
      return;
    }
    let r = row;
    // Neighbouring inputs with the same gap share one empty block.
    let run: Extract<Cell, { kind: 'gap' }> | null = null;
    for (const child of node.children) {
      place(child, r);
      const gap = node.height - 1 - child.height;
      if (gap <= 0) run = null;
      else if (run && run.col === child.height + 1) run.rowSpan += child.leaves;
      else {
        run = { kind: 'gap', col: child.height + 1, rowSpan: child.leaves, colSpan: gap };
        rows[r].push(run);
      }
      r += child.leaves;
    }
    rows[row].push({ kind: 'action', col: node.height, rowSpan: node.leaves, colSpan: 1, action: node.action });
  }

  place(root, 0);
  for (const cells of rows) cells.sort((a, b) => a.col - b.col);
  return { columns: root.height, rows };
}
