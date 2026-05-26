import { useContext } from "react";
import { ViewContext } from "../contexts/viewContext";

export function useView() {
  const ctx = useContext(ViewContext);
  if (!ctx) throw new Error("useView must be used inside ViewProvider");
  return ctx;
}
