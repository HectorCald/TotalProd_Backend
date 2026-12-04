const { buildSearchWildcard } = require('./searchHelper');

/**
 * Shared search helpers for Almacén modules (movimientos, pedidos, cotizaciones).
 * Avoids Supabase 1,000-row child-table truncation and PostgREST URI length limits
 * by combining direct column/FK queries with `!inner` detail-table queries.
 */

function buildOrIlikePattern(searchTerm, { wildcard = false } = {}) {
  const raw = String(searchTerm).trim();
  const base = wildcard ? (buildSearchWildcard(raw) || raw) : raw;
  const escaped = base
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"');
  return `"%${escaped}%"`;
}

function isPositiveIntegerSearch(searchTerm) {
  return /^\d+$/.test(String(searchTerm).trim());
}

function chunkArray(items, size = 100) {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * Resolves empresa_id and all branch IDs belonging to that empresa for a given sucuId.
 */
async function getEmpresaContextBySucuId(supabase, sucuId) {
  if (!sucuId) return { empresaId: null, branchIds: [] };

  const { data: branch, error: branchError } = await supabase
    .from('branches')
    .select('id, empresa_id')
    .eq('id', sucuId)
    .maybeSingle();

  if (branchError || !branch?.empresa_id) {
    return { empresaId: null, branchIds: sucuId ? [sucuId] : [] };
  }

  const { data: branches, error: branchesError } = await supabase
    .from('branches')
    .select('id')
    .eq('empresa_id', branch.empresa_id);

  if (branchesError || !branches?.length) {
    return { empresaId: branch.empresa_id, branchIds: [sucuId] };
  }

  return {
    empresaId: branch.empresa_id,
    branchIds: branches.map(b => b.id)
  };
}

/**
 * Finds matching products_almacen IDs by name, description, or barcode, scoped to empresa_id when available.
 */
async function findMatchingProductIds(supabase, searchTerm, empresaId = null) {
  const wildcardPattern = buildOrIlikePattern(searchTerm, { wildcard: true });
  const exactPattern = buildOrIlikePattern(searchTerm);
  let query = supabase
    .from('products_almacen')
    .select('id')
    .or(`name.ilike.${wildcardPattern},description.ilike.${wildcardPattern},codigo_barras.ilike.${exactPattern}`);

  if (empresaId) {
    query = query.eq('empresa_id', empresaId);
  }

  const { data, error } = await query;
  if (error) {
    console.error('[almacenSearchHelper.findMatchingProductIds] error =>', error);
    return [];
  }
  return (data || []).map(p => p.id);
}

/**
 * Finds matching IDs by `name` in a branch-scoped table (clients, suppliers).
 */
async function findMatchingBranchScopedIds(supabase, table, searchTerm, branchIds = []) {
  const wildcardTerm = buildSearchWildcard(searchTerm) || searchTerm;
  let query = supabase
    .from(table)
    .select('id')
    .ilike('name', `%${wildcardTerm}%`);

  if (Array.isArray(branchIds) && branchIds.length > 0) {
    query = query.in('branch_id', branchIds);
  }

  const { data, error } = await query;
  if (error) {
    console.error(`[almacenSearchHelper.findMatchingBranchScopedIds:${table}] error =>`, error);
    return [];
  }
  return (data || []).map(row => row.id);
}

function compareValues(a, b, orderBy, ascending) {
  const dir = ascending ? 1 : -1;
  const valA = a?.[orderBy];
  const valB = b?.[orderBy];

  if (valA !== valB) {
    if (orderBy === 'fecha' || orderBy === 'created_at') {
      const timeA = valA ? new Date(valA).getTime() : 0;
      const timeB = valB ? new Date(valB).getTime() : 0;
      if (timeA !== timeB) return (timeA - timeB) * dir;
    } else if (typeof valA === 'number' || typeof valB === 'number') {
      const numA = Number(valA) || 0;
      const numB = Number(valB) || 0;
      if (numA !== numB) return (numA - numB) * dir;
    } else {
      const strA = String(valA ?? '');
      const strB = String(valB ?? '');
      if (strA !== strB) return strA.localeCompare(strB) * dir;
    }
  }

  // Deterministic tie-breaker matching `.order('id', { ascending: false })`
  const idA = String(a?.id ?? '');
  const idB = String(b?.id ?? '');
  if (idA > idB) return -1;
  if (idA < idB) return 1;
  return 0;
}

/**
 * Appends `<column>.in.(...)` clauses to `orFilters` when small, or to `extraQueries` when large.
 */
function addIdInFilter(orFilters, extraInFilters, column, ids) {
  if (!Array.isArray(ids) || ids.length === 0) return;
  if (ids.length <= 80) {
    orFilters.push(`${column}.in.(${ids.join(',')})`);
  } else {
    for (const chunk of chunkArray(ids, 100)) {
      extraInFilters.push({ column, ids: chunk });
    }
  }
}

/**
 * Executes a union search combining:
 * 1) Direct/FK filters via `.or(...)`
 * 2) Optional overflow `.in(...)` filters (when >80 matching clients/suppliers)
 * 3) Product detail `!inner` join queries (chunked to avoid URI length limits)
 *
 * Returns merged, deduplicated, deterministically sorted page rows and pagination info.
 */
async function fetchUnionSearch({
  supabase,
  table,
  selectString,
  detailRelation,
  applyBaseFilters,
  orderBy = 'fecha',
  ascending = false,
  page = 1,
  limit = 30,
  orFilters = [],
  extraInFilters = [],
  productIds = []
}) {
  const offset = (page - 1) * limit;
  const fetchEnd = offset + limit; // inclusive end => fetches offset + limit + 1 rows
  const tasks = [];

  const runPreparedQuery = async (selectExpr, applyExtra, stripField = null) => {
    let q = supabase.from(table).select(selectExpr, { count: 'estimated' });
    q = applyBaseFilters(q);
    q = applyExtra(q);
    q = q.order(orderBy, { ascending }).order('id', { ascending: false }).range(0, fetchEnd);
    const { data, error, count } = await q;
    if (error) return { error, rows: [], count: 0 };
    const rows = stripField
      ? (data || []).map(row => {
          const copy = { ...row };
          delete copy[stripField];
          return copy;
        })
      : (data || []);
    return { error: null, rows, count: typeof count === 'number' ? count : rows.length };
  };

  if (orFilters.length > 0) {
    const orExpr = orFilters.join(',');
    tasks.push(runPreparedQuery(selectString, q => q.or(orExpr)));
  }

  for (const extra of extraInFilters) {
    tasks.push(runPreparedQuery(selectString, q => q.in(extra.column, extra.ids)));
  }

  if (detailRelation && Array.isArray(productIds) && productIds.length > 0) {
    const innerSelect = `${selectString}, ${detailRelation.table}!inner(${detailRelation.column})`;
    const filterPath = `${detailRelation.table}.${detailRelation.column}`;
    for (const chunk of chunkArray(productIds, 100)) {
      tasks.push(
        runPreparedQuery(
          innerSelect,
          q => q.in(filterPath, chunk),
          detailRelation.table
        )
      );
    }
  }

  if (tasks.length === 0) {
    return { error: null, data: [], total: 0, hasNextPage: false };
  }

  const results = await Promise.all(tasks);
  const firstError = results.find(r => r.error)?.error;
  if (firstError) {
    return { error: firstError, data: [], total: 0, hasNextPage: false };
  }

  const mergedMap = new Map();
  let maxCount = 0;

  for (const res of results) {
    if (res.count > maxCount) maxCount = res.count;
    for (const row of res.rows) {
      if (!mergedMap.has(row.id)) {
        mergedMap.set(row.id, row);
      }
    }
  }

  const merged = Array.from(mergedMap.values()).sort((a, b) =>
    compareValues(a, b, orderBy, ascending)
  );

  const hasNextPage = merged.length > offset + limit;
  const pageData = merged.slice(offset, offset + limit);
  const total = hasNextPage ? Math.max(maxCount, merged.length) : merged.length;

  return { error: null, data: pageData, total, hasNextPage };
}

module.exports = {
  buildOrIlikePattern,
  isPositiveIntegerSearch,
  getEmpresaContextBySucuId,
  findMatchingProductIds,
  findMatchingBranchScopedIds,
  addIdInFilter,
  fetchUnionSearch
};
