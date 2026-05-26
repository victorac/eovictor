import { Loader } from "lucide-react";

export function Spinner({ message }: { message?: string }) {
  return (
    <div className="flex items-center gap-2 text-slate-400 py-8">
      <Loader size={16} className="animate-spin" />
      {message && <span className="text-sm">{message}</span>}
    </div>
  );
}
