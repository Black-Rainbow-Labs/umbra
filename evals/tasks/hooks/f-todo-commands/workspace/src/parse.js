export function parseLine(line) {
    const trimmed = line.trim();
    const space = trimmed.indexOf(' ');
    if (space < 0) return { name: trimmed.toLowerCase(), rest: '' };
    return { name: trimmed.slice(0, space).toLowerCase(), rest: trimmed.slice(space + 1).trim() };
}
