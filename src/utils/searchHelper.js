/**
 * Normaliza una cadena de búsqueda dividiéndola en tokens limpios
 * (minúsculas, sin acentos ni caracteres especiales repetidos).
 *
 * @param {string} search - Término de búsqueda.
 * @returns {string[]} Array de tokens únicos normalizados.
 */
function normalizeSearchTokens(search = '') {
    if (!search) return [];
    const normalized = search
        .toString()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[-_/]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    if (!normalized) return [];

    const tokens = new Set();
    normalized.split(' ').forEach(token => {
        const cleanToken = token.replace(/'/g, '');
        if (cleanToken) tokens.add(cleanToken);
    });

    return Array.from(tokens);
}

/**
 * Convierte un término de búsqueda en un patrón wildcard para SQL ILIKE:
 * reemplaza vocales (con o sin tilde/diéresis) por '_' para ignorar acentos
 * y espacios, guiones o asteriscos por '%' para coincidencias parciales.
 *
 * @param {string} search - Término de búsqueda.
 * @returns {string} Patrón listo para envolver entre '%' en ILIKE, o '' si está vacío.
 */
function buildSearchWildcard(search = '') {
    if (!search || typeof search !== 'string') return '';
    const trimmed = search.trim();
    if (!trimmed) return '';
    return trimmed
        .normalize('NFC')
        .replace(/[aeiouáéíóúüAEIOUÁÉÍÓÚÜ]/g, '_')
        .replace(/[\s\-*]+/g, '%');
}

module.exports = { normalizeSearchTokens, buildSearchWildcard };
