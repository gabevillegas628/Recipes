import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useRef } from 'react';
import { api } from '../api';
import { bowlLine, ingredientLines } from '../pages/PrepPage';
import { layoutTable } from '../recipeTable';
import type { Recipe } from '../types';
import { StepText } from './StepText';

/**
 * The recipe as a Cooking-for-Engineers table: ingredients down the left, each
 * action spanning what it combines. The server builds the tree once per version
 * of the recipe, so keying on updatedAt refetches after an edit and never otherwise.
 */
export function RecipeTableView({ recipe, scale }: { recipe: Recipe; scale: number }) {
  const query = useQuery({
    queryKey: ['table', recipe.id, recipe.updatedAt],
    queryFn: () => api.getTable(recipe.id),
    staleTime: Infinity,
    retry: false,
  });
  const layout = useMemo(() => (query.data ? layoutTable(query.data) : null), [query.data]);
  const lines = ingredientLines(recipe);

  // The full steps print opened, then go back to how they were.
  const stepsRef = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    let wasOpen = false;
    const before = () => {
      if (!stepsRef.current) return;
      wasOpen = stepsRef.current.open;
      stepsRef.current.open = true;
    };
    const after = () => {
      if (stepsRef.current) stepsRef.current.open = wasOpen;
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return () => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
    };
  }, []);
  const steps = recipe.instructions.flatMap((s) => s.items);

  if (query.isPending) {
    return <p className="muted recipe-table-status">Laying out the table… the first time takes a few seconds.</p>;
  }
  if (query.error || !layout) {
    return (
      <div className="recipe-table-status">
        <p className="error">{query.error?.message ?? 'Couldn’t lay this recipe out as a table.'}</p>
        <button type="button" className="btn" onClick={() => query.refetch()} disabled={query.isFetching}>
          Try again
        </button>
      </div>
    );
  }

  const table = query.data;
  const width = layout.columns + 1;

  return (
    <>
      <div className="recipe-table-scroll">
        <table className="recipe-table">
          <tbody>
            {table.setup.map((s, i) => (
              <tr key={`setup-${i}`}>
                <td className="recipe-table-setup" colSpan={width}>
                  {s}
                </td>
              </tr>
            ))}
            {layout.rows.map((cells, r) => (
              <tr key={r}>
                {cells.map((cell) => {
                  const key = `${cell.kind}-${cell.col}`;
                  if (cell.kind === 'ingredient') {
                    return (
                      <td key={key} className="recipe-table-ingredient">
                        {bowlLine(lines[cell.ingredient] ?? '', cell.note, scale)}
                      </td>
                    );
                  }
                  if (cell.kind === 'gap') {
                    return <td key={key} className="recipe-table-gap" rowSpan={cell.rowSpan} colSpan={cell.colSpan} />;
                  }
                  const action = table.actions[cell.action];
                  return (
                    <td
                      key={key}
                      className="recipe-table-action"
                      rowSpan={cell.rowSpan}
                      title={steps[action.step]}
                    >
                      {action.label}
                      {action.detail && <span className="recipe-table-detail">{action.detail}</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <details className="recipe-table-steps" ref={stepsRef}>
        <summary>Full steps</summary>
        <ol>
          {steps.map((step, i) => (
            <li key={i}>
              <StepText text={step} recipeTitle={recipe.title} />
            </li>
          ))}
        </ol>
      </details>
    </>
  );
}
