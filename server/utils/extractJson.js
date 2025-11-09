export function extractJsonFromText(text) {
  // Try fenced json block first
  const fenceMatch = text.match(/```json([\s\S]*?)```/);
  if (fenceMatch) {
    try {
      return JSON.parse(fenceMatch[1].trim());
    } catch {
      // fall through
    }
  }
  // Fallback: last JSON-looking block
  const lastBraceStart = text.lastIndexOf('{');
  const lastBraceEnd = text.lastIndexOf('}');
  if (lastBraceStart !== -1 && lastBraceEnd !== -1 && lastBraceEnd > lastBraceStart) {
    const candidate = text.slice(lastBraceStart, lastBraceEnd + 1);
    try {
      return JSON.parse(candidate);
    } catch {
      return null;
    }
  }
  return null;
}