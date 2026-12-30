/**
 * The code as people write it. A code identifies one node, also in the address of a page; where the Process Data Bank gives the
 * same code to a function and a sub-function, the function has the key `PDM~1` and is shown as PDM.
 */
export const shown = (code: string | null | undefined): string => (code ?? '').replace(/~\d+/g, '');
