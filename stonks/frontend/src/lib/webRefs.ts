export interface WebRef {
  title: string;
  url: string;
}

export function getWebReferences(raw_response: string | null): WebRef[] {
  if (!raw_response) return [];
  try {
    const blocks = JSON.parse(raw_response);
    const refs: WebRef[] = [];
    for (const block of blocks) {
      if (
        block.type === "web_search_tool_result" &&
        Array.isArray(block.content)
      ) {
        for (const item of block.content) {
          if (item.type === "web_search_result" && item.url) {
            refs.push({ title: item.title || item.url, url: item.url });
          }
        }
      }
    }
    const seen = new Set<string>();
    return refs.filter((r) => {
      if (seen.has(r.url)) return false;
      seen.add(r.url);
      return true;
    });
  } catch {
    return [];
  }
}
