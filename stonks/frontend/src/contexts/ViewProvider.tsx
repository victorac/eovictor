import { useCallback, useState, type ReactNode } from "react";
import type { Agent } from "../types/agent";
import { ViewContext } from "./viewContext";

const STORAGE_KEY = "active_agent";

function readStoredAgent(): Agent | null {
  try {
    const s = localStorage.getItem(STORAGE_KEY);
    return s ? (JSON.parse(s) as Agent) : null;
  } catch {
    return null;
  }
}

export function ViewProvider({ children }: { children: ReactNode }) {
  const [activeAgent, setActiveAgentState] = useState<Agent | null>(readStoredAgent);

  const setActiveAgent = useCallback((agent: Agent | null) => {
    setActiveAgentState(agent);
    try {
      if (agent) localStorage.setItem(STORAGE_KEY, JSON.stringify(agent));
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  return (
    <ViewContext.Provider value={{ activeAgent, setActiveAgent }}>
      {children}
    </ViewContext.Provider>
  );
}
