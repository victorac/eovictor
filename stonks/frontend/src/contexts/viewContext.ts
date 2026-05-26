import { createContext } from "react";
import type { Agent } from "../types/agent";

export interface ViewContextValue {
  activeAgent: Agent | null;
  setActiveAgent: (agent: Agent | null) => void;
}

export const ViewContext = createContext<ViewContextValue | null>(null);
